use super::{
    attachment::{recover_attachment_imports, verify_attachments_at_root},
    connection::{ConnectionSnapshot, ConnectionStore, StorageConnection},
    document::{ManagedDocument, ManagedEntity, ManagedSchema},
    json_store::apply_domain_mutation,
    transaction::{
        apply_file_transaction_guarded, ensure_no_unfinished_transactions_guarded,
        managed_document_paths, managed_generation, with_guard, FileChange, MutationResult,
        VaultTransactionGuard,
    },
    DomainMutation, LoadedWorkspace, StoreError, StoreNotice, StoreToken, WorkspaceStore,
};
use crate::{
    domain::{
        touch, Action, CardCandidate, Goal, JournalEntry, KnowledgeCard, Note, Project,
        ReviewEntry, WorkspaceSnapshot,
    },
    vault::{baseline_file, rebuild_workspace, safe_slug, FileBaseline, VaultRoot},
};
use serde::Serialize;
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};
use ulid::Ulid;

const WORKSPACE_PATH: &str = "00-系统/LifeOS/workspace.md";

pub struct VaultWorkspaceStore {
    app_data_dir: PathBuf,
    connection: ConnectionStore,
    root: VaultRoot,
    candidate_base: PathBuf,
}

struct IndexedDocument {
    baseline: FileBaseline,
    document: ManagedDocument,
}

struct CandidateDirectory(PathBuf);

impl Drop for CandidateDirectory {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

impl VaultWorkspaceStore {
    pub fn new(app_data_dir: &Path, vault_path: &Path) -> Result<Self, StoreError> {
        let root = VaultRoot::open(vault_path).map_err(StoreError::VaultUnavailable)?;
        Ok(Self {
            app_data_dir: app_data_dir.to_path_buf(),
            connection: ConnectionStore::new(app_data_dir),
            root,
            candidate_base: app_data_dir.join("lifeos-vault-candidates"),
        })
    }

    fn load_unlocked(
        &self,
        guard: &VaultTransactionGuard<'_>,
        connection: ConnectionSnapshot,
    ) -> Result<LoadedWorkspace, StoreError> {
        self.stable_current(guard, connection, false, || {})
            .map(|(loaded, _)| loaded)
    }

    fn stable_current(
        &self,
        guard: &VaultTransactionGuard<'_>,
        connection: ConnectionSnapshot,
        include_index: bool,
        after_index: impl FnOnce(),
    ) -> Result<(LoadedWorkspace, HashMap<String, IndexedDocument>), StoreError> {
        self.require_active_connection(&connection)?;
        ensure_no_unfinished_transactions_guarded(guard).map_err(StoreError::RecoveryRequired)?;
        let generation_before = managed_generation(&self.root).map_err(StoreError::Repository)?;
        let snapshot = rebuild_workspace(&self.root).map_err(StoreError::Repository)?;
        recover_attachment_imports(
            &self.app_data_dir,
            &connection.connection,
            &snapshot.attachments,
        )?;
        verify_attachments_at_root(self.root.path(), &snapshot.attachments)?;
        self.require_workspace_id(&connection, &snapshot)?;
        let index = if include_index {
            self.index_documents()?
        } else {
            HashMap::new()
        };
        after_index();
        let generation_after = managed_generation(&self.root).map_err(StoreError::Repository)?;
        if generation_before != generation_after {
            return Err(StoreError::GenerationConflict {
                expected: generation_before,
                actual: generation_after,
            });
        }
        let token = StoreToken {
            workspace_revision: snapshot.revision,
            generation_sha256: generation_after,
        };
        Ok((
            LoadedWorkspace {
                snapshot,
                connection,
                token,
                notices: Vec::new(),
            },
            index,
        ))
    }

    fn require_active_connection(&self, snapshot: &ConnectionSnapshot) -> Result<(), StoreError> {
        match &snapshot.connection {
            StorageConnection::VaultActive { vault_path, .. } => {
                let configured = Path::new(vault_path)
                    .canonicalize()
                    .map_err(|error| StoreError::VaultUnavailable(error.to_string()))?;
                if configured != self.root.path() {
                    return Err(StoreError::RecoveryRequired(
                        "VaultActive 路径与当前 canonical VaultRoot 不一致".into(),
                    ));
                }
                Ok(())
            }
            state @ (StorageConnection::MigrationLocked { .. }
            | StorageConnection::ContinueInProgress { .. }
            | StorageConnection::RollbackInProgress { .. }
            | StorageConnection::VaultReady { .. }) => {
                Err(StoreError::WriteLocked(Box::new(state.clone())))
            }
            StorageConnection::RecoveryRequired { reason, .. } => {
                Err(StoreError::RecoveryRequired(reason.clone()))
            }
            StorageConnection::JsonActive => Err(StoreError::VaultUnavailable(
                "当前连接仍为 JsonActive".into(),
            )),
        }
    }

    fn require_workspace_id(
        &self,
        connection: &ConnectionSnapshot,
        workspace: &WorkspaceSnapshot,
    ) -> Result<(), StoreError> {
        let StorageConnection::VaultActive { workspace_id, .. } = &connection.connection else {
            return Err(StoreError::VaultUnavailable("连接不是 VaultActive".into()));
        };
        if workspace_id == &workspace.id {
            Ok(())
        } else {
            Err(StoreError::RecoveryRequired(format!(
                "Vault workspace_id 不一致：连接 {workspace_id}，文件 {}",
                workspace.id
            )))
        }
    }

    fn index_documents(&self) -> Result<HashMap<String, IndexedDocument>, StoreError> {
        let mut index = HashMap::new();
        for relative in managed_document_paths(&self.root).map_err(StoreError::Repository)? {
            let baseline =
                baseline_file(&self.root, Path::new(&relative)).map_err(StoreError::Repository)?;
            let document =
                ManagedDocument::from_baseline(&baseline).map_err(StoreError::Repository)?;
            if index
                .insert(
                    document.lifeos_id.clone(),
                    IndexedDocument { baseline, document },
                )
                .is_some()
            {
                return Err(StoreError::Repository("Vault 受管文档 ID 重复".into()));
            }
        }
        Ok(index)
    }

    fn build_changes(
        &self,
        before: &WorkspaceSnapshot,
        after: &WorkspaceSnapshot,
        index: &HashMap<String, IndexedDocument>,
    ) -> Result<Vec<FileChange>, StoreError> {
        let mut changes = Vec::new();
        let workspace = index
            .get(&before.id)
            .ok_or_else(|| StoreError::Repository("缺少 workspace 受管文档".into()))?;
        if workspace.document.schema != ManagedSchema::Workspace
            || workspace.baseline.relative_path != WORKSPACE_PATH
        {
            return Err(StoreError::RecoveryRequired(
                "workspace.md 缺失或物理路径不符合受管约定".into(),
            ));
        }
        changes.push(existing_change(
            workspace,
            workspace
                .document
                .patch(ManagedEntity::Workspace(after))
                .map_err(StoreError::Repository)?,
        ));

        append_entity_changes(&mut changes, before, after, index, &self.root)?;
        Ok(changes)
    }

    fn validate_candidate(
        &self,
        target: &WorkspaceSnapshot,
        index: &HashMap<String, IndexedDocument>,
        changes: &[FileChange],
    ) -> Result<(), StoreError> {
        fs::create_dir_all(&self.candidate_base)
            .map_err(|error| StoreError::Io(error.to_string()))?;
        let path = self.candidate_base.join(Ulid::new().to_string());
        fs::create_dir(&path).map_err(|error| StoreError::Io(error.to_string()))?;
        let _cleanup = CandidateDirectory(path.clone());
        let candidate = VaultRoot::open(&path).map_err(StoreError::Repository)?;
        let replacements = changes
            .iter()
            .map(|change| (change.path.as_str(), change.new_content.as_str()))
            .collect::<HashMap<_, _>>();
        for item in index.values() {
            let relative = item.baseline.relative_path.as_str();
            let content = replacements
                .get(relative)
                .copied()
                .unwrap_or(&item.baseline.content);
            write_candidate(&candidate, relative, content)?;
        }
        for change in changes.iter().filter(|change| change.old_content.is_none()) {
            write_candidate(&candidate, &change.path, &change.new_content)?;
        }
        let rebuilt = rebuild_workspace(&candidate).map_err(StoreError::Repository)?;
        if normalized(&rebuilt)? != normalized(target)? {
            return Err(StoreError::Repository(
                "候选 Vault 重建结果与目标 WorkspaceSnapshot 不一致".into(),
            ));
        }
        Ok(())
    }
}

impl WorkspaceStore for VaultWorkspaceStore {
    fn load(&self) -> Result<LoadedWorkspace, StoreError> {
        self.connection.with_exclusive(|connection_store| {
            let connection = connection_store.load_unlocked()?;
            with_guard(&self.root, |guard| self.load_unlocked(guard, connection))
                .map_err(StoreError::StorageLocked)?
        })
    }

    fn restore_latest_backup(
        &self,
        _expected_token: Option<StoreToken>,
    ) -> Result<LoadedWorkspace, StoreError> {
        Err(StoreError::UnsupportedOperation(
            "Vault 模式不能恢复 JSON 备份；请使用 Vault 事务恢复".into(),
        ))
    }

    fn mutate(
        &self,
        expected_token: StoreToken,
        mutation: DomainMutation,
    ) -> Result<LoadedWorkspace, StoreError> {
        self.connection.with_exclusive(|connection_store| {
            let connection = connection_store.load_unlocked()?;
            with_guard(&self.root, |guard| {
                let (current, index) =
                    self.stable_current(guard, connection.clone(), true, || {})?;
                validate_store_token(&expected_token, &current.token)?;
                let mut target = current.snapshot.clone();
                apply_domain_mutation(&mut target, mutation).map_err(StoreError::Validation)?;
                touch(&mut target);
                target.validate().map_err(StoreError::Validation)?;
                let changes = self.build_changes(&current.snapshot, &target, &index)?;
                self.validate_candidate(&target, &index, &changes)?;
                let committed = apply_file_transaction_guarded(
                    guard,
                    &expected_token.generation_sha256,
                    changes,
                )
                .map_err(StoreError::Repository)?;
                let notices = mutation_notices(&committed);
                Ok(LoadedWorkspace {
                    snapshot: target.clone(),
                    connection,
                    token: StoreToken {
                        workspace_revision: target.revision,
                        generation_sha256: committed.generation,
                    },
                    notices,
                })
            })
            .map_err(StoreError::StorageLocked)?
        })
    }
}

fn mutation_notices(result: &MutationResult) -> Vec<StoreNotice> {
    if !result.cleanup_pending {
        return Vec::new();
    }
    vec![StoreNotice::CommittedPendingCleanup {
        txid: result.txid.clone(),
        warning: result
            .warning
            .clone()
            .unwrap_or_else(|| "事务已提交，但清理仍待恢复".into()),
    }]
}

fn validate_store_token(expected: &StoreToken, actual: &StoreToken) -> Result<(), StoreError> {
    if expected.workspace_revision != actual.workspace_revision {
        return Err(StoreError::RevisionConflict {
            expected: expected.workspace_revision,
            actual: actual.workspace_revision,
        });
    }
    if expected.generation_sha256 != actual.generation_sha256 {
        return Err(StoreError::GenerationConflict {
            expected: expected.generation_sha256.clone(),
            actual: actual.generation_sha256.clone(),
        });
    }
    Ok(())
}

fn existing_change(indexed: &IndexedDocument, new_content: String) -> FileChange {
    FileChange {
        path: indexed.baseline.relative_path.clone(),
        old_sha256: Some(indexed.baseline.sha256.clone()),
        old_content: Some(indexed.baseline.content.clone()),
        new_content,
    }
}

fn append_entity_changes(
    changes: &mut Vec<FileChange>,
    before: &WorkspaceSnapshot,
    after: &WorkspaceSnapshot,
    index: &HashMap<String, IndexedDocument>,
    root: &VaultRoot,
) -> Result<(), StoreError> {
    for project in &after.projects {
        if changed_or_new(&before.projects, &project.id, project)? {
            push_project(changes, after, project, index, root)?;
        }
    }
    for note in &after.notes {
        if changed_or_new(&before.notes, &note.id, note)? {
            push_note(changes, after, note, index, root)?;
        }
    }
    for goal in &after.goals {
        if changed_or_new(&before.goals, &goal.id, goal)? {
            push_goal(changes, after, goal, index, root)?;
        }
    }
    for action in &after.actions {
        if changed_or_new(&before.actions, &action.id, action)? {
            push_action(changes, after, action, index, root)?;
        }
    }
    for entry in &after.journal_entries {
        if changed_or_new(&before.journal_entries, &entry.id, entry)? {
            push_journal(changes, after, entry, index, root)?;
        }
    }
    for review in &after.review_entries {
        if changed_or_new(&before.review_entries, &review.id, review)? {
            push_review(changes, after, review, index, root)?;
        }
    }
    for candidate in &after.card_candidates {
        if changed_or_new(&before.card_candidates, &candidate.id, candidate)? {
            push_card_candidate(changes, after, candidate, index, root)?;
        }
    }
    for card in &after.knowledge_cards {
        if changed_or_new(&before.knowledge_cards, &card.id, card)? {
            push_knowledge_card(changes, after, card, index, root)?;
        }
    }
    Ok(())
}

fn changed_or_new<T: Serialize + EntityId>(
    before: &[T],
    id: &str,
    after: &T,
) -> Result<bool, StoreError> {
    let Some(old) = before.iter().find(|item| item.entity_id() == id) else {
        return Ok(true);
    };
    let old =
        serde_json::to_value(old).map_err(|error| StoreError::Repository(error.to_string()))?;
    let new =
        serde_json::to_value(after).map_err(|error| StoreError::Repository(error.to_string()))?;
    Ok(old != new)
}

trait EntityId {
    fn entity_id(&self) -> &str;
}

impl EntityId for Project {
    fn entity_id(&self) -> &str {
        &self.id
    }
}
impl EntityId for Note {
    fn entity_id(&self) -> &str {
        &self.id
    }
}
impl EntityId for Goal {
    fn entity_id(&self) -> &str {
        &self.id
    }
}
impl EntityId for Action {
    fn entity_id(&self) -> &str {
        &self.id
    }
}
impl EntityId for JournalEntry {
    fn entity_id(&self) -> &str {
        &self.id
    }
}
impl EntityId for ReviewEntry {
    fn entity_id(&self) -> &str {
        &self.id
    }
}
impl EntityId for CardCandidate {
    fn entity_id(&self) -> &str {
        &self.id
    }
}
impl EntityId for KnowledgeCard {
    fn entity_id(&self) -> &str {
        &self.id
    }
}

fn push_project(
    changes: &mut Vec<FileChange>,
    after: &WorkspaceSnapshot,
    item: &Project,
    index: &HashMap<String, IndexedDocument>,
    _root: &VaultRoot,
) -> Result<(), StoreError> {
    push_entity(
        changes,
        after,
        index.get(&item.id),
        ManagedEntity::Project(item),
        || {
            Ok(format!(
                "02-项目/{}--{}/项目.md",
                safe_slug(&item.name),
                item.id
            ))
        },
    )
}

fn project_directory(
    index: &HashMap<String, IndexedDocument>,
    project_id: &str,
) -> Result<PathBuf, StoreError> {
    let project = index
        .get(project_id)
        .ok_or_else(|| StoreError::Repository("项目文档索引缺失".into()))?;
    Path::new(&project.baseline.relative_path)
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| StoreError::Repository("项目文档路径无父级".into()))
}

fn push_note(
    changes: &mut Vec<FileChange>,
    after: &WorkspaceSnapshot,
    item: &Note,
    index: &HashMap<String, IndexedDocument>,
    _root: &VaultRoot,
) -> Result<(), StoreError> {
    push_entity(
        changes,
        after,
        index.get(&item.id),
        ManagedEntity::Note {
            workspace_id: &after.id,
            note: item,
        },
        || {
            let parent = if let Some(parent_id) = &item.parent_id {
                let parent = index
                    .get(parent_id)
                    .ok_or_else(|| StoreError::Repository("父笔记实际路径缺失".into()))?;
                Path::new(&parent.baseline.relative_path)
                    .parent()
                    .map(Path::to_path_buf)
                    .ok_or_else(|| StoreError::Repository("父笔记路径无父级".into()))?
            } else {
                project_directory(index, &item.project_id)?.join("笔记")
            };
            let stem = format!("{}--{}", safe_slug(&item.title), item.id);
            Ok(if item.kind == "folder" {
                parent.join(stem).join("_目录.md")
            } else {
                parent.join(format!("{stem}.md"))
            }
            .to_string_lossy()
            .into_owned())
        },
    )
}

fn push_goal(
    changes: &mut Vec<FileChange>,
    after: &WorkspaceSnapshot,
    item: &Goal,
    index: &HashMap<String, IndexedDocument>,
    _root: &VaultRoot,
) -> Result<(), StoreError> {
    push_entity(
        changes,
        after,
        index.get(&item.id),
        ManagedEntity::Goal {
            workspace_id: &after.id,
            goal: item,
        },
        || {
            Ok(project_directory(index, &item.project_id)?
                .join("目标")
                .join(format!("{}--{}.md", safe_slug(&item.title), item.id))
                .to_string_lossy()
                .into_owned())
        },
    )
}

fn push_action(
    changes: &mut Vec<FileChange>,
    after: &WorkspaceSnapshot,
    item: &Action,
    index: &HashMap<String, IndexedDocument>,
    _root: &VaultRoot,
) -> Result<(), StoreError> {
    push_entity(
        changes,
        after,
        index.get(&item.id),
        ManagedEntity::Action {
            workspace_id: &after.id,
            action: item,
        },
        || {
            Ok(project_directory(index, &item.project_id)?
                .join("行动")
                .join(format!("{}--{}.md", safe_slug(&item.title), item.id))
                .to_string_lossy()
                .into_owned())
        },
    )
}

fn push_journal(
    changes: &mut Vec<FileChange>,
    after: &WorkspaceSnapshot,
    entry: &JournalEntry,
    index: &HashMap<String, IndexedDocument>,
    _root: &VaultRoot,
) -> Result<(), StoreError> {
    push_entity(
        changes,
        after,
        index.get(&entry.id),
        ManagedEntity::Journal {
            workspace_id: &after.id,
            entry,
        },
        || {
            Ok(format!(
                "日记/{}/{}/{}.md",
                &entry.date[..4],
                &entry.date[5..7],
                entry.date
            ))
        },
    )
}

fn push_card_candidate(
    changes: &mut Vec<FileChange>,
    after: &WorkspaceSnapshot,
    candidate: &CardCandidate,
    index: &HashMap<String, IndexedDocument>,
    _root: &VaultRoot,
) -> Result<(), StoreError> {
    push_entity(
        changes,
        after,
        index.get(&candidate.id),
        ManagedEntity::CardCandidate {
            workspace_id: &after.id,
            candidate,
        },
        || Ok(format!("10-卡片盒/候选卡片/{}.md", candidate.id)),
    )
}

fn push_review(
    changes: &mut Vec<FileChange>,
    after: &WorkspaceSnapshot,
    review: &ReviewEntry,
    index: &HashMap<String, IndexedDocument>,
    _root: &VaultRoot,
) -> Result<(), StoreError> {
    push_entity(
        changes,
        after,
        index.get(&review.id),
        ManagedEntity::Review {
            workspace_id: &after.id,
            entry: review,
        },
        || {
            let month = review
                .period_start
                .get(..7)
                .ok_or_else(|| StoreError::Repository("复盘开始日期无效".into()))?;
            match review.scope.as_str() {
                "monthly" => Ok(format!("复盘/月度/{month}--{}.md", review.id)),
                "project" => Ok(format!(
                    "复盘/项目/{}/{month}--{}.md",
                    review
                        .project_id
                        .as_deref()
                        .ok_or_else(|| StoreError::Repository("项目复盘缺少项目".into()))?,
                    review.id
                )),
                _ => Err(StoreError::Repository("复盘范围无效".into())),
            }
        },
    )
}

fn push_knowledge_card(
    changes: &mut Vec<FileChange>,
    after: &WorkspaceSnapshot,
    card: &KnowledgeCard,
    index: &HashMap<String, IndexedDocument>,
    _root: &VaultRoot,
) -> Result<(), StoreError> {
    let folder = match card.r#type.as_str() {
        "viewpoint" => "观点卡片",
        "concept" => "概念卡片",
        "method" => "方法卡片",
        _ => return Err(StoreError::Repository("卡片类型无效".into())),
    };
    push_entity(
        changes,
        after,
        index.get(&card.id),
        ManagedEntity::KnowledgeCard {
            workspace_id: &after.id,
            card,
        },
        || {
            Ok(format!(
                "10-卡片盒/{folder}/{}--{}.md",
                safe_slug(&card.title),
                card.id
            ))
        },
    )
}

fn push_entity(
    changes: &mut Vec<FileChange>,
    after: &WorkspaceSnapshot,
    existing: Option<&IndexedDocument>,
    entity: ManagedEntity<'_>,
    new_path: impl FnOnce() -> Result<String, StoreError>,
) -> Result<(), StoreError> {
    if let Some(existing) = existing {
        let pending = existing
            .document
            .patch(entity)
            .map_err(StoreError::Repository)?;
        changes.push(existing_change(existing, pending));
    } else {
        let path = new_path()?;
        let document =
            ManagedDocument::new(&path, after, entity).map_err(StoreError::Repository)?;
        changes.push(FileChange {
            path,
            old_sha256: None,
            old_content: None,
            new_content: document.original_content().into(),
        });
    }
    Ok(())
}

fn write_candidate(root: &VaultRoot, relative: &str, content: &str) -> Result<(), StoreError> {
    let path = root
        .safe_path(Path::new(relative))
        .map_err(StoreError::Repository)?;
    fs::create_dir_all(
        path.parent()
            .ok_or_else(|| StoreError::Io("候选路径无父级".into()))?,
    )
    .map_err(|error| StoreError::Io(error.to_string()))?;
    fs::write(path, content).map_err(|error| StoreError::Io(error.to_string()))
}

fn normalized(snapshot: &WorkspaceSnapshot) -> Result<serde_json::Value, StoreError> {
    let mut snapshot = snapshot.clone();
    snapshot.projects.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.notes.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.goals.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.actions.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.journal_entries.sort_by(|a, b| a.date.cmp(&b.date));
    snapshot.review_entries.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.card_candidates.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.knowledge_cards.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.attachments.sort_by(|a, b| a.id.cmp(&b.id));
    serde_json::to_value(snapshot).map_err(|error| StoreError::Repository(error.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        storage::{
            connection::VerifiedVaultActivation,
            transaction::{apply_file_transaction, ensure_no_unfinished_transactions},
        },
        vault::{apply_json_to_vault, decode_markdown, encode_markdown},
    };
    use std::{cell::RefCell, collections::BTreeMap};

    struct Fixture {
        _directory: tempfile::TempDir,
        app_data: PathBuf,
        vault_path: PathBuf,
        store: VaultWorkspaceStore,
        project_id: String,
        note_id: String,
        goal_id: String,
        action_id: String,
    }

    fn fixture(activate: bool) -> Fixture {
        let directory = tempfile::tempdir().unwrap();
        let app_data = directory.path().join("AppData");
        let vault_path = directory.path().join("Vault");
        fs::create_dir_all(&app_data).unwrap();
        fs::create_dir(&vault_path).unwrap();
        let mut snapshot = WorkspaceSnapshot::default();
        let project_id = snapshot
            .create_project("主项目".into(), "项目正文".into())
            .unwrap();
        let note_id = snapshot
            .create_note(project_id.clone(), None, "document".into(), "主笔记".into())
            .unwrap();
        snapshot
            .update_note(&note_id, "主笔记".into(), "笔记正文".into())
            .unwrap();
        let goal_id = snapshot
            .create_goal(
                project_id.clone(),
                "主目标".into(),
                "numeric".into(),
                Some(1.0),
                Some(10.0),
                Some("次".into()),
                None,
                vec![note_id.clone()],
            )
            .unwrap();
        let action_id = snapshot
            .create_action(
                project_id.clone(),
                Some(goal_id.clone()),
                "主行动".into(),
                vec![note_id.clone()],
            )
            .unwrap();
        let source = directory.path().join("source.json");
        fs::write(&source, serde_json::to_vec_pretty(&snapshot).unwrap()).unwrap();
        let root = VaultRoot::open(&vault_path).unwrap();
        apply_json_to_vault(&root, &source).unwrap();
        if activate {
            activate_connection(&app_data, &root, &snapshot.id);
        }
        let store = VaultWorkspaceStore::new(&app_data, &vault_path).unwrap();
        Fixture {
            _directory: directory,
            app_data,
            vault_path,
            store,
            project_id,
            note_id,
            goal_id,
            action_id,
        }
    }

    fn activate_connection(app_data: &Path, root: &VaultRoot, workspace_id: &str) {
        let connection = ConnectionStore::new(app_data);
        let vault_path = root.path().to_string_lossy().into_owned();
        connection
            .compare_and_swap(
                0,
                StorageConnection::MigrationLocked {
                    txid: "tx_1".into(),
                    vault_path: vault_path.clone(),
                },
            )
            .unwrap();
        let claimed = connection.claim_migration_continue(1, "tx_1").unwrap();
        connection
            .compare_and_swap(
                claimed.generation,
                StorageConnection::VaultReady {
                    txid: "tx_1".into(),
                    vault_path: vault_path.clone(),
                    workspace_id: workspace_id.into(),
                    source_sha256: "source".into(),
                    connection_sha256: "connection".into(),
                    managed_generation_sha256: "managed".into(),
                    normalized_snapshot_sha256: "snapshot".into(),
                },
            )
            .unwrap();
        connection
            .complete_vault_activation(
                3,
                "tx_1",
                VerifiedVaultActivation {
                    vault_path,
                    workspace_id: workspace_id.into(),
                    source_sha256: "source".into(),
                    connection_sha256: "connection".into(),
                    managed_generation_sha256: "managed".into(),
                    normalized_snapshot_sha256: "snapshot".into(),
                },
            )
            .unwrap();
    }

    fn managed_contents(store: &VaultWorkspaceStore) -> BTreeMap<String, Vec<u8>> {
        managed_document_paths(&store.root)
            .unwrap()
            .into_iter()
            .map(|path| {
                let bytes = fs::read(store.root.safe_path(Path::new(&path)).unwrap()).unwrap();
                (path, bytes)
            })
            .collect()
    }

    fn mutate_and_assert_two(
        store: &VaultWorkspaceStore,
        token: StoreToken,
        mutation: DomainMutation,
    ) -> LoadedWorkspace {
        let before = managed_contents(store);
        let saved = store.mutate(token, mutation).unwrap();
        let after = managed_contents(store);
        let changed = before
            .keys()
            .chain(after.keys())
            .collect::<std::collections::HashSet<_>>()
            .into_iter()
            .filter(|path| before.get(*path) != after.get(*path))
            .count();
        assert_eq!(changed, 2);
        saved
    }

    #[test]
    fn business_mutations_change_expected_documents_and_restart_consistently() {
        let fixture = fixture(true);
        let mut loaded = fixture.store.load().unwrap();
        loaded = mutate_and_assert_two(
            &fixture.store,
            loaded.token,
            DomainMutation::CreateProject {
                name: "新增项目".into(),
                description: String::new(),
            },
        );
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveWorkflow {
                    workflow_id: None,
                    name: "项目流程".into(),
                    stages: vec![
                        crate::domain::WorkflowStageDraft {
                            id: None,
                            name: "准备".into(),
                            tone: "neutral".into(),
                        },
                        crate::domain::WorkflowStageDraft {
                            id: None,
                            name: "执行".into(),
                            tone: "sage".into(),
                        },
                    ],
                },
            )
            .unwrap();
        let workflow = loaded.snapshot.workflows[0].clone();
        loaded = mutate_and_assert_two(
            &fixture.store,
            loaded.token,
            DomainMutation::ApplyWorkflow {
                project_id: fixture.project_id.clone(),
                workflow_id: Some(workflow.id),
                stage_id: Some(workflow.stages[0].id.clone()),
            },
        );
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::CreateTimePlan {
                    title: "时间计划".into(),
                    action_id: Some(fixture.action_id.clone()),
                    project_id: Some(fixture.project_id.clone()),
                    start_at: "2026-08-04T09:00:00+08:00".into(),
                    end_at: "2026-08-04T10:00:00+08:00".into(),
                },
            )
            .unwrap();
        let plan_id = loaded.snapshot.time_plans[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::RecordTimeSession {
                    title: "估算补录".into(),
                    action_id: None,
                    plan_id: None,
                    project_id: Some(fixture.project_id.clone()),
                    date: "2026-08-04".into(),
                    start_at: None,
                    end_at: None,
                    duration_minutes: Some(20),
                    precision: "approximate".into(),
                    capture_mode: "backfill".into(),
                    note: None,
                },
            )
            .unwrap();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::StartTimer {
                    title: "实时计时".into(),
                    action_id: Some(fixture.action_id.clone()),
                    plan_id: Some(plan_id),
                    project_id: Some(fixture.project_id.clone()),
                    date: "2026-08-04".into(),
                },
            )
            .unwrap();
        let timer_id = loaded
            .snapshot
            .time_sessions
            .iter()
            .find(|item| item.capture_mode == "timer" && item.end_at.is_none())
            .unwrap()
            .id
            .clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::FinishActionExecution {
                    action_id: fixture.action_id.clone(),
                    session_id: Some(timer_id),
                },
            )
            .unwrap();
        let credit_id = loaded
            .snapshot
            .finance_accounts
            .iter()
            .find(|item| item.r#type == "credit")
            .unwrap()
            .id
            .clone();
        let expense_category_id = loaded
            .snapshot
            .finance_categories
            .iter()
            .find(|item| item.kind == "expense")
            .unwrap()
            .id
            .clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveProjectBudget {
                    budget_id: None,
                    project_id: fixture.project_id.clone(),
                    name: "项目预算".into(),
                    amount_minor: 20_000,
                    category_id: Some(expense_category_id.clone()),
                    start_date: "2026-08-01".into(),
                    end_date: None,
                    status: "active".into(),
                },
            )
            .unwrap();
        let budget_id = loaded.snapshot.project_budgets[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::RecordFinanceTransaction {
                    transaction_type: "expense".into(),
                    occurred_at: "2026-08-04T12:00:00+08:00".into(),
                    amount_minor: 8_000,
                    account_id: credit_id,
                    target_account_id: None,
                    channel: Some("alipay".into()),
                    category_id: Some(expense_category_id),
                    project_id: Some(fixture.project_id.clone()),
                    project_budget_id: Some(budget_id),
                    merchant: Some("测试商户".into()),
                    note: None,
                    linked_transaction_id: None,
                },
            )
            .unwrap();
        let created_project = loaded
            .snapshot
            .projects
            .iter()
            .find(|item| item.name == "新增项目")
            .unwrap();
        let created_project_id = created_project.id.clone();
        assert!(managed_document_paths(&fixture.store.root)
            .unwrap()
            .iter()
            .any(|path| path.contains(&created_project.id) && path.ends_with("项目.md")));
        loaded = mutate_and_assert_two(
            &fixture.store,
            loaded.token,
            DomainMutation::SetProjectStatus {
                project_id: created_project_id,
                status: "archived".into(),
            },
        );
        loaded = mutate_and_assert_two(
            &fixture.store,
            loaded.token,
            DomainMutation::CreateNote {
                project_id: fixture.project_id.clone(),
                parent_id: None,
                kind: "document".into(),
                title: "新增笔记".into(),
            },
        );
        let created_note = loaded
            .snapshot
            .notes
            .iter()
            .find(|item| item.title == "新增笔记")
            .unwrap();
        let project_document = fixture
            .store
            .index_documents()
            .unwrap()
            .get(&fixture.project_id)
            .unwrap()
            .baseline
            .relative_path
            .clone();
        let project_directory = Path::new(&project_document).parent().unwrap();
        assert!(managed_document_paths(&fixture.store.root)
            .unwrap()
            .iter()
            .any(|path| path.starts_with(project_directory.to_str().unwrap())
                && path.contains(&created_note.id)));
        loaded = mutate_and_assert_two(
            &fixture.store,
            loaded.token,
            DomainMutation::UpdateNote {
                note_id: fixture.note_id.clone(),
                title: "重命名但不移动".into(),
                content: "新正文".into(),
            },
        );
        loaded = mutate_and_assert_two(
            &fixture.store,
            loaded.token,
            DomainMutation::CreateGoal {
                project_id: fixture.project_id.clone(),
                title: "新增目标".into(),
                goal_type: "staged".into(),
                current_value: None,
                target_value: None,
                unit: None,
                deadline: None,
                source_note_ids: vec![fixture.note_id.clone()],
            },
        );
        loaded = mutate_and_assert_two(
            &fixture.store,
            loaded.token,
            DomainMutation::UpdateGoal {
                goal_id: fixture.goal_id.clone(),
                title: "主目标更新".into(),
                current_value: Some(2.0),
                target_value: Some(10.0),
                unit: Some("次".into()),
                deadline: None,
                status: "active".into(),
                source_note_ids: vec![fixture.note_id.clone()],
            },
        );
        loaded = mutate_and_assert_two(
            &fixture.store,
            loaded.token,
            DomainMutation::CreateAction {
                project_id: fixture.project_id.clone(),
                goal_id: Some(fixture.goal_id.clone()),
                title: "新增行动".into(),
                source_note_ids: vec![fixture.note_id.clone()],
            },
        );
        loaded = mutate_and_assert_two(
            &fixture.store,
            loaded.token,
            DomainMutation::SetActionStatus {
                action_id: fixture.action_id.clone(),
                status: "in_progress".into(),
            },
        );
        loaded = mutate_and_assert_two(
            &fixture.store,
            loaded.token,
            DomainMutation::ScheduleAction {
                action_id: fixture.action_id.clone(),
                planned_date: Some("2026-08-04".into()),
                core_rank: Some(1),
            },
        );
        let habit = loaded.snapshot.habits[0].clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::RecordHabitLog {
                    habit_id: habit.id.clone(),
                    date: habit.start_date.clone(),
                    status: "completed".into(),
                    note: Some("Vault 重启验证".into()),
                },
            )
            .unwrap();
        let pause_date = (chrono::NaiveDate::parse_from_str(&habit.start_date, "%Y-%m-%d")
            .unwrap()
            + chrono::Duration::days(1))
        .format("%Y-%m-%d")
        .to_string();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SetHabitPaused {
                    habit_id: habit.id,
                    paused: true,
                    date: pause_date,
                },
            )
            .unwrap();
        let mut journal_answers = vec![String::new(); 7];
        journal_answers[0] = "完成 Vault 日记重启验证".into();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveJournalEntry {
                    date: "2026-08-04".into(),
                    mood: Some(4),
                    energy: Some(3),
                    answers: journal_answers,
                },
            )
            .unwrap();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SetJournalStatus {
                    date: "2026-08-04".into(),
                    status: "completed".into(),
                },
            )
            .unwrap();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::CreateCardCandidate {
                    source_journal_id: loaded.snapshot.journal_entries[0].id.clone(),
                    source_prompt_index: 0,
                    source_excerpt: "完成 Vault 日记重启验证".into(),
                    card_type: "viewpoint".into(),
                    title: "Vault 事实应可追溯".into(),
                    content: "正式卡片必须保留日记来源。".into(),
                },
            )
            .unwrap();
        let candidate_id = loaded.snapshot.card_candidates[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::ReviewCardCandidate {
                    candidate_id,
                    decision: "accept".into(),
                    rejection_reason: None,
                },
            )
            .unwrap();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveReviewEntry {
                    review_id: None,
                    scope: "project".into(),
                    period_start: "2026-08-01".into(),
                    period_end: "2026-08-31".into(),
                    project_id: Some(fixture.project_id.clone()),
                    answers: vec![
                        "完成本地闭环".into(),
                        "仍需更多真实数据".into(),
                        "保留人工审核".into(),
                        "继续原生验收".into(),
                    ],
                    source_journal_ids: vec![loaded.snapshot.journal_entries[0].id.clone()],
                    source_note_ids: vec![fixture.note_id.clone()],
                    source_card_ids: vec![loaded.snapshot.knowledge_cards[0].id.clone()],
                },
            )
            .unwrap();
        let review_id = loaded.snapshot.review_entries[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SetReviewStatus {
                    review_id: review_id.clone(),
                    status: "completed".into(),
                },
            )
            .unwrap();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveCreatorContent {
                    content_id: None,
                    project_id: fixture.project_id.clone(),
                    title: "Vault 创作闭环".into(),
                    series: Some("产品实录".into()),
                    theme: None,
                    stage: "ready".into(),
                    sequence_no: Some(45),
                    manuscript_note_id: Some(fixture.note_id.clone()),
                    material_note_ids: vec![],
                },
            )
            .unwrap();
        let creator_content_id = loaded.snapshot.creator_contents[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveCreatorPublication {
                    publication_id: None,
                    content_id: creator_content_id,
                    platform: "douyin".into(),
                    status: "published".into(),
                    title: "Vault 创作闭环".into(),
                    copy: "从母内容到发布数据与下一步行动。".into(),
                    tags: vec!["LifeOS".into()],
                    planned_date: Some("2026-08-04".into()),
                    published_at: Some("2026-08-04T18:00:00+08:00".into()),
                    url: Some("https://example.com/lifeos".into()),
                },
            )
            .unwrap();
        let creator_publication_id = loaded.snapshot.creator_publications[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveCreatorMetric {
                    metric_id: None,
                    publication_id: creator_publication_id,
                    captured_date: "2026-08-05".into(),
                    views: Some(1000),
                    likes: Some(80),
                    comments: Some(8),
                    favorites: Some(12),
                    shares: Some(4),
                    followers_gained: Some(10),
                },
            )
            .unwrap();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveCreatorWeeklyReview {
                    review_id: None,
                    project_id: fixture.project_id.clone(),
                    week_start: "2026-08-03".into(),
                    week_end: "2026-08-09".into(),
                    status: "completed".into(),
                    answers: vec![
                        "完成真实发布".into(),
                        "标题有效".into(),
                        "素材需要补充".into(),
                        "继续验证".into(),
                    ],
                    source_metric_ids: vec![loaded.snapshot.creator_metrics[0].id.clone()],
                    next_action_ids: vec![fixture.action_id.clone()],
                },
            )
            .unwrap();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveExamCampaign {
                    campaign_id: None,
                    project_id: fixture.project_id.clone(),
                    goal_id: Some(fixture.goal_id.clone()),
                    exam_name: "2027 广东省考".into(),
                    exam_date: None,
                    current_phase: "恢复启动".into(),
                    primary_module: "资料分析".into(),
                    status: "active".into(),
                },
            )
            .unwrap();
        let exam_campaign_id = loaded.snapshot.exam_campaigns[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::RecordExamTraining {
                    campaign_id: exam_campaign_id.clone(),
                    date: "2026-08-05".into(),
                    module: "资料分析".into(),
                    submodule: Some("速算".into()),
                    mode: "minimum".into(),
                    duration_minutes: 30,
                    question_count: 5,
                    correct_count: 4,
                    reviewed_mistake_count: 1,
                    bottleneck: Some("分数比较速度慢".into()),
                    note_id: Some(fixture.note_id.clone()),
                },
            )
            .unwrap();
        let exam_training_id = loaded.snapshot.exam_trainings[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveExamMistake {
                    mistake_id: None,
                    campaign_id: exam_campaign_id.clone(),
                    training_id: exam_training_id.clone(),
                    module: "资料分析".into(),
                    question_ref: "题册 01-05".into(),
                    error_cause: "方向判断错误".into(),
                    correct_method: "先定基期方向".into(),
                    status: "pending".into(),
                    redo_date: Some("2026-08-08".into()),
                    note_id: None,
                },
            )
            .unwrap();
        let exam_mistake_id = loaded.snapshot.exam_mistakes[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveExamMockExam {
                    mock_exam_id: None,
                    campaign_id: exam_campaign_id.clone(),
                    name: "恢复阶段诊断 1".into(),
                    date: "2026-08-06".into(),
                    duration_minutes: 40,
                    question_count: 20,
                    correct_count: 15,
                    score: Some(75.0),
                    section_summary: "资料分析速度不足。".into(),
                    next_action_ids: vec![fixture.action_id.clone()],
                },
            )
            .unwrap();
        let exam_mock_id = loaded.snapshot.exam_mock_exams[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveExamReview {
                    review_id: None,
                    campaign_id: exam_campaign_id,
                    scope: "weekly".into(),
                    period_start: "2026-08-03".into(),
                    period_end: "2026-08-09".into(),
                    status: "completed".into(),
                    answers: vec![
                        "完成训练和诊断".into(),
                        "正确率尚可但速度慢".into(),
                        "速算方法不稳定".into(),
                        "重做错题".into(),
                    ],
                    source_training_ids: vec![exam_training_id],
                    source_mistake_ids: vec![exam_mistake_id],
                    source_mock_exam_ids: vec![exam_mock_id],
                    next_action_ids: vec![fixture.action_id.clone()],
                },
            )
            .unwrap();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveBeautyProfile {
                    profile_id: None,
                    project_id: fixture.project_id.clone(),
                    goal_id: Some(fixture.goal_id.clone()),
                    target_weight_kg: 45.0,
                    current_theme: "增重与体态重建".into(),
                    current_stage: "建立真实基线".into(),
                    status: "active".into(),
                },
            )
            .unwrap();
        let beauty_profile_id = loaded.snapshot.beauty_profiles[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveWeightEntry {
                    entry_id: None,
                    profile_id: beauty_profile_id.clone(),
                    date: "2026-08-05".into(),
                    weight_kg: 38.5,
                    appetite: Some(4),
                    energy: Some(3),
                    note: Some("食欲稳定".into()),
                },
            )
            .unwrap();
        let weight_id = loaded.snapshot.weight_entries[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SavePostureItem {
                    item_id: None,
                    profile_id: beauty_profile_id.clone(),
                    name: "头前引".into(),
                    status: "active".into(),
                    current_stage: "建立主观基线".into(),
                    plan: "记录颈肩感受".into(),
                    frequency: "每周 3 次".into(),
                    subjective: Some("久坐后紧张".into()),
                    professional_note: None,
                    assessment_date: None,
                    next_review_date: Some("2026-08-09".into()),
                },
            )
            .unwrap();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::RecordBeautyTraining {
                    profile_id: beauty_profile_id.clone(),
                    date: "2026-08-05".into(),
                    kind: "posture".into(),
                    theme: "颈肩与核心激活".into(),
                    duration_minutes: 35,
                    intensity: Some(3),
                    subjective: Some("训练后更放松".into()),
                    note_id: Some(fixture.note_id.clone()),
                },
            )
            .unwrap();
        let beauty_training_id = loaded.snapshot.beauty_trainings[0].id.clone();
        loaded = fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::SaveBeautyReview {
                    review_id: None,
                    profile_id: beauty_profile_id,
                    period_start: "2026-08-03".into(),
                    period_end: "2026-08-09".into(),
                    status: "completed".into(),
                    answers: vec![
                        "建立体重基线".into(),
                        "完成一次训练".into(),
                        "继续观察久坐紧张".into(),
                        "完成三次训练".into(),
                    ],
                    source_weight_entry_ids: vec![weight_id],
                    source_training_ids: vec![beauty_training_id],
                    source_photo_ids: vec![],
                    next_action_ids: vec![fixture.action_id.clone()],
                },
            )
            .unwrap();
        assert!(fixture
            .vault_path
            .join(format!(
                "10-卡片盒/候选卡片/{}.md",
                loaded.snapshot.card_candidates[0].id
            ))
            .exists());
        assert!(fs::read_dir(fixture.vault_path.join("10-卡片盒/观点卡片"))
            .unwrap()
            .any(|entry| entry
                .unwrap()
                .path()
                .extension()
                .is_some_and(|value| value == "md")));
        assert!(fixture
            .vault_path
            .join("日记/2026/08/2026-08-04.md")
            .exists());
        assert!(fixture
            .vault_path
            .join(format!(
                "复盘/项目/{}/2026-08--{}.md",
                fixture.project_id, review_id
            ))
            .exists());
        let restarted = VaultWorkspaceStore::new(&fixture.app_data, &fixture.vault_path)
            .unwrap()
            .load()
            .unwrap();
        assert_eq!(
            normalized(&restarted.snapshot).unwrap(),
            normalized(&loaded.snapshot).unwrap()
        );
        assert_eq!(restarted.token, loaded.token);
        assert_eq!(restarted.snapshot.project_budgets.len(), 1);
        assert_eq!(restarted.snapshot.finance_transactions.len(), 1);
        assert_eq!(restarted.snapshot.habit_logs.len(), 1);
        assert_eq!(restarted.snapshot.habit_pauses.len(), 1);
        assert_eq!(restarted.snapshot.journal_entries.len(), 1);
        assert_eq!(restarted.snapshot.journal_entries[0].status, "completed");
        assert_eq!(restarted.snapshot.review_entries.len(), 1);
        assert_eq!(restarted.snapshot.review_entries[0].status, "completed");
        assert_eq!(
            restarted.snapshot.review_entries[0].source_note_ids,
            vec![fixture.note_id]
        );
        assert_eq!(restarted.snapshot.card_candidates.len(), 1);
        assert_eq!(restarted.snapshot.knowledge_cards.len(), 1);
        assert_eq!(restarted.snapshot.creator_contents.len(), 1);
        assert_eq!(restarted.snapshot.creator_publications.len(), 1);
        assert_eq!(restarted.snapshot.creator_metrics.len(), 1);
        assert_eq!(restarted.snapshot.creator_weekly_reviews.len(), 1);
        assert_eq!(
            restarted.snapshot.creator_weekly_reviews[0].status,
            "completed"
        );
        assert_eq!(restarted.snapshot.exam_campaigns.len(), 1);
        assert_eq!(restarted.snapshot.exam_phase_plans.len(), 4);
        assert_eq!(restarted.snapshot.exam_trainings.len(), 1);
        assert_eq!(restarted.snapshot.exam_mistakes.len(), 1);
        assert_eq!(restarted.snapshot.exam_mock_exams.len(), 1);
        assert_eq!(restarted.snapshot.exam_reviews[0].status, "completed");
        assert_eq!(restarted.snapshot.beauty_profiles.len(), 1);
        assert_eq!(restarted.snapshot.weight_entries.len(), 1);
        assert_eq!(restarted.snapshot.posture_items.len(), 1);
        assert_eq!(restarted.snapshot.beauty_trainings.len(), 1);
        assert_eq!(restarted.snapshot.beauty_reviews[0].status, "completed");
    }

    #[test]
    fn patch_preserves_unknown_yaml_goal_body_and_ordinary_markdown() {
        let fixture = fixture(true);
        let index = fixture.store.index_documents().unwrap();
        let goal = index.get(&fixture.goal_id).unwrap();
        let (mut fields, _) = decode_markdown(&goal.baseline.content).unwrap();
        fields.insert(
            "plugin_nested".into(),
            yaml_serde::from_str("enabled: true\nlabels: [a, b]").unwrap(),
        );
        let manual = "人工目标正文\n不会被覆盖";
        fs::write(
            fixture
                .store
                .root
                .safe_path(Path::new(&goal.baseline.relative_path))
                .unwrap(),
            encode_markdown(&fields, manual).unwrap(),
        )
        .unwrap();
        let ordinary = fixture
            .store
            .root
            .safe_path(Path::new("ordinary.md"))
            .unwrap();
        fs::write(&ordinary, "# 普通文件\n不变").unwrap();
        let loaded = fixture.store.load().unwrap();
        fixture
            .store
            .mutate(
                loaded.token,
                DomainMutation::UpdateGoal {
                    goal_id: fixture.goal_id.clone(),
                    title: "目标字段更新".into(),
                    current_value: Some(3.0),
                    target_value: Some(10.0),
                    unit: Some("次".into()),
                    deadline: None,
                    status: "active".into(),
                    source_note_ids: vec![fixture.note_id.clone()],
                },
            )
            .unwrap();
        let updated = fixture.store.index_documents().unwrap();
        let goal = updated.get(&fixture.goal_id).unwrap();
        let (updated_fields, body) = decode_markdown(&goal.baseline.content).unwrap();
        assert_eq!(
            updated_fields.get("plugin_nested"),
            fields.get("plugin_nested")
        );
        assert_eq!(body, manual);
        assert_eq!(fs::read_to_string(ordinary).unwrap(), "# 普通文件\n不变");
    }

    #[test]
    fn generation_and_domain_rules_reject_without_partial_writes() {
        let stale_fixture = fixture(true);
        let loaded = stale_fixture.store.load().unwrap();
        let index = stale_fixture.store.index_documents().unwrap();
        let note = index.get(&stale_fixture.note_id).unwrap();
        fs::write(
            stale_fixture
                .store
                .root
                .safe_path(Path::new(&note.baseline.relative_path))
                .unwrap(),
            format!("{}\n", note.baseline.content),
        )
        .unwrap();
        assert!(matches!(
            stale_fixture.store.mutate(
                loaded.token,
                DomainMutation::UpdateNote {
                    note_id: stale_fixture.note_id.clone(),
                    title: "陈旧写".into(),
                    content: String::new(),
                }
            ),
            Err(StoreError::GenerationConflict { .. })
        ));

        let separate = fixture(true);
        let created = separate
            .store
            .mutate(
                separate.store.load().unwrap().token,
                DomainMutation::CreateProject {
                    name: "第二项目".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        let second_project = created
            .snapshot
            .projects
            .iter()
            .find(|item| item.id != separate.project_id)
            .unwrap()
            .id
            .clone();
        let bytes_before = managed_contents(&separate.store);
        assert!(separate
            .store
            .mutate(
                created.token,
                DomainMutation::CreateNote {
                    project_id: second_project,
                    parent_id: Some(separate.note_id.clone()),
                    kind: "document".into(),
                    title: "跨项目".into(),
                }
            )
            .is_err());
        assert_eq!(managed_contents(&separate.store), bytes_before);
    }

    #[test]
    fn connection_state_path_workspace_and_restore_are_gated() {
        let inactive = fixture(false);
        assert!(matches!(
            inactive.store.load(),
            Err(StoreError::VaultUnavailable(_))
        ));
        assert!(matches!(
            inactive.store.restore_latest_backup(None),
            Err(StoreError::UnsupportedOperation(_))
        ));

        let locked = fixture(false);
        ConnectionStore::new(&locked.app_data)
            .compare_and_swap(
                0,
                StorageConnection::MigrationLocked {
                    txid: "tx_locked".into(),
                    vault_path: locked.store.root.path().to_string_lossy().into_owned(),
                },
            )
            .unwrap();
        assert!(matches!(
            locked.store.load(),
            Err(StoreError::WriteLocked(_))
        ));

        let wrong_workspace = fixture(false);
        activate_connection(
            &wrong_workspace.app_data,
            &wrong_workspace.store.root,
            "ws_wrong",
        );
        assert!(matches!(
            wrong_workspace.store.load(),
            Err(StoreError::RecoveryRequired(_))
        ));

        let active = fixture(true);
        let other = active._directory.path().join("OtherVault");
        fs::create_dir(&other).unwrap();
        let mismatched = VaultWorkspaceStore::new(&active.app_data, &other).unwrap();
        assert!(matches!(
            mismatched.load(),
            Err(StoreError::RecoveryRequired(_))
        ));
    }

    #[test]
    fn rebuild_index_and_generation_must_form_one_stable_view() {
        let fixture = fixture(true);
        let connection = fixture.store.connection.load().unwrap();
        let note_path = fixture
            .store
            .index_documents()
            .unwrap()
            .get(&fixture.note_id)
            .unwrap()
            .baseline
            .relative_path
            .clone();
        let absolute = fixture.store.root.safe_path(Path::new(&note_path)).unwrap();
        let result = with_guard(&fixture.store.root, |guard| {
            fixture.store.stable_current(guard, connection, true, || {
                let mut content = fs::read_to_string(&absolute).unwrap();
                content.push('\n');
                fs::write(&absolute, content).unwrap();
            })
        })
        .unwrap();
        assert!(matches!(result, Err(StoreError::GenerationConflict { .. })));
    }

    #[test]
    fn stable_view_guard_rejects_an_aba_transaction_before_it_can_create_a_journal() {
        let fixture = fixture(true);
        let connection = fixture.store.connection.load().unwrap();
        let before = managed_contents(&fixture.store);
        let attempted = RefCell::new(None);

        let stable = with_guard(&fixture.store.root, |guard| {
            fixture.store.stable_current(guard, connection, true, || {
                attempted.replace(Some(apply_file_transaction(
                    &fixture.store.root,
                    "stale-generation",
                    Vec::new(),
                )));
            })
        })
        .unwrap();

        assert!(stable.is_ok());
        let error = attempted.into_inner().unwrap().unwrap_err();
        assert!(error.contains("Vault 正由另一进程写入"));
        assert_eq!(managed_contents(&fixture.store), before);
        assert!(ensure_no_unfinished_transactions(&fixture.store.root).is_ok());
    }

    #[test]
    fn committed_cleanup_warning_is_preserved_as_a_store_notice() {
        let result = MutationResult {
            txid: "tx_pending".into(),
            generation: "generation_after_commit".into(),
            cleanup_pending: true,
            warning: Some("事务已提交，但清理待恢复：测试故障".into()),
        };

        assert_eq!(
            mutation_notices(&result),
            vec![StoreNotice::CommittedPendingCleanup {
                txid: "tx_pending".into(),
                warning: "事务已提交，但清理待恢复：测试故障".into(),
            }]
        );
    }
}
