use super::{
    connection::{
        ConnectionSnapshot, ConnectionStore, RecoveryContext, StorageConnection,
        VerifiedVaultActivation,
    },
    transaction::{managed_generation, with_guard, VaultTransactionGuard},
    StoreError,
};
use crate::{
    domain::WorkspaceSnapshot,
    repository::WorkspaceRepository,
    vault::{
        apply_json_bytes_to_vault_guarded, clear_activation_seal_guarded, dry_run_json_to_vault,
        read_activation_seal_guarded, rebuild_workspace, recover_vault_transaction_guarded,
        rollback_migration_guarded, write_activation_seal_guarded, MigrationReport, RecoveryAction,
        VaultActivationSeal, VaultRoot, VerifiedRollback,
    },
};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{fs, path::Path};
use ulid::Ulid;

const VAULT_CONNECTION: &str = ".lifeos/connection.json";
const VAULT_WORKSPACE: &str = "00-系统/LifeOS/workspace.md";

#[derive(Debug, Clone)]
pub struct MigrationOutcome {
    pub connection: ConnectionSnapshot,
    pub report: Option<MigrationReport>,
}

pub struct MigrationCoordinator {
    connection: ConnectionStore,
    repository: WorkspaceRepository,
}

struct PreparedContinue {
    vault_path: String,
    verified: VerifiedVaultActivation,
    report: Option<MigrationReport>,
}

impl MigrationCoordinator {
    pub fn new(app_data_dir: &Path) -> Self {
        Self {
            connection: ConnectionStore::new(app_data_dir),
            repository: WorkspaceRepository::new(app_data_dir),
        }
    }

    /// Planning is deliberately read-only: it neither initializes connection
    /// state nor creates any file in the target Vault.
    pub fn dry_run(&self, vault_path: &Path) -> Result<MigrationReport, StoreError> {
        let state = self.connection.load()?;
        if state.connection != StorageConnection::JsonActive {
            return Err(route_blocked(state.connection));
        }
        let root = VaultRoot::open(vault_path).map_err(StoreError::VaultUnavailable)?;
        dry_run_json_to_vault(&root, self.repository.source_path()).map_err(StoreError::Repository)
    }

    /// Begins the one-way cutover. The durable MigrationLocked CAS always
    /// precedes reading or writing migration artifacts.
    pub fn start(
        &self,
        expected_connection_generation: u64,
        vault_path: &Path,
    ) -> Result<MigrationOutcome, StoreError> {
        // Resolving the target is read-only and ensures every durable state uses
        // the same canonical path. The first state-changing action remains CAS.
        let canonical = VaultRoot::open(vault_path)
            .map_err(StoreError::VaultUnavailable)?
            .path()
            .to_path_buf();
        let txid = Ulid::new().to_string();
        let locked = self.connection.compare_and_swap(
            expected_connection_generation,
            StorageConnection::MigrationLocked {
                txid: txid.clone(),
                vault_path: canonical.to_string_lossy().into_owned(),
            },
        )?;
        let claimed = self
            .connection
            .claim_migration_continue(locked.generation, &txid)?;
        self.advance_locked(&txid, claimed)
    }

    pub fn resume(&self, txid: &str) -> Result<MigrationOutcome, StoreError> {
        let current = self.connection.load()?;
        match current.connection.clone() {
            StorageConnection::MigrationLocked {
                txid: current_txid, ..
            } if current_txid == txid => {
                let claimed = self
                    .connection
                    .claim_migration_continue(current.generation, txid)?;
                self.advance_locked(txid, claimed)
            }
            StorageConnection::ContinueInProgress {
                txid: current_txid, ..
            } if current_txid == txid => self.advance_locked(txid, current),
            StorageConnection::RecoveryRequired {
                txid: current_txid,
                context: RecoveryContext::MigrationLocked { .. },
                ..
            } if current_txid == txid => {
                let locked = self.connection.resume_migration(current.generation, txid)?;
                let claimed = self
                    .connection
                    .claim_migration_continue(locked.generation, txid)?;
                self.advance_locked(txid, claimed)
            }
            StorageConnection::RecoveryRequired {
                txid: current_txid,
                context: RecoveryContext::ContinueInProgress { .. },
                ..
            } if current_txid == txid => {
                let claimed = self.connection.resume_migration(current.generation, txid)?;
                self.advance_locked(txid, claimed)
            }
            StorageConnection::VaultReady {
                txid: current_txid, ..
            } if current_txid == txid => self.activate_ready(txid, current),
            StorageConnection::VaultActive { .. } => self.cleanup_active(txid, current),
            StorageConnection::RecoveryRequired {
                txid: current_txid,
                context: RecoveryContext::VaultReady { .. },
                ..
            } if current_txid == txid => self.activate_ready(txid, current),
            _ => Err(StoreError::InvalidConnectionTransition {
                from: format!("{:?}", current.connection),
                to: format!("resume({txid})"),
            }),
        }
    }

    /// Returns to JSON only after the Vault recovery engine confirms rollback,
    /// or when no formal migration facts were ever installed.
    pub fn rollback(&self, txid: &str) -> Result<ConnectionSnapshot, StoreError> {
        let current = self.connection.load()?;
        let claimed = match &current.connection {
            StorageConnection::MigrationLocked {
                txid: current_txid, ..
            } if current_txid == txid => self
                .connection
                .claim_migration_rollback(current.generation, txid)?,
            StorageConnection::RollbackInProgress {
                txid: current_txid, ..
            } if current_txid == txid => current,
            StorageConnection::RecoveryRequired {
                txid: current_txid,
                context: RecoveryContext::MigrationLocked { .. },
                ..
            } if current_txid == txid => {
                let locked = self.connection.resume_migration(current.generation, txid)?;
                self.connection
                    .claim_migration_rollback(locked.generation, txid)?
            }
            StorageConnection::RecoveryRequired {
                txid: current_txid,
                context: RecoveryContext::RollbackInProgress { .. },
                ..
            } if current_txid == txid => {
                self.connection.resume_migration(current.generation, txid)?
            }
            StorageConnection::ContinueInProgress { .. }
            | StorageConnection::RecoveryRequired {
                context: RecoveryContext::ContinueInProgress { .. },
                ..
            } => {
                return Err(StoreError::RecoveryRequired(
                    "迁移已 claim Continue，禁止并发 rollback".into(),
                ));
            }
            StorageConnection::VaultReady {
                txid: current_txid, ..
            }
            | StorageConnection::RecoveryRequired {
                txid: current_txid,
                context: RecoveryContext::VaultReady { .. },
                ..
            } if current_txid == txid => {
                return Err(StoreError::RecoveryRequired(
                    "Vault 已验证提交，无法无损回滚；请继续完成激活".into(),
                ));
            }
            _ => {
                return Err(StoreError::InvalidConnectionTransition {
                    from: format!("{:?}", current.connection),
                    to: format!("rollback({txid})"),
                });
            }
        };
        let vault_path = match &claimed.connection {
            StorageConnection::RollbackInProgress { vault_path, .. } => vault_path.clone(),
            _ => unreachable!("rollback requires durable intent claim"),
        };

        let verified = self
            .prepare_rollback_vault_phase(txid, &claimed, &vault_path)
            .map_err(|error| self.record_failure(txid, error))?;
        self.connection
            .complete_migration_rollback(claimed.generation, verified)
    }

    fn prepare_rollback_vault_phase(
        &self,
        txid: &str,
        claimed: &ConnectionSnapshot,
        vault_path: &str,
    ) -> Result<VerifiedRollback, StoreError> {
        if !matches!(
            &claimed.connection,
            StorageConnection::RollbackInProgress { txid: current, .. } if current == txid
        ) {
            return Err(StoreError::InvalidConnectionTransition {
                from: format!("{:?}", claimed.connection),
                to: "rollback Vault phase".into(),
            });
        }
        let root = VaultRoot::open(Path::new(vault_path)).map_err(StoreError::VaultUnavailable)?;
        with_guard(&root, |guard| {
            rollback_migration_guarded(guard, txid).map_err(StoreError::Repository)
        })
        .map_err(StoreError::StorageLocked)?
    }

    fn advance_locked(
        &self,
        txid: &str,
        locked: ConnectionSnapshot,
    ) -> Result<MigrationOutcome, StoreError> {
        let operation = (|| {
            let prepared = self.prepare_continue_vault_phase(txid, &locked)?;
            self.complete_continue_phase(txid, locked, prepared)
        })();
        operation.map_err(|error| self.record_failure(txid, error))
    }

    fn prepare_continue_vault_phase(
        &self,
        txid: &str,
        locked: &ConnectionSnapshot,
    ) -> Result<PreparedContinue, StoreError> {
        let vault_path = match &locked.connection {
            StorageConnection::ContinueInProgress {
                txid: current_txid,
                vault_path,
            } if current_txid == txid => vault_path.clone(),
            _ => {
                return Err(StoreError::InvalidConnectionTransition {
                    from: format!("{:?}", locked.connection),
                    to: "advance_locked".into(),
                });
            }
        };

        let root = VaultRoot::open(Path::new(&vault_path)).map_err(StoreError::VaultUnavailable)?;
        let source = fs::read(self.repository.source_path())
            .map_err(|error| StoreError::Io(error.to_string()))?;
        let (verified, report) = with_guard(&root, |guard| {
            if let Some(seal) =
                read_activation_seal_guarded(guard).map_err(StoreError::Repository)?
            {
                if seal.txid != txid || seal.source_sha256 != sha256(&source) {
                    return Err(StoreError::RecoveryRequired(
                        "activation seal 与当前迁移或源 JSON 不一致".into(),
                    ));
                }
                verify_seal_guarded(guard, &seal)?;
                return Ok((activation_from_seal(&seal), None));
            }
            let recovered =
                recover_vault_transaction_guarded(guard, txid, RecoveryAction::Continue)
                    .map_err(StoreError::Repository)?;
            let mut report = None;
            let seal = match proof_from_source_guarded(guard, &source, txid) {
                Ok(seal) => seal,
                Err(_) if !recovered => {
                    let applied = apply_json_bytes_to_vault_guarded(guard, &source, txid)
                        .map_err(StoreError::Repository)?;
                    report = Some(applied);
                    proof_from_source_guarded(guard, &source, txid)?
                }
                Err(error) => return Err(error),
            };
            write_activation_seal_guarded(guard, &seal).map_err(StoreError::Repository)?;
            Ok((activation_from_seal(&seal), report))
        })
        .map_err(StoreError::StorageLocked)??;
        Ok(PreparedContinue {
            vault_path,
            verified,
            report,
        })
    }

    fn complete_continue_phase(
        &self,
        txid: &str,
        locked: ConnectionSnapshot,
        prepared: PreparedContinue,
    ) -> Result<MigrationOutcome, StoreError> {
        let ready = self.connection.compare_and_swap(
            locked.generation,
            StorageConnection::VaultReady {
                txid: txid.to_owned(),
                vault_path: prepared.vault_path,
                workspace_id: prepared.verified.workspace_id.clone(),
                source_sha256: prepared.verified.source_sha256.clone(),
                connection_sha256: prepared.verified.connection_sha256.clone(),
                managed_generation_sha256: prepared.verified.managed_generation_sha256.clone(),
                normalized_snapshot_sha256: prepared.verified.normalized_snapshot_sha256.clone(),
            },
        )?;
        let mut outcome = self.activate_ready(txid, ready)?;
        outcome.report = prepared.report;
        Ok(outcome)
    }

    fn activate_ready(
        &self,
        txid: &str,
        ready: ConnectionSnapshot,
    ) -> Result<MigrationOutcome, StoreError> {
        let expected = ready_activation(&ready.connection, txid)?;
        let operation = (|| {
            let current_source = fs::read(self.repository.source_path())
                .map_err(|error| StoreError::Io(error.to_string()))?;
            if sha256(&current_source) != expected.source_sha256 {
                return Err(StoreError::RecoveryRequired(
                    "VaultReady 后源 JSON 已变化，拒绝使用旧 proof 激活".into(),
                ));
            }
            let root = VaultRoot::open(Path::new(&expected.vault_path))
                .map_err(StoreError::VaultUnavailable)?;
            with_guard(&root, |guard| {
                let seal = read_activation_seal_guarded(guard)
                    .map_err(StoreError::Repository)?
                    .ok_or_else(|| StoreError::RecoveryRequired("activation seal 缺失".into()))?;
                if activation_from_seal(&seal) != expected {
                    return Err(StoreError::RecoveryRequired(
                        "VaultReady 与 activation seal 不一致".into(),
                    ));
                }
                verify_seal_guarded(guard, &seal)
            })
            .map_err(StoreError::StorageLocked)??;
            let active = self.connection.complete_vault_activation(
                ready.generation,
                txid,
                expected.clone(),
            )?;
            self.clear_active_seal(txid, &active, &expected)?;
            Ok(MigrationOutcome {
                connection: active,
                report: None,
            })
        })();
        operation.map_err(|error| self.record_failure(txid, error))
    }

    fn cleanup_active(
        &self,
        txid: &str,
        active: ConnectionSnapshot,
    ) -> Result<MigrationOutcome, StoreError> {
        let expected = active_activation(&active.connection, txid)?;
        self.clear_active_seal(txid, &active, &expected)?;
        Ok(MigrationOutcome {
            connection: active,
            report: None,
        })
    }

    fn clear_active_seal(
        &self,
        txid: &str,
        active: &ConnectionSnapshot,
        expected: &VerifiedVaultActivation,
    ) -> Result<(), StoreError> {
        if active_activation(&active.connection, txid)? != *expected {
            return Err(StoreError::RecoveryRequired(
                "VaultActive facts 与待清理 seal 不一致".into(),
            ));
        }
        let root = VaultRoot::open(Path::new(&expected.vault_path))
            .map_err(StoreError::VaultUnavailable)?;
        with_guard(&root, |guard| {
            let Some(seal) = read_activation_seal_guarded(guard).map_err(StoreError::Repository)?
            else {
                return verify_seal_guarded(guard, &seal_from_activation(txid, expected));
            };
            if seal.txid != txid || activation_from_seal(&seal) != *expected {
                return Err(StoreError::RecoveryRequired(
                    "activation seal 身份或 proof 不一致".into(),
                ));
            }
            verify_seal_guarded(guard, &seal)?;
            clear_activation_seal_guarded(guard, txid).map_err(StoreError::Repository)
        })
        .map_err(StoreError::StorageLocked)?
    }

    fn record_failure(&self, txid: &str, error: StoreError) -> StoreError {
        let reason = error.to_string();
        let marked = self.connection.load().and_then(|current| {
            let same_transaction = match &current.connection {
                StorageConnection::MigrationLocked {
                    txid: current_txid, ..
                }
                | StorageConnection::ContinueInProgress {
                    txid: current_txid, ..
                }
                | StorageConnection::RollbackInProgress {
                    txid: current_txid, ..
                }
                | StorageConnection::VaultReady {
                    txid: current_txid, ..
                } => current_txid == txid,
                StorageConnection::RecoveryRequired {
                    txid: current_txid, ..
                } => current_txid == txid,
                _ => false,
            };
            if !same_transaction
                || matches!(
                    current.connection,
                    StorageConnection::RecoveryRequired { .. }
                )
            {
                return Ok(current);
            }
            self.connection
                .mark_recovery_required(current.generation, reason.clone())
        });
        match marked {
            Ok(_) => StoreError::RecoveryRequired(reason),
            Err(mark_error) => StoreError::RecoveryRequired(format!(
                "{reason}；且无法持久化恢复状态：{mark_error}"
            )),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct VaultConnectionDocument {
    contract_version: u32,
    source_sha256: String,
    txid: String,
}

fn proof_from_source_guarded(
    guard: &VaultTransactionGuard<'_>,
    source: &[u8],
    txid: &str,
) -> Result<VaultActivationSeal, StoreError> {
    let root = guard.root();
    let generation_before = managed_generation(root).map_err(StoreError::Repository)?;
    let expected: WorkspaceSnapshot = serde_json::from_slice(source)
        .map_err(|error| StoreError::Repository(format!("无法解析源 JSON：{error}")))?;
    expected.validate().map_err(StoreError::Repository)?;
    let rebuilt = rebuild_workspace(root).map_err(StoreError::Repository)?;
    if normalized(&expected)? != normalized(&rebuilt)? {
        return Err(StoreError::Repository(
            "迁移后的 Vault 与源 JSON 不等价".into(),
        ));
    }
    let normalized_snapshot_sha256 = normalized_sha256(&rebuilt)?;
    let source_sha256 = sha256(source);
    let (document, connection_sha256) = read_vault_connection(root)?;
    let generation_after = managed_generation(root).map_err(StoreError::Repository)?;
    if generation_before != generation_after {
        return Err(StoreError::GenerationConflict {
            expected: generation_before,
            actual: generation_after,
        });
    }
    if document.contract_version != 1
        || document.source_sha256 != source_sha256
        || document.txid != txid
    {
        return Err(StoreError::RecoveryRequired(
            "Vault connection.json 与迁移源或 txid 不一致".into(),
        ));
    }
    Ok(VaultActivationSeal {
        txid: txid.into(),
        vault_path: root.path().to_string_lossy().into_owned(),
        workspace_id: rebuilt.id,
        source_sha256,
        connection_sha256,
        managed_generation_sha256: generation_after,
        normalized_snapshot_sha256,
    })
}

fn verify_seal_guarded(
    guard: &VaultTransactionGuard<'_>,
    seal: &VaultActivationSeal,
) -> Result<(), StoreError> {
    let root = guard.root();
    let generation_before = managed_generation(root).map_err(StoreError::Repository)?;
    let rebuilt = rebuild_workspace(root).map_err(StoreError::Repository)?;
    let normalized_snapshot_sha256 = normalized_sha256(&rebuilt)?;
    let (document, connection_sha256) = read_vault_connection(root)?;
    let generation_after = managed_generation(root).map_err(StoreError::Repository)?;
    if generation_before != generation_after
        || generation_after != seal.managed_generation_sha256
        || normalized_snapshot_sha256 != seal.normalized_snapshot_sha256
        || rebuilt.id != seal.workspace_id
        || root.path().to_string_lossy() != seal.vault_path
        || document.contract_version != 1
        || document.txid != seal.txid
        || document.source_sha256 != seal.source_sha256
        || connection_sha256 != seal.connection_sha256
    {
        return Err(StoreError::RecoveryRequired(
            "当前完整 Vault facts 与 activation seal 不一致".into(),
        ));
    }
    Ok(())
}

fn activation_from_seal(seal: &VaultActivationSeal) -> VerifiedVaultActivation {
    VerifiedVaultActivation {
        vault_path: seal.vault_path.clone(),
        workspace_id: seal.workspace_id.clone(),
        source_sha256: seal.source_sha256.clone(),
        connection_sha256: seal.connection_sha256.clone(),
        managed_generation_sha256: seal.managed_generation_sha256.clone(),
        normalized_snapshot_sha256: seal.normalized_snapshot_sha256.clone(),
    }
}

fn seal_from_activation(txid: &str, activation: &VerifiedVaultActivation) -> VaultActivationSeal {
    VaultActivationSeal {
        txid: txid.into(),
        vault_path: activation.vault_path.clone(),
        workspace_id: activation.workspace_id.clone(),
        source_sha256: activation.source_sha256.clone(),
        connection_sha256: activation.connection_sha256.clone(),
        managed_generation_sha256: activation.managed_generation_sha256.clone(),
        normalized_snapshot_sha256: activation.normalized_snapshot_sha256.clone(),
    }
}

fn ready_activation(
    connection: &StorageConnection,
    txid: &str,
) -> Result<VerifiedVaultActivation, StoreError> {
    match connection {
        StorageConnection::VaultReady {
            txid: current,
            vault_path,
            workspace_id,
            source_sha256,
            connection_sha256,
            managed_generation_sha256,
            normalized_snapshot_sha256,
        }
        | StorageConnection::RecoveryRequired {
            txid: current,
            context:
                RecoveryContext::VaultReady {
                    vault_path,
                    workspace_id,
                    source_sha256,
                    connection_sha256,
                    managed_generation_sha256,
                    normalized_snapshot_sha256,
                },
            ..
        } if current == txid => Ok(VerifiedVaultActivation {
            vault_path: vault_path.clone(),
            workspace_id: workspace_id.clone(),
            source_sha256: source_sha256.clone(),
            connection_sha256: connection_sha256.clone(),
            managed_generation_sha256: managed_generation_sha256.clone(),
            normalized_snapshot_sha256: normalized_snapshot_sha256.clone(),
        }),
        _ => Err(StoreError::InvalidConnectionTransition {
            from: format!("{connection:?}"),
            to: format!("activate_ready({txid})"),
        }),
    }
}

fn active_activation(
    connection: &StorageConnection,
    txid: &str,
) -> Result<VerifiedVaultActivation, StoreError> {
    let StorageConnection::VaultActive {
        migration_txid,
        vault_path,
        workspace_id,
        source_sha256,
        connection_sha256,
        managed_generation_sha256,
        normalized_snapshot_sha256,
    } = connection
    else {
        return Err(StoreError::InvalidConnectionTransition {
            from: format!("{connection:?}"),
            to: "VaultActive cleanup".into(),
        });
    };
    if migration_txid != txid {
        return Err(StoreError::InvalidConnectionTransition {
            from: format!("{connection:?}"),
            to: format!("VaultActive cleanup({txid})"),
        });
    }
    Ok(VerifiedVaultActivation {
        vault_path: vault_path.clone(),
        workspace_id: workspace_id.clone(),
        source_sha256: source_sha256.clone(),
        connection_sha256: connection_sha256.clone(),
        managed_generation_sha256: managed_generation_sha256.clone(),
        normalized_snapshot_sha256: normalized_snapshot_sha256.clone(),
    })
}

fn read_vault_connection(
    root: &VaultRoot,
) -> Result<(VaultConnectionDocument, String), StoreError> {
    let path = root
        .safe_path(Path::new(VAULT_CONNECTION))
        .map_err(StoreError::Repository)?;
    let bytes = fs::read(path).map_err(|error| StoreError::Io(error.to_string()))?;
    let document = serde_json::from_slice(&bytes)
        .map_err(|error| StoreError::Repository(format!("connection.json 损坏：{error}")))?;
    Ok((document, sha256(&bytes)))
}

fn normalized(snapshot: &WorkspaceSnapshot) -> Result<serde_json::Value, StoreError> {
    let mut snapshot = snapshot.clone();
    snapshot.projects.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.notes.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.goals.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.actions.sort_by(|a, b| a.id.cmp(&b.id));
    serde_json::to_value(snapshot).map_err(|error| StoreError::Repository(error.to_string()))
}

fn normalized_sha256(snapshot: &WorkspaceSnapshot) -> Result<String, StoreError> {
    let bytes = serde_json::to_vec(&normalized(snapshot)?)
        .map_err(|error| StoreError::Repository(error.to_string()))?;
    Ok(sha256(&bytes))
}

fn sha256(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn route_blocked(connection: StorageConnection) -> StoreError {
    match connection {
        state @ (StorageConnection::MigrationLocked { .. }
        | StorageConnection::ContinueInProgress { .. }
        | StorageConnection::RollbackInProgress { .. }
        | StorageConnection::VaultReady { .. }) => StoreError::WriteLocked(Box::new(state)),
        StorageConnection::RecoveryRequired { reason, .. } => StoreError::RecoveryRequired(reason),
        StorageConnection::VaultActive { vault_path, .. } => {
            StoreError::VaultUnavailable(vault_path)
        }
        StorageConnection::JsonActive => unreachable!("JsonActive was handled by the caller"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::transaction::apply_file_transaction;
    use crate::storage::{
        json_store::JsonWorkspaceStore, router::RepositoryRouter, DomainMutation, WorkspaceStore,
    };
    use std::{
        collections::BTreeSet,
        path::PathBuf,
        sync::{Arc, Barrier},
        thread,
    };

    struct Fixture {
        _directory: tempfile::TempDir,
        app_data: PathBuf,
        vault_path: PathBuf,
    }

    fn fixture() -> Fixture {
        let directory = tempfile::tempdir().unwrap();
        let app_data = directory.path().join("AppData");
        let vault_path = directory.path().join("Vault");
        fs::create_dir_all(&app_data).unwrap();
        fs::create_dir(&vault_path).unwrap();
        let store = JsonWorkspaceStore::new(&app_data);
        let initial = store.load().unwrap();
        store
            .mutate(
                initial.token,
                DomainMutation::CreateProject {
                    name: "迁移项目".into(),
                    description: "源 JSON 保留".into(),
                },
            )
            .unwrap();
        Fixture {
            _directory: directory,
            app_data,
            vault_path,
        }
    }

    fn directory_entries(path: &Path) -> BTreeSet<String> {
        fs::read_dir(path)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect()
    }

    fn lock_migration(fixture: &Fixture, txid: &str) -> ConnectionSnapshot {
        let canonical = fixture.vault_path.canonicalize().unwrap();
        ConnectionStore::new(&fixture.app_data)
            .compare_and_swap(
                0,
                StorageConnection::MigrationLocked {
                    txid: txid.into(),
                    vault_path: canonical.to_string_lossy().into_owned(),
                },
            )
            .unwrap()
    }

    fn prepare_ready(fixture: &Fixture, txid: &str) -> ConnectionSnapshot {
        let locked = lock_migration(fixture, txid);
        let claimed = ConnectionStore::new(&fixture.app_data)
            .claim_migration_continue(locked.generation, txid)
            .unwrap();
        let root = VaultRoot::open(&fixture.vault_path).unwrap();
        let repository = WorkspaceRepository::new(&fixture.app_data);
        let source = fs::read(repository.source_path()).unwrap();
        let verified = with_guard(&root, |guard| {
            apply_json_bytes_to_vault_guarded(guard, &source, txid).unwrap();
            let seal = proof_from_source_guarded(guard, &source, txid).unwrap();
            write_activation_seal_guarded(guard, &seal).unwrap();
            activation_from_seal(&seal)
        })
        .unwrap();
        ConnectionStore::new(&fixture.app_data)
            .compare_and_swap(
                claimed.generation,
                StorageConnection::VaultReady {
                    txid: txid.into(),
                    vault_path: verified.vault_path,
                    workspace_id: verified.workspace_id,
                    source_sha256: verified.source_sha256,
                    connection_sha256: verified.connection_sha256,
                    managed_generation_sha256: verified.managed_generation_sha256,
                    normalized_snapshot_sha256: verified.normalized_snapshot_sha256,
                },
            )
            .unwrap()
    }

    #[test]
    fn dry_run_is_zero_write_and_only_allowed_while_json_is_active() {
        let fixture = fixture();
        let coordinator = MigrationCoordinator::new(&fixture.app_data);
        let app_before = directory_entries(&fixture.app_data);
        let vault_before = directory_entries(&fixture.vault_path);

        let report = coordinator.dry_run(&fixture.vault_path).unwrap();
        assert!(!report.applied);
        assert!(report.conflicts.is_empty());
        assert_eq!(directory_entries(&fixture.app_data), app_before);
        assert_eq!(directory_entries(&fixture.vault_path), vault_before);

        lock_migration(&fixture, "tx_dry_run_locked");
        assert!(matches!(
            coordinator.dry_run(&fixture.vault_path),
            Err(StoreError::WriteLocked(_))
        ));
    }

    #[test]
    fn successful_cutover_keeps_json_read_only_and_router_uses_only_vault() {
        let fixture = fixture();
        let repository = WorkspaceRepository::new(&fixture.app_data);
        let source_before = fs::read(repository.source_path()).unwrap();
        let coordinator = MigrationCoordinator::new(&fixture.app_data);
        let outcome = coordinator.start(0, &fixture.vault_path).unwrap();
        assert!(matches!(
            outcome.connection.connection,
            StorageConnection::VaultActive { .. }
        ));
        assert!(outcome.report.as_ref().is_some_and(|report| report.applied));
        let report_txid = outcome.report.as_ref().unwrap().txid.clone();
        let StorageConnection::VaultActive { migration_txid, .. } = &outcome.connection.connection
        else {
            unreachable!()
        };
        let root = VaultRoot::open(&fixture.vault_path).unwrap();
        let connection: serde_json::Value = serde_json::from_slice(
            &fs::read(root.safe_path(Path::new(VAULT_CONNECTION)).unwrap()).unwrap(),
        )
        .unwrap();
        assert_eq!(migration_txid, &report_txid);
        assert_eq!(connection["txid"].as_str(), Some(report_txid.as_str()));
        assert_eq!(fs::read(repository.source_path()).unwrap(), source_before);

        let router = RepositoryRouter::new(&fixture.app_data);
        let vault_loaded = router.load().unwrap();
        assert_eq!(vault_loaded.snapshot.projects.len(), 1);

        let revision = repository.load().unwrap().revision;
        repository
            .mutate(revision, |workspace| {
                workspace.create_project("只改 JSON".into(), String::new())?;
                Ok(())
            })
            .unwrap();
        assert_eq!(router.load().unwrap().snapshot.projects.len(), 1);

        let saved = router
            .mutate(
                vault_loaded.token,
                DomainMutation::CreateProject {
                    name: "只写 Vault".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        assert_eq!(saved.snapshot.projects.len(), 2);
        assert!(saved
            .snapshot
            .projects
            .iter()
            .any(|project| project.name == "只写 Vault"));
    }

    #[test]
    fn migration_lock_immediately_rejects_json_business_writes() {
        let fixture = fixture();
        let token = JsonWorkspaceStore::new(&fixture.app_data)
            .load()
            .unwrap()
            .token;
        lock_migration(&fixture, "tx_locked");
        assert!(matches!(
            JsonWorkspaceStore::new(&fixture.app_data).mutate(
                token,
                DomainMutation::CreateProject {
                    name: "不得写入".into(),
                    description: String::new(),
                }
            ),
            Err(StoreError::WriteLocked(_))
        ));
    }

    #[test]
    fn locked_and_recovery_locked_crashes_resume_to_active() {
        for recover_first in [false, true] {
            let fixture = fixture();
            let txid = if recover_first {
                "tx_recovery_locked"
            } else {
                "tx_locked"
            };
            let locked = lock_migration(&fixture, txid);
            if recover_first {
                ConnectionStore::new(&fixture.app_data)
                    .mark_recovery_required(locked.generation, "simulated crash".into())
                    .unwrap();
            }
            let resumed = MigrationCoordinator::new(&fixture.app_data)
                .resume(txid)
                .unwrap();
            assert!(matches!(
                resumed.connection.connection,
                StorageConnection::VaultActive { .. }
            ));
        }
    }

    #[test]
    fn ready_and_recovery_ready_crashes_resume_when_source_is_unchanged() {
        for recover_first in [false, true] {
            let fixture = fixture();
            let txid = if recover_first {
                "tx_recovery_ready"
            } else {
                "tx_ready"
            };
            let ready = prepare_ready(&fixture, txid);
            if recover_first {
                ConnectionStore::new(&fixture.app_data)
                    .mark_recovery_required(ready.generation, "activation crash".into())
                    .unwrap();
            }
            let resumed = MigrationCoordinator::new(&fixture.app_data)
                .resume(txid)
                .unwrap();
            assert!(matches!(
                resumed.connection.connection,
                StorageConnection::VaultActive { .. }
            ));
        }
    }

    #[test]
    fn ready_resume_rejects_changed_source_or_managed_snapshot() {
        let changed_source = fixture();
        prepare_ready(&changed_source, "tx_source_changed");
        let repository = WorkspaceRepository::new(&changed_source.app_data);
        fs::write(repository.source_path(), b"changed after ready").unwrap();
        assert!(matches!(
            MigrationCoordinator::new(&changed_source.app_data).resume("tx_source_changed"),
            Err(StoreError::RecoveryRequired(_))
        ));

        let changed_vault = fixture();
        prepare_ready(&changed_vault, "tx_vault_changed");
        let root = VaultRoot::open(&changed_vault.vault_path).unwrap();
        let workspace = root.safe_path(Path::new(VAULT_WORKSPACE)).unwrap();
        let mut bytes = fs::read(&workspace).unwrap();
        bytes.extend_from_slice(b"\nexternal change\n");
        fs::write(&workspace, bytes).unwrap();
        assert!(matches!(
            MigrationCoordinator::new(&changed_vault.app_data).resume("tx_vault_changed"),
            Err(StoreError::RecoveryRequired(_))
        ));
    }

    #[test]
    fn foreign_migration_journal_is_fail_closed_and_preserved() {
        let fixture = fixture();
        lock_migration(&fixture, "tx_owned");
        let root = VaultRoot::open(&fixture.vault_path).unwrap();
        let journal = root
            .safe_path(Path::new(".lifeos/journal/foreign.json"))
            .unwrap();
        fs::create_dir_all(journal.parent().unwrap()).unwrap();
        fs::write(&journal, br#"{"txid":"foreign"}"#).unwrap();

        assert!(matches!(
            MigrationCoordinator::new(&fixture.app_data).resume("tx_owned"),
            Err(StoreError::RecoveryRequired(_))
        ));
        assert!(journal.exists());
    }

    #[test]
    fn durable_intent_claim_prevents_continue_rollback_split_brain() {
        let rollback_wins = fixture();
        let locked = lock_migration(&rollback_wins, "tx_rollback_wins");
        let connection = ConnectionStore::new(&rollback_wins.app_data);
        let claimed = connection
            .claim_migration_rollback(locked.generation, "tx_rollback_wins")
            .unwrap();
        assert!(matches!(
            connection.claim_migration_continue(locked.generation, "tx_rollback_wins"),
            Err(StoreError::ConnectionGenerationConflict { .. })
        ));
        assert!(matches!(
            MigrationCoordinator::new(&rollback_wins.app_data).resume("tx_rollback_wins"),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
        assert!(matches!(
            claimed.connection,
            StorageConnection::RollbackInProgress { .. }
        ));
        assert_eq!(
            MigrationCoordinator::new(&rollback_wins.app_data)
                .rollback("tx_rollback_wins")
                .unwrap()
                .connection,
            StorageConnection::JsonActive
        );

        let continue_wins = fixture();
        let locked = lock_migration(&continue_wins, "tx_continue_wins");
        ConnectionStore::new(&continue_wins.app_data)
            .claim_migration_continue(locked.generation, "tx_continue_wins")
            .unwrap();
        assert!(matches!(
            MigrationCoordinator::new(&continue_wins.app_data).rollback("tx_continue_wins"),
            Err(StoreError::RecoveryRequired(_))
        ));
        assert!(matches!(
            ConnectionStore::new(&continue_wins.app_data)
                .load()
                .unwrap()
                .connection,
            StorageConnection::ContinueInProgress { .. }
        ));
    }

    #[test]
    fn real_phase_interleaving_keeps_winning_intent_authoritative() {
        let rollback_wins = fixture();
        let locked = lock_migration(&rollback_wins, "tx_barrier_rollback");
        let claimed = ConnectionStore::new(&rollback_wins.app_data)
            .claim_migration_rollback(locked.generation, "tx_barrier_rollback")
            .unwrap();
        let phase_done = Arc::new(Barrier::new(2));
        let release = Arc::new(Barrier::new(2));
        let app_data = rollback_wins.app_data.clone();
        let vault_path = rollback_wins.vault_path.clone();
        let thread_phase = phase_done.clone();
        let thread_release = release.clone();
        let rollback_thread = thread::spawn(move || {
            let coordinator = MigrationCoordinator::new(&app_data);
            let verified = coordinator
                .prepare_rollback_vault_phase(
                    "tx_barrier_rollback",
                    &claimed,
                    vault_path.to_str().unwrap(),
                )
                .unwrap();
            thread_phase.wait();
            thread_release.wait();
            ConnectionStore::new(&app_data)
                .complete_migration_rollback(claimed.generation, verified)
                .unwrap()
        });
        phase_done.wait();
        assert!(matches!(
            MigrationCoordinator::new(&rollback_wins.app_data).resume("tx_barrier_rollback"),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
        release.wait();
        assert_eq!(
            rollback_thread.join().unwrap().connection,
            StorageConnection::JsonActive
        );
        let root = VaultRoot::open(&rollback_wins.vault_path).unwrap();
        assert!(!root.safe_path(Path::new(VAULT_WORKSPACE)).unwrap().exists());
        assert!(!root
            .safe_path(Path::new(VAULT_CONNECTION))
            .unwrap()
            .exists());

        let continue_wins = fixture();
        let locked = lock_migration(&continue_wins, "tx_barrier_continue");
        let claimed = ConnectionStore::new(&continue_wins.app_data)
            .claim_migration_continue(locked.generation, "tx_barrier_continue")
            .unwrap();
        let phase_done = Arc::new(Barrier::new(2));
        let release = Arc::new(Barrier::new(2));
        let app_data = continue_wins.app_data.clone();
        let vault_path = continue_wins.vault_path.clone();
        let thread_phase = phase_done.clone();
        let thread_release = release.clone();
        let continue_thread = thread::spawn(move || {
            let coordinator = MigrationCoordinator::new(&app_data);
            let prepared = coordinator
                .prepare_continue_vault_phase("tx_barrier_continue", &claimed)
                .unwrap();
            thread_phase.wait();
            thread_release.wait();
            coordinator
                .complete_continue_phase("tx_barrier_continue", claimed, prepared)
                .unwrap()
        });
        phase_done.wait();
        let root = VaultRoot::open(&vault_path).unwrap();
        assert!(root.safe_path(Path::new(VAULT_WORKSPACE)).unwrap().exists());
        assert!(root
            .safe_path(Path::new(".lifeos/activation-seal.json"))
            .unwrap()
            .exists());
        assert!(matches!(
            MigrationCoordinator::new(&continue_wins.app_data).rollback("tx_barrier_continue"),
            Err(StoreError::RecoveryRequired(_))
        ));
        release.wait();
        let completed = continue_thread.join().unwrap();
        assert!(matches!(
            completed.connection.connection,
            StorageConnection::VaultActive { .. }
        ));
        assert!(root.safe_path(Path::new(VAULT_WORKSPACE)).unwrap().exists());
        assert!(!root
            .safe_path(Path::new(".lifeos/activation-seal.json"))
            .unwrap()
            .exists());
    }

    #[test]
    fn active_with_matching_proof_and_missing_seal_is_idempotently_complete() {
        let fixture = fixture();
        let coordinator = MigrationCoordinator::new(&fixture.app_data);
        let completed = coordinator.start(0, &fixture.vault_path).unwrap();
        let txid = completed.report.as_ref().unwrap().txid.clone();
        let root = VaultRoot::open(&fixture.vault_path).unwrap();
        assert!(!root
            .safe_path(Path::new(".lifeos/activation-seal.json"))
            .unwrap()
            .exists());

        let resumed = coordinator.resume(&txid).unwrap();
        assert_eq!(resumed.connection, completed.connection);
    }

    #[test]
    fn activation_seal_blocks_business_transaction_until_active_cleanup() {
        let fixture = fixture();
        prepare_ready(&fixture, "tx_sealed");
        let root = VaultRoot::open(&fixture.vault_path).unwrap();
        let error = apply_file_transaction(&root, "irrelevant", Vec::new()).unwrap_err();
        assert!(error.contains("activation seal"));
        assert!(matches!(
            MigrationCoordinator::new(&fixture.app_data)
                .resume("tx_sealed")
                .unwrap()
                .connection
                .connection,
            StorageConnection::VaultActive { .. }
        ));
    }

    #[test]
    fn conflict_enters_recovery_and_preserves_source_and_vault_evidence() {
        let fixture = fixture();
        let conflicting = fixture.vault_path.join("00-系统/LifeOS/workspace.md");
        fs::create_dir_all(conflicting.parent().unwrap()).unwrap();
        fs::write(&conflicting, "unrelated bytes").unwrap();
        let repository = WorkspaceRepository::new(&fixture.app_data);
        let source_before = fs::read(repository.source_path()).unwrap();

        let error = MigrationCoordinator::new(&fixture.app_data)
            .start(0, &fixture.vault_path)
            .unwrap_err();
        assert!(matches!(error, StoreError::RecoveryRequired(_)));
        assert!(matches!(
            ConnectionStore::new(&fixture.app_data)
                .load()
                .unwrap()
                .connection,
            StorageConnection::RecoveryRequired {
                context: RecoveryContext::ContinueInProgress { .. },
                ..
            }
        ));
        assert_eq!(fs::read(repository.source_path()).unwrap(), source_before);
        assert_eq!(fs::read(conflicting).unwrap(), b"unrelated bytes");
    }

    #[test]
    fn rollback_requires_matching_txid_and_verified_reversibility() {
        let empty = fixture();
        lock_migration(&empty, "tx_empty");
        let coordinator = MigrationCoordinator::new(&empty.app_data);
        assert!(matches!(
            coordinator.rollback("wrong"),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
        let rolled_back = coordinator.rollback("tx_empty").unwrap();
        assert_eq!(rolled_back.connection, StorageConnection::JsonActive);

        let committed = fixture();
        lock_migration(&committed, "tx_committed");
        let root = VaultRoot::open(&committed.vault_path).unwrap();
        let repository = WorkspaceRepository::new(&committed.app_data);
        let source = fs::read(repository.source_path()).unwrap();
        with_guard(&root, |guard| {
            apply_json_bytes_to_vault_guarded(guard, &source, "tx_committed")
        })
        .unwrap()
        .unwrap();
        let coordinator = MigrationCoordinator::new(&committed.app_data);
        assert!(matches!(
            coordinator.rollback("tx_committed"),
            Err(StoreError::RecoveryRequired(_))
        ));
        assert!(matches!(
            ConnectionStore::new(&committed.app_data)
                .load()
                .unwrap()
                .connection,
            StorageConnection::RecoveryRequired { .. }
        ));
        assert!(matches!(
            coordinator.resume("tx_committed"),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
        assert!(!matches!(
            ConnectionStore::new(&committed.app_data)
                .load()
                .unwrap()
                .connection,
            StorageConnection::JsonActive
        ));

        let journaled = fixture();
        lock_migration(&journaled, "tx_journaled_committed");
        let root = VaultRoot::open(&journaled.vault_path).unwrap();
        let repository = WorkspaceRepository::new(&journaled.app_data);
        let source = fs::read(repository.source_path()).unwrap();
        with_guard(&root, |guard| {
            apply_json_bytes_to_vault_guarded(guard, &source, "tx_journaled_committed")
        })
        .unwrap()
        .unwrap();
        let journal_directory = root.safe_path(Path::new(".lifeos/journal")).unwrap();
        fs::create_dir_all(&journal_directory).unwrap();
        let committed_journal = journal_directory.join("adversarial.json");
        fs::write(&committed_journal, br#"{"state":"committed"}"#).unwrap();

        let coordinator = MigrationCoordinator::new(&journaled.app_data);
        assert!(matches!(
            coordinator.rollback("tx_journaled_committed"),
            Err(StoreError::RecoveryRequired(_))
        ));
        assert!(root.safe_path(Path::new(VAULT_WORKSPACE)).unwrap().exists());
        assert!(committed_journal.exists());
        assert!(matches!(
            ConnectionStore::new(&journaled.app_data)
                .load()
                .unwrap()
                .connection,
            StorageConnection::RecoveryRequired { .. }
        ));
    }
}
