use super::{
    connection::{ConnectionStore, StorageConnection},
    json_store::JsonWorkspaceStore,
    vault_store::VaultWorkspaceStore,
    DomainMutation, LoadedWorkspace, StoreError, StoreToken, WorkspaceStore,
};
use crate::repository::WorkspaceRepository;
use std::path::{Path, PathBuf};

/// Selects the authoritative repository from durable connection state on every
/// operation. A Vault routing failure is never allowed to fall back to JSON.
pub struct RepositoryRouter {
    app_data_dir: PathBuf,
    connection: ConnectionStore,
}

impl RepositoryRouter {
    pub fn new(app_data_dir: &Path) -> Self {
        Self {
            app_data_dir: app_data_dir.to_path_buf(),
            connection: ConnectionStore::new(app_data_dir),
        }
    }

    /// Recovery is offered only for the authoritative JSON store and only
    /// when at least one backup can be parsed and validated under the normal
    /// connection/repository lock order.
    pub(crate) fn can_restore_json_backup(&self) -> bool {
        self.connection
            .with_exclusive(|connection_store| {
                let snapshot = connection_store.load_unlocked()?;
                Ok(matches!(snapshot.connection, StorageConnection::JsonActive)
                    && WorkspaceRepository::new(&self.app_data_dir)
                        .can_restore_unreadable_current())
            })
            .unwrap_or(false)
    }

    fn route<T>(
        &self,
        operation: impl FnOnce(&dyn WorkspaceStore) -> Result<T, StoreError>,
    ) -> Result<T, StoreError> {
        let snapshot = self.connection.load()?;
        match snapshot.connection {
            StorageConnection::JsonActive => {
                operation(&JsonWorkspaceStore::new(&self.app_data_dir))
            }
            StorageConnection::VaultActive { vault_path, .. } => {
                let store = VaultWorkspaceStore::new(&self.app_data_dir, Path::new(&vault_path))?;
                operation(&store)
            }
            state @ (StorageConnection::MigrationLocked { .. }
            | StorageConnection::ContinueInProgress { .. }
            | StorageConnection::RollbackInProgress { .. }
            | StorageConnection::VaultReady { .. }) => {
                Err(StoreError::WriteLocked(Box::new(state)))
            }
            StorageConnection::RecoveryRequired { reason, .. } => {
                Err(StoreError::RecoveryRequired(reason))
            }
        }
    }
}

impl WorkspaceStore for RepositoryRouter {
    fn load(&self) -> Result<LoadedWorkspace, StoreError> {
        self.route(|store| store.load())
    }

    fn restore_latest_backup(
        &self,
        expected_token: Option<StoreToken>,
    ) -> Result<LoadedWorkspace, StoreError> {
        self.route(|store| store.restore_latest_backup(expected_token))
    }

    fn mutate(
        &self,
        expected_token: StoreToken,
        mutation: DomainMutation,
    ) -> Result<LoadedWorkspace, StoreError> {
        self.route(|store| store.mutate(expected_token, mutation))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::connection::VerifiedVaultActivation;
    use std::fs;

    #[test]
    fn json_active_routes_all_operations_to_json_store() {
        let directory = tempfile::tempdir().unwrap();
        let router = RepositoryRouter::new(directory.path());
        let initial = router.load().unwrap();
        let saved = router
            .mutate(
                initial.token,
                DomainMutation::CreateProject {
                    name: "JSON 项目".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        assert_eq!(saved.snapshot.projects[0].name, "JSON 项目");
        assert!(saved.notices.is_empty());
        let second = router
            .mutate(
                saved.token,
                DomainMutation::CreateProject {
                    name: "产生可恢复备份".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        assert!(router.restore_latest_backup(Some(second.token)).is_ok());
    }

    #[test]
    fn transitional_and_recovery_states_are_structurally_rejected() {
        let directory = tempfile::tempdir().unwrap();
        let connection = ConnectionStore::new(directory.path());
        let locked = connection
            .compare_and_swap(
                0,
                StorageConnection::MigrationLocked {
                    txid: "tx".into(),
                    vault_path: "/tmp/lifeos-vault".into(),
                },
            )
            .unwrap();
        let router = RepositoryRouter::new(directory.path());
        assert!(matches!(router.load(), Err(StoreError::WriteLocked(_))));

        let claimed = connection
            .claim_migration_continue(locked.generation, "tx")
            .unwrap();
        let ready = connection
            .compare_and_swap(
                claimed.generation,
                StorageConnection::VaultReady {
                    txid: "tx".into(),
                    vault_path: "/tmp/lifeos-vault".into(),
                    workspace_id: "ws".into(),
                    source_sha256: "source".into(),
                    connection_sha256: "connection".into(),
                    managed_generation_sha256: "managed".into(),
                    normalized_snapshot_sha256: "snapshot".into(),
                },
            )
            .unwrap();
        assert!(matches!(router.load(), Err(StoreError::WriteLocked(_))));
        connection
            .mark_recovery_required(ready.generation, "verify failed".into())
            .unwrap();
        assert!(matches!(
            router.load(),
            Err(StoreError::RecoveryRequired(reason)) if reason == "verify failed"
        ));
    }

    #[test]
    fn missing_active_vault_never_falls_back_to_existing_json() {
        let directory = tempfile::tempdir().unwrap();
        let json = JsonWorkspaceStore::new(directory.path());
        let initial = json.load().unwrap();
        json.mutate(
            initial.token,
            DomainMutation::CreateProject {
                name: "不得回退读取".into(),
                description: String::new(),
            },
        )
        .unwrap();
        let missing = directory.path().join("removed-vault");
        fs::create_dir(&missing).unwrap();
        let canonical = missing
            .canonicalize()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let connection = ConnectionStore::new(directory.path());
        let locked = connection
            .compare_and_swap(
                0,
                StorageConnection::MigrationLocked {
                    txid: "tx".into(),
                    vault_path: canonical.clone(),
                },
            )
            .unwrap();
        let claimed = connection
            .claim_migration_continue(locked.generation, "tx")
            .unwrap();
        let ready = connection
            .compare_and_swap(
                claimed.generation,
                StorageConnection::VaultReady {
                    txid: "tx".into(),
                    vault_path: canonical.clone(),
                    workspace_id: "ws".into(),
                    source_sha256: "source".into(),
                    connection_sha256: "connection".into(),
                    managed_generation_sha256: "managed".into(),
                    normalized_snapshot_sha256: "snapshot".into(),
                },
            )
            .unwrap();
        connection
            .complete_vault_activation(
                ready.generation,
                "tx",
                VerifiedVaultActivation {
                    vault_path: canonical,
                    workspace_id: "ws".into(),
                    source_sha256: "source".into(),
                    connection_sha256: "connection".into(),
                    managed_generation_sha256: "managed".into(),
                    normalized_snapshot_sha256: "snapshot".into(),
                },
            )
            .unwrap();
        fs::remove_dir(&missing).unwrap();

        let router = RepositoryRouter::new(directory.path());
        assert!(!router.can_restore_json_backup());
        assert!(matches!(
            router.load(),
            Err(StoreError::VaultUnavailable(_))
        ));
    }
}
