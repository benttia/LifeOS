//! Byte-level, crash-safe mutation primitives.
//!
//! This engine verifies hashes and managed Markdown syntax only. The VaultStore
//! integration layer remains responsible for rebuilding and validating the
//! complete candidate `WorkspaceSnapshot` before it submits these bytes.

use super::document::ManagedDocument;
use crate::{
    domain::Attachment,
    vault::{decode_markdown, VaultRoot},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
};
use ulid::Ulid;

const VAULT_LOCK: &str = ".lifeos/vault.lock";
const MIGRATION_JOURNAL: &str = ".lifeos/journal";
const MUTATION_JOURNAL: &str = ".lifeos/mutation-journal";
const MUTATION_MANIFEST: &str = ".lifeos/mutation-manifests";
const MUTATION_STAGING: &str = ".lifeos/mutation-staging";
const MUTATION_BACKUP: &str = ".lifeos/mutation-backups";
const WORKSPACE_DOCUMENT: &str = "00-系统/LifeOS/workspace.md";
const ACTIVATION_SEAL: &str = ".lifeos/activation-seal.json";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileChange {
    pub path: String,
    pub old_sha256: Option<String>,
    pub old_content: Option<String>,
    pub new_content: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MutationResult {
    pub txid: String,
    pub generation: String,
    pub cleanup_pending: bool,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MutationRecoveryAction {
    Continue,
    Rollback,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MutationEntry {
    path: String,
    existed: bool,
    old_sha256: Option<String>,
    old_content: Option<String>,
    new_sha256: String,
    new_content: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum JournalState {
    Planned,
    Applying,
    Committed,
    RolledBack,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MutationManifest {
    contract_version: u32,
    txid: String,
    expected_generation: String,
    entries: Vec<MutationEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MutationJournal {
    contract_version: u32,
    txid: String,
    state: JournalState,
    next_index: usize,
    manifest_sha256: String,
    result_generation: Option<String>,
}

struct VaultMutationLock {
    path: PathBuf,
}

/// Capability proving that the caller owns the per-Vault transaction lock.
///
/// The fields stay private so guarded transaction operations cannot be called
/// with a synthetic token. `VaultWorkspaceStore` acquires this only after its
/// storage connection lock, preserving the global storage -> Vault lock order.
pub(crate) struct VaultTransactionGuard<'a> {
    root: &'a VaultRoot,
    _lock: VaultMutationLock,
}

impl<'a> VaultTransactionGuard<'a> {
    pub(crate) fn root(&self) -> &'a VaultRoot {
        self.root
    }
}

impl Drop for VaultMutationLock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FaultPoint {
    AfterManifest,
    AfterPlannedJournal,
    AfterPrepare,
    BeforeRename,
    AfterRename,
    CleanupAfterStaging,
    CleanupAfterBackup,
    CleanupAfterManifest,
}

pub fn managed_generation(root: &VaultRoot) -> Result<String, String> {
    let mut managed = Vec::new();
    collect_markdown(root.path(), root.path(), &mut managed)?;
    collect_attachment_files(root, &mut managed)?;
    managed.sort_by(|left, right| left.0.cmp(&right.0));
    let mut generation = Sha256::new();
    for (path, hash) in managed {
        generation.update(path.as_bytes());
        generation.update([0]);
        generation.update(hash.as_bytes());
        generation.update([0]);
    }
    Ok(format!("{:x}", generation.finalize()))
}

fn collect_attachment_files(
    root: &VaultRoot,
    managed: &mut Vec<(String, String)>,
) -> Result<(), String> {
    let workspace = root.safe_path(Path::new(WORKSPACE_DOCUMENT))?;
    if !workspace.exists() {
        return Ok(());
    }
    let content = fs::read_to_string(&workspace)
        .map_err(|error| format!("无法读取 workspace 附件声明：{error}"))?;
    let (fields, _) = decode_markdown(&content)?;
    let attachments: Vec<Attachment> = match fields.get("attachments") {
        Some(value) => {
            yaml_serde::from_value(value.clone()).map_err(|_| "workspace attachments 字段无效")?
        }
        None => Vec::new(),
    };
    for attachment in attachments {
        let path = root.safe_path(Path::new(&attachment.relative_path))?;
        let metadata = fs::symlink_metadata(&path)
            .map_err(|_| format!("声明的附件缺失：{}", attachment.id))?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err(format!("声明的附件类型不安全：{}", attachment.id));
        }
        let bytes = fs::read(&path).map_err(|error| format!("无法读取声明的附件：{error}"))?;
        let actual = sha256(&bytes);
        if metadata.len() != attachment.byte_size || actual != attachment.sha256 {
            return Err(format!("声明的附件校验失败：{}", attachment.id));
        }
        managed.push((attachment.relative_path, actual));
    }
    Ok(())
}

pub fn managed_document_paths(root: &VaultRoot) -> Result<Vec<String>, String> {
    let mut managed = Vec::new();
    collect_markdown(root.path(), root.path(), &mut managed)?;
    managed.sort_by(|left, right| left.0.cmp(&right.0));
    Ok(managed.into_iter().map(|(path, _)| path).collect())
}

pub fn ensure_no_unfinished_transactions(root: &VaultRoot) -> Result<(), String> {
    reject_migration_journal(root)?;
    validate_journal_directory(root)?;
    let mutation = root.safe_path(Path::new(MUTATION_JOURNAL))?;
    if mutation.exists() && contains_json(&mutation, "mutation journal")? {
        return Err("Vault 存在未完成 mutation journal，必须先恢复".into());
    }
    Ok(())
}

pub(crate) fn ensure_no_unfinished_transactions_guarded(
    guard: &VaultTransactionGuard<'_>,
) -> Result<(), String> {
    ensure_no_unfinished_transactions(guard.root)
}

pub(crate) fn with_guard<T>(
    root: &VaultRoot,
    operation: impl FnOnce(&VaultTransactionGuard<'_>) -> T,
) -> Result<T, String> {
    let lock = acquire_lock(root)?;
    let guard = VaultTransactionGuard { root, _lock: lock };
    Ok(operation(&guard))
}

pub fn apply_file_transaction(
    root: &VaultRoot,
    expected_generation: &str,
    changes: Vec<FileChange>,
) -> Result<MutationResult, String> {
    with_guard(root, |guard| {
        apply_file_transaction_guarded(guard, expected_generation, changes)
    })?
}

pub(crate) fn apply_file_transaction_guarded(
    guard: &VaultTransactionGuard<'_>,
    expected_generation: &str,
    changes: Vec<FileChange>,
) -> Result<MutationResult, String> {
    apply_with_fault_guarded(guard, expected_generation, changes, |_, _| Ok(()))
}

pub fn recover_file_transactions(
    root: &VaultRoot,
    action: MutationRecoveryAction,
) -> Result<Vec<String>, String> {
    let _lock = acquire_lock(root)?;
    reject_migration_journal(root)?;
    validate_journal_directory(root)?;
    garbage_collect_orphan_manifests(root)?;
    let directory = root.safe_path(Path::new(MUTATION_JOURNAL))?;
    if !directory.exists() {
        return Ok(Vec::new());
    }
    let mut journals = Vec::new();
    for entry in
        fs::read_dir(&directory).map_err(|error| format!("无法读取 mutation journal：{error}"))?
    {
        let path = entry
            .map_err(|error| format!("无法读取 mutation journal 条目：{error}"))?
            .path();
        if path
            .extension()
            .is_some_and(|extension| extension == "json")
        {
            journals.push(path);
        }
    }
    journals.sort();
    let mut recovered = Vec::new();
    for path in journals {
        let mut journal: MutationJournal = read_json(&path, "mutation journal")?;
        validate_journal_identity(&path, &journal)?;
        if journal.state == JournalState::Committed {
            let manifest_path = manifest_path(root, &journal.txid)?;
            if manifest_path.exists() {
                let manifest = load_manifest(root, &journal)?;
                validate_committed_entries(root, &manifest)?;
            }
            cleanup(root, &journal.txid, |_, _| Ok(()))?;
            recovered.push(journal.txid);
            continue;
        }
        if journal.state == JournalState::RolledBack {
            cleanup(root, &journal.txid, |_, _| Ok(()))?;
            recovered.push(journal.txid);
            continue;
        }
        let manifest = load_manifest(root, &journal)?;
        match action {
            MutationRecoveryAction::Continue => {
                prepare_durable_files(root, &manifest)?;
                apply_entries(root, &manifest, &mut journal, |_, _| Ok(()))?;
                validate_all_managed_documents(root)?;
                journal.result_generation = Some(managed_generation(root)?);
                journal.state = JournalState::Committed;
                write_journal(root, &journal)?;
            }
            MutationRecoveryAction::Rollback => {
                rollback_entries(root, &manifest)?;
                journal.state = JournalState::RolledBack;
                write_journal(root, &journal)?;
            }
        }
        cleanup(root, &journal.txid, |_, _| Ok(()))?;
        recovered.push(journal.txid);
    }
    Ok(recovered)
}

fn apply_with_fault(
    root: &VaultRoot,
    expected_generation: &str,
    changes: Vec<FileChange>,
    mut fault: impl FnMut(FaultPoint, &str) -> Result<(), String>,
) -> Result<MutationResult, String> {
    with_guard(root, |guard| {
        apply_with_fault_guarded(guard, expected_generation, changes, &mut fault)
    })?
}

fn apply_with_fault_guarded(
    guard: &VaultTransactionGuard<'_>,
    expected_generation: &str,
    changes: Vec<FileChange>,
    mut fault: impl FnMut(FaultPoint, &str) -> Result<(), String>,
) -> Result<MutationResult, String> {
    let root = guard.root;
    validate_journal_directory(root)?;
    garbage_collect_orphan_manifests(root)?;
    reject_unfinished_transactions(root)?;
    let actual_generation = managed_generation(root)?;
    if actual_generation != expected_generation {
        return Err(format!(
            "Vault generation 冲突：期望 {expected_generation}，当前 {actual_generation}"
        ));
    }
    let txid = Ulid::new().to_string();
    let entries = preflight(root, changes)?;
    let manifest = MutationManifest {
        contract_version: 1,
        txid: txid.clone(),
        expected_generation: expected_generation.into(),
        entries,
    };
    let manifest_bytes = serde_json::to_vec_pretty(&manifest)
        .map_err(|error| format!("无法序列化 mutation manifest：{error}"))?;
    let manifest_path = manifest_path(root, &txid)?;
    atomic_write(&manifest_path, &manifest_bytes)?;
    fault(FaultPoint::AfterManifest, &txid)?;
    let mut journal = MutationJournal {
        contract_version: 1,
        txid: txid.clone(),
        state: JournalState::Planned,
        next_index: 0,
        manifest_sha256: sha256(&manifest_bytes),
        result_generation: None,
    };
    write_journal(root, &journal)?;
    fault(FaultPoint::AfterPlannedJournal, &txid)?;
    prepare_durable_files(root, &manifest)?;
    fault(FaultPoint::AfterPrepare, &txid)?;
    apply_entries(root, &manifest, &mut journal, &mut fault)?;
    validate_all_managed_documents(root)?;
    let generation = managed_generation(root)?;
    journal.state = JournalState::Committed;
    journal.result_generation = Some(generation.clone());
    write_journal(root, &journal)?;
    match cleanup(root, &txid, &mut fault) {
        Ok(()) => Ok(MutationResult {
            txid,
            generation,
            cleanup_pending: false,
            warning: None,
        }),
        Err(error) => Ok(MutationResult {
            txid,
            generation,
            cleanup_pending: true,
            warning: Some(format!("事务已提交，但清理待恢复：{error}")),
        }),
    }
}

fn preflight(root: &VaultRoot, changes: Vec<FileChange>) -> Result<Vec<MutationEntry>, String> {
    if changes.is_empty() {
        return Err("多文件事务至少需要一个 FileChange".into());
    }
    let mut paths = HashSet::new();
    let mut entries = Vec::with_capacity(changes.len());
    for change in changes {
        if !paths.insert(change.path.clone()) {
            return Err(format!("事务包含重复路径：{}", change.path));
        }
        if change.path.starts_with(".lifeos/") {
            return Err("事务不能直接修改 .lifeos 元数据".into());
        }
        let target = root.safe_path(Path::new(&change.path))?;
        ManagedDocument::from_markdown(&change.path, &change.new_content)?;
        let new_sha256 = sha256(change.new_content.as_bytes());
        let existed = target.exists();
        match (&change.old_sha256, &change.old_content, existed) {
            (Some(old_hash), Some(old_content), true) => {
                let current = fs::read(&target)
                    .map_err(|error| format!("无法读取事务旧文件 {}：{error}", change.path))?;
                if sha256(&current) != *old_hash
                    || sha256(old_content.as_bytes()) != *old_hash
                    || current != old_content.as_bytes()
                {
                    return Err(format!("事务旧文件基线不一致：{}", change.path));
                }
                let old = ManagedDocument::from_markdown(&change.path, old_content)?;
                let new = ManagedDocument::from_markdown(&change.path, &change.new_content)?;
                if old.schema != new.schema || old.lifeos_id != new.lifeos_id {
                    return Err(format!("事务不能修改文档身份：{}", change.path));
                }
                if new.revision != old.revision.checked_add(1).ok_or("文件 revision 溢出")? {
                    return Err(format!("事务文件 revision 必须严格递增 1：{}", change.path));
                }
            }
            (None, None, false) => {}
            _ => return Err(format!("FileChange 新旧文件声明不一致：{}", change.path)),
        }
        entries.push(MutationEntry {
            path: change.path,
            existed,
            old_sha256: change.old_sha256,
            old_content: change.old_content,
            new_sha256,
            new_content: change.new_content,
        });
    }
    entries.sort_by(|left, right| transaction_order(&left.path, &right.path));
    Ok(entries)
}

fn transaction_order(left: &str, right: &str) -> std::cmp::Ordering {
    let left_workspace = left == WORKSPACE_DOCUMENT;
    let right_workspace = right == WORKSPACE_DOCUMENT;
    left_workspace.cmp(&right_workspace).then(left.cmp(right))
}

fn prepare_durable_files(root: &VaultRoot, manifest: &MutationManifest) -> Result<(), String> {
    for entry in &manifest.entries {
        let staged = artifact_path(root, MUTATION_STAGING, &manifest.txid, &entry.path)?;
        ensure_artifact(&staged, entry.new_content.as_bytes(), &entry.new_sha256)?;
        if let Some(old_content) = &entry.old_content {
            let backup = artifact_path(root, MUTATION_BACKUP, &manifest.txid, &entry.path)?;
            ensure_artifact(
                &backup,
                old_content.as_bytes(),
                entry.old_sha256.as_deref().ok_or("旧文件 hash 缺失")?,
            )?;
        }
    }
    Ok(())
}

fn apply_entries(
    root: &VaultRoot,
    manifest: &MutationManifest,
    journal: &mut MutationJournal,
    mut fault: impl FnMut(FaultPoint, &str) -> Result<(), String>,
) -> Result<(), String> {
    journal.state = JournalState::Applying;
    write_journal(root, journal)?;
    for (index, entry) in manifest.entries.iter().enumerate() {
        let target = root.safe_path(Path::new(&entry.path))?;
        let current = file_hash_if_exists(&target)?;
        if current.as_deref() == Some(&entry.new_sha256) {
            journal.next_index = index + 1;
            write_journal(root, journal)?;
            continue;
        }
        if current.as_deref() != entry.old_sha256.as_deref() {
            return Err(format!("事务恢复发现外部冲突：{}", entry.path));
        }
        fault(FaultPoint::BeforeRename, &entry.path)?;
        install_staged(root, manifest, entry, &target)?;
        fault(FaultPoint::AfterRename, &entry.path)?;
        journal.next_index = index + 1;
        write_journal(root, journal)?;
    }
    Ok(())
}

fn install_staged(
    root: &VaultRoot,
    manifest: &MutationManifest,
    entry: &MutationEntry,
    target: &Path,
) -> Result<(), String> {
    let staged = artifact_path(root, MUTATION_STAGING, &manifest.txid, &entry.path)?;
    if !staged.exists() {
        write_new_synced(&staged, entry.new_content.as_bytes())?;
    }
    if file_hash_if_exists(&staged)?.as_deref() != Some(&entry.new_sha256) {
        return Err(format!("事务 staging hash 不一致：{}", entry.path));
    }
    let parent = target.parent().ok_or("事务目标路径无父级")?;
    create_directories_synced(parent)?;
    fs::rename(&staged, target).map_err(|error| format!("无法原子切换事务文件：{error}"))?;
    sync_directory(parent)
}

fn rollback_entries(root: &VaultRoot, manifest: &MutationManifest) -> Result<(), String> {
    for entry in manifest.entries.iter().rev() {
        let target = root.safe_path(Path::new(&entry.path))?;
        let current = file_hash_if_exists(&target)?;
        if current.as_deref() == entry.old_sha256.as_deref() {
            continue;
        }
        if current.as_deref() != Some(&entry.new_sha256) {
            return Err(format!("事务回滚发现外部冲突：{}", entry.path));
        }
        if entry.existed {
            let backup = artifact_path(root, MUTATION_BACKUP, &manifest.txid, &entry.path)?;
            let parent = target.parent().ok_or("事务目标路径无父级")?;
            if file_hash_if_exists(&backup)?.as_deref() == entry.old_sha256.as_deref() {
                fs::rename(&backup, &target)
                    .map_err(|error| format!("无法恢复事务备份：{error}"))?;
                sync_directory(parent)?;
            } else {
                let old_content = entry
                    .old_content
                    .as_deref()
                    .ok_or_else(|| format!("事务缺少旧内容：{}", entry.path))?;
                if sha256(old_content.as_bytes()) != entry.old_sha256.as_deref().unwrap_or_default()
                {
                    return Err(format!("manifest 旧内容 hash 不一致：{}", entry.path));
                }
                atomic_write(&target, old_content.as_bytes())?;
            }
        } else {
            fs::remove_file(&target).map_err(|error| format!("无法删除回滚新文件：{error}"))?;
            sync_directory(target.parent().ok_or("事务目标路径无父级")?)?;
        }
    }
    validate_all_managed_documents(root)
}

fn validate_committed_entries(root: &VaultRoot, manifest: &MutationManifest) -> Result<(), String> {
    for entry in &manifest.entries {
        let target = root.safe_path(Path::new(&entry.path))?;
        if file_hash_if_exists(&target)?.as_deref() != Some(&entry.new_sha256) {
            return Err(format!("已提交事务文件出现外部冲突：{}", entry.path));
        }
    }
    validate_all_managed_documents(root)
}

fn validate_all_managed_documents(root: &VaultRoot) -> Result<(), String> {
    let mut ignored = Vec::new();
    collect_markdown(root.path(), root.path(), &mut ignored).map(|_| ())
}

fn collect_markdown(
    base: &Path,
    directory: &Path,
    managed: &mut Vec<(String, String)>,
) -> Result<(), String> {
    for entry in fs::read_dir(directory).map_err(|error| format!("无法扫描 Vault：{error}"))? {
        let entry = entry.map_err(|error| format!("无法读取 Vault 条目：{error}"))?;
        let kind = entry
            .file_type()
            .map_err(|error| format!("无法读取 Vault 文件类型：{error}"))?;
        if kind.is_symlink() {
            return Err(format!("Vault 包含符号链接：{}", entry.path().display()));
        }
        if kind.is_dir() {
            if entry.path().strip_prefix(base).is_ok_and(|relative| {
                relative
                    .components()
                    .next()
                    .is_some_and(|component| component.as_os_str() == ".lifeos")
            }) {
                continue;
            }
            collect_markdown(base, &entry.path(), managed)?;
        } else if entry
            .path()
            .extension()
            .is_some_and(|extension| extension == "md")
        {
            let bytes =
                fs::read(entry.path()).map_err(|error| format!("无法读取 Markdown：{error}"))?;
            let content = String::from_utf8(bytes.clone())
                .map_err(|_| format!("Markdown 不是 UTF-8：{}", entry.path().display()))?;
            let relative = entry
                .path()
                .strip_prefix(base)
                .map_err(|_| "Vault 文件越界")?
                .to_str()
                .ok_or("Vault 路径必须是 UTF-8")?
                .to_owned();
            let Some(fields) = managed_frontmatter_fields(&content)
                .map_err(|error| format!("受管文档损坏 {relative}：{error}"))?
            else {
                continue;
            };
            if !fields.contains_key("lifeos_schema") {
                continue;
            }
            ManagedDocument::from_markdown(&relative, &content)
                .map_err(|error| format!("受管文档损坏 {relative}：{error}"))?;
            managed.push((relative, sha256(&bytes)));
        }
    }
    Ok(())
}

fn managed_frontmatter_fields(
    content: &str,
) -> Result<Option<std::collections::BTreeMap<String, yaml_serde::Value>>, String> {
    let Some(rest) = content.strip_prefix("---\n") else {
        return Ok(None);
    };
    let frontmatter = rest
        .find("\n---\n")
        .map(|marker| &rest[..marker])
        .unwrap_or(rest);
    match decode_markdown(content) {
        Ok((fields, _)) => Ok(Some(fields)),
        Err(error) if frontmatter.contains("lifeos_schema") => Err(error),
        Err(_) => Ok(None),
    }
}

fn reject_unfinished_transactions(root: &VaultRoot) -> Result<(), String> {
    reject_migration_journal(root)?;
    let directory = root.safe_path(Path::new(MUTATION_JOURNAL))?;
    if directory.exists() && contains_json(&directory, "mutation journal")? {
        return Err("Vault 存在未完成 mutation journal，必须先恢复".into());
    }
    Ok(())
}

fn reject_migration_journal(root: &VaultRoot) -> Result<(), String> {
    if root.safe_path(Path::new(ACTIVATION_SEAL))?.exists() {
        return Err("Vault 存在待完成的 activation seal，禁止业务写入".into());
    }
    let directory = root.safe_path(Path::new(MIGRATION_JOURNAL))?;
    if directory.exists() && contains_json(&directory, "migration journal")? {
        return Err("Vault 存在 migration journal，必须先由迁移恢复器处理".into());
    }
    Ok(())
}

fn contains_json(directory: &Path, label: &str) -> Result<bool, String> {
    for entry in fs::read_dir(directory).map_err(|error| format!("无法检查 {label}：{error}"))?
    {
        let path = entry
            .map_err(|error| format!("无法读取 {label} 条目：{error}"))?
            .path();
        if path.extension().is_some_and(|value| value == "json") {
            return Ok(true);
        }
    }
    Ok(false)
}

fn validate_journal_directory(root: &VaultRoot) -> Result<(), String> {
    let directory = root.safe_path(Path::new(MUTATION_JOURNAL))?;
    if !directory.exists() {
        return Ok(());
    }
    for entry in
        fs::read_dir(&directory).map_err(|error| format!("无法验证 mutation journal：{error}"))?
    {
        let path = entry
            .map_err(|error| format!("无法读取 mutation journal 条目：{error}"))?
            .path();
        if path.extension().is_none_or(|extension| extension != "json") {
            continue;
        }
        let journal: MutationJournal = read_json(&path, "mutation journal")?;
        validate_journal_identity(&path, &journal)?;
    }
    Ok(())
}

fn validate_journal_identity(path: &Path, journal: &MutationJournal) -> Result<(), String> {
    let stem = path
        .file_stem()
        .and_then(|value| value.to_str())
        .ok_or("mutation journal 文件名不是 UTF-8")?;
    if journal.contract_version != 1 {
        return Err(format!(
            "不支持 mutation journal contract version {}",
            journal.contract_version
        ));
    }
    Ulid::from_string(stem).map_err(|_| format!("非法 mutation journal 文件名：{stem}"))?;
    Ulid::from_string(&journal.txid)
        .map_err(|_| format!("非法 mutation journal txid：{}", journal.txid))?;
    if stem != journal.txid {
        return Err(format!(
            "mutation journal 文件名与 txid 不一致：{stem} != {}",
            journal.txid
        ));
    }
    Ok(())
}

fn garbage_collect_orphan_manifests(root: &VaultRoot) -> Result<(), String> {
    let directory = root.safe_path(Path::new(MUTATION_MANIFEST))?;
    if !directory.exists() {
        return Ok(());
    }
    let mut orphans = Vec::new();
    for entry in
        fs::read_dir(&directory).map_err(|error| format!("无法扫描 mutation manifest：{error}"))?
    {
        let path = entry
            .map_err(|error| format!("无法读取 mutation manifest 条目：{error}"))?
            .path();
        if path.extension().is_none_or(|value| value != "json") {
            continue;
        }
        let stem = path
            .file_stem()
            .and_then(|value| value.to_str())
            .ok_or("mutation manifest 文件名不是 UTF-8")?;
        Ulid::from_string(stem).map_err(|_| format!("非法 mutation manifest 文件名：{stem}"))?;
        let manifest: MutationManifest = read_json(&path, "mutation manifest")?;
        if manifest.contract_version != 1 || manifest.txid != stem {
            return Err(format!("孤立 mutation manifest 身份不一致：{stem}"));
        }
        if !journal_path(root, stem)?.exists() {
            orphans.push(stem.to_owned());
        }
    }
    for txid in orphans {
        cleanup(root, &txid, |_, _| Ok(()))?;
    }
    Ok(())
}

fn load_manifest(root: &VaultRoot, journal: &MutationJournal) -> Result<MutationManifest, String> {
    let path = manifest_path(root, &journal.txid)?;
    let bytes = fs::read(&path).map_err(|error| format!("无法读取 mutation manifest：{error}"))?;
    if sha256(&bytes) != journal.manifest_sha256 {
        return Err("mutation manifest hash 不一致".into());
    }
    let manifest: MutationManifest = serde_json::from_slice(&bytes)
        .map_err(|error| format!("mutation manifest 损坏：{error}"))?;
    if manifest.contract_version != 1 || manifest.txid != journal.txid {
        return Err("mutation manifest 身份不一致".into());
    }
    Ok(manifest)
}

fn write_journal(root: &VaultRoot, journal: &MutationJournal) -> Result<(), String> {
    let path = journal_path(root, &journal.txid)?;
    atomic_write(
        &path,
        &serde_json::to_vec_pretty(journal)
            .map_err(|error| format!("无法序列化 mutation journal：{error}"))?,
    )
}

fn cleanup(
    root: &VaultRoot,
    txid: &str,
    mut fault: impl FnMut(FaultPoint, &str) -> Result<(), String>,
) -> Result<(), String> {
    for (directory, point) in [
        (MUTATION_STAGING, FaultPoint::CleanupAfterStaging),
        (MUTATION_BACKUP, FaultPoint::CleanupAfterBackup),
    ] {
        let path = root.safe_path(&Path::new(directory).join(txid))?;
        if path.exists() {
            fs::remove_dir_all(&path).map_err(|error| format!("无法清理事务目录：{error}"))?;
            sync_directory(path.parent().ok_or("事务目录无父级")?)?;
        }
        fault(point, txid)?;
    }
    let manifest = manifest_path(root, txid)?;
    if manifest.exists() {
        fs::remove_file(&manifest).map_err(|error| format!("无法清理事务 manifest：{error}"))?;
        sync_directory(manifest.parent().ok_or("事务 manifest 无父级")?)?;
    }
    fault(FaultPoint::CleanupAfterManifest, txid)?;
    let journal = journal_path(root, txid)?;
    if journal.exists() {
        fs::remove_file(&journal).map_err(|error| format!("无法清理事务 journal：{error}"))?;
        sync_directory(journal.parent().ok_or("事务 journal 无父级")?)?;
    }
    Ok(())
}

fn acquire_lock(root: &VaultRoot) -> Result<VaultMutationLock, String> {
    let path = root.safe_path(Path::new(VAULT_LOCK))?;
    create_directories_synced(path.parent().ok_or("Vault lock 路径无父级")?)?;
    for attempt in 0..2 {
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                writeln!(file, "{}", std::process::id())
                    .and_then(|_| file.sync_all())
                    .map_err(|error| format!("无法写入 Vault lock：{error}"))?;
                sync_directory(path.parent().ok_or("Vault lock 路径无父级")?)?;
                return Ok(VaultMutationLock { path });
            }
            Err(error)
                if error.kind() == io::ErrorKind::AlreadyExists
                    && attempt == 0
                    && lock_is_stale(&path) =>
            {
                fs::remove_file(&path)
                    .map_err(|error| format!("无法清理失效 Vault lock：{error}"))?;
            }
            Err(error) => return Err(format!("Vault 正由另一进程写入：{error}")),
        }
    }
    Err("Vault 正由另一进程写入".into())
}

fn lock_is_stale(path: &Path) -> bool {
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| raw.trim().parse::<u32>().ok())
        .is_some_and(|pid| !process_is_alive(pid))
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

fn artifact_path(
    root: &VaultRoot,
    base: &str,
    txid: &str,
    relative: &str,
) -> Result<PathBuf, String> {
    root.safe_path(&Path::new(base).join(txid).join(relative))
}

fn manifest_path(root: &VaultRoot, txid: &str) -> Result<PathBuf, String> {
    root.safe_path(&Path::new(MUTATION_MANIFEST).join(format!("{txid}.json")))
}

fn journal_path(root: &VaultRoot, txid: &str) -> Result<PathBuf, String> {
    root.safe_path(&Path::new(MUTATION_JOURNAL).join(format!("{txid}.json")))
}

fn write_new_synced(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("事务文件路径无父级")?;
    create_directories_synced(parent)?;
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|error| format!("无法创建事务文件：{error}"))?;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|error| format!("无法同步事务文件：{error}"))?;
    sync_directory(parent)
}

fn ensure_artifact(path: &Path, bytes: &[u8], expected_sha256: &str) -> Result<(), String> {
    match file_hash_if_exists(path)? {
        Some(actual) if actual == expected_sha256 => Ok(()),
        Some(_) => Err(format!("事务材料 hash 不一致：{}", path.display())),
        None => write_new_synced(path, bytes),
    }
}

fn create_directories_synced(path: &Path) -> Result<(), String> {
    if path.exists() {
        return Ok(());
    }
    let parent = path.parent().ok_or("事务目录没有已知父级")?;
    create_directories_synced(parent)?;
    fs::create_dir(path).map_err(|error| format!("无法逐级创建事务目录：{error}"))?;
    sync_directory(path)?;
    sync_directory(parent)
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("原子文件路径无父级")?;
    create_directories_synced(parent)?;
    let temporary = parent.join(format!(
        ".{}.{}.tmp",
        path.file_name()
            .and_then(|v| v.to_str())
            .ok_or("文件名不是 UTF-8")?,
        Ulid::new()
    ));
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)
            .map_err(|error| format!("无法创建原子临时文件：{error}"))?;
        file.write_all(bytes)
            .and_then(|_| file.sync_all())
            .map_err(|error| format!("无法同步原子临时文件：{error}"))?;
        fs::rename(&temporary, path).map_err(|error| format!("无法原子替换文件：{error}"))?;
        sync_directory(parent)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

fn file_hash_if_exists(path: &Path) -> Result<Option<String>, String> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(sha256(&bytes))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("无法读取事务文件 hash：{error}")),
    }
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path, label: &str) -> Result<T, String> {
    serde_json::from_slice(&fs::read(path).map_err(|error| format!("无法读取 {label}：{error}"))?)
        .map_err(|error| format!("{label} 损坏：{error}"))
}

fn sync_directory(path: &Path) -> Result<(), String> {
    OpenOptions::new()
        .read(true)
        .open(path)
        .and_then(|file| file.sync_all())
        .map_err(|error| format!("无法同步目录：{error}"))
}

fn sha256(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Barrier, Mutex};

    fn document(schema: &str, id: &str, revision: u64, title: &str) -> String {
        format!(
            "---\nlifeos_schema: {schema}\nlifeos_id: {id}\nrevision: {revision}\ntitle: {title}\n---\n正文-{title}"
        )
    }

    fn setup() -> (tempfile::TempDir, VaultRoot) {
        let directory = tempfile::tempdir().unwrap();
        let vault = directory.path().join("Vault");
        fs::create_dir(&vault).unwrap();
        (directory, VaultRoot::open(&vault).unwrap())
    }

    fn seed(root: &VaultRoot, path: &str, content: &str) {
        let target = root.safe_path(Path::new(path)).unwrap();
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(target, content).unwrap();
    }

    fn replacement(path: &str, old: &str, new: &str) -> FileChange {
        FileChange {
            path: path.into(),
            old_sha256: Some(sha256(old.as_bytes())),
            old_content: Some(old.into()),
            new_content: new.into(),
        }
    }

    fn new_file(path: &str, content: &str) -> FileChange {
        FileChange {
            path: path.into(),
            old_sha256: None,
            old_content: None,
            new_content: content.into(),
        }
    }

    #[test]
    fn generation_cas_detects_unrelated_managed_change_but_ignores_ordinary_markdown() {
        let (_directory, root) = setup();
        let old_a = document("lifeos.note/v1", "note_a", 1, "A");
        let old_b = document("lifeos.note/v1", "note_b", 1, "B");
        seed(&root, "a.md", &old_a);
        seed(&root, "b.md", &old_b);
        seed(&root, "ordinary.md", "# 普通 Markdown");
        let generation = managed_generation(&root).unwrap();
        seed(&root, "ordinary.md", "# 用户修改普通 Markdown");
        assert_eq!(managed_generation(&root).unwrap(), generation);

        let changed_b = document("lifeos.note/v1", "note_b", 2, "B2");
        seed(&root, "b.md", &changed_b);
        let error = apply_file_transaction(
            &root,
            &generation,
            vec![replacement(
                "a.md",
                &old_a,
                &document("lifeos.note/v1", "note_a", 2, "A2"),
            )],
        )
        .unwrap_err();
        assert!(error.contains("generation 冲突"));
        assert_eq!(
            fs::read_to_string(root.safe_path(Path::new("a.md")).unwrap()).unwrap(),
            old_a
        );
    }

    #[test]
    fn concurrent_writers_with_same_generation_only_allow_one_commit() {
        let (_directory, root) = setup();
        let old = document("lifeos.note/v1", "note_a", 1, "A");
        seed(&root, "a.md", &old);
        let generation = managed_generation(&root).unwrap();
        let barrier = Arc::new(Barrier::new(3));
        let mut handles = Vec::new();
        for suffix in ["一", "二"] {
            let contender = root.clone();
            let barrier = barrier.clone();
            let generation = generation.clone();
            let old = old.clone();
            handles.push(std::thread::spawn(move || {
                barrier.wait();
                apply_file_transaction(
                    &contender,
                    &generation,
                    vec![replacement(
                        "a.md",
                        &old,
                        &document("lifeos.note/v1", "note_a", 2, suffix),
                    )],
                )
            }));
        }
        barrier.wait();
        let results = handles
            .into_iter()
            .map(|handle| handle.join().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(results.iter().filter(|result| result.is_ok()).count(), 1);
        assert_eq!(results.iter().filter(|result| result.is_err()).count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn live_pid_lock_is_preserved_and_dead_pid_lock_is_recovered() {
        let (_directory, root) = setup();
        let old = document("lifeos.note/v1", "note_a", 1, "A");
        let new = document("lifeos.note/v1", "note_a", 2, "A2");
        seed(&root, "a.md", &old);
        let generation = managed_generation(&root).unwrap();
        let lock_path = root.safe_path(Path::new(VAULT_LOCK)).unwrap();
        fs::create_dir_all(lock_path.parent().unwrap()).unwrap();
        fs::write(&lock_path, format!("{}\n", std::process::id())).unwrap();
        assert!(
            apply_file_transaction(&root, &generation, vec![replacement("a.md", &old, &new)])
                .unwrap_err()
                .contains("另一进程")
        );
        assert!(lock_path.exists());

        fs::write(&lock_path, format!("{}\n", u32::MAX)).unwrap();
        apply_file_transaction(&root, &generation, vec![replacement("a.md", &old, &new)]).unwrap();
        assert!(!lock_path.exists());
    }

    #[test]
    fn rename_before_and_after_failures_continue_idempotently() {
        for fault_point in [FaultPoint::BeforeRename, FaultPoint::AfterRename] {
            let (_directory, root) = setup();
            let old_a = document("lifeos.note/v1", "note_a", 1, "A");
            let old_b = document("lifeos.note/v1", "note_b", 1, "B");
            let new_a = document("lifeos.note/v1", "note_a", 2, "A2");
            let new_b = document("lifeos.note/v1", "note_b", 2, "B2");
            seed(&root, "a.md", &old_a);
            seed(&root, "b.md", &old_b);
            let generation = managed_generation(&root).unwrap();
            let mut fired = false;
            let error = apply_with_fault(
                &root,
                &generation,
                vec![
                    replacement("a.md", &old_a, &new_a),
                    replacement("b.md", &old_b, &new_b),
                ],
                |point, path| {
                    if !fired && point == fault_point && path == "b.md" {
                        fired = true;
                        Err("故障注入".into())
                    } else {
                        Ok(())
                    }
                },
            )
            .unwrap_err();
            assert_eq!(error, "故障注入");
            assert_eq!(
                recover_file_transactions(&root, MutationRecoveryAction::Continue)
                    .unwrap()
                    .len(),
                1
            );
            assert!(
                recover_file_transactions(&root, MutationRecoveryAction::Continue)
                    .unwrap()
                    .is_empty()
            );
            assert_eq!(
                fs::read_to_string(root.safe_path(Path::new("a.md")).unwrap()).unwrap(),
                new_a
            );
            assert_eq!(
                fs::read_to_string(root.safe_path(Path::new("b.md")).unwrap()).unwrap(),
                new_b
            );
        }
    }

    #[test]
    fn rollback_is_repeatable_and_deletes_new_files() {
        let (_directory, root) = setup();
        let old = document("lifeos.note/v1", "note_old", 1, "旧");
        let new_old = document("lifeos.note/v1", "note_old", 2, "新");
        let created = document("lifeos.note/v1", "note_created", 1, "新增");
        seed(&root, "b-old.md", &old);
        let generation = managed_generation(&root).unwrap();
        let mut fired = false;
        apply_with_fault(
            &root,
            &generation,
            vec![
                new_file("a-new.md", &created),
                replacement("b-old.md", &old, &new_old),
            ],
            |point, path| {
                if !fired && point == FaultPoint::AfterRename && path == "a-new.md" {
                    fired = true;
                    Err("新增后崩溃".into())
                } else {
                    Ok(())
                }
            },
        )
        .unwrap_err();
        assert!(root.safe_path(Path::new("a-new.md")).unwrap().exists());
        assert_eq!(
            recover_file_transactions(&root, MutationRecoveryAction::Rollback)
                .unwrap()
                .len(),
            1
        );
        assert!(
            recover_file_transactions(&root, MutationRecoveryAction::Rollback)
                .unwrap()
                .is_empty()
        );
        assert!(!root.safe_path(Path::new("a-new.md")).unwrap().exists());
        assert_eq!(
            fs::read_to_string(root.safe_path(Path::new("b-old.md")).unwrap()).unwrap(),
            old
        );
    }

    #[test]
    fn workspace_document_is_always_renamed_last_and_ordinary_markdown_is_untouched() {
        let (_directory, root) = setup();
        let old_note = document("lifeos.note/v1", "note_a", 1, "A");
        let new_note = document("lifeos.note/v1", "note_a", 2, "A2");
        let old_workspace = document("lifeos.workspace/v1", "ws_1", 1, "WS");
        let new_workspace = document("lifeos.workspace/v1", "ws_1", 2, "WS2");
        seed(&root, "z-note.md", &old_note);
        seed(&root, WORKSPACE_DOCUMENT, &old_workspace);
        seed(&root, "ordinary.md", "# 私人内容\n保持原样");
        let generation = managed_generation(&root).unwrap();
        let order = Arc::new(Mutex::new(Vec::new()));
        let observed = order.clone();
        apply_with_fault(
            &root,
            &generation,
            vec![
                replacement(WORKSPACE_DOCUMENT, &old_workspace, &new_workspace),
                replacement("z-note.md", &old_note, &new_note),
            ],
            move |point, path| {
                if point == FaultPoint::BeforeRename {
                    observed.lock().unwrap().push(path.to_owned());
                }
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(
            order.lock().unwrap().as_slice(),
            &["z-note.md".to_string(), WORKSPACE_DOCUMENT.to_string()]
        );
        assert_eq!(
            fs::read_to_string(root.safe_path(Path::new("ordinary.md")).unwrap()).unwrap(),
            "# 私人内容\n保持原样"
        );
    }

    #[test]
    fn committed_cleanup_failures_return_success_and_recovery_finishes_cleanup() {
        for cleanup_fault in [
            FaultPoint::CleanupAfterStaging,
            FaultPoint::CleanupAfterBackup,
            FaultPoint::CleanupAfterManifest,
        ] {
            let (_directory, root) = setup();
            let old = document("lifeos.note/v1", "note_a", 1, "A");
            let new = document("lifeos.note/v1", "note_a", 2, "A2");
            seed(&root, "a.md", &old);
            let generation = managed_generation(&root).unwrap();
            let result = apply_with_fault(
                &root,
                &generation,
                vec![replacement("a.md", &old, &new)],
                |point, _| {
                    if point == cleanup_fault {
                        Err("清理故障".into())
                    } else {
                        Ok(())
                    }
                },
            )
            .unwrap();
            assert!(result.cleanup_pending);
            assert!(result.warning.unwrap().contains("已提交"));
            assert_eq!(
                fs::read_to_string(root.safe_path(Path::new("a.md")).unwrap()).unwrap(),
                new
            );
            assert_eq!(
                recover_file_transactions(&root, MutationRecoveryAction::Rollback)
                    .unwrap()
                    .len(),
                1
            );
            assert!(
                recover_file_transactions(&root, MutationRecoveryAction::Continue)
                    .unwrap()
                    .is_empty()
            );
            assert_eq!(
                fs::read_to_string(root.safe_path(Path::new("a.md")).unwrap()).unwrap(),
                new
            );
        }
    }

    #[test]
    fn rollback_rebuilds_missing_backup_from_manifest_content() {
        let (_directory, root) = setup();
        let old = document("lifeos.note/v1", "note_a", 1, "A");
        let new = document("lifeos.note/v1", "note_a", 2, "A2");
        seed(&root, "a.md", &old);
        let generation = managed_generation(&root).unwrap();
        let mut failed = false;
        apply_with_fault(
            &root,
            &generation,
            vec![replacement("a.md", &old, &new)],
            |point, _| {
                if !failed && point == FaultPoint::AfterRename {
                    failed = true;
                    Err("rename 后故障".into())
                } else {
                    Ok(())
                }
            },
        )
        .unwrap_err();
        let journal_dir = root.safe_path(Path::new(MUTATION_JOURNAL)).unwrap();
        let journal_file = fs::read_dir(journal_dir)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let journal: MutationJournal = read_json(&journal_file, "test journal").unwrap();
        let backup = artifact_path(&root, MUTATION_BACKUP, &journal.txid, "a.md").unwrap();
        fs::remove_file(backup).unwrap();
        recover_file_transactions(&root, MutationRecoveryAction::Rollback).unwrap();
        assert_eq!(
            fs::read_to_string(root.safe_path(Path::new("a.md")).unwrap()).unwrap(),
            old
        );
    }

    #[test]
    fn orphan_manifest_is_strictly_collected_before_next_transaction() {
        let (_directory, root) = setup();
        let old = document("lifeos.note/v1", "note_a", 1, "A");
        let new = document("lifeos.note/v1", "note_a", 2, "A2");
        seed(&root, "a.md", &old);
        let generation = managed_generation(&root).unwrap();
        apply_with_fault(
            &root,
            &generation,
            vec![replacement("a.md", &old, &new)],
            |point, _| {
                if point == FaultPoint::AfterManifest {
                    Err("journal 前故障".into())
                } else {
                    Ok(())
                }
            },
        )
        .unwrap_err();
        assert!(contains_json(
            &root.safe_path(Path::new(MUTATION_MANIFEST)).unwrap(),
            "test manifest"
        )
        .unwrap());
        let result =
            apply_file_transaction(&root, &generation, vec![replacement("a.md", &old, &new)])
                .unwrap();
        assert!(!result.cleanup_pending);
        assert!(!contains_json(
            &root.safe_path(Path::new(MUTATION_MANIFEST)).unwrap(),
            "test manifest"
        )
        .unwrap());
    }

    #[test]
    fn planned_prepare_windows_can_continue_or_rollback() {
        for (fault_point, action) in [
            (
                FaultPoint::AfterPlannedJournal,
                MutationRecoveryAction::Continue,
            ),
            (
                FaultPoint::AfterPlannedJournal,
                MutationRecoveryAction::Rollback,
            ),
            (FaultPoint::AfterPrepare, MutationRecoveryAction::Continue),
            (FaultPoint::AfterPrepare, MutationRecoveryAction::Rollback),
        ] {
            let (_directory, root) = setup();
            let old = document("lifeos.note/v1", "note_a", 1, "A");
            let new = document("lifeos.note/v1", "note_a", 2, "A2");
            seed(&root, "a.md", &old);
            let generation = managed_generation(&root).unwrap();
            apply_with_fault(
                &root,
                &generation,
                vec![replacement("a.md", &old, &new)],
                |point, _| {
                    if point == fault_point {
                        Err("prepare 故障".into())
                    } else {
                        Ok(())
                    }
                },
            )
            .unwrap_err();
            recover_file_transactions(&root, action).unwrap();
            let expected = if action == MutationRecoveryAction::Continue {
                &new
            } else {
                &old
            };
            assert_eq!(
                fs::read_to_string(root.safe_path(Path::new("a.md")).unwrap()).unwrap(),
                *expected
            );
        }
    }

    #[test]
    fn read_directory_errors_fail_closed() {
        let (_directory, root) = setup();
        let manifest_directory = root.safe_path(Path::new(MUTATION_MANIFEST)).unwrap();
        fs::create_dir_all(manifest_directory.parent().unwrap()).unwrap();
        fs::write(&manifest_directory, b"not a directory").unwrap();
        assert!(garbage_collect_orphan_manifests(&root)
            .unwrap_err()
            .contains("无法扫描 mutation manifest"));
    }

    #[test]
    fn invalid_terminal_journal_identity_fails_closed_without_cleanup() {
        for (state, wrong_name) in [
            (JournalState::Committed, false),
            (JournalState::RolledBack, false),
            (JournalState::Committed, true),
            (JournalState::RolledBack, true),
        ] {
            let (_directory, root) = setup();
            let old = document("lifeos.note/v1", "note_a", 1, "A");
            let new = document("lifeos.note/v1", "note_a", 2, "A2");
            seed(&root, "a.md", &old);
            let generation = managed_generation(&root).unwrap();
            apply_with_fault(
                &root,
                &generation,
                vec![replacement("a.md", &old, &new)],
                |point, _| {
                    if point == FaultPoint::AfterPrepare {
                        Err("保留全部材料".into())
                    } else {
                        Ok(())
                    }
                },
            )
            .unwrap_err();
            let journal_directory = root.safe_path(Path::new(MUTATION_JOURNAL)).unwrap();
            let original_path = fs::read_dir(&journal_directory)
                .unwrap()
                .next()
                .unwrap()
                .unwrap()
                .path();
            let mut journal: MutationJournal = read_json(&original_path, "test journal").unwrap();
            journal.state = state;
            let txid = journal.txid.clone();
            let journal_path = if wrong_name {
                let renamed = journal_directory.join(format!("{}.json", Ulid::new()));
                atomic_write(&renamed, &serde_json::to_vec_pretty(&journal).unwrap()).unwrap();
                fs::remove_file(&original_path).unwrap();
                renamed
            } else {
                journal.contract_version = 99;
                write_journal(&root, &journal).unwrap();
                original_path
            };
            let staging = root
                .safe_path(&Path::new(MUTATION_STAGING).join(&txid))
                .unwrap();
            let backup = root
                .safe_path(&Path::new(MUTATION_BACKUP).join(&txid))
                .unwrap();
            let manifest = manifest_path(&root, &txid).unwrap();
            let error =
                recover_file_transactions(&root, MutationRecoveryAction::Rollback).unwrap_err();
            assert!(error.contains(if wrong_name {
                "文件名与 txid 不一致"
            } else {
                "contract version"
            }));
            assert!(journal_path.exists());
            assert!(manifest.exists());
            assert!(staging.exists());
            assert!(backup.exists());
        }
    }

    #[test]
    fn body_schema_text_is_ordinary_but_quoted_frontmatter_key_is_managed() {
        let (_directory, root) = setup();
        let managed = document("lifeos.note/v1", "note_a", 1, "A");
        seed(&root, "a.md", &managed);
        let ordinary = "---\ntitle: 普通笔记\n---\n```yaml\nlifeos_schema: lifeos.note/v1\n```";
        seed(&root, "ordinary.md", ordinary);
        let before_ordinary = managed_generation(&root).unwrap();
        seed(
            &root,
            "ordinary.md",
            "---\ntitle: 普通笔记\n---\n正文中的 lifeos_schema: 仍然不是受管声明",
        );
        assert_eq!(managed_generation(&root).unwrap(), before_ordinary);

        let quoted = "---\n\"lifeos_schema\": lifeos.note/v1\nlifeos_id: note_q\nrevision: 1\ntitle: Q\n---\nquoted";
        seed(&root, "quoted.md", quoted);
        let quoted_generation = managed_generation(&root).unwrap();
        let changed_quoted = "---\n\"lifeos_schema\": lifeos.note/v1\nlifeos_id: note_q\nrevision: 1\ntitle: Q\n---\n外部修改";
        seed(&root, "quoted.md", changed_quoted);
        assert_ne!(managed_generation(&root).unwrap(), quoted_generation);
        let error = apply_file_transaction(
            &root,
            &quoted_generation,
            vec![replacement(
                "a.md",
                &managed,
                &document("lifeos.note/v1", "note_a", 2, "A2"),
            )],
        )
        .unwrap_err();
        assert!(error.contains("generation 冲突"));
    }

    #[test]
    fn malformed_frontmatter_that_may_declare_schema_fails_closed() {
        let (_directory, root) = setup();
        seed(
            &root,
            "broken.md",
            "---\n\"lifeos_schema\": [broken\n---\n正文",
        );
        assert!(managed_generation(&root)
            .unwrap_err()
            .contains("受管文档损坏"));
    }
}
