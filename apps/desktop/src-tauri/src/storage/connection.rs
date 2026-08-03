use super::StoreError;
use crate::vault::{VerifiedNoMigrationFacts, VerifiedRollback};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};
use ulid::Ulid;

// This migration layer is not exposed by released Commands yet. Schema v1
// JsonActive is the only legacy state an installed app could have emitted.
// Proof-less legacy VaultReady/VaultActive is intentionally fail-closed.
const CONNECTION_SCHEMA_VERSION: u32 = 1;
const CONNECTION_FILE: &str = "storage-connection-v1.json";
const INITIALIZED_MARKER: &str = "storage-initialized-v1";
const STORAGE_LOCK: &str = "storage-connection-v1.lock";
const STALE_LOCK_AFTER: Duration = Duration::from_secs(5 * 60);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum StorageConnection {
    JsonActive,
    MigrationLocked {
        txid: String,
        vault_path: String,
    },
    ContinueInProgress {
        txid: String,
        vault_path: String,
    },
    RollbackInProgress {
        txid: String,
        vault_path: String,
    },
    VaultReady {
        txid: String,
        vault_path: String,
        workspace_id: String,
        source_sha256: String,
        connection_sha256: String,
        managed_generation_sha256: String,
        normalized_snapshot_sha256: String,
    },
    VaultActive {
        migration_txid: String,
        vault_path: String,
        workspace_id: String,
        source_sha256: String,
        connection_sha256: String,
        managed_generation_sha256: String,
        normalized_snapshot_sha256: String,
    },
    RecoveryRequired {
        txid: String,
        context: RecoveryContext,
        reason: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "stage", rename_all = "snake_case")]
pub enum RecoveryContext {
    MigrationLocked {
        vault_path: String,
    },
    ContinueInProgress {
        vault_path: String,
    },
    RollbackInProgress {
        vault_path: String,
    },
    VaultReady {
        vault_path: String,
        workspace_id: String,
        source_sha256: String,
        connection_sha256: String,
        managed_generation_sha256: String,
        normalized_snapshot_sha256: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedVaultActivation {
    pub vault_path: String,
    pub workspace_id: String,
    pub source_sha256: String,
    pub connection_sha256: String,
    pub managed_generation_sha256: String,
    pub normalized_snapshot_sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectionSnapshot {
    pub generation: u64,
    pub connection: StorageConnection,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConnectionDocument {
    schema_version: u32,
    generation: u64,
    connection: StorageConnection,
}

#[derive(Debug, Clone)]
pub struct ConnectionStore {
    path: PathBuf,
    marker_path: PathBuf,
    lock_path: PathBuf,
}

struct StorageLock {
    path: PathBuf,
}

impl Drop for StorageLock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

impl ConnectionStore {
    pub fn new(app_data_dir: &Path) -> Self {
        Self {
            path: app_data_dir.join(CONNECTION_FILE),
            marker_path: app_data_dir.join(INITIALIZED_MARKER),
            lock_path: app_data_dir.join(STORAGE_LOCK),
        }
    }

    pub fn load(&self) -> Result<ConnectionSnapshot, StoreError> {
        self.with_exclusive(|store| store.load_unlocked())
    }

    pub fn compare_and_swap(
        &self,
        expected_generation: u64,
        next: StorageConnection,
    ) -> Result<ConnectionSnapshot, StoreError> {
        self.with_exclusive(|store| store.compare_and_swap_unlocked(expected_generation, next))
    }

    pub(crate) fn compare_and_swap_unlocked(
        &self,
        expected_generation: u64,
        next: StorageConnection,
    ) -> Result<ConnectionSnapshot, StoreError> {
        let current = self.load_unlocked()?;
        check_generation(&current, expected_generation)?;
        validate_transition(&current.connection, &next)?;
        self.persist_next_unlocked(&current, next)
    }

    pub fn mark_recovery_required(
        &self,
        expected_generation: u64,
        reason: String,
    ) -> Result<ConnectionSnapshot, StoreError> {
        self.with_exclusive(|store| {
            let current = store.load_unlocked()?;
            check_generation(&current, expected_generation)?;
            let (txid, context) = recovery_context_from(&current.connection)
                .ok_or_else(|| invalid_transition(&current.connection, "RecoveryRequired"))?;
            let next = StorageConnection::RecoveryRequired {
                txid,
                context,
                reason,
            };
            if !connection_fields_are_complete(&next) {
                return Err(invalid_transition(&current.connection, &next));
            }
            store.persist_next_unlocked(&current, next)
        })
    }

    pub fn claim_migration_continue(
        &self,
        expected_generation: u64,
        txid: &str,
    ) -> Result<ConnectionSnapshot, StoreError> {
        self.claim_migration_intent(expected_generation, txid, true)
    }

    pub fn claim_migration_rollback(
        &self,
        expected_generation: u64,
        txid: &str,
    ) -> Result<ConnectionSnapshot, StoreError> {
        self.claim_migration_intent(expected_generation, txid, false)
    }

    fn claim_migration_intent(
        &self,
        expected_generation: u64,
        txid: &str,
        continuing: bool,
    ) -> Result<ConnectionSnapshot, StoreError> {
        self.with_exclusive(|store| {
            let current = store.load_unlocked()?;
            check_generation(&current, expected_generation)?;
            let vault_path = match &current.connection {
                StorageConnection::MigrationLocked {
                    txid: current_txid,
                    vault_path,
                } if current_txid == txid => vault_path.clone(),
                _ => {
                    return Err(invalid_transition(
                        &current.connection,
                        "migration intent claim",
                    ))
                }
            };
            let next = if continuing {
                StorageConnection::ContinueInProgress {
                    txid: txid.into(),
                    vault_path,
                }
            } else {
                StorageConnection::RollbackInProgress {
                    txid: txid.into(),
                    vault_path,
                }
            };
            store.persist_next_unlocked(&current, next)
        })
    }

    /// The caller must first verify that the Vault transaction itself rolled back.
    pub fn complete_migration_rollback(
        &self,
        expected_generation: u64,
        verified: VerifiedRollback,
    ) -> Result<ConnectionSnapshot, StoreError> {
        self.with_exclusive(|store| {
            store.complete_migration_rollback_unlocked(expected_generation, verified)
        })
    }

    pub(crate) fn complete_migration_rollback_unlocked(
        &self,
        expected_generation: u64,
        verified: VerifiedRollback,
    ) -> Result<ConnectionSnapshot, StoreError> {
        let txid = verified.txid();
        let current = self.load_unlocked()?;
        check_generation(&current, expected_generation)?;
        let matches = match &current.connection {
            StorageConnection::RollbackInProgress { txid: current, .. }
            | StorageConnection::RecoveryRequired {
                txid: current,
                context: RecoveryContext::RollbackInProgress { .. },
                ..
            } => current == txid,
            _ => false,
        };
        if !matches || txid.trim().is_empty() {
            return Err(invalid_transition(&current.connection, "JsonActive"));
        }
        self.persist_next_unlocked(&current, StorageConnection::JsonActive)
    }

    /// Dedicated auto-abort for a Continue attempt that proved, while holding
    /// the Vault guard, that it installed no durable migration facts.
    pub(crate) fn abort_empty_continue_unlocked(
        &self,
        expected_generation: u64,
        verified: VerifiedNoMigrationFacts,
    ) -> Result<ConnectionSnapshot, StoreError> {
        let current = self.load_unlocked()?;
        check_generation(&current, expected_generation)?;
        let StorageConnection::ContinueInProgress { txid, vault_path } = &current.connection else {
            return Err(invalid_transition(
                &current.connection,
                "JsonActive auto-abort",
            ));
        };
        if txid != verified.txid() || vault_path != verified.vault_path() {
            return Err(invalid_transition(
                &current.connection,
                "JsonActive auto-abort",
            ));
        }
        self.persist_next_unlocked(&current, StorageConnection::JsonActive)
    }

    pub fn resume_migration(
        &self,
        expected_generation: u64,
        txid: &str,
    ) -> Result<ConnectionSnapshot, StoreError> {
        self.with_exclusive(|store| {
            let current = store.load_unlocked()?;
            check_generation(&current, expected_generation)?;
            let vault_path = match &current.connection {
                StorageConnection::RecoveryRequired {
                    txid: current_txid,
                    context,
                    ..
                } if current_txid == txid => recovery_vault_path(context).to_owned(),
                _ => return Err(invalid_transition(&current.connection, "MigrationLocked")),
            };
            if txid.trim().is_empty() {
                return Err(invalid_transition(&current.connection, "MigrationLocked"));
            }
            let next = match &current.connection {
                StorageConnection::RecoveryRequired {
                    context: RecoveryContext::MigrationLocked { .. },
                    ..
                } => StorageConnection::MigrationLocked {
                    txid: txid.to_owned(),
                    vault_path,
                },
                StorageConnection::RecoveryRequired {
                    context: RecoveryContext::ContinueInProgress { .. },
                    ..
                } => StorageConnection::ContinueInProgress {
                    txid: txid.to_owned(),
                    vault_path,
                },
                StorageConnection::RecoveryRequired {
                    context: RecoveryContext::RollbackInProgress { .. },
                    ..
                } => StorageConnection::RollbackInProgress {
                    txid: txid.to_owned(),
                    vault_path,
                },
                _ => return Err(invalid_transition(&current.connection, "resume intent")),
            };
            store.persist_next_unlocked(&current, next)
        })
    }

    pub fn complete_vault_activation(
        &self,
        expected_generation: u64,
        txid: &str,
        verified: VerifiedVaultActivation,
    ) -> Result<ConnectionSnapshot, StoreError> {
        self.with_exclusive(|store| {
            store.complete_vault_activation_unlocked(expected_generation, txid, verified)
        })
    }

    pub(crate) fn complete_vault_activation_unlocked(
        &self,
        expected_generation: u64,
        txid: &str,
        verified: VerifiedVaultActivation,
    ) -> Result<ConnectionSnapshot, StoreError> {
        let current = self.load_unlocked()?;
        check_generation(&current, expected_generation)?;
        let expected = match &current.connection {
            StorageConnection::VaultReady {
                txid: current_txid,
                vault_path,
                workspace_id,
                source_sha256,
                connection_sha256,
                managed_generation_sha256,
                normalized_snapshot_sha256,
            } if current_txid == txid => Some((
                vault_path,
                workspace_id,
                source_sha256,
                connection_sha256,
                managed_generation_sha256,
                normalized_snapshot_sha256,
            )),
            StorageConnection::RecoveryRequired {
                txid: current_txid,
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
            } if current_txid == txid => Some((
                vault_path,
                workspace_id,
                source_sha256,
                connection_sha256,
                managed_generation_sha256,
                normalized_snapshot_sha256,
            )),
            _ => None,
        };
        let verified_matches = expected.is_some_and(|expected| {
            expected
                == (
                    &verified.vault_path,
                    &verified.workspace_id,
                    &verified.source_sha256,
                    &verified.connection_sha256,
                    &verified.managed_generation_sha256,
                    &verified.normalized_snapshot_sha256,
                )
        });
        if txid.trim().is_empty()
            || !verified_matches
            || verified.vault_path.trim().is_empty()
            || verified.workspace_id.trim().is_empty()
            || verified.source_sha256.trim().is_empty()
            || verified.connection_sha256.trim().is_empty()
            || verified.managed_generation_sha256.trim().is_empty()
            || verified.normalized_snapshot_sha256.trim().is_empty()
        {
            return Err(invalid_transition(&current.connection, "VaultActive"));
        }
        self.persist_next_unlocked(
            &current,
            StorageConnection::VaultActive {
                migration_txid: txid.to_owned(),
                vault_path: verified.vault_path,
                workspace_id: verified.workspace_id,
                source_sha256: verified.source_sha256,
                connection_sha256: verified.connection_sha256,
                managed_generation_sha256: verified.managed_generation_sha256,
                normalized_snapshot_sha256: verified.normalized_snapshot_sha256,
            },
        )
    }

    pub(crate) fn with_exclusive<T>(
        &self,
        operation: impl FnOnce(&Self) -> Result<T, StoreError>,
    ) -> Result<T, StoreError> {
        let _lock = self.acquire_lock()?;
        operation(self)
    }

    pub(crate) fn load_unlocked(&self) -> Result<ConnectionSnapshot, StoreError> {
        let marker_exists = self.marker_path.exists();
        let config_exists = self.path.exists();
        match (marker_exists, config_exists) {
            (false, false) => {
                return Ok(ConnectionSnapshot {
                    generation: 0,
                    connection: StorageConnection::JsonActive,
                });
            }
            (true, false) => {
                return Err(StoreError::RecoveryRequired(
                    "初始化 marker 已存在，但连接配置缺失".into(),
                ));
            }
            // Config is the authority. This is the only possible first-write
            // crash window in config-first initialization; repair the marker
            // best-effort after validating the document below.
            (false, true) => {}
            (true, true) => {}
        }
        let bytes = fs::read(&self.path).map_err(|error| StoreError::Io(error.to_string()))?;
        let document: ConnectionDocument = serde_json::from_slice(&bytes)
            .map_err(|error| StoreError::CorruptConnection(error.to_string()))?;
        if document.schema_version != CONNECTION_SCHEMA_VERSION {
            return Err(StoreError::UnsupportedConnectionVersion(
                document.schema_version,
            ));
        }
        let snapshot = ConnectionSnapshot {
            generation: document.generation,
            connection: document.connection,
        };
        if !marker_exists {
            if let Some(parent) = self.path.parent() {
                let _ = self.ensure_marker(parent);
            }
        }
        Ok(snapshot)
    }

    fn persist_unlocked(&self, snapshot: &ConnectionSnapshot) -> Result<(), StoreError> {
        let parent = self
            .path
            .parent()
            .ok_or_else(|| StoreError::Io("连接配置路径无效".into()))?;
        fs::create_dir_all(parent).map_err(|error| StoreError::Io(error.to_string()))?;
        let bytes = serde_json::to_vec_pretty(&ConnectionDocument {
            schema_version: CONNECTION_SCHEMA_VERSION,
            generation: snapshot.generation,
            connection: snapshot.connection.clone(),
        })
        .map_err(|error| StoreError::CorruptConnection(error.to_string()))?;
        atomic_replace(&self.path, &bytes)?;
        self.ensure_marker(parent)
    }

    fn persist_next_unlocked(
        &self,
        current: &ConnectionSnapshot,
        connection: StorageConnection,
    ) -> Result<ConnectionSnapshot, StoreError> {
        let generation = current
            .generation
            .checked_add(1)
            .ok_or_else(|| StoreError::Io("连接 generation 溢出".into()))?;
        let snapshot = ConnectionSnapshot {
            generation,
            connection,
        };
        self.persist_unlocked(&snapshot)?;
        Ok(snapshot)
    }

    fn ensure_marker(&self, parent: &Path) -> Result<(), StoreError> {
        if self.marker_path.exists() {
            return Ok(());
        }
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&self.marker_path)
        {
            Ok(mut marker) => marker
                .write_all(b"lifeos-storage-initialized-v1\n")
                .and_then(|_| marker.sync_all())
                .map_err(|error| StoreError::Io(error.to_string()))?,
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(StoreError::Io(error.to_string())),
        }
        sync_directory(parent)
    }

    fn acquire_lock(&self) -> Result<StorageLock, StoreError> {
        let parent = self
            .lock_path
            .parent()
            .ok_or_else(|| StoreError::Io("storage lock 路径无效".into()))?;
        fs::create_dir_all(parent).map_err(|error| StoreError::Io(error.to_string()))?;
        for attempt in 0..2 {
            match OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&self.lock_path)
            {
                Ok(mut lock) => {
                    writeln!(lock, "{}", std::process::id())
                        .and_then(|_| lock.sync_all())
                        .map_err(|error| StoreError::Io(error.to_string()))?;
                    return Ok(StorageLock {
                        path: self.lock_path.clone(),
                    });
                }
                Err(error)
                    if error.kind() == io::ErrorKind::AlreadyExists
                        && attempt == 0
                        && lock_is_stale(&self.lock_path) =>
                {
                    fs::remove_file(&self.lock_path)
                        .map_err(|error| StoreError::Io(error.to_string()))?;
                }
                Err(error) => return Err(StoreError::StorageLocked(error.to_string())),
            }
        }
        Err(StoreError::StorageLocked("无法取得 storage lock".into()))
    }
}

fn validate_transition(
    current: &StorageConnection,
    next: &StorageConnection,
) -> Result<(), StoreError> {
    let valid = match (current, next) {
        (StorageConnection::JsonActive, StorageConnection::MigrationLocked { .. }) => true,
        (
            StorageConnection::MigrationLocked {
                txid: current_txid,
                vault_path: current_vault,
            },
            StorageConnection::ContinueInProgress {
                txid: next_txid,
                vault_path: next_vault,
            }
            | StorageConnection::RollbackInProgress {
                txid: next_txid,
                vault_path: next_vault,
            },
        ) => current_txid == next_txid && current_vault == next_vault,
        (
            StorageConnection::ContinueInProgress {
                txid: current_txid,
                vault_path: current_vault,
            },
            StorageConnection::VaultReady {
                txid: next_txid,
                vault_path: next_vault,
                ..
            },
        ) => current_txid == next_txid && current_vault == next_vault,
        _ => false,
    } && connection_fields_are_complete(next);
    if valid {
        Ok(())
    } else {
        Err(StoreError::InvalidConnectionTransition {
            from: format!("{current:?}"),
            to: format!("{next:?}"),
        })
    }
}

fn connection_fields_are_complete(connection: &StorageConnection) -> bool {
    match connection {
        StorageConnection::JsonActive => true,
        StorageConnection::MigrationLocked { txid, vault_path } => {
            !txid.trim().is_empty() && !vault_path.trim().is_empty()
        }
        StorageConnection::ContinueInProgress { txid, vault_path }
        | StorageConnection::RollbackInProgress { txid, vault_path } => {
            !txid.trim().is_empty() && !vault_path.trim().is_empty()
        }
        StorageConnection::VaultReady {
            txid,
            vault_path,
            workspace_id,
            source_sha256,
            connection_sha256,
            managed_generation_sha256,
            normalized_snapshot_sha256,
        } => {
            !txid.trim().is_empty()
                && !vault_path.trim().is_empty()
                && !workspace_id.trim().is_empty()
                && !source_sha256.trim().is_empty()
                && !connection_sha256.trim().is_empty()
                && !managed_generation_sha256.trim().is_empty()
                && !normalized_snapshot_sha256.trim().is_empty()
        }
        StorageConnection::VaultActive {
            migration_txid,
            vault_path,
            workspace_id,
            source_sha256,
            connection_sha256,
            managed_generation_sha256,
            normalized_snapshot_sha256,
        } => {
            !migration_txid.trim().is_empty()
                && !vault_path.trim().is_empty()
                && !workspace_id.trim().is_empty()
                && !source_sha256.trim().is_empty()
                && !connection_sha256.trim().is_empty()
                && !managed_generation_sha256.trim().is_empty()
                && !normalized_snapshot_sha256.trim().is_empty()
        }
        StorageConnection::RecoveryRequired {
            txid,
            context,
            reason,
        } => {
            !txid.trim().is_empty()
                && !reason.trim().is_empty()
                && match context {
                    RecoveryContext::MigrationLocked { vault_path } => {
                        !vault_path.trim().is_empty()
                    }
                    RecoveryContext::ContinueInProgress { vault_path }
                    | RecoveryContext::RollbackInProgress { vault_path } => {
                        !vault_path.trim().is_empty()
                    }
                    RecoveryContext::VaultReady {
                        vault_path,
                        workspace_id,
                        source_sha256,
                        connection_sha256,
                        managed_generation_sha256,
                        normalized_snapshot_sha256,
                    } => {
                        !vault_path.trim().is_empty()
                            && !workspace_id.trim().is_empty()
                            && !source_sha256.trim().is_empty()
                            && !connection_sha256.trim().is_empty()
                            && !managed_generation_sha256.trim().is_empty()
                            && !normalized_snapshot_sha256.trim().is_empty()
                    }
                }
        }
    }
}

fn check_generation(
    current: &ConnectionSnapshot,
    expected_generation: u64,
) -> Result<(), StoreError> {
    if current.generation == expected_generation {
        Ok(())
    } else {
        Err(StoreError::ConnectionGenerationConflict {
            expected: expected_generation,
            actual: current.generation,
        })
    }
}

fn invalid_transition(current: &StorageConnection, next: impl std::fmt::Debug) -> StoreError {
    StoreError::InvalidConnectionTransition {
        from: format!("{current:?}"),
        to: format!("{next:?}"),
    }
}

fn recovery_context_from(connection: &StorageConnection) -> Option<(String, RecoveryContext)> {
    match connection {
        StorageConnection::MigrationLocked { txid, vault_path } => Some((
            txid.clone(),
            RecoveryContext::MigrationLocked {
                vault_path: vault_path.clone(),
            },
        )),
        StorageConnection::ContinueInProgress { txid, vault_path } => Some((
            txid.clone(),
            RecoveryContext::ContinueInProgress {
                vault_path: vault_path.clone(),
            },
        )),
        StorageConnection::RollbackInProgress { txid, vault_path } => Some((
            txid.clone(),
            RecoveryContext::RollbackInProgress {
                vault_path: vault_path.clone(),
            },
        )),
        StorageConnection::VaultReady {
            txid,
            vault_path,
            workspace_id,
            source_sha256,
            connection_sha256,
            managed_generation_sha256,
            normalized_snapshot_sha256,
        } => Some((
            txid.clone(),
            RecoveryContext::VaultReady {
                vault_path: vault_path.clone(),
                workspace_id: workspace_id.clone(),
                source_sha256: source_sha256.clone(),
                connection_sha256: connection_sha256.clone(),
                managed_generation_sha256: managed_generation_sha256.clone(),
                normalized_snapshot_sha256: normalized_snapshot_sha256.clone(),
            },
        )),
        _ => None,
    }
}

fn recovery_vault_path(context: &RecoveryContext) -> &str {
    match context {
        RecoveryContext::MigrationLocked { vault_path }
        | RecoveryContext::ContinueInProgress { vault_path }
        | RecoveryContext::RollbackInProgress { vault_path }
        | RecoveryContext::VaultReady { vault_path, .. } => vault_path,
    }
}

fn atomic_replace(path: &Path, bytes: &[u8]) -> Result<(), StoreError> {
    let parent = path
        .parent()
        .ok_or_else(|| StoreError::Io("连接配置路径无效".into()))?;
    let temp = parent.join(format!(".{CONNECTION_FILE}.{}.tmp", Ulid::new()));
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|error| StoreError::Io(error.to_string()))?;
        file.write_all(bytes)
            .and_then(|_| file.sync_all())
            .map_err(|error| StoreError::Io(error.to_string()))?;
        fs::rename(&temp, path).map_err(|error| StoreError::Io(error.to_string()))?;
        sync_directory(parent)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

fn sync_directory(path: &Path) -> Result<(), StoreError> {
    OpenOptions::new()
        .read(true)
        .open(path)
        .and_then(|directory| directory.sync_all())
        .map_err(|error| StoreError::Io(error.to_string()))
}

fn lock_is_stale(path: &Path) -> bool {
    let age_expired = fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .ok()
        .and_then(|modified| SystemTime::now().duration_since(modified).ok())
        .is_some_and(|age| age >= STALE_LOCK_AFTER);
    let pid = fs::read_to_string(path)
        .ok()
        .and_then(|raw| raw.trim().parse::<u32>().ok());
    pid.is_some_and(|pid| !process_is_alive(pid)) || (pid.is_none() && age_expired)
}

#[cfg(unix)]
fn process_is_alive(pid: u32) -> bool {
    let Ok(pid) = libc::pid_t::try_from(pid) else {
        return false;
    };
    let result = unsafe { libc::kill(pid, 0) };
    result == 0 || io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

#[cfg(not(unix))]
fn process_is_alive(_pid: u32) -> bool {
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    fn locked(txid: &str) -> StorageConnection {
        StorageConnection::MigrationLocked {
            txid: txid.into(),
            vault_path: "/tmp/Vault".into(),
        }
    }

    fn ready(txid: &str) -> StorageConnection {
        StorageConnection::VaultReady {
            txid: txid.into(),
            vault_path: "/tmp/Vault".into(),
            workspace_id: "workspace_1".into(),
            source_sha256: "source_hash".into(),
            connection_sha256: "connection_hash".into(),
            managed_generation_sha256: "managed_hash".into(),
            normalized_snapshot_sha256: "snapshot_hash".into(),
        }
    }

    fn verified() -> VerifiedVaultActivation {
        VerifiedVaultActivation {
            vault_path: "/tmp/Vault".into(),
            workspace_id: "workspace_1".into(),
            source_sha256: "source_hash".into(),
            connection_sha256: "connection_hash".into(),
            managed_generation_sha256: "managed_hash".into(),
            normalized_snapshot_sha256: "snapshot_hash".into(),
        }
    }

    #[test]
    fn missing_configuration_defaults_to_json_active_only_before_initialization() {
        let directory = tempfile::tempdir().unwrap();
        assert_eq!(
            ConnectionStore::new(directory.path()).load().unwrap(),
            ConnectionSnapshot {
                generation: 0,
                connection: StorageConnection::JsonActive,
            }
        );
    }

    #[test]
    fn legacy_v1_json_active_loads_but_proofless_vault_active_fails_closed() {
        let json = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(json.path());
        fs::write(&store.marker_path, b"lifeos-storage-initialized-v1\n").unwrap();
        fs::write(
            &store.path,
            br#"{"schemaVersion":1,"generation":7,"connection":{"state":"json_active"}}"#,
        )
        .unwrap();
        assert_eq!(
            store.load().unwrap(),
            ConnectionSnapshot {
                generation: 7,
                connection: StorageConnection::JsonActive,
            }
        );

        let vault = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(vault.path());
        fs::write(&store.marker_path, b"lifeos-storage-initialized-v1\n").unwrap();
        fs::write(
            &store.path,
            br#"{"schemaVersion":1,"generation":7,"connection":{"state":"vault_active","vaultPath":"/tmp/Vault","workspaceId":"ws","sourceSha256":"source","connectionSha256":"connection"}}"#,
        )
        .unwrap();
        assert!(matches!(
            store.load(),
            Err(StoreError::CorruptConnection(_))
        ));
    }

    #[test]
    fn configuration_roundtrips_atomically_with_generation() {
        let directory = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(directory.path());
        let saved = store.compare_and_swap(0, locked("tx_1")).unwrap();
        assert_eq!(saved.generation, 1);
        assert_eq!(store.load().unwrap(), saved);
        assert!(directory.path().join(INITIALIZED_MARKER).exists());
        assert_eq!(
            fs::read_dir(directory.path())
                .unwrap()
                .filter_map(Result::ok)
                .filter(|entry| entry.path().extension().is_some_and(|value| value == "tmp"))
                .count(),
            0
        );
    }

    #[test]
    fn config_first_crash_window_loads_authoritative_state_and_repairs_marker() {
        let directory = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(directory.path());
        fs::write(
            &store.path,
            br#"{"schemaVersion":1,"generation":1,"connection":{"state":"migration_locked","txid":"tx_config_first","vault_path":"/tmp/Vault"}}"#,
        )
        .unwrap();
        assert!(!store.marker_path.exists());

        let loaded = store.load().unwrap();
        assert_eq!(loaded.generation, 1);
        assert_eq!(loaded.connection, locked("tx_config_first"));
        assert!(store.marker_path.exists());
        assert_eq!(store.load().unwrap(), loaded);
    }

    #[test]
    fn corrupt_configuration_is_rejected_and_preserved() {
        let directory = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(directory.path());
        fs::write(directory.path().join(INITIALIZED_MARKER), b"initialized").unwrap();
        fs::write(directory.path().join(CONNECTION_FILE), b"{broken").unwrap();
        assert!(matches!(
            store.load(),
            Err(StoreError::CorruptConnection(_))
        ));
        assert_eq!(
            fs::read(directory.path().join(CONNECTION_FILE)).unwrap(),
            b"{broken"
        );
    }

    #[test]
    fn marker_without_configuration_requires_recovery() {
        // Compatibility note: released migration commands now persist config
        // before marker, so this legacy marker-only shape cannot be produced by
        // the command path; it remains fail-closed for deletion evidence.
        let directory = tempfile::tempdir().unwrap();
        fs::write(directory.path().join(INITIALIZED_MARKER), b"initialized").unwrap();
        assert!(matches!(
            ConnectionStore::new(directory.path()).load(),
            Err(StoreError::RecoveryRequired(_))
        ));
    }

    #[test]
    fn stale_generation_and_illegal_transition_are_rejected() {
        let directory = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(directory.path());
        store.compare_and_swap(0, locked("tx_1")).unwrap();
        assert!(matches!(
            store.compare_and_swap(0, locked("tx_2")),
            Err(StoreError::ConnectionGenerationConflict {
                expected: 0,
                actual: 1
            })
        ));

        let directory = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(directory.path());
        assert!(matches!(
            store.compare_and_swap(
                0,
                StorageConnection::VaultReady {
                    txid: "tx_1".into(),
                    vault_path: "/tmp/Vault".into(),
                    workspace_id: "workspace_1".into(),
                    source_sha256: "hash".into(),
                    connection_sha256: "connection_hash".into(),
                    managed_generation_sha256: "managed_hash".into(),
                    normalized_snapshot_sha256: "snapshot_hash".into(),
                }
            ),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
    }

    #[test]
    fn exclusive_lock_excludes_concurrent_state_transition() {
        let directory = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(directory.path());
        let contender = store.clone();
        let (go_tx, go_rx) = mpsc::channel();
        let (done_tx, done_rx) = mpsc::channel();
        std::thread::spawn(move || {
            go_rx.recv().unwrap();
            let result = contender.compare_and_swap(0, locked("tx_1"));
            done_tx.send(result).unwrap();
        });
        store
            .with_exclusive(|_| {
                go_tx.send(()).unwrap();
                assert!(matches!(
                    done_rx.recv().unwrap(),
                    Err(StoreError::StorageLocked(_))
                ));
                Ok(())
            })
            .unwrap();
        assert!(store.compare_and_swap(0, locked("tx_2")).is_ok());
    }

    #[test]
    fn failed_migration_can_only_rollback_through_constrained_api() {
        let directory = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(directory.path());
        store.compare_and_swap(0, locked("tx_1")).unwrap();
        let recovery = store
            .mark_recovery_required(1, "Vault 写入失败".into())
            .unwrap();
        assert!(matches!(
            recovery.connection,
            StorageConnection::RecoveryRequired {
                ref txid,
                context: RecoveryContext::MigrationLocked { ref vault_path },
                ..
            } if txid == "tx_1" && vault_path == "/tmp/Vault"
        ));
        assert!(matches!(
            store.complete_migration_rollback(2, VerifiedRollback::for_test("wrong_tx")),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
        let locked = store.resume_migration(2, "tx_1").unwrap();
        let claimed = store
            .claim_migration_rollback(locked.generation, "tx_1")
            .unwrap();
        let active = store
            .complete_migration_rollback(claimed.generation, VerifiedRollback::for_test("tx_1"))
            .unwrap();
        assert_eq!(active.generation, 5);
        assert_eq!(active.connection, StorageConnection::JsonActive);
    }

    #[test]
    fn recovery_can_resume_with_preserved_transaction_and_vault() {
        let directory = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(directory.path());
        store.compare_and_swap(0, locked("tx_1")).unwrap();
        store.mark_recovery_required(1, "进程中断".into()).unwrap();
        assert!(matches!(
            store.resume_migration(2, "wrong_tx"),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
        let resumed = store.resume_migration(2, "tx_1").unwrap();
        assert_eq!(resumed.connection, locked("tx_1"));
    }

    #[test]
    fn recovery_activation_requires_identical_verified_context() {
        let directory = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(directory.path());
        store.compare_and_swap(0, locked("tx_1")).unwrap();
        let claimed = store.claim_migration_continue(1, "tx_1").unwrap();
        store
            .compare_and_swap(claimed.generation, ready("tx_1"))
            .unwrap();
        store
            .mark_recovery_required(3, "激活确认中断".into())
            .unwrap();

        let mut wrong_path = verified();
        wrong_path.vault_path = "/tmp/OtherVault".into();
        assert!(matches!(
            store.complete_vault_activation(4, "tx_1", wrong_path),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
        assert!(matches!(
            store.complete_vault_activation(4, "wrong_tx", verified()),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
        let mut wrong_source = verified();
        wrong_source.source_sha256 = "other_source_hash".into();
        assert!(matches!(
            store.complete_vault_activation(4, "tx_1", wrong_source),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
        let activated = store
            .complete_vault_activation(4, "tx_1", verified())
            .unwrap();
        assert_eq!(activated.generation, 5);
        assert!(matches!(
            activated.connection,
            StorageConnection::VaultActive {
                ref vault_path,
                ref workspace_id,
                ref source_sha256,
                ref connection_sha256,
                ..
            } if vault_path == "/tmp/Vault"
                && workspace_id == "workspace_1"
                && source_sha256 == "source_hash"
                && connection_sha256 == "connection_hash"
        ));
    }

    #[test]
    fn forward_transition_rejects_transaction_or_path_mismatch() {
        let directory = tempfile::tempdir().unwrap();
        let store = ConnectionStore::new(directory.path());
        store.compare_and_swap(0, locked("tx_1")).unwrap();
        assert!(matches!(
            store.compare_and_swap(1, ready("tx_2")),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
        let mut wrong_path = ready("tx_1");
        if let StorageConnection::VaultReady { vault_path, .. } = &mut wrong_path {
            *vault_path = "/tmp/OtherVault".into();
        }
        assert!(matches!(
            store.compare_and_swap(1, wrong_path),
            Err(StoreError::InvalidConnectionTransition { .. })
        ));
        assert_eq!(store.load().unwrap().generation, 1);
    }
}
