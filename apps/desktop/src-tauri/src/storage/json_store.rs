use super::{
    connection::{ConnectionSnapshot, ConnectionStore, StorageConnection},
    DomainMutation, LoadedWorkspace, StoreError, WorkspaceStore,
};
use crate::repository::WorkspaceRepository;
use std::path::Path;

pub struct JsonWorkspaceStore {
    repository: WorkspaceRepository,
    connection: ConnectionStore,
}

impl JsonWorkspaceStore {
    pub fn new(app_data_dir: &Path) -> Self {
        Self {
            repository: WorkspaceRepository::new(app_data_dir),
            connection: ConnectionStore::new(app_data_dir),
        }
    }
}

impl WorkspaceStore for JsonWorkspaceStore {
    fn load(&self) -> Result<LoadedWorkspace, StoreError> {
        self.connection.with_exclusive(|connection_store| {
            let connection = connection_store.load_unlocked()?;
            require_json_active(&connection)?;
            let snapshot = self.repository.load().map_err(StoreError::Repository)?;
            Ok(LoadedWorkspace {
                snapshot,
                connection,
            })
        })
    }

    fn restore_latest_backup(
        &self,
        expected_revision: Option<u64>,
    ) -> Result<LoadedWorkspace, StoreError> {
        self.connection.with_exclusive(|connection_store| {
            let connection = connection_store.load_unlocked()?;
            require_json_active(&connection)?;
            let snapshot = self
                .repository
                .restore_latest_backup(expected_revision)
                .map_err(|error| {
                    map_repository_error(&self.repository, expected_revision, error)
                })?;
            Ok(LoadedWorkspace {
                snapshot,
                connection,
            })
        })
    }

    fn mutate(
        &self,
        expected_revision: u64,
        mutation: DomainMutation,
    ) -> Result<LoadedWorkspace, StoreError> {
        self.connection.with_exclusive(|connection_store| {
            let connection = connection_store.load_unlocked()?;
            require_json_active(&connection)?;
            let before = self.repository.load().map_err(StoreError::Repository)?;
            if before.revision != expected_revision {
                return Err(StoreError::RevisionConflict {
                    expected: expected_revision,
                    actual: before.revision,
                });
            }
            let snapshot = self
                .repository
                .mutate(expected_revision, move |workspace| {
                    apply_mutation(workspace, mutation)
                })
                .map_err(|error| {
                    map_repository_error(&self.repository, Some(expected_revision), error)
                })?;
            Ok(LoadedWorkspace {
                snapshot,
                connection,
            })
        })
    }
}

fn map_repository_error(
    repository: &WorkspaceRepository,
    expected_revision: Option<u64>,
    error: String,
) -> StoreError {
    match (error.contains("其他窗口更新"), expected_revision) {
        (true, Some(expected)) => {
            let actual = repository
                .load()
                .map(|snapshot| snapshot.revision)
                .unwrap_or(expected);
            StoreError::RevisionConflict { expected, actual }
        }
        _ => StoreError::Repository(error),
    }
}

fn require_json_active(snapshot: &ConnectionSnapshot) -> Result<(), StoreError> {
    match &snapshot.connection {
        StorageConnection::JsonActive => Ok(()),
        state @ (StorageConnection::MigrationLocked { .. }
        | StorageConnection::VaultReady { .. }) => {
            Err(StoreError::WriteLocked(Box::new(state.clone())))
        }
        StorageConnection::VaultActive { vault_path, .. } => {
            Err(StoreError::VaultUnavailable(vault_path.clone()))
        }
        StorageConnection::RecoveryRequired { reason, .. } => {
            Err(StoreError::RecoveryRequired(reason.clone()))
        }
    }
}

fn apply_mutation(
    workspace: &mut crate::domain::WorkspaceSnapshot,
    mutation: DomainMutation,
) -> Result<(), String> {
    match mutation {
        DomainMutation::CreateProject { name, description } => {
            workspace.create_project(name, description)?;
        }
        DomainMutation::CreateNote {
            project_id,
            parent_id,
            kind,
            title,
        } => {
            workspace.create_note(project_id, parent_id, kind, title)?;
        }
        DomainMutation::UpdateNote {
            note_id,
            title,
            content,
        } => workspace.update_note(&note_id, title, content)?,
        DomainMutation::CreateGoal {
            project_id,
            title,
            goal_type,
            current_value,
            target_value,
            unit,
            deadline,
            source_note_ids,
        } => {
            workspace.create_goal(
                project_id,
                title,
                goal_type,
                current_value,
                target_value,
                unit,
                deadline,
                source_note_ids,
            )?;
        }
        DomainMutation::UpdateGoal {
            goal_id,
            title,
            current_value,
            target_value,
            unit,
            deadline,
            status,
            source_note_ids,
        } => workspace.update_goal(
            &goal_id,
            title,
            current_value,
            target_value,
            unit,
            deadline,
            status,
            source_note_ids,
        )?,
        DomainMutation::CreateAction {
            project_id,
            goal_id,
            title,
            source_note_ids,
        } => {
            workspace.create_action(project_id, goal_id, title, source_note_ids)?;
        }
        DomainMutation::SetActionStatus { action_id, status } => {
            workspace.set_action_status(&action_id, status)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migration_locked_rejects_business_mutations() {
        let directory = tempfile::tempdir().unwrap();
        ConnectionStore::new(directory.path())
            .compare_and_swap(
                0,
                StorageConnection::MigrationLocked {
                    txid: "tx_1".into(),
                    vault_path: "/tmp/Vault".into(),
                },
            )
            .unwrap();
        let store = JsonWorkspaceStore::new(directory.path());
        assert!(matches!(
            store.mutate(
                0,
                DomainMutation::CreateProject {
                    name: "不得写入".into(),
                    description: String::new(),
                }
            ),
            Err(StoreError::WriteLocked(state))
                if matches!(*state, StorageConnection::MigrationLocked { .. })
        ));
        assert!(matches!(
            store.load(),
            Err(StoreError::WriteLocked(state))
                if matches!(*state, StorageConnection::MigrationLocked { .. })
        ));
        assert!(matches!(
            store.restore_latest_backup(None),
            Err(StoreError::WriteLocked(state))
                if matches!(*state, StorageConnection::MigrationLocked { .. })
        ));
    }

    #[test]
    fn adapter_preserves_repository_compare_and_swap() {
        let directory = tempfile::tempdir().unwrap();
        let store = JsonWorkspaceStore::new(directory.path());
        let saved = store
            .mutate(
                0,
                DomainMutation::CreateProject {
                    name: "第一个项目".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        assert_eq!(saved.snapshot.revision, 1);
        assert!(matches!(
            store.mutate(
                0,
                DomainMutation::CreateProject {
                    name: "陈旧写入".into(),
                    description: String::new(),
                }
            ),
            Err(StoreError::RevisionConflict {
                expected: 0,
                actual: 1
            })
        ));
        let loaded = store.load().unwrap();
        assert_eq!(loaded.snapshot.revision, 1);
        assert_eq!(loaded.snapshot.projects.len(), 1);
    }

    #[test]
    fn backup_restore_preserves_revision_compare_and_swap() {
        let directory = tempfile::tempdir().unwrap();
        let store = JsonWorkspaceStore::new(directory.path());
        store
            .mutate(
                0,
                DomainMutation::CreateProject {
                    name: "第一个项目".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        store
            .mutate(
                1,
                DomainMutation::CreateProject {
                    name: "第二个项目".into(),
                    description: String::new(),
                },
            )
            .unwrap();

        assert!(matches!(
            store.restore_latest_backup(Some(1)),
            Err(StoreError::RevisionConflict {
                expected: 1,
                actual: 2
            })
        ));
        let restored = store.restore_latest_backup(Some(2)).unwrap();
        assert_eq!(restored.snapshot.revision, 3);
        assert_eq!(restored.snapshot.projects.len(), 1);
    }
}
