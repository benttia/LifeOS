use super::{
    attachment::{hash_file, json_attachment_root},
    connection::{
        ConnectionSnapshot, ConnectionStore, RecoveryContext, StorageConnection,
        VerifiedVaultActivation,
    },
    transaction::{managed_generation, with_guard, VaultTransactionGuard},
    StoreError,
};
use crate::{
    domain::WorkspaceSnapshot,
    repository::{VersionedRepositoryError, WorkspaceRepository},
    vault::{
        apply_json_bytes_to_vault_guarded, clear_activation_seal_guarded,
        dry_run_json_bytes_to_vault, read_activation_seal_guarded, rebuild_workspace,
        recover_vault_transaction_guarded, rollback_migration_guarded,
        verify_no_migration_facts_guarded, write_activation_seal_guarded, MigrationMapping,
        MigrationReport, RecoveryAction, VaultActivationSeal, VaultConflict, VaultRoot,
        VerifiedRollback,
    },
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
#[cfg(test)]
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Barrier,
};
use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
};
use ulid::Ulid;

const VAULT_CONNECTION: &str = ".lifeos/connection.json";
const VAULT_WORKSPACE: &str = "00-系统/LifeOS/workspace.md";
const VAULT_ACTIVATION_SEAL: &str = ".lifeos/activation-seal.json";

#[derive(Debug, Clone)]
pub struct MigrationOutcome {
    pub connection: ConnectionSnapshot,
    pub report: Option<MigrationReport>,
    pub cleanup_pending: bool,
    pub warning: Option<String>,
    pub txid: String,
}

pub struct MigrationConnectionStatus {
    pub connection: ConnectionSnapshot,
    pub cleanup_pending: bool,
}

pub struct MigrationCoordinator {
    app_data_dir: PathBuf,
    connection: ConnectionStore,
    repository: WorkspaceRepository,
    #[cfg(test)]
    fail_next_active_seal_cleanup: AtomicBool,
    #[cfg(test)]
    before_authoritative_check: Option<(Arc<Barrier>, Arc<Barrier>)>,
    #[cfg(test)]
    before_ready_commit: Option<(Arc<Barrier>, Arc<Barrier>)>,
}

struct PreparedContinue {
    verified: VerifiedVaultActivation,
    report: Option<MigrationReport>,
}

impl MigrationCoordinator {
    pub fn new(app_data_dir: &Path) -> Self {
        Self {
            app_data_dir: app_data_dir.to_path_buf(),
            connection: ConnectionStore::new(app_data_dir),
            repository: WorkspaceRepository::new(app_data_dir),
            #[cfg(test)]
            fail_next_active_seal_cleanup: AtomicBool::new(false),
            #[cfg(test)]
            before_authoritative_check: None,
            #[cfg(test)]
            before_ready_commit: None,
        }
    }

    #[cfg(test)]
    fn inject_next_active_seal_cleanup_failure(&self) {
        self.fail_next_active_seal_cleanup
            .store(true, Ordering::SeqCst);
    }

    #[cfg(test)]
    fn with_before_authoritative_check(
        mut self,
        arrived: Arc<Barrier>,
        release: Arc<Barrier>,
    ) -> Self {
        self.before_authoritative_check = Some((arrived, release));
        self
    }

    #[cfg(test)]
    fn with_before_ready_commit(mut self, arrived: Arc<Barrier>, release: Arc<Barrier>) -> Self {
        self.before_ready_commit = Some((arrived, release));
        self
    }

    pub fn connection_status(&self) -> Result<MigrationConnectionStatus, StoreError> {
        let connection = self.connection.load()?;
        let cleanup_pending = match &connection.connection {
            StorageConnection::VaultActive {
                migration_txid,
                vault_path,
                ..
            } => {
                let expected = active_activation(&connection.connection, migration_txid)?;
                let root =
                    VaultRoot::open(Path::new(vault_path)).map_err(StoreError::VaultUnavailable)?;
                with_guard(&root, |guard| {
                    let Some(seal) =
                        read_activation_seal_guarded(guard).map_err(StoreError::Repository)?
                    else {
                        return Ok(false);
                    };
                    if seal.txid != *migration_txid || activation_from_seal(&seal) != expected {
                        return Err(StoreError::RecoveryRequired(
                            "VaultActive cleanup seal 身份不一致".into(),
                        ));
                    }
                    verify_seal_guarded(guard, &seal)?;
                    Ok(true)
                })
                .map_err(StoreError::StorageLocked)??
            }
            _ => false,
        };
        Ok(MigrationConnectionStatus {
            connection,
            cleanup_pending,
        })
    }

    /// Planning is deliberately read-only: it neither initializes connection
    /// state nor creates any file in the target Vault.
    pub fn dry_run(&self, vault_path: &Path) -> Result<MigrationReport, StoreError> {
        self.connection.with_exclusive(|connection_store| {
            let state = connection_store.load_unlocked()?;
            if state.connection != StorageConnection::JsonActive {
                return Err(route_blocked(state.connection));
            }
            let root = VaultRoot::open(vault_path).map_err(StoreError::VaultUnavailable)?;
            let source = self
                .repository
                .migration_source_bytes(false)
                .map_err(map_source_error)?;
            let mut report =
                dry_run_json_bytes_to_vault(&root, &source).map_err(StoreError::Repository)?;
            preview_migration_attachments(&self.app_data_dir, &root, &source, &mut report)?;
            Ok(report)
        })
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
            let verified =
                rollback_migration_guarded(guard, txid).map_err(StoreError::Repository)?;
            rollback_migration_attachments(guard, txid)?;
            Ok(verified)
        })
        .map_err(StoreError::StorageLocked)?
    }

    fn advance_locked(
        &self,
        txid: &str,
        locked: ConnectionSnapshot,
    ) -> Result<MigrationOutcome, StoreError> {
        let expected_generation = locked.generation;
        let vault_path = match &locked.connection {
            StorageConnection::ContinueInProgress { vault_path, .. } => vault_path.clone(),
            _ => String::new(),
        };
        let operation = (|| {
            let (ready, report) = self.prepare_and_commit_ready(txid, &locked)?;
            let mut outcome = self.activate_ready(txid, ready)?;
            outcome.report = report;
            Ok(outcome)
        })();
        operation.map_err(|error| {
            if self
                .try_abort_empty_continue(txid, expected_generation, &vault_path)
                .is_ok()
            {
                error
            } else {
                self.record_failure(txid, error)
            }
        })
    }

    fn try_abort_empty_continue(
        &self,
        txid: &str,
        expected_generation: u64,
        vault_path: &str,
    ) -> Result<ConnectionSnapshot, StoreError> {
        self.connection.with_exclusive(|connection_store| {
            let current = connection_store.load_unlocked()?;
            if current.generation != expected_generation {
                return Err(StoreError::ConnectionGenerationConflict {
                    expected: expected_generation,
                    actual: current.generation,
                });
            }
            if !matches!(
                &current.connection,
                StorageConnection::ContinueInProgress {
                    txid: current_txid,
                    vault_path: current_vault,
                } if current_txid == txid && current_vault == vault_path
            ) {
                return Err(StoreError::InvalidConnectionTransition {
                    from: format!("{:?}", current.connection),
                    to: "JsonActive auto-abort".into(),
                });
            }
            let root =
                VaultRoot::open(Path::new(vault_path)).map_err(StoreError::VaultUnavailable)?;
            let verified = with_guard(&root, |guard| {
                verify_no_migration_facts_guarded(guard, txid).map_err(StoreError::Repository)
            })
            .map_err(StoreError::StorageLocked)??;
            connection_store.abort_empty_continue_unlocked(expected_generation, verified)
        })
    }

    fn prepare_and_commit_ready(
        &self,
        txid: &str,
        claimed: &ConnectionSnapshot,
    ) -> Result<(ConnectionSnapshot, Option<MigrationReport>), StoreError> {
        #[cfg(test)]
        if let Some((arrived, release)) = &self.before_authoritative_check {
            arrived.wait();
            release.wait();
        }
        self.connection.with_exclusive(|connection_store| {
            let authoritative = connection_store.load_unlocked()?;
            if authoritative.generation != claimed.generation {
                return Err(StoreError::ConnectionGenerationConflict {
                    expected: claimed.generation,
                    actual: authoritative.generation,
                });
            }
            let vault_path = match (&authoritative.connection, &claimed.connection) {
                (
                    StorageConnection::ContinueInProgress {
                        txid: authoritative_txid,
                        vault_path: authoritative_vault,
                    },
                    StorageConnection::ContinueInProgress {
                        txid: claimed_txid,
                        vault_path: claimed_vault,
                    },
                ) if authoritative_txid == txid
                    && claimed_txid == txid
                    && authoritative_vault == claimed_vault =>
                {
                    authoritative_vault.clone()
                }
                _ => {
                    return Err(StoreError::InvalidConnectionTransition {
                        from: format!("{:?}", authoritative.connection),
                        to: format!("authoritative Continue({txid})"),
                    });
                }
            };
            let root =
                VaultRoot::open(Path::new(&vault_path)).map_err(StoreError::VaultUnavailable)?;
            if root.path().to_string_lossy() != vault_path {
                return Err(StoreError::RecoveryRequired(
                    "Continue Vault canonical path 与持久化路径不一致".into(),
                ));
            }
            let source = self
                .repository
                .migration_source_bytes(true)
                .map_err(map_source_error)?;
            with_guard(&root, |guard| {
                let prepared = self.prepare_continue_guarded(txid, &source, guard)?;
                #[cfg(test)]
                if let Some((arrived, release)) = &self.before_ready_commit {
                    arrived.wait();
                    release.wait();
                }
                let ready = connection_store.compare_and_swap_unlocked(
                    authoritative.generation,
                    StorageConnection::VaultReady {
                        txid: txid.to_owned(),
                        vault_path,
                        workspace_id: prepared.verified.workspace_id.clone(),
                        source_sha256: prepared.verified.source_sha256.clone(),
                        connection_sha256: prepared.verified.connection_sha256.clone(),
                        managed_generation_sha256: prepared
                            .verified
                            .managed_generation_sha256
                            .clone(),
                        normalized_snapshot_sha256: prepared
                            .verified
                            .normalized_snapshot_sha256
                            .clone(),
                    },
                )?;
                Ok((ready, prepared.report))
            })
            .map_err(StoreError::StorageLocked)?
        })
    }

    fn prepare_continue_guarded(
        &self,
        txid: &str,
        source: &[u8],
        guard: &VaultTransactionGuard<'_>,
    ) -> Result<PreparedContinue, StoreError> {
        let attachment_mappings =
            ensure_migration_attachments(&self.app_data_dir, guard, source, txid)?;
        if let Some(seal) = read_activation_seal_guarded(guard).map_err(StoreError::Repository)? {
            if seal.txid != txid || seal.source_sha256 != sha256(source) {
                return Err(StoreError::RecoveryRequired(
                    "activation seal 与当前迁移或源 JSON 不一致".into(),
                ));
            }
            verify_seal_guarded(guard, &seal)?;
            return Ok(PreparedContinue {
                verified: activation_from_seal(&seal),
                report: None,
            });
        }
        let recovered = recover_vault_transaction_guarded(guard, txid, RecoveryAction::Continue)
            .map_err(StoreError::Repository)?;
        let mut report = None;
        let seal = match proof_from_source_guarded(guard, source, txid) {
            Ok(seal) => seal,
            Err(_) if !recovered => {
                let mut applied = apply_json_bytes_to_vault_guarded(guard, source, txid)
                    .map_err(StoreError::Repository)?;
                applied.expected_files += attachment_mappings.len();
                applied.mappings.extend(attachment_mappings.clone());
                report = Some(applied);
                proof_from_source_guarded(guard, source, txid)?
            }
            Err(error) => return Err(error),
        };
        write_activation_seal_guarded(guard, &seal).map_err(StoreError::Repository)?;
        Ok(PreparedContinue {
            verified: activation_from_seal(&seal),
            report,
        })
    }

    fn activate_ready(
        &self,
        txid: &str,
        ready: ConnectionSnapshot,
    ) -> Result<MigrationOutcome, StoreError> {
        let expected = ready_activation(&ready.connection, txid)?;
        let operation = (|| {
            let current_source = self
                .repository
                .migration_source_bytes(true)
                .map_err(map_source_error)?;
            verify_json_source_attachments(&self.app_data_dir, &current_source)?;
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
            let cleanup_error = self.clear_active_seal(txid, &active, &expected).err();
            Ok(MigrationOutcome {
                connection: active,
                report: None,
                cleanup_pending: cleanup_error.is_some(),
                warning: cleanup_error
                    .map(|_| "Vault 已激活，但迁移清理尚未完成，请稍后继续清理".into()),
                txid: txid.into(),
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
            cleanup_pending: false,
            warning: None,
            txid: txid.into(),
        })
    }

    fn clear_active_seal(
        &self,
        txid: &str,
        active: &ConnectionSnapshot,
        expected: &VerifiedVaultActivation,
    ) -> Result<(), StoreError> {
        #[cfg(test)]
        if self
            .fail_next_active_seal_cleanup
            .swap(false, Ordering::SeqCst)
        {
            return Err(StoreError::Io(
                "injected activation seal cleanup failure".into(),
            ));
        }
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
            clear_attachment_migration_manifest(guard, txid)?;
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
    verify_vault_attachments(root, &expected)?;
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
    verify_vault_attachments(root, &rebuilt)?;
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

fn verify_vault_attachments(
    root: &VaultRoot,
    snapshot: &WorkspaceSnapshot,
) -> Result<(), StoreError> {
    for attachment in &snapshot.attachments {
        let path = root
            .safe_path(Path::new(&attachment.relative_path))
            .map_err(StoreError::Repository)?;
        let metadata = fs::symlink_metadata(&path)
            .map_err(|_| StoreError::Repository(format!("附件 {} 缺失", attachment.id)))?;
        if metadata.file_type().is_symlink()
            || !metadata.is_file()
            || metadata.len() != attachment.byte_size
        {
            return Err(StoreError::Repository(format!(
                "附件 {} 的文件类型或大小不一致",
                attachment.id
            )));
        }
        if hash_file(&path)? != attachment.sha256 {
            return Err(StoreError::Repository(format!(
                "附件 {} 的 SHA-256 不一致",
                attachment.id
            )));
        }
    }
    Ok(())
}

const ATTACHMENT_MIGRATION_MANIFESTS: &str = ".lifeos/attachment-migrations";
const ATTACHMENT_MIGRATION_STAGING: &str = ".lifeos/attachment-staging";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct AttachmentMigrationManifest {
    contract_version: u32,
    txid: String,
    entries: Vec<AttachmentMigrationEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct AttachmentMigrationEntry {
    attachment_id: String,
    relative_path: String,
    sha256: String,
    byte_size: u64,
    created_by_migration: bool,
}

fn preview_migration_attachments(
    app_data_dir: &Path,
    root: &VaultRoot,
    source: &[u8],
    report: &mut MigrationReport,
) -> Result<(), StoreError> {
    let snapshot: WorkspaceSnapshot = serde_json::from_slice(source)
        .map_err(|error| StoreError::Repository(format!("无法解析源 JSON：{error}")))?;
    let source_root = json_attachment_root(app_data_dir);
    for attachment in &snapshot.attachments {
        report.expected_files += 1;
        report.mappings.push(MigrationMapping {
            object_type: "attachment".into(),
            lifeos_id: attachment.id.clone(),
            relative_path: attachment.relative_path.clone(),
        });
        let source_path = source_root.join(&attachment.relative_path);
        let target = root
            .safe_path(Path::new(&attachment.relative_path))
            .map_err(StoreError::Repository)?;
        let source_valid =
            attachment_file_matches(&source_path, attachment.byte_size, &attachment.sha256)
                .unwrap_or(false);
        if !source_valid {
            report.conflicts.push(attachment_conflict(
                attachment,
                "本地附件源缺失、类型不安全或哈希不一致",
            ));
            continue;
        }
        if target.exists()
            && !attachment_file_matches(&target, attachment.byte_size, &attachment.sha256)
                .unwrap_or(false)
        {
            report.conflicts.push(attachment_conflict(
                attachment,
                "Vault 目标路径已存在不同内容",
            ));
        }
    }
    Ok(())
}

fn verify_json_source_attachments(app_data_dir: &Path, source: &[u8]) -> Result<(), StoreError> {
    let snapshot: WorkspaceSnapshot = serde_json::from_slice(source)
        .map_err(|error| StoreError::Repository(format!("无法解析源 JSON：{error}")))?;
    let source_root = json_attachment_root(app_data_dir);
    for attachment in &snapshot.attachments {
        if !attachment_file_matches(
            &source_root.join(&attachment.relative_path),
            attachment.byte_size,
            &attachment.sha256,
        )? {
            return Err(StoreError::RecoveryRequired(format!(
                "本地附件 {} 在迁移期间缺失或发生变化",
                attachment.id
            )));
        }
    }
    Ok(())
}

fn ensure_migration_attachments(
    app_data_dir: &Path,
    guard: &VaultTransactionGuard<'_>,
    source: &[u8],
    txid: &str,
) -> Result<Vec<MigrationMapping>, StoreError> {
    let snapshot: WorkspaceSnapshot = serde_json::from_slice(source)
        .map_err(|error| StoreError::Repository(format!("无法解析源 JSON：{error}")))?;
    if snapshot.attachments.is_empty() {
        return Ok(Vec::new());
    }
    let root = guard.root();
    let source_root = json_attachment_root(app_data_dir);
    let manifest_path = attachment_manifest_path(root, txid)?;
    let expected = snapshot
        .attachments
        .iter()
        .map(|attachment| {
            let source_path = source_root.join(&attachment.relative_path);
            if !attachment_file_matches(&source_path, attachment.byte_size, &attachment.sha256)? {
                return Err(StoreError::Repository(format!(
                    "本地附件 {} 缺失或哈希不一致",
                    attachment.id
                )));
            }
            let target = root
                .safe_path(Path::new(&attachment.relative_path))
                .map_err(StoreError::Repository)?;
            if target.exists()
                && !attachment_file_matches(&target, attachment.byte_size, &attachment.sha256)?
            {
                return Err(StoreError::Repository(format!(
                    "Vault 附件 {} 目标冲突",
                    attachment.id
                )));
            }
            Ok(AttachmentMigrationEntry {
                attachment_id: attachment.id.clone(),
                relative_path: attachment.relative_path.clone(),
                sha256: attachment.sha256.clone(),
                byte_size: attachment.byte_size,
                created_by_migration: !target.exists(),
            })
        })
        .collect::<Result<Vec<_>, StoreError>>()?;
    let manifest = if manifest_path.exists() {
        let current: AttachmentMigrationManifest = serde_json::from_slice(
            &fs::read(&manifest_path)
                .map_err(|error| StoreError::Io(format!("无法读取附件迁移清单：{error}")))?,
        )
        .map_err(|error| StoreError::RecoveryRequired(format!("附件迁移清单损坏：{error}")))?;
        if current.contract_version != 1
            || current.txid != txid
            || !same_attachment_entries(&current.entries, &expected)
        {
            return Err(StoreError::RecoveryRequired(
                "附件迁移清单与当前源数据不一致".into(),
            ));
        }
        current
    } else {
        let current = AttachmentMigrationManifest {
            contract_version: 1,
            txid: txid.into(),
            entries: expected,
        };
        write_json_atomic(
            &manifest_path,
            &serde_json::to_vec_pretty(&current)
                .map_err(|error| StoreError::Repository(error.to_string()))?,
        )?;
        current
    };
    for entry in &manifest.entries {
        let source_path = source_root.join(&entry.relative_path);
        let target = root
            .safe_path(Path::new(&entry.relative_path))
            .map_err(StoreError::Repository)?;
        if target.exists() {
            if !attachment_file_matches(&target, entry.byte_size, &entry.sha256)? {
                return Err(StoreError::RecoveryRequired(format!(
                    "附件迁移恢复发现目标冲突：{}",
                    entry.attachment_id
                )));
            }
            continue;
        }
        if !entry.created_by_migration {
            return Err(StoreError::RecoveryRequired(format!(
                "迁移前已存在的附件目标消失：{}",
                entry.attachment_id
            )));
        }
        install_migration_attachment(root, txid, entry, &source_path, &target)?;
    }
    Ok(manifest
        .entries
        .iter()
        .map(|entry| MigrationMapping {
            object_type: "attachment".into(),
            lifeos_id: entry.attachment_id.clone(),
            relative_path: entry.relative_path.clone(),
        })
        .collect())
}

fn rollback_migration_attachments(
    guard: &VaultTransactionGuard<'_>,
    txid: &str,
) -> Result<(), StoreError> {
    let root = guard.root();
    let path = attachment_manifest_path(root, txid)?;
    if !path.exists() {
        return Ok(());
    }
    let manifest: AttachmentMigrationManifest = serde_json::from_slice(
        &fs::read(&path)
            .map_err(|error| StoreError::Io(format!("无法读取附件迁移清单：{error}")))?,
    )
    .map_err(|error| StoreError::RecoveryRequired(format!("附件迁移清单损坏：{error}")))?;
    if manifest.txid != txid || manifest.contract_version != 1 {
        return Err(StoreError::RecoveryRequired("附件迁移清单身份无效".into()));
    }
    for entry in manifest
        .entries
        .iter()
        .rev()
        .filter(|entry| entry.created_by_migration)
    {
        let target = root
            .safe_path(Path::new(&entry.relative_path))
            .map_err(StoreError::Repository)?;
        if !target.exists() {
            continue;
        }
        if !attachment_file_matches(&target, entry.byte_size, &entry.sha256)? {
            return Err(StoreError::RecoveryRequired(format!(
                "附件 {} 已在迁移后被修改，拒绝回滚覆盖",
                entry.attachment_id
            )));
        }
        fs::remove_file(&target)
            .map_err(|error| StoreError::Io(format!("无法回滚迁移附件：{error}")))?;
    }
    clear_attachment_migration_manifest(guard, txid)
}

fn clear_attachment_migration_manifest(
    guard: &VaultTransactionGuard<'_>,
    txid: &str,
) -> Result<(), StoreError> {
    let root = guard.root();
    let path = attachment_manifest_path(root, txid)?;
    if path.exists() {
        fs::remove_file(&path)
            .map_err(|error| StoreError::Io(format!("无法清理附件迁移清单：{error}")))?;
    }
    let staging = root
        .safe_path(&PathBuf::from(ATTACHMENT_MIGRATION_STAGING).join(txid))
        .map_err(StoreError::Repository)?;
    if staging.exists() {
        fs::remove_dir_all(staging)
            .map_err(|error| StoreError::Io(format!("无法清理附件迁移临时文件：{error}")))?;
    }
    Ok(())
}

fn install_migration_attachment(
    root: &VaultRoot,
    txid: &str,
    entry: &AttachmentMigrationEntry,
    source: &Path,
    target: &Path,
) -> Result<(), StoreError> {
    let staging = root
        .safe_path(
            &PathBuf::from(ATTACHMENT_MIGRATION_STAGING)
                .join(txid)
                .join(&entry.attachment_id),
        )
        .map_err(StoreError::Repository)?;
    if !staging.exists() {
        if let Some(parent) = staging.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| StoreError::Io(format!("无法创建附件迁移暂存区：{error}")))?;
        }
        fs::copy(source, &staging)
            .map_err(|error| StoreError::Io(format!("无法暂存迁移附件：{error}")))?;
        File::open(&staging)
            .and_then(|file| file.sync_all())
            .map_err(|error| StoreError::Io(format!("无法持久化迁移附件：{error}")))?;
    }
    if !attachment_file_matches(&staging, entry.byte_size, &entry.sha256)? {
        return Err(StoreError::RecoveryRequired(
            "附件迁移暂存文件哈希不一致".into(),
        ));
    }
    let parent = target
        .parent()
        .ok_or_else(|| StoreError::Repository("附件迁移目标缺少父目录".into()))?;
    fs::create_dir_all(parent)
        .map_err(|error| StoreError::Io(format!("无法创建 Vault 附件目录：{error}")))?;
    fs::rename(&staging, target)
        .map_err(|error| StoreError::Io(format!("无法提交 Vault 附件：{error}")))?;
    Ok(())
}

fn attachment_manifest_path(root: &VaultRoot, txid: &str) -> Result<PathBuf, StoreError> {
    if txid.is_empty()
        || !txid
            .chars()
            .all(|value| value.is_ascii_alphanumeric() || matches!(value, '_' | '-'))
    {
        return Err(StoreError::Validation("附件迁移 txid 无效".into()));
    }
    root.safe_path(&PathBuf::from(ATTACHMENT_MIGRATION_MANIFESTS).join(format!("{txid}.json")))
        .map_err(StoreError::Repository)
}

fn attachment_file_matches(path: &Path, byte_size: u64, sha256: &str) -> Result<bool, StoreError> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(StoreError::Io(format!("无法检查附件：{error}"))),
    };
    if metadata.file_type().is_symlink() || !metadata.is_file() || metadata.len() != byte_size {
        return Ok(false);
    }
    Ok(hash_file(path)? == sha256)
}

fn same_attachment_entries(
    current: &[AttachmentMigrationEntry],
    expected: &[AttachmentMigrationEntry],
) -> bool {
    current.len() == expected.len()
        && current.iter().zip(expected).all(|(left, right)| {
            left.attachment_id == right.attachment_id
                && left.relative_path == right.relative_path
                && left.sha256 == right.sha256
                && left.byte_size == right.byte_size
        })
}

fn write_json_atomic(path: &Path, bytes: &[u8]) -> Result<(), StoreError> {
    let parent = path
        .parent()
        .ok_or_else(|| StoreError::Repository("附件迁移清单缺少父目录".into()))?;
    fs::create_dir_all(parent)
        .map_err(|error| StoreError::Io(format!("无法创建附件迁移清单目录：{error}")))?;
    let temporary = parent.join(format!(".{}.tmp", Ulid::new()));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temporary)
        .map_err(|error| StoreError::Io(format!("无法创建附件迁移清单：{error}")))?;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|error| StoreError::Io(format!("无法持久化附件迁移清单：{error}")))?;
    fs::rename(&temporary, path)
        .map_err(|error| StoreError::Io(format!("无法提交附件迁移清单：{error}")))?;
    Ok(())
}

fn attachment_conflict(attachment: &crate::domain::Attachment, reason: &str) -> VaultConflict {
    VaultConflict {
        relative_path: attachment.relative_path.clone(),
        reason: reason.into(),
        baseline_content: String::new(),
        vault_content: String::new(),
        pending_content: String::new(),
        baseline_sha256: String::new(),
        vault_sha256: String::new(),
        pending_sha256: attachment.sha256.clone(),
    }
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
    snapshot.attachments.sort_by(|a, b| a.id.cmp(&b.id));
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

fn map_source_error(error: VersionedRepositoryError) -> StoreError {
    match error {
        VersionedRepositoryError::RevisionConflict { expected, actual } => {
            StoreError::RevisionConflict { expected, actual }
        }
        VersionedRepositoryError::GenerationConflict { expected, actual } => {
            StoreError::GenerationConflict { expected, actual }
        }
        VersionedRepositoryError::RestoreConfirmationRequired => {
            StoreError::RestoreConfirmationRequired
        }
        VersionedRepositoryError::Operation(message) => StoreError::Repository(message),
        VersionedRepositoryError::Validation(message) => StoreError::Validation(message),
    }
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
    fn attachment_is_preflighted_migrated_verified_and_loaded_from_vault() {
        let fixture = fixture();
        let store = JsonWorkspaceStore::new(&fixture.app_data);
        let loaded = store.load().unwrap();
        let project_id = loaded.snapshot.projects[0].id.clone();
        let with_note = store
            .mutate(
                loaded.token,
                DomainMutation::CreateNote {
                    project_id: project_id.clone(),
                    parent_id: None,
                    kind: "document".into(),
                    title: "附件笔记".into(),
                },
            )
            .unwrap();
        let note_id = with_note.snapshot.notes[0].id.clone();
        let source = fixture.app_data.join("source.pdf");
        fs::write(&source, b"durable attachment bytes").unwrap();
        let prepared = crate::storage::attachment::PreparedAttachment::from_source(
            &source,
            &project_id,
            &note_id,
        )
        .unwrap();
        prepared
            .install(&fixture.app_data, &StorageConnection::JsonActive)
            .unwrap();
        let attachment = prepared.metadata.clone();
        let saved = store
            .mutate(
                with_note.token,
                DomainMutation::AddAttachment {
                    id: attachment.id.clone(),
                    project_id: attachment.project_id.clone(),
                    note_id: attachment.note_id.clone(),
                    file_name: attachment.file_name.clone(),
                    media_type: attachment.media_type.clone(),
                    byte_size: attachment.byte_size,
                    sha256: attachment.sha256.clone(),
                    relative_path: attachment.relative_path.clone(),
                },
            )
            .unwrap();
        assert_eq!(saved.snapshot.attachments.len(), 1);

        let coordinator = MigrationCoordinator::new(&fixture.app_data);
        let preview = coordinator.dry_run(&fixture.vault_path).unwrap();
        assert!(preview.conflicts.is_empty());
        assert!(preview
            .mappings
            .iter()
            .any(|mapping| mapping.object_type == "attachment"));
        let outcome = coordinator.start(0, &fixture.vault_path).unwrap();
        assert!(matches!(
            outcome.connection.connection,
            StorageConnection::VaultActive { .. }
        ));
        let target = fixture.vault_path.join(&attachment.relative_path);
        assert_eq!(hash_file(&target).unwrap(), attachment.sha256);
        let restarted = RepositoryRouter::new(&fixture.app_data).load().unwrap();
        assert_eq!(restarted.snapshot.attachments[0].id, attachment.id);

        let second_source = fixture.app_data.join("vault-direct.png");
        fs::write(&second_source, b"new vault attachment").unwrap();
        let second = crate::storage::attachment::PreparedAttachment::from_source(
            &second_source,
            &project_id,
            &note_id,
        )
        .unwrap();
        second
            .install(&fixture.app_data, &restarted.connection.connection)
            .unwrap();
        let metadata = second.metadata.clone();
        let saved = RepositoryRouter::new(&fixture.app_data)
            .mutate(
                restarted.token,
                DomainMutation::AddAttachment {
                    id: metadata.id.clone(),
                    project_id: metadata.project_id.clone(),
                    note_id: metadata.note_id.clone(),
                    file_name: metadata.file_name.clone(),
                    media_type: metadata.media_type.clone(),
                    byte_size: metadata.byte_size,
                    sha256: metadata.sha256.clone(),
                    relative_path: metadata.relative_path.clone(),
                },
            )
            .unwrap();
        assert_eq!(saved.snapshot.attachments.len(), 2);
        assert_eq!(
            RepositoryRouter::new(&fixture.app_data)
                .load()
                .unwrap()
                .snapshot
                .attachments
                .len(),
            2
        );
    }

    #[test]
    fn attachment_manifest_rolls_back_only_files_created_by_migration() {
        let fixture = fixture();
        let store = JsonWorkspaceStore::new(&fixture.app_data);
        let loaded = store.load().unwrap();
        let project_id = loaded.snapshot.projects[0].id.clone();
        let with_note = store
            .mutate(
                loaded.token,
                DomainMutation::CreateNote {
                    project_id: project_id.clone(),
                    parent_id: None,
                    kind: "document".into(),
                    title: "附件笔记".into(),
                },
            )
            .unwrap();
        let source = fixture.app_data.join("rollback.txt");
        fs::write(&source, b"rollback attachment").unwrap();
        let prepared = crate::storage::attachment::PreparedAttachment::from_source(
            &source,
            &project_id,
            &with_note.snapshot.notes[0].id,
        )
        .unwrap();
        prepared
            .install(&fixture.app_data, &StorageConnection::JsonActive)
            .unwrap();
        let attachment = prepared.metadata.clone();
        store
            .mutate(
                with_note.token,
                DomainMutation::AddAttachment {
                    id: attachment.id.clone(),
                    project_id: attachment.project_id.clone(),
                    note_id: attachment.note_id.clone(),
                    file_name: attachment.file_name.clone(),
                    media_type: attachment.media_type.clone(),
                    byte_size: attachment.byte_size,
                    sha256: attachment.sha256.clone(),
                    relative_path: attachment.relative_path.clone(),
                },
            )
            .unwrap();
        let source_json =
            fs::read(WorkspaceRepository::new(&fixture.app_data).source_path()).unwrap();
        let root = VaultRoot::open(&fixture.vault_path).unwrap();
        with_guard(&root, |guard| {
            ensure_migration_attachments(&fixture.app_data, guard, &source_json, "01TESTROLLBACK")
                .unwrap();
            assert!(fixture.vault_path.join(&attachment.relative_path).exists());
            rollback_migration_attachments(guard, "01TESTROLLBACK").unwrap();
        })
        .unwrap();
        assert!(!fixture.vault_path.join(&attachment.relative_path).exists());
    }

    #[test]
    fn fresh_workspace_preview_is_zero_write_and_start_materializes_stable_source() {
        let directory = tempfile::tempdir().unwrap();
        let app_data = directory.path().join("AppData");
        let vault_path = directory.path().join("Vault");
        fs::create_dir(&app_data).unwrap();
        fs::create_dir(&vault_path).unwrap();
        let app_before = directory_entries(&app_data);
        let vault_before = directory_entries(&vault_path);
        let coordinator = MigrationCoordinator::new(&app_data);

        let preview = coordinator.dry_run(&vault_path).unwrap();
        assert!(!preview.applied);
        assert_eq!(preview.expected_files, 1);
        assert_eq!(directory_entries(&app_data), app_before);
        assert_eq!(directory_entries(&vault_path), vault_before);

        let outcome = coordinator.start(0, &vault_path).unwrap();
        let source = fs::read(WorkspaceRepository::new(&app_data).source_path()).unwrap();
        let snapshot: WorkspaceSnapshot = serde_json::from_slice(&source).unwrap();
        assert!(snapshot.projects.is_empty());
        assert!(snapshot.notes.is_empty());
        assert!(snapshot.goals.is_empty());
        assert!(snapshot.actions.is_empty());
        let StorageConnection::VaultActive { source_sha256, .. } = outcome.connection.connection
        else {
            panic!("fresh migration must activate Vault")
        };
        assert_eq!(source_sha256, sha256(&source));
        assert!(outcome.report.is_some_and(|report| report.applied));

        let loaded = RepositoryRouter::new(&app_data).load().unwrap();
        assert_eq!(loaded.snapshot.id, snapshot.id);
        assert!(loaded.snapshot.projects.is_empty());
    }

    #[test]
    fn conflict_inserted_after_preview_auto_aborts_empty_continue_to_json() {
        let fixture = fixture();
        let coordinator = MigrationCoordinator::new(&fixture.app_data);
        let preview = coordinator.dry_run(&fixture.vault_path).unwrap();
        let conflict = preview
            .mappings
            .iter()
            .find(|mapping| mapping.object_type == "project")
            .unwrap()
            .relative_path
            .clone();
        let root = VaultRoot::open(&fixture.vault_path).unwrap();
        let conflict_path = root.safe_path(Path::new(&conflict)).unwrap();
        fs::create_dir_all(conflict_path.parent().unwrap()).unwrap();
        fs::write(&conflict_path, b"user file inserted after preview").unwrap();

        assert!(coordinator.start(0, &fixture.vault_path).is_err());
        assert_eq!(
            ConnectionStore::new(&fixture.app_data)
                .load()
                .unwrap()
                .connection,
            StorageConnection::JsonActive
        );
        for relative in [VAULT_ACTIVATION_SEAL, VAULT_WORKSPACE, VAULT_CONNECTION] {
            assert!(!root.safe_path(Path::new(relative)).unwrap().exists());
        }
        assert_eq!(
            fs::read(conflict_path).unwrap(),
            b"user file inserted after preview"
        );
    }

    #[test]
    fn concurrent_resumes_cannot_cross_empty_continue_abort() {
        let fixture = fixture();
        let root = VaultRoot::open(&fixture.vault_path).unwrap();
        let locked = lock_migration(&fixture, "tx_abort_race");
        let claimed = ConnectionStore::new(&fixture.app_data)
            .claim_migration_continue(locked.generation, "tx_abort_race")
            .unwrap();
        let vault_path = match &claimed.connection {
            StorageConnection::ContinueInProgress { vault_path, .. } => vault_path.clone(),
            _ => unreachable!(),
        };
        let arrived = Arc::new(Barrier::new(2));
        let release = Arc::new(Barrier::new(2));
        let worker_arrived = Arc::clone(&arrived);
        let worker_release = Arc::clone(&release);
        let app_data = fixture.app_data.clone();
        let stale_claim = claimed.clone();
        let worker = thread::spawn(move || {
            MigrationCoordinator::new(&app_data)
                .with_before_authoritative_check(worker_arrived, worker_release)
                .advance_locked("tx_abort_race", stale_claim)
        });
        arrived.wait();
        MigrationCoordinator::new(&fixture.app_data)
            .try_abort_empty_continue("tx_abort_race", claimed.generation, &vault_path)
            .unwrap();
        release.wait();
        assert!(worker.join().unwrap().is_err());

        assert_eq!(
            ConnectionStore::new(&fixture.app_data)
                .load()
                .unwrap()
                .connection,
            StorageConnection::JsonActive
        );
        assert!(MigrationCoordinator::new(&fixture.app_data)
            .resume("tx_abort_race")
            .is_err());
        for relative in [VAULT_ACTIVATION_SEAL, VAULT_WORKSPACE, VAULT_CONNECTION] {
            assert!(!root.safe_path(Path::new(relative)).unwrap().exists());
        }
    }

    #[test]
    fn active_cleanup_failure_is_committed_pending_and_resume_clears_it() {
        let fixture = fixture();
        let coordinator = MigrationCoordinator::new(&fixture.app_data);
        coordinator.inject_next_active_seal_cleanup_failure();
        let outcome = coordinator.start(0, &fixture.vault_path).unwrap();
        assert!(outcome.cleanup_pending);
        assert!(outcome.warning.is_some());
        let txid = outcome.txid.clone();
        assert!(matches!(
            outcome.connection.connection,
            StorageConnection::VaultActive { .. }
        ));
        assert!(coordinator.connection_status().unwrap().cleanup_pending);

        let resumed = coordinator.resume(&txid).unwrap();
        assert!(!resumed.cleanup_pending);
        assert!(resumed.warning.is_none());
        assert!(!coordinator.connection_status().unwrap().cleanup_pending);
        let root = VaultRoot::open(&fixture.vault_path).unwrap();
        assert!(!root
            .safe_path(Path::new(VAULT_ACTIVATION_SEAL))
            .unwrap()
            .exists());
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
            let coordinator = MigrationCoordinator::new(&app_data)
                .with_before_ready_commit(thread_phase, thread_release);
            let (ready, report) = coordinator
                .prepare_and_commit_ready("tx_barrier_continue", &claimed)
                .unwrap();
            let mut outcome = coordinator
                .activate_ready("tx_barrier_continue", ready)
                .unwrap();
            outcome.report = report;
            outcome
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
            Err(StoreError::StorageLocked(_))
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
