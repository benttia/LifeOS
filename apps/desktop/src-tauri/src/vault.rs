//! Obsidian Vault persistence primitives for LifeOS.
//!
//! This module is deliberately independent from Tauri commands. It owns path
//! confinement, the Markdown contract, migration planning, and verified writes.

use crate::{
    domain::{
        Action, Attachment, BeautyProfile, BeautyReview, BeautyTraining, CardCandidate,
        CreatorContent, CreatorMetricSnapshot, CreatorPublication, CreatorWeeklyReview,
        ExamCampaign, ExamMistake, ExamMockExam, ExamPhasePlan, ExamReview, ExamTraining,
        FinanceAccount, FinanceCategory, FinanceTransaction, Goal, Habit, HabitLog, HabitPause,
        HealthPhoto, JournalEntry, KnowledgeCard, Note, PostureItem, Project, ProjectBudget,
        ReviewEntry, TimePlan, TimeSession, WeightEntry, Workflow, WorkspaceSnapshot,
    },
    storage::transaction::{with_guard, VaultTransactionGuard},
};
use chrono::{NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs::{self, OpenOptions},
    io::Write,
    path::{Component, Path, PathBuf},
    time::UNIX_EPOCH,
};
use ulid::Ulid;
use yaml_serde::Value as YamlValue;

const WORKSPACE_PATH: &str = "00-系统/LifeOS/workspace.md";
const PROJECTS_PATH: &str = "02-项目";
const JOURNALS_PATH: &str = "日记";
const REVIEWS_PATH: &str = "复盘";
const CARDS_PATH: &str = "10-卡片盒";
const ACTIVATION_SEAL: &str = ".lifeos/activation-seal.json";

#[derive(Debug, Clone)]
pub struct VaultRoot {
    canonical: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileBaseline {
    pub relative_path: String,
    pub mtime_ns: u128,
    pub size: u64,
    pub sha256: String,
    pub revision: u64,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VaultConflict {
    pub relative_path: String,
    pub reason: String,
    pub baseline_content: String,
    pub vault_content: String,
    pub pending_content: String,
    pub baseline_sha256: String,
    pub vault_sha256: String,
    pub pending_sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MigrationMapping {
    pub object_type: String,
    pub lifeos_id: String,
    pub relative_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MigrationReport {
    pub txid: String,
    pub source_sha256: String,
    pub expected_files: usize,
    pub mappings: Vec<MigrationMapping>,
    pub conflicts: Vec<VaultConflict>,
    pub warnings: Vec<String>,
    pub applied: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct VaultActivationSeal {
    pub txid: String,
    pub vault_path: String,
    pub workspace_id: String,
    pub source_sha256: String,
    pub connection_sha256: String,
    pub managed_generation_sha256: String,
    pub normalized_snapshot_sha256: String,
}

/// Linear proof that the named migration was rolled back while holding the
/// Vault guard and that no formal migration facts remain. Private fields make
/// it impossible for another crate module to manufacture this capability.
pub(crate) struct VerifiedRollback {
    txid: String,
}

/// Linear proof that an attempted Continue installed no migration-owned facts.
/// It is constructible only while holding the Vault guard.
pub(crate) struct VerifiedNoMigrationFacts {
    txid: String,
    vault_path: String,
}

impl VerifiedNoMigrationFacts {
    pub(crate) fn txid(&self) -> &str {
        &self.txid
    }

    pub(crate) fn vault_path(&self) -> &str {
        &self.vault_path
    }
}

pub(crate) fn verify_no_migration_facts_guarded(
    guard: &VaultTransactionGuard<'_>,
    txid: &str,
) -> Result<VerifiedNoMigrationFacts, String> {
    validate_migration_txid(txid)?;
    let root = guard.root();
    for relative in [ACTIVATION_SEAL, WORKSPACE_PATH, ".lifeos/connection.json"] {
        if root.safe_path(Path::new(relative))?.exists() {
            return Err(format!("迁移已存在正式事实：{relative}"));
        }
    }
    let journal = root.safe_path(&journal_relative(txid))?;
    if journal.exists() {
        return Err("迁移已存在 journal".into());
    }
    let journal_dir = root.safe_path(Path::new(".lifeos/journal"))?;
    if journal_dir.exists()
        && fs::read_dir(&journal_dir)
            .map_err(|error| format!("无法检查 journal：{error}"))?
            .next()
            .is_some()
    {
        return Err("Vault 存在迁移 journal，不能自动回退".into());
    }
    let import = root.safe_path(&PathBuf::from(".lifeos-import").join(txid))?;
    if import.exists() {
        return Err("迁移临时树仍存在，不能自动回退".into());
    }
    let attachment_manifest = root
        .safe_path(&PathBuf::from(".lifeos/attachment-migrations").join(format!("{txid}.json")))?;
    if attachment_manifest.exists() {
        return Err("迁移已存在附件清单，不能自动回退".into());
    }
    Ok(VerifiedNoMigrationFacts {
        txid: txid.into(),
        vault_path: root.path().to_string_lossy().into_owned(),
    })
}

impl VerifiedRollback {
    pub(crate) fn txid(&self) -> &str {
        &self.txid
    }

    #[cfg(test)]
    pub(crate) fn for_test(txid: &str) -> Self {
        Self { txid: txid.into() }
    }
}

pub(crate) fn write_activation_seal_guarded(
    guard: &VaultTransactionGuard<'_>,
    seal: &VaultActivationSeal,
) -> Result<(), String> {
    let path = guard.root().safe_path(Path::new(ACTIVATION_SEAL))?;
    if path.exists() {
        let current: VaultActivationSeal = serde_json::from_slice(
            &fs::read(&path).map_err(|error| format!("无法读取 activation seal：{error}"))?,
        )
        .map_err(|error| format!("activation seal 损坏：{error}"))?;
        return if current == *seal {
            Ok(())
        } else {
            Err("Vault 已存在不同迁移的 activation seal".into())
        };
    }
    atomic_write(
        &path,
        &serde_json::to_vec_pretty(seal)
            .map_err(|error| format!("无法序列化 activation seal：{error}"))?,
    )
}

pub(crate) fn read_activation_seal_guarded(
    guard: &VaultTransactionGuard<'_>,
) -> Result<Option<VaultActivationSeal>, String> {
    let path = guard.root().safe_path(Path::new(ACTIVATION_SEAL))?;
    if !path.exists() {
        return Ok(None);
    }
    serde_json::from_slice(
        &fs::read(path).map_err(|error| format!("无法读取 activation seal：{error}"))?,
    )
    .map(Some)
    .map_err(|error| format!("activation seal 损坏：{error}"))
}

pub(crate) fn clear_activation_seal_guarded(
    guard: &VaultTransactionGuard<'_>,
    txid: &str,
) -> Result<(), String> {
    let Some(seal) = read_activation_seal_guarded(guard)? else {
        return Ok(());
    };
    if seal.txid != txid {
        return Err("activation seal txid 与当前迁移不一致".into());
    }
    let path = guard.root().safe_path(Path::new(ACTIVATION_SEAL))?;
    fs::remove_file(&path).map_err(|error| format!("无法清理 activation seal：{error}"))?;
    sync_directory(path.parent().ok_or("activation seal 路径无父级")?)
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum InstallState {
    Planned,
    BackedUp,
    SwitchedSystem,
    SwitchedProjects,
    Committed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecoveryAction {
    Continue,
    Rollback,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstallJournal {
    txid: String,
    state: InstallState,
    staging_relative: String,
    backup_manifest_relative: String,
    system_tree_sha256: String,
    projects_tree_sha256: String,
    connection_content: String,
    connection_sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupManifest {
    txid: String,
    created_at: String,
    affected_paths: Vec<BackupEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupEntry {
    relative_path: String,
    existed: bool,
    kind: String,
    backup_relative: Option<String>,
    sha256: Option<String>,
}

#[derive(Debug, Clone)]
struct PlannedFile {
    mapping: MigrationMapping,
    content: String,
}

struct VaultWriteLock {
    path: PathBuf,
}

impl Drop for VaultWriteLock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

#[derive(Debug, Clone)]
struct ParsedMarkdown {
    fields: BTreeMap<String, YamlValue>,
    body: String,
}

impl VaultRoot {
    pub fn open(path: &Path) -> Result<Self, String> {
        let metadata = fs::symlink_metadata(path)
            .map_err(|error| format!("无法读取 Vault 根目录：{error}"))?;
        if metadata.file_type().is_symlink() {
            return Err("Vault 根目录不能是符号链接".into());
        }
        if !metadata.is_dir() {
            return Err("Vault 根路径必须是目录".into());
        }
        let canonical = path
            .canonicalize()
            .map_err(|error| format!("无法解析 Vault 根目录：{error}"))?;
        Ok(Self { canonical })
    }

    pub fn path(&self) -> &Path {
        &self.canonical
    }

    pub fn safe_path(&self, relative: &Path) -> Result<PathBuf, String> {
        validate_relative_path(relative)?;
        let target = self.canonical.join(relative);
        let mut cursor = self.canonical.clone();
        for component in relative.components() {
            let Component::Normal(part) = component else {
                return Err("Vault 目标路径包含不安全片段".into());
            };
            cursor.push(part);
            if cursor.exists() {
                let metadata = fs::symlink_metadata(&cursor)
                    .map_err(|error| format!("无法检查 Vault 目标：{error}"))?;
                if metadata.file_type().is_symlink() {
                    let resolved = cursor
                        .canonicalize()
                        .map_err(|error| format!("无法解析 Vault 符号链接：{error}"))?;
                    if !resolved.starts_with(&self.canonical) {
                        return Err(format!("Vault 目标通过符号链接越界：{}", cursor.display()));
                    }
                    return Err(format!(
                        "Vault 受管路径不能使用符号链接：{}",
                        cursor.display()
                    ));
                }
            }
        }
        let existing = nearest_existing_ancestor(&target)?;
        let canonical = existing
            .canonicalize()
            .map_err(|error| format!("无法解析 Vault 目标父级：{error}"))?;
        if !canonical.starts_with(&self.canonical) {
            return Err("Vault 目标路径越界".into());
        }
        Ok(target)
    }
}

pub fn dry_run_json_to_vault(
    root: &VaultRoot,
    json_path: &Path,
) -> Result<MigrationReport, String> {
    let source = fs::read(json_path).map_err(|error| format!("无法读取源 JSON：{error}"))?;
    dry_run_json_bytes_to_vault(root, &source)
}

pub(crate) fn dry_run_json_bytes_to_vault(
    root: &VaultRoot,
    source: &[u8],
) -> Result<MigrationReport, String> {
    let snapshot: WorkspaceSnapshot =
        serde_json::from_slice(source).map_err(|error| format!("无法解析源 JSON：{error}"))?;
    snapshot.validate()?;
    let files = plan_snapshot(&snapshot)?;
    let mut conflicts = Vec::new();
    let mut warnings = Vec::new();
    let _ = detect_plan_collisions(root, &files, &mut conflicts, &mut warnings)?;
    Ok(MigrationReport {
        txid: Ulid::new().to_string(),
        source_sha256: sha256_bytes(source),
        expected_files: files.len(),
        mappings: files.iter().map(|file| file.mapping.clone()).collect(),
        conflicts,
        warnings,
        applied: false,
    })
}

pub fn apply_json_to_vault(root: &VaultRoot, json_path: &Path) -> Result<MigrationReport, String> {
    apply_json_to_vault_with_txid(root, json_path, &Ulid::new().to_string())
}

pub(crate) fn apply_json_to_vault_with_txid(
    root: &VaultRoot,
    json_path: &Path,
    txid: &str,
) -> Result<MigrationReport, String> {
    with_guard(root, |guard| {
        apply_json_to_vault_guarded(guard, json_path, txid)
    })?
}

pub(crate) fn apply_json_to_vault_guarded(
    guard: &VaultTransactionGuard<'_>,
    json_path: &Path,
    txid: &str,
) -> Result<MigrationReport, String> {
    validate_migration_txid(txid)?;
    let root = guard.root();
    ensure_no_unfinished_transaction(root)?;
    apply_json_to_vault_unlocked(root, json_path, txid)
}

pub(crate) fn apply_json_bytes_to_vault_guarded(
    guard: &VaultTransactionGuard<'_>,
    source: &[u8],
    txid: &str,
) -> Result<MigrationReport, String> {
    validate_migration_txid(txid)?;
    let root = guard.root();
    ensure_no_unfinished_transaction(root)?;
    apply_json_bytes_to_vault_unlocked(root, source, txid)
}

fn apply_json_to_vault_unlocked(
    root: &VaultRoot,
    json_path: &Path,
    txid: &str,
) -> Result<MigrationReport, String> {
    let source = fs::read(json_path).map_err(|error| format!("无法读取源 JSON：{error}"))?;
    apply_json_bytes_to_vault_unlocked(root, &source, txid)
}

fn apply_json_bytes_to_vault_unlocked(
    root: &VaultRoot,
    source: &[u8],
    txid: &str,
) -> Result<MigrationReport, String> {
    let snapshot: WorkspaceSnapshot =
        serde_json::from_slice(source).map_err(|error| format!("无法解析源 JSON：{error}"))?;
    snapshot.validate()?;
    let files = plan_snapshot(&snapshot)?;
    let mut conflicts = Vec::new();
    let mut warnings = Vec::new();
    let idempotent = detect_plan_collisions(root, &files, &mut conflicts, &mut warnings)?;
    if !conflicts.is_empty() {
        return Err(format!("Vault 迁移存在 {} 个冲突，未写入", conflicts.len()));
    }

    if idempotent {
        let rebuilt = rebuild_workspace(root)?;
        if normalized_json(&snapshot)? != normalized_json(&rebuilt)? {
            return Err("现有 Vault 文件与源 JSON 映射相同但重建结果不一致".into());
        }
        return Ok(MigrationReport {
            txid: txid.to_owned(),
            source_sha256: sha256_bytes(source),
            expected_files: files.len(),
            mappings: files.into_iter().map(|file| file.mapping).collect(),
            conflicts,
            warnings,
            applied: true,
        });
    }
    let import_relative = PathBuf::from(".lifeos-import").join(txid);
    let import_root_path = root.safe_path(&import_relative)?;
    fs::create_dir_all(&import_root_path)
        .map_err(|error| format!("无法创建迁移临时树：{error}"))?;
    let import_root = VaultRoot::open(&import_root_path)?;

    let result: Result<(), String> = (|| {
        fs::create_dir_all(import_root.safe_path(Path::new(PROJECTS_PATH))?)
            .map_err(|error| format!("无法创建临时项目目录：{error}"))?;
        for file in &files {
            write_new_file(
                &import_root,
                Path::new(&file.mapping.relative_path),
                file.content.as_bytes(),
            )?;
        }
        let rebuilt = rebuild_workspace(&import_root)?;
        if normalized_json(&snapshot)? != normalized_json(&rebuilt)? {
            return Err("临时 Vault 重建结果与源 JSON 不一致".into());
        }
        install_import_tree(root, &import_root, txid, source)?;
        Ok(())
    })();

    if let Err(error) = result {
        let journal_exists = root.safe_path(&journal_relative(txid))?.exists();
        if import_root_path.exists() && !journal_exists {
            fs::remove_dir_all(&import_root_path)
                .map_err(|cleanup| format!("{error}；且无法清理迁移临时树：{cleanup}"))?;
        }
        return Err(error);
    }

    Ok(MigrationReport {
        txid: txid.to_owned(),
        source_sha256: sha256_bytes(source),
        expected_files: files.len(),
        mappings: files.into_iter().map(|file| file.mapping).collect(),
        conflicts,
        warnings,
        applied: true,
    })
}

pub fn rebuild_workspace(root: &VaultRoot) -> Result<WorkspaceSnapshot, String> {
    let workspace_path = root.safe_path(Path::new(WORKSPACE_PATH))?;
    let workspace = parse_markdown_file(&workspace_path)?;
    require_schema(&workspace, "lifeos.workspace/v1")?;
    let mut snapshot = WorkspaceSnapshot {
        schema_version: 1,
        id: string_field(&workspace, "lifeos_id")?,
        name: string_field(&workspace, "name")?,
        revision: u64_field(&workspace, "revision")?,
        projects: Vec::new(),
        notes: Vec::new(),
        goals: Vec::new(),
        actions: Vec::new(),
        workflows: workflow_vec_field(&workspace, "workflows")?,
        time_plans: time_plan_vec_field(&workspace, "time_plans")?,
        time_sessions: time_session_vec_field(&workspace, "time_sessions")?,
        finance_accounts: finance_account_vec_field(&workspace, "finance_accounts")?,
        finance_categories: finance_category_vec_field(&workspace, "finance_categories")?,
        project_budgets: project_budget_vec_field(&workspace, "project_budgets")?,
        finance_transactions: finance_transaction_vec_field(&workspace, "finance_transactions")?,
        habits: yaml_list_field(&workspace, "habits", "习惯")?,
        habit_logs: yaml_list_field(&workspace, "habit_logs", "习惯记录")?,
        habit_pauses: yaml_list_field(&workspace, "habit_pauses", "习惯暂停")?,
        journal_entries: Vec::new(),
        review_entries: Vec::new(),
        creator_contents: yaml_list_field(&workspace, "creator_contents", "创作内容")?,
        creator_publications: yaml_list_field(&workspace, "creator_publications", "创作发布")?,
        creator_metrics: yaml_list_field(&workspace, "creator_metrics", "创作数据快照")?,
        creator_weekly_reviews: yaml_list_field(
            &workspace,
            "creator_weekly_reviews",
            "创作周复盘",
        )?,
        exam_campaigns: yaml_list_field(&workspace, "exam_campaigns", "备考项目")?,
        exam_phase_plans: yaml_list_field(&workspace, "exam_phase_plans", "备考阶段")?,
        exam_trainings: yaml_list_field(&workspace, "exam_trainings", "训练记录")?,
        exam_mistakes: yaml_list_field(&workspace, "exam_mistakes", "错题记录")?,
        exam_mock_exams: yaml_list_field(&workspace, "exam_mock_exams", "模考记录")?,
        exam_reviews: yaml_list_field(&workspace, "exam_reviews", "备考复盘")?,
        beauty_profiles: yaml_list_field(&workspace, "beauty_profiles", "健康档案")?,
        weight_entries: yaml_list_field(&workspace, "weight_entries", "体重记录")?,
        posture_items: yaml_list_field(&workspace, "posture_items", "体态项目")?,
        beauty_trainings: yaml_list_field(&workspace, "beauty_trainings", "健康训练")?,
        health_photos: yaml_list_field(&workspace, "health_photos", "健康照片")?,
        beauty_reviews: yaml_list_field(&workspace, "beauty_reviews", "健康复盘")?,
        card_candidates: Vec::new(),
        knowledge_cards: Vec::new(),
        attachments: attachment_vec_field(&workspace, "attachments")?,
        created_at: string_field(&workspace, "created_at")?,
        updated_at: string_field(&workspace, "updated_at")?,
    };

    let projects_root = root.safe_path(Path::new(PROJECTS_PATH))?;
    if projects_root.exists() {
        let mut processed_managed = HashSet::new();
        for entry in
            fs::read_dir(&projects_root).map_err(|error| format!("无法扫描项目目录：{error}"))?
        {
            let entry = entry.map_err(|error| format!("无法读取项目目录项：{error}"))?;
            if entry
                .file_type()
                .map_err(|error| format!("无法读取项目目录类型：{error}"))?
                .is_symlink()
            {
                return Err(format!(
                    "项目目录不能是符号链接：{}",
                    entry.path().display()
                ));
            }
            if !entry.path().is_dir() {
                continue;
            }
            let project_file = entry.path().join("项目.md");
            if !project_file.exists() {
                continue;
            }
            let Some(parsed_project) = maybe_parse_managed_file(&project_file)? else {
                continue;
            };
            processed_managed.insert(project_file.clone());
            require_schema(&parsed_project, "lifeos.project/v1")?;
            let project = project_from_markdown(&parsed_project)?;
            let folder_name = entry.file_name().to_string_lossy().into_owned();
            if !folder_name.ends_with(&format!("--{}", project.id)) {
                return Err(format!(
                    "项目 {} 的物理目录与 frontmatter ID 不一致",
                    project.id
                ));
            }
            for path in markdown_files(&entry.path())? {
                if path == project_file {
                    continue;
                }
                let Some(parsed) = maybe_parse_managed_file(&path)? else {
                    continue;
                };
                processed_managed.insert(path.clone());
                let schema = string_field(&parsed, "lifeos_schema")?;
                let physical_project_id = match schema.as_str() {
                    "lifeos.note/v1" | "lifeos.goal/v1" | "lifeos.action/v1" => {
                        string_field(&parsed, "project_id")?
                    }
                    "lifeos.project/v1" => {
                        return Err(format!("项目目录内出现重复项目文件：{}", path.display()));
                    }
                    _ => return Err(format!("未知 LifeOS schema：{schema}")),
                };
                if physical_project_id != project.id {
                    return Err(format!(
                        "受管文件 {} 被跨项目移动：frontmatter project_id={}，物理项目={}",
                        path.display(),
                        physical_project_id,
                        project.id
                    ));
                }
                match schema.as_str() {
                    "lifeos.note/v1" => snapshot.notes.push(note_from_markdown(&parsed)?),
                    "lifeos.goal/v1" => snapshot.goals.push(goal_from_markdown(&parsed)?),
                    "lifeos.action/v1" => snapshot.actions.push(action_from_markdown(&parsed)?),
                    _ => unreachable!(),
                }
            }
            snapshot.projects.push(project);
        }
        for path in markdown_files(&projects_root)? {
            if processed_managed.contains(&path) {
                continue;
            }
            if maybe_parse_managed_file(&path)?.is_some() {
                return Err(format!(
                    "发现不属于合法项目目录的受管 LifeOS 文件（orphan/move）：{}",
                    path.display()
                ));
            }
        }
    }
    let journals_root = root.safe_path(Path::new(JOURNALS_PATH))?;
    if journals_root.exists() {
        for path in markdown_files(&journals_root)? {
            let Some(parsed) = maybe_parse_managed_file(&path)? else {
                continue;
            };
            require_schema(&parsed, "lifeos.journal/v1")?;
            let entry = journal_from_markdown(&parsed)?;
            let expected = format!(
                "{}/{}/{}/{}.md",
                JOURNALS_PATH,
                &entry.date[..4],
                &entry.date[5..7],
                entry.date
            );
            let relative = path
                .strip_prefix(root.path())
                .map_err(|_| "日记路径不在 Vault 内")?
                .to_string_lossy();
            if relative != expected {
                return Err(format!("日记 {} 的物理路径与日期不一致", entry.id));
            }
            snapshot.journal_entries.push(entry);
        }
    }
    let reviews_root = root.safe_path(Path::new(REVIEWS_PATH))?;
    if reviews_root.exists() {
        for path in markdown_files(&reviews_root)? {
            let Some(parsed) = maybe_parse_managed_file(&path)? else {
                continue;
            };
            require_schema(&parsed, "lifeos.review/v1")?;
            let review = review_from_markdown(&parsed)?;
            let expected = review_relative(&review)?;
            let relative = path
                .strip_prefix(root.path())
                .map_err(|_| "复盘路径不在 Vault 内")?
                .to_string_lossy();
            if relative != expected {
                return Err(format!("复盘 {} 的物理路径与范围不一致", review.id));
            }
            snapshot.review_entries.push(review);
        }
    }
    let cards_root = root.safe_path(Path::new(CARDS_PATH))?;
    if cards_root.exists() {
        for path in markdown_files(&cards_root)? {
            let Some(parsed) = maybe_parse_managed_file(&path)? else {
                continue;
            };
            let schema = string_field(&parsed, "lifeos_schema")?;
            let relative = path
                .strip_prefix(root.path())
                .map_err(|_| "卡片路径不在 Vault 内")?
                .to_string_lossy()
                .into_owned();
            match schema.as_str() {
                "lifeos.card-candidate/v1" => {
                    let candidate = card_candidate_from_markdown(&parsed)?;
                    let expected = format!("{}/候选卡片/{}.md", CARDS_PATH, candidate.id);
                    if relative != expected {
                        return Err(format!("候选卡片 {} 的物理路径无效", candidate.id));
                    }
                    snapshot.card_candidates.push(candidate);
                }
                "lifeos.knowledge-card/v1" => {
                    let card = knowledge_card_from_markdown(&parsed)?;
                    let folder = card_type_folder(&card.r#type)?;
                    let expected_suffix = format!("--{}.md", card.id);
                    if !relative.starts_with(&format!("{}/{folder}/", CARDS_PATH))
                        || !relative.ends_with(&expected_suffix)
                    {
                        return Err(format!("正式卡片 {} 的物理路径与类型不一致", card.id));
                    }
                    snapshot.knowledge_cards.push(card);
                }
                _ => return Err(format!("卡片盒中出现未知 LifeOS schema：{schema}")),
            }
        }
    }
    snapshot.projects.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.notes.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.goals.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.actions.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.journal_entries.sort_by(|a, b| a.date.cmp(&b.date));
    snapshot.review_entries.sort_by(|a, b| {
        (&a.period_start, &a.project_id, &a.id).cmp(&(&b.period_start, &b.project_id, &b.id))
    });
    snapshot.card_candidates.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.knowledge_cards.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.attachments.sort_by(|a, b| a.id.cmp(&b.id));
    snapshot.validate()?;
    Ok(snapshot)
}

pub fn baseline_file(root: &VaultRoot, relative: &Path) -> Result<FileBaseline, String> {
    let path = root.safe_path(relative)?;
    let bytes = fs::read(&path).map_err(|error| format!("无法读取基线文件：{error}"))?;
    let metadata = fs::metadata(&path).map_err(|error| format!("无法读取基线元数据：{error}"))?;
    let content =
        String::from_utf8(bytes.clone()).map_err(|_| "Vault 文件不是 UTF-8".to_string())?;
    let parsed = parse_markdown(&content)?;
    Ok(FileBaseline {
        relative_path: path_to_string(relative)?,
        mtime_ns: modified_ns(&metadata)?,
        size: metadata.len(),
        sha256: sha256_bytes(&bytes),
        revision: u64_field(&parsed, "revision")?,
        content,
    })
}

pub fn verified_replace(
    root: &VaultRoot,
    baseline: &FileBaseline,
    pending: &str,
) -> Result<FileBaseline, Box<VaultConflict>> {
    let _lock =
        acquire_vault_lock(root).map_err(|reason| conflict_for_error(baseline, pending, reason))?;
    ensure_no_unfinished_transaction(root)
        .map_err(|reason| conflict_for_error(baseline, pending, reason))?;
    verified_replace_unlocked(root, baseline, pending)
}

fn verified_replace_unlocked(
    root: &VaultRoot,
    baseline: &FileBaseline,
    pending: &str,
) -> Result<FileBaseline, Box<VaultConflict>> {
    let relative = Path::new(&baseline.relative_path);
    let path = root
        .safe_path(relative)
        .map_err(|reason| conflict_for_error(baseline, pending, reason))?;
    let current = fs::read(&path).map_err(|error| {
        conflict_for_error(
            baseline,
            pending,
            format!("目标文件已消失或不可读：{error}"),
        )
    })?;
    let metadata = fs::metadata(&path).map_err(|error| {
        conflict_for_error(baseline, pending, format!("无法读取目标元数据：{error}"))
    })?;
    let current_hash = sha256_bytes(&current);
    if current_hash != baseline.sha256 {
        return Err(Box::new(VaultConflict {
            relative_path: baseline.relative_path.clone(),
            reason: "Vault 文件内容已在基线后改变".into(),
            baseline_content: baseline.content.clone(),
            vault_content: String::from_utf8_lossy(&current).into_owned(),
            pending_content: pending.into(),
            baseline_sha256: baseline.sha256.clone(),
            vault_sha256: current_hash,
            pending_sha256: sha256_bytes(pending.as_bytes()),
        }));
    }
    let pending_parsed =
        parse_markdown(pending).map_err(|reason| conflict_for_error(baseline, pending, reason))?;
    validate_pending_replacement(root, baseline, &pending_parsed)
        .map_err(|reason| conflict_for_error(baseline, pending, reason))?;
    let _metadata_changed = metadata.len() != baseline.size
        || modified_ns(&metadata).unwrap_or_default() != baseline.mtime_ns;
    write_with_backup(root, relative, pending.as_bytes())
        .map_err(|reason| conflict_for_error(baseline, pending, reason))?;
    baseline_file(root, relative).map_err(|reason| conflict_for_error(baseline, pending, reason))
}

fn validate_pending_replacement(
    root: &VaultRoot,
    baseline: &FileBaseline,
    pending: &ParsedMarkdown,
) -> Result<(), String> {
    let original = parse_markdown(&baseline.content)?;
    let original_schema = string_field(&original, "lifeos_schema")?;
    let pending_schema = string_field(pending, "lifeos_schema")?;
    if pending_schema != original_schema {
        return Err("待写文件 schema 与基线不一致".into());
    }
    let original_id = string_field(&original, "lifeos_id")?;
    let pending_id = string_field(pending, "lifeos_id")?;
    if pending_id != original_id {
        return Err("待写文件 lifeos_id 与基线不一致".into());
    }
    let frozen_fields: &[&str] = match pending_schema.as_str() {
        "lifeos.workspace/v1" => &[],
        "lifeos.project/v1" => &["workspace_id"],
        "lifeos.note/v1" => &["workspace_id", "project_id", "parent_id", "kind"],
        "lifeos.goal/v1" => &["workspace_id", "project_id", "type"],
        "lifeos.action/v1" => &["workspace_id", "project_id", "goal_id"],
        "lifeos.journal/v1" => &["workspace_id", "date", "prompt_version"],
        "lifeos.review/v1" => &[
            "workspace_id",
            "scope",
            "period_start",
            "period_end",
            "project_id",
            "prompt_version",
        ],
        "lifeos.card-candidate/v1" => &[
            "workspace_id",
            "source_journal_id",
            "source_prompt_index",
            "source_excerpt",
        ],
        "lifeos.knowledge-card/v1" => &[
            "workspace_id",
            "type",
            "source_candidate_id",
            "source_journal_id",
            "source_excerpt",
        ],
        _ => return Err(format!("未知 LifeOS schema：{pending_schema}")),
    };
    for key in frozen_fields {
        if field(&original, key)? != field(pending, key)? {
            return Err(format!("待写文件不能修改身份或关系字段 {key}"));
        }
    }
    let original_revision = u64_field(&original, "revision")?;
    if original_revision != baseline.revision {
        return Err("基线 revision 与基线内容不一致".into());
    }
    let pending_revision = u64_field(pending, "revision")?;
    if pending_revision
        != original_revision
            .checked_add(1)
            .ok_or("文件 revision 溢出")?
    {
        return Err("待写文件 revision 必须严格递增 1".into());
    }
    validate_stable_id(&pending_id)?;
    match pending_schema.as_str() {
        "lifeos.workspace/v1" => {
            let _: String = string_field(pending, "name")?;
            validate_rfc3339(&string_field(pending, "created_at")?)?;
            validate_rfc3339(&string_field(pending, "updated_at")?)?;
        }
        "lifeos.project/v1" => {
            let project = project_from_markdown(pending)?;
            validate_stable_id(&project.workspace_id)?;
            require_value(
                &project.status,
                &["active", "paused", "completed", "archived"],
                "项目状态",
            )?;
        }
        "lifeos.note/v1" => {
            let note = note_from_markdown(pending)?;
            validate_stable_id(&note.project_id)?;
            require_value(&note.kind, &["folder", "document"], "笔记类型")?;
            if note.kind == "folder" && !note.content.is_empty() {
                return Err("文件夹笔记不能包含正文".into());
            }
        }
        "lifeos.goal/v1" => {
            let goal = goal_from_markdown(pending)?;
            validate_stable_id(&goal.project_id)?;
            require_value(&goal.r#type, &["numeric", "staged"], "目标类型")?;
            require_value(
                &goal.status,
                &["active", "paused", "completed", "abandoned"],
                "目标状态",
            )?;
            if goal.r#type == "numeric"
                && goal
                    .target_value
                    .is_none_or(|value| !value.is_finite() || value <= 0.0)
            {
                return Err("数值目标缺少有效目标值".into());
            }
        }
        "lifeos.action/v1" => {
            let action = action_from_markdown(pending)?;
            validate_stable_id(&action.project_id)?;
            require_value(
                &action.status,
                &["inbox", "planned", "in_progress", "completed", "cancelled"],
                "行动状态",
            )?;
            require_value(&action.priority, &["low", "normal", "high"], "行动优先级")?;
            if (action.status == "completed") != action.completed_at.is_some() {
                return Err("行动状态与 completed_at 不一致".into());
            }
        }
        "lifeos.journal/v1" => {
            let entry = journal_from_markdown(pending)?;
            require_value(&entry.status, &["draft", "completed"], "日记状态")?;
            if entry.prompt_version != "daily-v1"
                || entry.mood.is_some_and(|value| !(1..=5).contains(&value))
                || entry.energy.is_some_and(|value| !(1..=5).contains(&value))
            {
                return Err("日记元数据无效".into());
            }
        }
        "lifeos.review/v1" => {
            let review = review_from_markdown(pending)?;
            require_value(&review.scope, &["monthly", "project"], "复盘范围")?;
            require_value(&review.status, &["draft", "completed"], "复盘状态")?;
            if review.prompt_version != "review-v1" {
                return Err("复盘问题版本无效".into());
            }
        }
        "lifeos.card-candidate/v1" => {
            let _ = card_candidate_from_markdown(pending)?;
        }
        "lifeos.knowledge-card/v1" => {
            let _ = knowledge_card_from_markdown(pending)?;
        }
        _ => unreachable!(),
    }
    validate_candidate_snapshot(root, &pending_schema, &pending_id, pending)?;
    Ok(())
}

fn validate_candidate_snapshot(
    root: &VaultRoot,
    schema: &str,
    id: &str,
    pending: &ParsedMarkdown,
) -> Result<(), String> {
    let mut snapshot = rebuild_workspace(root)?;
    match schema {
        "lifeos.workspace/v1" => {
            snapshot.id = string_field(pending, "lifeos_id")?;
            snapshot.name = string_field(pending, "name")?;
            snapshot.revision = u64_field(pending, "revision")?;
            snapshot.workflows = workflow_vec_field(pending, "workflows")?;
            snapshot.time_plans = time_plan_vec_field(pending, "time_plans")?;
            snapshot.time_sessions = time_session_vec_field(pending, "time_sessions")?;
            snapshot.finance_accounts = finance_account_vec_field(pending, "finance_accounts")?;
            snapshot.finance_categories =
                finance_category_vec_field(pending, "finance_categories")?;
            snapshot.project_budgets = project_budget_vec_field(pending, "project_budgets")?;
            snapshot.finance_transactions =
                finance_transaction_vec_field(pending, "finance_transactions")?;
            snapshot.habits = yaml_list_field::<Habit>(pending, "habits", "习惯")?;
            snapshot.habit_logs = yaml_list_field::<HabitLog>(pending, "habit_logs", "习惯记录")?;
            snapshot.habit_pauses =
                yaml_list_field::<HabitPause>(pending, "habit_pauses", "习惯暂停")?;
            snapshot.creator_contents =
                yaml_list_field::<CreatorContent>(pending, "creator_contents", "创作内容")?;
            snapshot.creator_publications =
                yaml_list_field::<CreatorPublication>(pending, "creator_publications", "创作发布")?;
            snapshot.creator_metrics = yaml_list_field::<CreatorMetricSnapshot>(
                pending,
                "creator_metrics",
                "创作数据快照",
            )?;
            snapshot.creator_weekly_reviews = yaml_list_field::<CreatorWeeklyReview>(
                pending,
                "creator_weekly_reviews",
                "创作周复盘",
            )?;
            snapshot.exam_campaigns =
                yaml_list_field::<ExamCampaign>(pending, "exam_campaigns", "备考项目")?;
            snapshot.exam_phase_plans =
                yaml_list_field::<ExamPhasePlan>(pending, "exam_phase_plans", "备考阶段")?;
            snapshot.exam_trainings =
                yaml_list_field::<ExamTraining>(pending, "exam_trainings", "训练记录")?;
            snapshot.exam_mistakes =
                yaml_list_field::<ExamMistake>(pending, "exam_mistakes", "错题记录")?;
            snapshot.exam_mock_exams =
                yaml_list_field::<ExamMockExam>(pending, "exam_mock_exams", "模考记录")?;
            snapshot.exam_reviews =
                yaml_list_field::<ExamReview>(pending, "exam_reviews", "备考复盘")?;
            snapshot.beauty_profiles =
                yaml_list_field::<BeautyProfile>(pending, "beauty_profiles", "健康档案")?;
            snapshot.weight_entries =
                yaml_list_field::<WeightEntry>(pending, "weight_entries", "体重记录")?;
            snapshot.posture_items =
                yaml_list_field::<PostureItem>(pending, "posture_items", "体态项目")?;
            snapshot.beauty_trainings =
                yaml_list_field::<BeautyTraining>(pending, "beauty_trainings", "健康训练")?;
            snapshot.health_photos =
                yaml_list_field::<HealthPhoto>(pending, "health_photos", "健康照片")?;
            snapshot.beauty_reviews =
                yaml_list_field::<BeautyReview>(pending, "beauty_reviews", "健康复盘")?;
            snapshot.attachments = attachment_vec_field(pending, "attachments")?;
            snapshot.created_at = string_field(pending, "created_at")?;
            snapshot.updated_at = string_field(pending, "updated_at")?;
        }
        "lifeos.project/v1" => {
            let replacement = project_from_markdown(pending)?;
            let target = snapshot
                .projects
                .iter_mut()
                .find(|item| item.id == id)
                .ok_or("待替换项目不在当前 Workspace")?;
            *target = replacement;
        }
        "lifeos.note/v1" => {
            let replacement = note_from_markdown(pending)?;
            let target = snapshot
                .notes
                .iter_mut()
                .find(|item| item.id == id)
                .ok_or("待替换笔记不在当前 Workspace")?;
            *target = replacement;
        }
        "lifeos.goal/v1" => {
            let replacement = goal_from_markdown(pending)?;
            let target = snapshot
                .goals
                .iter_mut()
                .find(|item| item.id == id)
                .ok_or("待替换目标不在当前 Workspace")?;
            *target = replacement;
        }
        "lifeos.action/v1" => {
            let replacement = action_from_markdown(pending)?;
            let target = snapshot
                .actions
                .iter_mut()
                .find(|item| item.id == id)
                .ok_or("待替换行动不在当前 Workspace")?;
            *target = replacement;
        }
        "lifeos.journal/v1" => {
            let replacement = journal_from_markdown(pending)?;
            let target = snapshot
                .journal_entries
                .iter_mut()
                .find(|item| item.id == id)
                .ok_or("待替换日记不在当前 Workspace")?;
            *target = replacement;
        }
        "lifeos.review/v1" => {
            let replacement = review_from_markdown(pending)?;
            let target = snapshot
                .review_entries
                .iter_mut()
                .find(|item| item.id == id)
                .ok_or("待替换复盘不在当前 Workspace")?;
            *target = replacement;
        }
        "lifeos.card-candidate/v1" => {
            let replacement = card_candidate_from_markdown(pending)?;
            let target = snapshot
                .card_candidates
                .iter_mut()
                .find(|item| item.id == id)
                .ok_or("待替换候选卡片不在当前 Workspace")?;
            *target = replacement;
        }
        "lifeos.knowledge-card/v1" => {
            let replacement = knowledge_card_from_markdown(pending)?;
            let target = snapshot
                .knowledge_cards
                .iter_mut()
                .find(|item| item.id == id)
                .ok_or("待替换正式卡片不在当前 Workspace")?;
            *target = replacement;
        }
        _ => return Err(format!("未知 LifeOS schema：{schema}")),
    }
    snapshot.validate()
}

fn validate_rfc3339(value: &str) -> Result<(), String> {
    chrono::DateTime::parse_from_rfc3339(value)
        .map(|_| ())
        .map_err(|_| "时间必须是 RFC 3339".into())
}

fn require_value(value: &str, allowed: &[&str], label: &str) -> Result<(), String> {
    if allowed.contains(&value) {
        Ok(())
    } else {
        Err(format!("{label}无效：{value}"))
    }
}

pub fn decode_markdown(input: &str) -> Result<(BTreeMap<String, YamlValue>, String), String> {
    let parsed = parse_markdown(input)?;
    Ok((parsed.fields, parsed.body))
}

pub fn encode_markdown(fields: &BTreeMap<String, YamlValue>, body: &str) -> Result<String, String> {
    reject_unsafe_yaml_values(fields)?;
    let yaml = yaml_serde::to_string(fields).map_err(|error| format!("无法编码 YAML：{error}"))?;
    let yaml = yaml.trim_start_matches("---\n").trim_end_matches("\n...");
    Ok(format!(
        "---\n{}\n---\n{}",
        yaml.trim_end(),
        normalize_body(body)
    ))
}

pub fn safe_slug(value: &str) -> String {
    let mut slug = String::new();
    let mut separator = false;
    for character in value.trim().chars() {
        let forbidden = character.is_control()
            || matches!(
                character,
                '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'
            );
        if character.is_whitespace() || forbidden {
            separator = !slug.is_empty();
        } else {
            if separator && !slug.ends_with('-') {
                slug.push('-');
            }
            separator = false;
            slug.push(character);
        }
        if slug.chars().count() >= 64 {
            break;
        }
    }
    let slug = slug.trim_matches([' ', '.', '-']).to_string();
    let upper = slug.to_ascii_uppercase();
    let reserved = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if slug.is_empty() {
        "untitled".into()
    } else if reserved.contains(&upper.as_str()) {
        format!("item-{slug}")
    } else {
        slug
    }
}

fn plan_snapshot(snapshot: &WorkspaceSnapshot) -> Result<Vec<PlannedFile>, String> {
    snapshot.validate()?;
    validate_stable_id(&snapshot.id)?;
    let mut files = vec![planned_workspace(snapshot)?];
    let projects: HashMap<&str, &Project> = snapshot
        .projects
        .iter()
        .map(|project| (project.id.as_str(), project))
        .collect();
    let notes: HashMap<&str, &Note> = snapshot
        .notes
        .iter()
        .map(|note| (note.id.as_str(), note))
        .collect();
    for project in &snapshot.projects {
        validate_stable_id(&project.id)?;
        files.push(planned_project(snapshot, project)?);
    }
    for note in &snapshot.notes {
        validate_stable_id(&note.id)?;
        files.push(planned_note(snapshot, note, &projects, &notes)?);
    }
    for goal in &snapshot.goals {
        validate_stable_id(&goal.id)?;
        files.push(planned_goal(snapshot, goal, &projects)?);
    }
    for action in &snapshot.actions {
        validate_stable_id(&action.id)?;
        files.push(planned_action(snapshot, action, &projects)?);
    }
    for entry in &snapshot.journal_entries {
        validate_stable_id(&entry.id)?;
        files.push(planned_journal(snapshot, entry)?);
    }
    for review in &snapshot.review_entries {
        validate_stable_id(&review.id)?;
        files.push(planned_review(snapshot, review)?);
    }
    for candidate in &snapshot.card_candidates {
        validate_stable_id(&candidate.id)?;
        files.push(planned_card_candidate(snapshot, candidate)?);
    }
    for card in &snapshot.knowledge_cards {
        validate_stable_id(&card.id)?;
        files.push(planned_knowledge_card(snapshot, card)?);
    }
    let mut casefolded = HashSet::new();
    for file in &files {
        if !casefolded.insert(file.mapping.relative_path.to_lowercase()) {
            return Err(format!(
                "Vault 路径存在大小写冲突：{}",
                file.mapping.relative_path
            ));
        }
    }
    Ok(files)
}

fn planned_workspace(snapshot: &WorkspaceSnapshot) -> Result<PlannedFile, String> {
    let fields = fields([
        ("lifeos_schema", yaml("lifeos.workspace/v1")?),
        ("lifeos_id", yaml(&snapshot.id)?),
        ("name", yaml(&snapshot.name)?),
        ("workflows", yaml(&snapshot.workflows)?),
        ("time_plans", yaml(&snapshot.time_plans)?),
        ("time_sessions", yaml(&snapshot.time_sessions)?),
        ("finance_accounts", yaml(&snapshot.finance_accounts)?),
        ("finance_categories", yaml(&snapshot.finance_categories)?),
        ("project_budgets", yaml(&snapshot.project_budgets)?),
        (
            "finance_transactions",
            yaml(&snapshot.finance_transactions)?,
        ),
        ("habits", yaml(&snapshot.habits)?),
        ("habit_logs", yaml(&snapshot.habit_logs)?),
        ("habit_pauses", yaml(&snapshot.habit_pauses)?),
        ("creator_contents", yaml(&snapshot.creator_contents)?),
        (
            "creator_publications",
            yaml(&snapshot.creator_publications)?,
        ),
        ("creator_metrics", yaml(&snapshot.creator_metrics)?),
        (
            "creator_weekly_reviews",
            yaml(&snapshot.creator_weekly_reviews)?,
        ),
        ("exam_campaigns", yaml(&snapshot.exam_campaigns)?),
        ("exam_phase_plans", yaml(&snapshot.exam_phase_plans)?),
        ("exam_trainings", yaml(&snapshot.exam_trainings)?),
        ("exam_mistakes", yaml(&snapshot.exam_mistakes)?),
        ("exam_mock_exams", yaml(&snapshot.exam_mock_exams)?),
        ("exam_reviews", yaml(&snapshot.exam_reviews)?),
        ("beauty_profiles", yaml(&snapshot.beauty_profiles)?),
        ("weight_entries", yaml(&snapshot.weight_entries)?),
        ("posture_items", yaml(&snapshot.posture_items)?),
        ("beauty_trainings", yaml(&snapshot.beauty_trainings)?),
        ("health_photos", yaml(&snapshot.health_photos)?),
        ("beauty_reviews", yaml(&snapshot.beauty_reviews)?),
        ("attachments", yaml(&snapshot.attachments)?),
        ("revision", yaml(snapshot.revision)?),
        ("created_at", yaml(&snapshot.created_at)?),
        ("updated_at", yaml(&snapshot.updated_at)?),
    ]);
    planned(
        "workspace",
        &snapshot.id,
        WORKSPACE_PATH,
        fields,
        "LifeOS 工作区\n",
    )
}

fn project_directory(project: &Project) -> String {
    format!("{}--{}", safe_slug(&project.name), project.id)
}

fn planned_project(snapshot: &WorkspaceSnapshot, project: &Project) -> Result<PlannedFile, String> {
    let path = format!("{}/{}/项目.md", PROJECTS_PATH, project_directory(project));
    let fields = fields([
        ("lifeos_schema", yaml("lifeos.project/v1")?),
        ("lifeos_id", yaml(&project.id)?),
        ("workspace_id", yaml(&snapshot.id)?),
        ("name", yaml(&project.name)?),
        ("status", yaml(&project.status)?),
        ("workflow_id", yaml(&project.workflow_id)?),
        ("current_stage_id", yaml(&project.current_stage_id)?),
        ("revision", yaml(snapshot.revision)?),
        ("created_at", yaml(&project.created_at)?),
        ("updated_at", yaml(&project.updated_at)?),
    ]);
    planned("project", &project.id, &path, fields, &project.description)
}

fn planned_note(
    snapshot: &WorkspaceSnapshot,
    note: &Note,
    projects: &HashMap<&str, &Project>,
    notes: &HashMap<&str, &Note>,
) -> Result<PlannedFile, String> {
    let project = projects
        .get(note.project_id.as_str())
        .ok_or("笔记项目不存在")?;
    let mut components = Vec::new();
    let mut current = note.parent_id.as_deref();
    while let Some(parent_id) = current {
        let parent = notes.get(parent_id).ok_or("笔记父级不存在")?;
        components.push(format!("{}--{}", safe_slug(&parent.title), parent.id));
        current = parent.parent_id.as_deref();
    }
    components.reverse();
    let own = format!("{}--{}", safe_slug(&note.title), note.id);
    let leaf = if note.kind == "folder" {
        components.push(own);
        "_目录.md".to_string()
    } else {
        format!("{own}.md")
    };
    components.push(leaf);
    let path = format!(
        "{}/{}/笔记/{}",
        PROJECTS_PATH,
        project_directory(project),
        components.join("/")
    );
    let fields = fields([
        ("lifeos_schema", yaml("lifeos.note/v1")?),
        ("lifeos_id", yaml(&note.id)?),
        ("workspace_id", yaml(&snapshot.id)?),
        ("project_id", yaml(&note.project_id)?),
        ("parent_id", yaml(&note.parent_id)?),
        ("kind", yaml(&note.kind)?),
        ("title", yaml(&note.title)?),
        ("sort_order", yaml(note.sort_order)?),
        ("revision", yaml(snapshot.revision)?),
        ("created_at", yaml(&note.created_at)?),
        ("updated_at", yaml(&note.updated_at)?),
    ]);
    planned("note", &note.id, &path, fields, &note.content)
}

fn planned_goal(
    snapshot: &WorkspaceSnapshot,
    goal: &Goal,
    projects: &HashMap<&str, &Project>,
) -> Result<PlannedFile, String> {
    let project = projects
        .get(goal.project_id.as_str())
        .ok_or("目标项目不存在")?;
    let path = format!(
        "{}/{}/目标/{}--{}.md",
        PROJECTS_PATH,
        project_directory(project),
        safe_slug(&goal.title),
        goal.id
    );
    let fields = fields([
        ("lifeos_schema", yaml("lifeos.goal/v1")?),
        ("lifeos_id", yaml(&goal.id)?),
        ("workspace_id", yaml(&snapshot.id)?),
        ("project_id", yaml(&goal.project_id)?),
        ("title", yaml(&goal.title)?),
        ("type", yaml(&goal.r#type)?),
        ("status", yaml(&goal.status)?),
        ("current_value", yaml(goal.current_value)?),
        ("target_value", yaml(goal.target_value)?),
        ("unit", yaml(&goal.unit)?),
        ("deadline", yaml(&goal.deadline)?),
        ("source_note_ids", yaml(&goal.source_note_ids)?),
        ("revision", yaml(snapshot.revision)?),
        ("created_at", yaml(&goal.created_at)?),
        ("updated_at", yaml(&goal.updated_at)?),
    ]);
    planned("goal", &goal.id, &path, fields, "")
}

fn planned_action(
    snapshot: &WorkspaceSnapshot,
    action: &Action,
    projects: &HashMap<&str, &Project>,
) -> Result<PlannedFile, String> {
    let project = projects
        .get(action.project_id.as_str())
        .ok_or("行动项目不存在")?;
    let path = format!(
        "{}/{}/行动/{}--{}.md",
        PROJECTS_PATH,
        project_directory(project),
        safe_slug(&action.title),
        action.id
    );
    let fields = fields([
        ("lifeos_schema", yaml("lifeos.action/v1")?),
        ("lifeos_id", yaml(&action.id)?),
        ("workspace_id", yaml(&snapshot.id)?),
        ("project_id", yaml(&action.project_id)?),
        ("goal_id", yaml(&action.goal_id)?),
        ("title", yaml(&action.title)?),
        ("status", yaml(&action.status)?),
        ("priority", yaml(&action.priority)?),
        ("planned_date", yaml(&action.planned_date)?),
        ("core_rank", yaml(action.core_rank)?),
        ("completed_at", yaml(&action.completed_at)?),
        ("source_note_ids", yaml(&action.source_note_ids)?),
        ("revision", yaml(snapshot.revision)?),
        ("created_at", yaml(&action.created_at)?),
        ("updated_at", yaml(&action.updated_at)?),
    ]);
    planned("action", &action.id, &path, fields, "")
}

fn planned_journal(
    snapshot: &WorkspaceSnapshot,
    entry: &JournalEntry,
) -> Result<PlannedFile, String> {
    let path = format!(
        "{}/{}/{}/{}.md",
        JOURNALS_PATH,
        &entry.date[..4],
        &entry.date[5..7],
        entry.date
    );
    let fields = fields([
        ("lifeos_schema", yaml("lifeos.journal/v1")?),
        ("lifeos_id", yaml(&entry.id)?),
        ("workspace_id", yaml(&snapshot.id)?),
        ("title", yaml(format!("{} 日记", entry.date))?),
        ("date", yaml(&entry.date)?),
        ("mood", yaml(entry.mood)?),
        ("energy", yaml(entry.energy)?),
        ("prompt_version", yaml(&entry.prompt_version)?),
        ("status", yaml(&entry.status)?),
        ("revision", yaml(snapshot.revision)?),
        ("created_at", yaml(&entry.created_at)?),
        ("updated_at", yaml(&entry.updated_at)?),
    ]);
    planned(
        "journal",
        &entry.id,
        &path,
        fields,
        &journal_body(&entry.answers),
    )
}

fn planned_card_candidate(
    snapshot: &WorkspaceSnapshot,
    candidate: &CardCandidate,
) -> Result<PlannedFile, String> {
    let path = format!("{}/候选卡片/{}.md", CARDS_PATH, candidate.id);
    let fields = fields([
        ("lifeos_schema", yaml("lifeos.card-candidate/v1")?),
        ("lifeos_id", yaml(&candidate.id)?),
        ("workspace_id", yaml(&snapshot.id)?),
        ("source_journal_id", yaml(&candidate.source_journal_id)?),
        ("source_prompt_index", yaml(candidate.source_prompt_index)?),
        ("source_excerpt", yaml(&candidate.source_excerpt)?),
        ("type", yaml(&candidate.r#type)?),
        ("title", yaml(&candidate.title)?),
        ("status", yaml(&candidate.status)?),
        ("rejection_reason", yaml(&candidate.rejection_reason)?),
        ("formal_card_id", yaml(&candidate.formal_card_id)?),
        ("reviewed_at", yaml(&candidate.reviewed_at)?),
        ("revision", yaml(snapshot.revision)?),
        ("created_at", yaml(&candidate.created_at)?),
        ("updated_at", yaml(&candidate.updated_at)?),
    ]);
    planned(
        "card_candidate",
        &candidate.id,
        &path,
        fields,
        &candidate.content,
    )
}

fn planned_review(
    snapshot: &WorkspaceSnapshot,
    review: &ReviewEntry,
) -> Result<PlannedFile, String> {
    let path = review_relative(review)?;
    let title = if review.scope == "monthly" {
        format!("{} 月度复盘", review_month(&review.period_start)?)
    } else {
        format!("{} 项目复盘", review_month(&review.period_start)?)
    };
    let fields = fields([
        ("lifeos_schema", yaml("lifeos.review/v1")?),
        ("lifeos_id", yaml(&review.id)?),
        ("workspace_id", yaml(&snapshot.id)?),
        ("title", yaml(title)?),
        ("scope", yaml(&review.scope)?),
        ("period_start", yaml(&review.period_start)?),
        ("period_end", yaml(&review.period_end)?),
        ("project_id", yaml(&review.project_id)?),
        ("prompt_version", yaml(&review.prompt_version)?),
        ("status", yaml(&review.status)?),
        ("source_journal_ids", yaml(&review.source_journal_ids)?),
        ("source_note_ids", yaml(&review.source_note_ids)?),
        ("source_card_ids", yaml(&review.source_card_ids)?),
        ("revision", yaml(snapshot.revision)?),
        ("created_at", yaml(&review.created_at)?),
        ("updated_at", yaml(&review.updated_at)?),
    ]);
    planned(
        "review",
        &review.id,
        &path,
        fields,
        &review_body(&review.answers),
    )
}

fn review_relative(review: &ReviewEntry) -> Result<String, String> {
    let month = review_month(&review.period_start)?;
    match review.scope.as_str() {
        "monthly" => Ok(format!("{REVIEWS_PATH}/月度/{month}--{}.md", review.id)),
        "project" => {
            let project_id = review.project_id.as_deref().ok_or("项目复盘缺少项目")?;
            validate_stable_id(project_id)?;
            Ok(format!(
                "{REVIEWS_PATH}/项目/{project_id}/{month}--{}.md",
                review.id
            ))
        }
        _ => Err("复盘范围无效".into()),
    }
}

fn review_month(date: &str) -> Result<&str, String> {
    NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| "复盘开始日期无效".to_string())?;
    Ok(&date[..7])
}

fn planned_knowledge_card(
    snapshot: &WorkspaceSnapshot,
    card: &KnowledgeCard,
) -> Result<PlannedFile, String> {
    let folder = card_type_folder(&card.r#type)?;
    let path = format!(
        "{}/{}/{}--{}.md",
        CARDS_PATH,
        folder,
        safe_slug(&card.title),
        card.id
    );
    let fields = fields([
        ("lifeos_schema", yaml("lifeos.knowledge-card/v1")?),
        ("lifeos_id", yaml(&card.id)?),
        ("workspace_id", yaml(&snapshot.id)?),
        ("type", yaml(&card.r#type)?),
        ("title", yaml(&card.title)?),
        ("summary", yaml(&card.summary)?),
        ("source_candidate_id", yaml(&card.source_candidate_id)?),
        ("source_journal_id", yaml(&card.source_journal_id)?),
        ("source_excerpt", yaml(&card.source_excerpt)?),
        ("evidence", yaml(&card.evidence)?),
        ("applicable_scenario", yaml(&card.applicable_scenario)?),
        ("boundary", yaml(&card.boundary)?),
        ("status", yaml(&card.status)?),
        ("revision", yaml(snapshot.revision)?),
        ("created_at", yaml(&card.created_at)?),
        ("updated_at", yaml(&card.updated_at)?),
    ]);
    planned("knowledge_card", &card.id, &path, fields, &card.content)
}

fn planned(
    object_type: &str,
    lifeos_id: &str,
    path: &str,
    fields: BTreeMap<String, YamlValue>,
    body: &str,
) -> Result<PlannedFile, String> {
    validate_relative_path(Path::new(path))?;
    Ok(PlannedFile {
        mapping: MigrationMapping {
            object_type: object_type.into(),
            lifeos_id: lifeos_id.into(),
            relative_path: path.into(),
        },
        content: encode_markdown(&fields, body)?,
    })
}

fn project_from_markdown(parsed: &ParsedMarkdown) -> Result<Project, String> {
    Ok(Project {
        id: string_field(parsed, "lifeos_id")?,
        workspace_id: string_field(parsed, "workspace_id")?,
        name: string_field(parsed, "name")?,
        description: parsed.body.clone(),
        status: string_field(parsed, "status")?,
        workflow_id: optional_string_field(parsed, "workflow_id")?,
        current_stage_id: optional_string_field(parsed, "current_stage_id")?,
        created_at: string_field(parsed, "created_at")?,
        updated_at: string_field(parsed, "updated_at")?,
    })
}

fn note_from_markdown(parsed: &ParsedMarkdown) -> Result<Note, String> {
    Ok(Note {
        id: string_field(parsed, "lifeos_id")?,
        project_id: string_field(parsed, "project_id")?,
        parent_id: optional_string_field(parsed, "parent_id")?,
        kind: string_field(parsed, "kind")?,
        title: string_field(parsed, "title")?,
        content: parsed.body.clone(),
        sort_order: usize_field(parsed, "sort_order")?,
        created_at: string_field(parsed, "created_at")?,
        updated_at: string_field(parsed, "updated_at")?,
    })
}

fn goal_from_markdown(parsed: &ParsedMarkdown) -> Result<Goal, String> {
    Ok(Goal {
        id: string_field(parsed, "lifeos_id")?,
        project_id: string_field(parsed, "project_id")?,
        title: string_field(parsed, "title")?,
        r#type: string_field(parsed, "type")?,
        status: string_field(parsed, "status")?,
        current_value: optional_f64_field(parsed, "current_value")?,
        target_value: optional_f64_field(parsed, "target_value")?,
        unit: optional_string_field(parsed, "unit")?,
        deadline: optional_string_field(parsed, "deadline")?,
        source_note_ids: string_vec_field(parsed, "source_note_ids")?,
        created_at: string_field(parsed, "created_at")?,
        updated_at: string_field(parsed, "updated_at")?,
    })
}

fn action_from_markdown(parsed: &ParsedMarkdown) -> Result<Action, String> {
    Ok(Action {
        id: string_field(parsed, "lifeos_id")?,
        project_id: string_field(parsed, "project_id")?,
        goal_id: optional_string_field(parsed, "goal_id")?,
        title: string_field(parsed, "title")?,
        status: string_field(parsed, "status")?,
        priority: string_field(parsed, "priority")?,
        planned_date: optional_string_field(parsed, "planned_date")?,
        core_rank: optional_u8_field(parsed, "core_rank")?,
        completed_at: optional_string_field(parsed, "completed_at")?,
        source_note_ids: string_vec_field(parsed, "source_note_ids")?,
        created_at: string_field(parsed, "created_at")?,
        updated_at: string_field(parsed, "updated_at")?,
    })
}

fn journal_from_markdown(parsed: &ParsedMarkdown) -> Result<JournalEntry, String> {
    Ok(JournalEntry {
        id: string_field(parsed, "lifeos_id")?,
        date: string_field(parsed, "date")?,
        mood: optional_u8_field(parsed, "mood")?,
        energy: optional_u8_field(parsed, "energy")?,
        prompt_version: string_field(parsed, "prompt_version")?,
        status: string_field(parsed, "status")?,
        answers: journal_answers(&parsed.body)?,
        created_at: string_field(parsed, "created_at")?,
        updated_at: string_field(parsed, "updated_at")?,
    })
}

fn review_from_markdown(parsed: &ParsedMarkdown) -> Result<ReviewEntry, String> {
    Ok(ReviewEntry {
        id: string_field(parsed, "lifeos_id")?,
        scope: string_field(parsed, "scope")?,
        period_start: string_field(parsed, "period_start")?,
        period_end: string_field(parsed, "period_end")?,
        project_id: optional_string_field(parsed, "project_id")?,
        prompt_version: string_field(parsed, "prompt_version")?,
        status: string_field(parsed, "status")?,
        answers: review_answers(&parsed.body)?,
        source_journal_ids: string_vec_field(parsed, "source_journal_ids")?,
        source_note_ids: string_vec_field(parsed, "source_note_ids")?,
        source_card_ids: string_vec_field(parsed, "source_card_ids")?,
        created_at: string_field(parsed, "created_at")?,
        updated_at: string_field(parsed, "updated_at")?,
    })
}

fn card_candidate_from_markdown(parsed: &ParsedMarkdown) -> Result<CardCandidate, String> {
    Ok(CardCandidate {
        id: string_field(parsed, "lifeos_id")?,
        source_journal_id: string_field(parsed, "source_journal_id")?,
        source_prompt_index: optional_u8_field(parsed, "source_prompt_index")?
            .ok_or("候选卡片缺少来源问题序号")?,
        source_excerpt: string_field(parsed, "source_excerpt")?,
        r#type: string_field(parsed, "type")?,
        title: string_field(parsed, "title")?,
        content: parsed.body.clone(),
        status: string_field(parsed, "status")?,
        rejection_reason: optional_string_field(parsed, "rejection_reason")?,
        formal_card_id: optional_string_field(parsed, "formal_card_id")?,
        reviewed_at: optional_string_field(parsed, "reviewed_at")?,
        created_at: string_field(parsed, "created_at")?,
        updated_at: string_field(parsed, "updated_at")?,
    })
}

fn knowledge_card_from_markdown(parsed: &ParsedMarkdown) -> Result<KnowledgeCard, String> {
    Ok(KnowledgeCard {
        id: string_field(parsed, "lifeos_id")?,
        r#type: string_field(parsed, "type")?,
        title: string_field(parsed, "title")?,
        summary: optional_string_field(parsed, "summary")?,
        content: parsed.body.clone(),
        source_candidate_id: string_field(parsed, "source_candidate_id")?,
        source_journal_id: string_field(parsed, "source_journal_id")?,
        source_excerpt: string_field(parsed, "source_excerpt")?,
        evidence: optional_string_field(parsed, "evidence")?,
        applicable_scenario: optional_string_field(parsed, "applicable_scenario")?,
        boundary: optional_string_field(parsed, "boundary")?,
        status: string_field(parsed, "status")?,
        created_at: string_field(parsed, "created_at")?,
        updated_at: string_field(parsed, "updated_at")?,
    })
}

fn card_type_folder(card_type: &str) -> Result<&'static str, String> {
    match card_type {
        "viewpoint" => Ok("观点卡片"),
        "concept" => Ok("概念卡片"),
        "method" => Ok("方法卡片"),
        _ => Err(format!("卡片类型无效：{card_type}")),
    }
}

const JOURNAL_PROMPTS: [&str; 7] = [
    "今天发生了什么？",
    "今天的情绪、能量和身体感受如何？",
    "今天最值得肯定的一件事是什么？",
    "什么事情让我卡住或被触发？我真正需要的是什么？",
    "今天有什么反思、收获，或者想分享的观点？",
    "明天最重要的调整是什么？",
    "自由书写。",
];

fn journal_body(answers: &[String]) -> String {
    JOURNAL_PROMPTS
        .iter()
        .zip(answers)
        .map(|(prompt, answer)| format!("## {prompt}\n\n{answer}"))
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn journal_answers(body: &str) -> Result<Vec<String>, String> {
    let mut rest = body;
    let mut answers = Vec::with_capacity(7);
    for (index, prompt) in JOURNAL_PROMPTS.iter().enumerate() {
        let heading = format!("## {prompt}\n\n");
        if !rest.starts_with(&heading) {
            return Err(format!("日记正文缺少或改变了固定问题：{prompt}"));
        }
        rest = &rest[heading.len()..];
        let answer = if let Some(next) = JOURNAL_PROMPTS.get(index + 1) {
            let marker = format!("\n\n## {next}\n\n");
            let position = rest
                .find(&marker)
                .ok_or_else(|| format!("日记正文缺少固定问题：{next}"))?;
            let answer = rest[..position].to_string();
            rest = &rest[position + 2..];
            answer
        } else {
            let answer = rest.trim_end_matches('\n').to_string();
            rest = "";
            answer
        };
        answers.push(answer);
    }
    Ok(answers)
}

const REVIEW_PROMPTS: [&str; 4] = [
    "这个周期最重要的进展是什么？",
    "哪些结果没有达到预期，原因是什么？",
    "哪些做法值得保留，哪些需要停止？",
    "下一个周期最重要的调整是什么？",
];

fn review_body(answers: &[String]) -> String {
    REVIEW_PROMPTS
        .iter()
        .zip(answers)
        .map(|(prompt, answer)| format!("## {prompt}\n\n{answer}"))
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn review_answers(body: &str) -> Result<Vec<String>, String> {
    fixed_prompt_answers(body, &REVIEW_PROMPTS, "复盘")
}

fn fixed_prompt_answers(body: &str, prompts: &[&str], label: &str) -> Result<Vec<String>, String> {
    let mut rest = body;
    let mut answers = Vec::with_capacity(prompts.len());
    for (index, prompt) in prompts.iter().enumerate() {
        let heading = format!("## {prompt}\n\n");
        if !rest.starts_with(&heading) {
            return Err(format!("{label}正文缺少或改变了固定问题：{prompt}"));
        }
        rest = &rest[heading.len()..];
        let answer = if let Some(next) = prompts.get(index + 1) {
            let marker = format!("\n\n## {next}\n\n");
            let position = rest
                .find(&marker)
                .ok_or_else(|| format!("{label}正文缺少固定问题：{next}"))?;
            let answer = rest[..position].to_string();
            rest = &rest[position + 2..];
            answer
        } else {
            let answer = rest.trim_end_matches('\n').to_string();
            rest = "";
            answer
        };
        answers.push(answer);
    }
    Ok(answers)
}

fn attachment_vec_field(parsed: &ParsedMarkdown, key: &str) -> Result<Vec<Attachment>, String> {
    match parsed.fields.get(key) {
        Some(value) => yaml_serde::from_value(value.clone())
            .map_err(|_| format!("YAML 字段 {key} 必须是附件列表")),
        None => Ok(Vec::new()),
    }
}

fn workflow_vec_field(parsed: &ParsedMarkdown, key: &str) -> Result<Vec<Workflow>, String> {
    match parsed.fields.get(key) {
        Some(value) => yaml_serde::from_value(value.clone())
            .map_err(|_| format!("YAML 字段 {key} 必须是工作流列表")),
        None => Ok(Vec::new()),
    }
}

fn time_plan_vec_field(parsed: &ParsedMarkdown, key: &str) -> Result<Vec<TimePlan>, String> {
    match parsed.fields.get(key) {
        Some(value) => yaml_serde::from_value(value.clone())
            .map_err(|_| format!("YAML 字段 {key} 必须是计划时间列表")),
        None => Ok(Vec::new()),
    }
}

fn time_session_vec_field(parsed: &ParsedMarkdown, key: &str) -> Result<Vec<TimeSession>, String> {
    match parsed.fields.get(key) {
        Some(value) => yaml_serde::from_value(value.clone())
            .map_err(|_| format!("YAML 字段 {key} 必须是实际时间列表")),
        None => Ok(Vec::new()),
    }
}

fn finance_account_vec_field(
    parsed: &ParsedMarkdown,
    key: &str,
) -> Result<Vec<FinanceAccount>, String> {
    yaml_list_field(parsed, key, "财务账户")
}

fn finance_category_vec_field(
    parsed: &ParsedMarkdown,
    key: &str,
) -> Result<Vec<FinanceCategory>, String> {
    yaml_list_field(parsed, key, "财务分类")
}

fn project_budget_vec_field(
    parsed: &ParsedMarkdown,
    key: &str,
) -> Result<Vec<ProjectBudget>, String> {
    yaml_list_field(parsed, key, "项目预算")
}

fn finance_transaction_vec_field(
    parsed: &ParsedMarkdown,
    key: &str,
) -> Result<Vec<FinanceTransaction>, String> {
    yaml_list_field(parsed, key, "财务流水")
}

fn yaml_list_field<T: for<'de> Deserialize<'de>>(
    parsed: &ParsedMarkdown,
    key: &str,
    label: &str,
) -> Result<Vec<T>, String> {
    match parsed.fields.get(key) {
        Some(value) => yaml_serde::from_value(value.clone())
            .map_err(|_| format!("YAML 字段 {key} 必须是{label}列表")),
        None => Ok(Vec::new()),
    }
}

fn parse_markdown_file(path: &Path) -> Result<ParsedMarkdown, String> {
    let bytes =
        fs::read(path).map_err(|error| format!("无法读取 Markdown {}：{error}", path.display()))?;
    let content =
        String::from_utf8(bytes).map_err(|_| format!("Markdown 不是 UTF-8：{}", path.display()))?;
    parse_markdown(&content).map_err(|error| format!("{}：{error}", path.display()))
}

fn maybe_parse_managed_file(path: &Path) -> Result<Option<ParsedMarkdown>, String> {
    let bytes =
        fs::read(path).map_err(|error| format!("无法读取 Markdown {}：{error}", path.display()))?;
    let content =
        String::from_utf8(bytes).map_err(|_| format!("Markdown 不是 UTF-8：{}", path.display()))?;
    if !content.contains("lifeos_schema:") {
        return Ok(None);
    }
    parse_markdown(&content)
        .map(Some)
        .map_err(|error| format!("受管 LifeOS 文件 {} 损坏：{error}", path.display()))
}

fn parse_markdown(input: &str) -> Result<ParsedMarkdown, String> {
    if input.contains('\r') {
        return Err("Markdown 必须使用 LF 换行".into());
    }
    let rest = input
        .strip_prefix("---\n")
        .ok_or("Markdown 缺少 YAML frontmatter")?;
    let marker = rest.find("\n---\n").ok_or("Markdown frontmatter 未闭合")?;
    let yaml = &rest[..marker];
    reject_yaml_syntax(yaml)?;
    let fields: BTreeMap<String, YamlValue> =
        yaml_serde::from_str(yaml).map_err(|error| format!("YAML 损坏：{error}"))?;
    reject_unsafe_yaml_values(&fields)?;
    Ok(ParsedMarkdown {
        fields,
        body: rest[marker + 5..].to_string(),
    })
}

fn reject_yaml_syntax(yaml: &str) -> Result<(), String> {
    let mut top_level = HashSet::new();
    for line in yaml.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('!')
            || trimmed.starts_with('*')
            || trimmed.contains(": !")
            || trimmed.contains(": &")
            || trimmed.contains(": *")
        {
            return Err("YAML anchor、alias 或 tag 不受支持".into());
        }
        if !line.starts_with(char::is_whitespace)
            && !trimmed.is_empty()
            && !trimmed.starts_with('#')
            && !trimmed.starts_with('-')
        {
            if let Some((key, _)) = line.split_once(':') {
                let key = key.trim();
                if !top_level.insert(key) {
                    return Err(format!("YAML 包含重复键：{key}"));
                }
            }
        }
    }
    Ok(())
}

fn reject_unsafe_yaml_values(fields: &BTreeMap<String, YamlValue>) -> Result<(), String> {
    fn walk(value: &YamlValue) -> bool {
        match value {
            YamlValue::Tagged(_) => true,
            YamlValue::Sequence(items) => items.iter().any(walk),
            YamlValue::Mapping(map) => map.iter().any(|(key, value)| walk(key) || walk(value)),
            _ => false,
        }
    }
    if fields.values().any(walk) {
        Err("YAML tag 不受支持".into())
    } else {
        Ok(())
    }
}

fn fields<const N: usize>(items: [(&str, YamlValue); N]) -> BTreeMap<String, YamlValue> {
    items
        .into_iter()
        .map(|(key, value)| (key.into(), value))
        .collect()
}

fn yaml<T: Serialize>(value: T) -> Result<YamlValue, String> {
    yaml_serde::to_value(value).map_err(|error| format!("无法生成 YAML 字段：{error}"))
}

fn field<'a>(parsed: &'a ParsedMarkdown, key: &str) -> Result<&'a YamlValue, String> {
    parsed
        .fields
        .get(key)
        .ok_or_else(|| format!("缺少 YAML 字段 {key}"))
}

fn string_field(parsed: &ParsedMarkdown, key: &str) -> Result<String, String> {
    yaml_serde::from_value(field(parsed, key)?.clone())
        .map_err(|_| format!("YAML 字段 {key} 必须是字符串"))
}

fn optional_string_field(parsed: &ParsedMarkdown, key: &str) -> Result<Option<String>, String> {
    yaml_serde::from_value(field(parsed, key)?.clone())
        .map_err(|_| format!("YAML 字段 {key} 类型错误"))
}

fn optional_f64_field(parsed: &ParsedMarkdown, key: &str) -> Result<Option<f64>, String> {
    yaml_serde::from_value(field(parsed, key)?.clone())
        .map_err(|_| format!("YAML 字段 {key} 类型错误"))
}

fn optional_u8_field(parsed: &ParsedMarkdown, key: &str) -> Result<Option<u8>, String> {
    match parsed.fields.get(key) {
        Some(YamlValue::Null) | None => Ok(None),
        Some(value) => yaml_serde::from_value::<u8>(value.clone())
            .map(Some)
            .map_err(|_| format!("YAML 字段 {key} 必须是 0—255 的整数或 null")),
    }
}

fn string_vec_field(parsed: &ParsedMarkdown, key: &str) -> Result<Vec<String>, String> {
    yaml_serde::from_value(field(parsed, key)?.clone())
        .map_err(|_| format!("YAML 字段 {key} 类型错误"))
}

fn u64_field(parsed: &ParsedMarkdown, key: &str) -> Result<u64, String> {
    yaml_serde::from_value(field(parsed, key)?.clone())
        .map_err(|_| format!("YAML 字段 {key} 必须是非负整数"))
}

fn usize_field(parsed: &ParsedMarkdown, key: &str) -> Result<usize, String> {
    yaml_serde::from_value(field(parsed, key)?.clone())
        .map_err(|_| format!("YAML 字段 {key} 必须是非负整数"))
}

fn require_schema(parsed: &ParsedMarkdown, expected: &str) -> Result<(), String> {
    let actual = string_field(parsed, "lifeos_schema")?;
    if actual == expected {
        Ok(())
    } else {
        Err(format!("Schema 不匹配：期望 {expected}，实际 {actual}"))
    }
}

fn detect_plan_collisions(
    root: &VaultRoot,
    files: &[PlannedFile],
    conflicts: &mut Vec<VaultConflict>,
    warnings: &mut Vec<String>,
) -> Result<bool, String> {
    let existing_count = files
        .iter()
        .filter(|file| {
            root.safe_path(Path::new(&file.mapping.relative_path))
                .is_ok_and(|path| path.exists())
        })
        .count();
    let complete_candidate = existing_count == files.len();
    let mut all_exact = complete_candidate;
    for file in files {
        let path = root.safe_path(Path::new(&file.mapping.relative_path))?;
        if !path.exists() {
            all_exact = false;
            continue;
        }
        let current =
            fs::read(&path).map_err(|error| format!("无法读取已有 Vault 文件：{error}"))?;
        if current == file.content.as_bytes() && complete_candidate {
            warnings.push(format!("已存在相同文件：{}", file.mapping.relative_path));
        } else {
            all_exact = false;
            conflicts.push(VaultConflict {
                relative_path: file.mapping.relative_path.clone(),
                reason: if complete_candidate {
                    "目标路径已存在不同内容".into()
                } else {
                    "目标 Vault 只包含部分迁移文件".into()
                },
                baseline_content: String::new(),
                vault_content: String::from_utf8_lossy(&current).into_owned(),
                pending_content: file.content.clone(),
                baseline_sha256: String::new(),
                vault_sha256: sha256_bytes(&current),
                pending_sha256: sha256_bytes(file.content.as_bytes()),
            });
        }
    }
    Ok(all_exact)
}

fn install_import_tree(
    root: &VaultRoot,
    import_root: &VaultRoot,
    txid: &str,
    source: &[u8],
) -> Result<(), String> {
    let connection = serde_json::to_vec_pretty(&serde_json::json!({
        "contractVersion": 1,
        "sourceSha256": sha256_bytes(source),
        "txid": txid,
        "appliedAt": Utc::now().to_rfc3339(),
    }))
    .map_err(|error| format!("无法生成连接信息：{error}"))?;
    let date = Utc::now().format("%Y-%m-%d");
    let mut journal = InstallJournal {
        txid: txid.into(),
        state: InstallState::Planned,
        staging_relative: format!(".lifeos-import/{txid}"),
        backup_manifest_relative: format!(".lifeos/backups/{date}/{txid}/manifest.json"),
        system_tree_sha256: tree_sha256(&import_root.safe_path(Path::new("00-系统"))?)?,
        projects_tree_sha256: tree_sha256(&import_root.safe_path(Path::new(PROJECTS_PATH))?)?,
        connection_sha256: sha256_bytes(&connection),
        connection_content: String::from_utf8(connection).map_err(|_| "连接元数据不是 UTF-8")?,
    };
    if let Err(error) = write_journal(root, &journal) {
        fs::remove_dir_all(import_root.path())
            .map_err(|cleanup| format!("{error}；且无法回滚未启动的迁移临时树：{cleanup}"))?;
        return Err(error);
    }
    let transaction = (|| {
        create_transaction_backup(root, import_root, &journal)?;
        journal.state = InstallState::BackedUp;
        write_journal(root, &journal)?;
        continue_install(root, &mut journal)
    })();
    if let Err(error) = transaction {
        return rollback_after_error(root, &journal, error);
    }
    finish_committed(root, &journal)
}

pub fn recover_vault_transactions(
    root: &VaultRoot,
    action: RecoveryAction,
) -> Result<Vec<String>, String> {
    let _lock = acquire_vault_lock(root)?;
    ensure_no_activation_seal(root)?;
    recover_vault_transactions_unlocked(root, action)
}

pub(crate) fn recover_vault_transaction_guarded(
    guard: &VaultTransactionGuard<'_>,
    txid: &str,
    action: RecoveryAction,
) -> Result<bool, String> {
    let root = guard.root();
    let journal_dir = root.safe_path(Path::new(".lifeos/journal"))?;
    if !journal_dir.exists() {
        return Ok(false);
    }
    let mut selected = None;
    for entry in fs::read_dir(&journal_dir).map_err(|error| format!("无法读取 journal：{error}"))?
    {
        let path = entry
            .map_err(|error| format!("无法读取 journal 条目：{error}"))?
            .path();
        if path.extension().is_none_or(|value| value != "json") {
            continue;
        }
        let filename = path.file_stem().and_then(|value| value.to_str());
        if filename != Some(txid) {
            return Err(format!(
                "Vault 存在不属于当前迁移 {txid} 的未完成 journal：{}",
                path.display()
            ));
        }
        selected = Some(path);
    }
    let Some(path) = selected else {
        return Ok(false);
    };
    let mut journal: InstallJournal = serde_json::from_slice(
        &fs::read(&path).map_err(|error| format!("无法读取 journal：{error}"))?,
    )
    .map_err(|error| format!("journal 损坏 {}：{error}", path.display()))?;
    if journal.txid != txid {
        return Err("migration journal 文件名与 txid 不一致".into());
    }
    match action {
        RecoveryAction::Continue => {
            continue_install(root, &mut journal)?;
            if journal.state == InstallState::Committed
                && root.safe_path(&journal_relative(&journal.txid))?.exists()
            {
                finish_committed(root, &journal)?;
            }
        }
        RecoveryAction::Rollback => rollback_install(root, &journal)?,
    }
    Ok(true)
}

pub(crate) fn rollback_migration_guarded(
    guard: &VaultTransactionGuard<'_>,
    txid: &str,
) -> Result<VerifiedRollback, String> {
    if read_activation_seal_guarded(guard)?.is_some() {
        return Err("Vault 已写入 activation seal；禁止回滚，必须继续迁移".into());
    }
    recover_vault_transaction_guarded(guard, txid, RecoveryAction::Rollback)?;
    let root = guard.root();
    for relative in [WORKSPACE_PATH, ".lifeos/connection.json"] {
        if root.safe_path(Path::new(relative))?.exists() {
            return Err(format!("Vault rollback 后仍存在正式迁移事实：{relative}"));
        }
    }
    for relative in ["00-系统", PROJECTS_PATH] {
        let path = root.safe_path(Path::new(relative))?;
        if path.exists()
            && fs::read_dir(&path)
                .map_err(|error| format!("无法检查 rollback 正式目录：{error}"))?
                .next()
                .is_some()
        {
            return Err(format!("Vault rollback 后正式目录仍非空：{relative}"));
        }
    }
    Ok(VerifiedRollback { txid: txid.into() })
}

fn recover_vault_transactions_unlocked(
    root: &VaultRoot,
    action: RecoveryAction,
) -> Result<Vec<String>, String> {
    let journal_dir = root.safe_path(Path::new(".lifeos/journal"))?;
    if !journal_dir.exists() {
        return Ok(Vec::new());
    }
    let mut paths = Vec::new();
    for entry in fs::read_dir(&journal_dir).map_err(|error| format!("无法读取 journal：{error}"))?
    {
        let path = entry
            .map_err(|error| format!("无法读取 journal 条目：{error}"))?
            .path();
        if path.extension().is_some_and(|value| value == "json") {
            paths.push(path);
        }
    }
    paths.sort();
    let mut recovered = Vec::new();
    for path in paths {
        let mut journal: InstallJournal = serde_json::from_slice(
            &fs::read(&path).map_err(|error| format!("无法读取 journal：{error}"))?,
        )
        .map_err(|error| format!("journal 损坏 {}：{error}", path.display()))?;
        match action {
            RecoveryAction::Continue => {
                continue_install(root, &mut journal)?;
                if journal.state == InstallState::Committed
                    && root.safe_path(&journal_relative(&journal.txid))?.exists()
                {
                    finish_committed(root, &journal)?;
                }
            }
            RecoveryAction::Rollback => rollback_install(root, &journal)?,
        }
        recovered.push(journal.txid);
    }
    Ok(recovered)
}

fn journal_relative(txid: &str) -> PathBuf {
    PathBuf::from(".lifeos/journal").join(format!("{txid}.json"))
}

fn write_journal(root: &VaultRoot, journal: &InstallJournal) -> Result<(), String> {
    let path = root.safe_path(&journal_relative(&journal.txid))?;
    atomic_write(
        &path,
        &serde_json::to_vec_pretty(journal)
            .map_err(|error| format!("无法序列化 journal：{error}"))?,
    )?;
    sync_directory(path.parent().ok_or("journal 路径无效")?)
}

fn create_transaction_backup(
    root: &VaultRoot,
    import_root: &VaultRoot,
    journal: &InstallJournal,
) -> Result<(), String> {
    let mut affected_paths = Vec::new();
    for path in markdown_files(import_root.path())? {
        let relative = path
            .strip_prefix(import_root.path())
            .map_err(|_| "临时文件越界")?;
        let bytes = fs::read(&path).map_err(|error| format!("无法读取迁移文件：{error}"))?;
        affected_paths.push(BackupEntry {
            relative_path: path_to_string(relative)?,
            existed: false,
            kind: "file".into(),
            backup_relative: None,
            sha256: Some(sha256_bytes(&bytes)),
        });
    }
    for relative in [Path::new("00-系统"), Path::new(PROJECTS_PATH)] {
        let path = root.safe_path(relative)?;
        ensure_absent_or_empty(&path)?;
        affected_paths.push(BackupEntry {
            relative_path: path_to_string(relative)?,
            existed: path.exists(),
            kind: "empty_directory".into(),
            backup_relative: None,
            sha256: None,
        });
    }
    let connection_relative = Path::new(".lifeos/connection.json");
    let connection = root.safe_path(connection_relative)?;
    let mut connection_entry = BackupEntry {
        relative_path: path_to_string(connection_relative)?,
        existed: connection.exists(),
        kind: "file".into(),
        backup_relative: None,
        sha256: None,
    };
    if connection.exists() {
        let bytes =
            fs::read(&connection).map_err(|error| format!("无法读取旧 connection：{error}"))?;
        let parent = Path::new(&journal.backup_manifest_relative)
            .parent()
            .ok_or("manifest 路径无效")?;
        let relative = parent.join("connection.json");
        atomic_write(&root.safe_path(&relative)?, &bytes)?;
        connection_entry.backup_relative = Some(path_to_string(&relative)?);
        connection_entry.sha256 = Some(sha256_bytes(&bytes));
    }
    affected_paths.push(connection_entry);
    let manifest = BackupManifest {
        txid: journal.txid.clone(),
        created_at: Utc::now().to_rfc3339(),
        affected_paths,
    };
    let path = root.safe_path(Path::new(&journal.backup_manifest_relative))?;
    atomic_write(
        &path,
        &serde_json::to_vec_pretty(&manifest)
            .map_err(|error| format!("无法序列化 manifest：{error}"))?,
    )?;
    sync_directory(path.parent().ok_or("manifest 路径无效")?)
}

fn continue_install(root: &VaultRoot, journal: &mut InstallJournal) -> Result<(), String> {
    if journal.state == InstallState::Committed {
        return finish_committed(root, journal);
    }
    if journal.state != InstallState::Planned {
        validate_transaction_manifest(root, journal)?;
    }
    let staging = root.safe_path(Path::new(&journal.staging_relative))?;
    if journal.state == InstallState::Planned {
        let import_root = VaultRoot::open(&staging)?;
        create_transaction_backup(root, &import_root, journal)?;
        journal.state = InstallState::BackedUp;
        write_journal(root, journal)?;
    }
    validate_transaction_manifest(root, journal)?;
    let target_system = root.safe_path(Path::new("00-系统"))?;
    let target_projects = root.safe_path(Path::new(PROJECTS_PATH))?;
    install_tree_step(
        &staging.join("00-系统"),
        &target_system,
        &journal.system_tree_sha256,
        "系统",
    )?;
    journal.state = InstallState::SwitchedSystem;
    write_journal(root, journal)?;
    install_tree_step(
        &staging.join(PROJECTS_PATH),
        &target_projects,
        &journal.projects_tree_sha256,
        "项目",
    )?;
    journal.state = InstallState::SwitchedProjects;
    write_journal(root, journal)?;
    let connection = root.safe_path(Path::new(".lifeos/connection.json"))?;
    if connection.exists() {
        let bytes =
            fs::read(&connection).map_err(|error| format!("无法读取 connection：{error}"))?;
        if sha256_bytes(&bytes) != journal.connection_sha256 {
            atomic_write(&connection, journal.connection_content.as_bytes())?;
        }
    } else {
        atomic_write(&connection, journal.connection_content.as_bytes())?;
    }
    journal.state = InstallState::Committed;
    write_journal(root, journal)?;
    sync_directory(root.path())
}

fn validate_transaction_manifest(
    root: &VaultRoot,
    journal: &InstallJournal,
) -> Result<BackupManifest, String> {
    let path = root.safe_path(Path::new(&journal.backup_manifest_relative))?;
    if !path.exists() {
        return Err("事务备份 manifest 缺失".into());
    }
    let manifest: BackupManifest = serde_json::from_slice(
        &fs::read(&path).map_err(|error| format!("无法读取事务 manifest：{error}"))?,
    )
    .map_err(|error| format!("事务 manifest 损坏：{error}"))?;
    if manifest.txid != journal.txid {
        return Err("事务 manifest txid 不一致".into());
    }
    for required in ["00-系统", PROJECTS_PATH, ".lifeos/connection.json"] {
        if !manifest
            .affected_paths
            .iter()
            .any(|entry| entry.relative_path == required)
        {
            return Err(format!("事务 manifest 缺少目标条目：{required}"));
        }
    }
    let staging = root.safe_path(Path::new(&journal.staging_relative))?;
    for entry in &manifest.affected_paths {
        if entry.kind != "file" || entry.relative_path == ".lifeos/connection.json" {
            continue;
        }
        let expected = entry
            .sha256
            .as_deref()
            .ok_or_else(|| format!("事务 manifest 文件缺少 hash：{}", entry.relative_path))?;
        let staged = staging.join(&entry.relative_path);
        let installed = root.safe_path(Path::new(&entry.relative_path))?;
        let actual = if staged.exists() {
            staged
        } else if installed.exists() {
            installed
        } else {
            return Err(format!("事务文件丢失：{}", entry.relative_path));
        };
        let bytes = fs::read(&actual).map_err(|error| format!("无法验证事务文件：{error}"))?;
        if sha256_bytes(&bytes) != expected {
            return Err(format!("事务文件 hash 不一致：{}", entry.relative_path));
        }
    }
    let connection = manifest
        .affected_paths
        .iter()
        .find(|entry| entry.relative_path == ".lifeos/connection.json")
        .ok_or("事务 manifest 缺少 connection")?;
    if connection.existed {
        let backup = connection
            .backup_relative
            .as_deref()
            .ok_or("connection 备份路径缺失")?;
        let bytes = fs::read(root.safe_path(Path::new(backup))?)
            .map_err(|error| format!("无法读取 connection 备份：{error}"))?;
        if sha256_bytes(&bytes) != connection.sha256.as_deref().unwrap_or_default() {
            return Err("connection 备份 hash 不一致".into());
        }
    }
    Ok(manifest)
}

fn install_tree_step(
    source: &Path,
    target: &Path,
    expected: &str,
    label: &str,
) -> Result<(), String> {
    match (source.exists(), target.exists()) {
        (true, false) => {
            fs::rename(source, target).map_err(|error| format!("无法切换{label}目录：{error}"))?;
            sync_directory(target.parent().ok_or("事务目录无父级")?)?;
        }
        (false, true) => {}
        (true, true) => {
            ensure_absent_or_empty(target)?;
            fs::remove_dir(target).map_err(|error| format!("无法移除原空{label}目录：{error}"))?;
            fs::rename(source, target).map_err(|error| format!("无法切换{label}目录：{error}"))?;
            sync_directory(target.parent().ok_or("事务目录无父级")?)?;
        }
        (false, false) => return Err(format!("{label}正式目录与临时目录均不存在")),
    }
    if tree_sha256(target)? != expected {
        return Err(format!("{label}目录 hash 与事务计划不一致"));
    }
    Ok(())
}

fn rollback_after_error(
    root: &VaultRoot,
    journal: &InstallJournal,
    error: String,
) -> Result<(), String> {
    match rollback_install(root, journal) {
        Ok(()) => Err(error),
        Err(rollback) => Err(format!("{error}；自动回滚失败：{rollback}")),
    }
}

fn rollback_install(root: &VaultRoot, journal: &InstallJournal) -> Result<(), String> {
    if journal.state == InstallState::Committed {
        return Err("迁移事务已 Committed；禁止回滚，必须 Continue 完成清理".into());
    }
    let manifest_path = root.safe_path(Path::new(&journal.backup_manifest_relative))?;
    if journal.state == InstallState::Planned && !manifest_path.exists() {
        return rollback_unbacked_planned(root, journal);
    }
    let manifest = validate_transaction_manifest(root, journal)?;
    restore_connection(root, journal, &manifest)?;
    let staging = root.safe_path(Path::new(&journal.staging_relative))?;
    fs::create_dir_all(&staging).map_err(|error| format!("无法创建回滚目录：{error}"))?;
    rollback_tree(
        &root.safe_path(Path::new("00-系统"))?,
        &staging.join("00-系统"),
        &journal.system_tree_sha256,
        "系统",
    )?;
    rollback_tree(
        &root.safe_path(Path::new(PROJECTS_PATH))?,
        &staging.join(PROJECTS_PATH),
        &journal.projects_tree_sha256,
        "项目",
    )?;
    for entry in &manifest.affected_paths {
        if entry.kind == "empty_directory" && entry.existed {
            fs::create_dir_all(root.safe_path(Path::new(&entry.relative_path))?)
                .map_err(|error| format!("无法恢复原空目录：{error}"))?;
        }
    }
    let journal_path = root.safe_path(&journal_relative(&journal.txid))?;
    if journal_path.exists() {
        fs::remove_file(&journal_path).map_err(|error| format!("无法删除回滚 journal：{error}"))?;
    }
    sync_directory(journal_path.parent().ok_or("journal 路径无效")?)
}

fn rollback_unbacked_planned(root: &VaultRoot, journal: &InstallJournal) -> Result<(), String> {
    if journal.state != InstallState::Planned
        || root
            .safe_path(Path::new(&journal.backup_manifest_relative))?
            .exists()
    {
        return Err("仅 Planned 且无 manifest 的事务可使用该回滚分支".into());
    }
    ensure_planned_targets_unswitched(root)?;
    let staging = root.safe_path(Path::new(&journal.staging_relative))?;
    if !staging.exists() {
        return remove_planned_journal(root, journal);
    }
    if tree_sha256(&staging.join("00-系统"))? != journal.system_tree_sha256
        || tree_sha256(&staging.join(PROJECTS_PATH))? != journal.projects_tree_sha256
    {
        return Err("Planned 事务 staging 内容不一致".into());
    }
    fs::remove_dir_all(&staging).map_err(|error| format!("无法删除 Planned staging：{error}"))?;
    remove_planned_journal(root, journal)
}

fn ensure_planned_targets_unswitched(root: &VaultRoot) -> Result<(), String> {
    for relative in [Path::new("00-系统"), Path::new(PROJECTS_PATH)] {
        let target = root.safe_path(relative)?;
        if target.exists() {
            ensure_absent_or_empty(&target).map_err(|_| {
                format!(
                    "Planned 事务尚无 manifest，但正式目录已发生切换：{}",
                    target.display()
                )
            })?;
        }
    }
    Ok(())
}

fn remove_planned_journal(root: &VaultRoot, journal: &InstallJournal) -> Result<(), String> {
    let journal_path = root.safe_path(&journal_relative(&journal.txid))?;
    fs::remove_file(&journal_path).map_err(|error| format!("无法删除 Planned journal：{error}"))?;
    sync_directory(journal_path.parent().ok_or("journal 路径无效")?)
}

fn rollback_tree(target: &Path, staging: &Path, expected: &str, label: &str) -> Result<(), String> {
    if target.exists() && staging.exists() {
        ensure_absent_or_empty(target)
            .map_err(|_| format!("{label}正式目录与 staging 同时存在且正式目录非空"))?;
        if tree_sha256(staging)? != expected {
            return Err(format!("{label}staging hash 不一致"));
        }
    } else if target.exists() {
        if tree_sha256(target)? != expected {
            return Err(format!("{label}目录在事务后被修改，拒绝回滚"));
        }
        fs::rename(target, staging).map_err(|error| format!("无法回滚{label}目录：{error}"))?;
    } else if staging.exists() {
        if tree_sha256(staging)? != expected {
            return Err(format!("{label}临时目录 hash 不一致"));
        }
    } else {
        return Err(format!("{label}正式目录与临时目录均丢失"));
    }
    Ok(())
}

fn restore_connection(
    root: &VaultRoot,
    journal: &InstallJournal,
    manifest: &BackupManifest,
) -> Result<(), String> {
    let entry = manifest
        .affected_paths
        .iter()
        .find(|entry| entry.relative_path == ".lifeos/connection.json")
        .ok_or("manifest 缺少 connection 条目")?;
    let target = root.safe_path(Path::new(".lifeos/connection.json"))?;
    if entry.existed {
        let backup = entry
            .backup_relative
            .as_deref()
            .ok_or("connection 备份路径缺失")?;
        let bytes = fs::read(root.safe_path(Path::new(backup))?)
            .map_err(|error| format!("无法读取 connection 备份：{error}"))?;
        if sha256_bytes(&bytes) != entry.sha256.as_deref().unwrap_or_default() {
            return Err("connection 备份 hash 不一致".into());
        }
        if target.exists() {
            let current =
                fs::read(&target).map_err(|error| format!("无法读取当前 connection：{error}"))?;
            let current_hash = sha256_bytes(&current);
            let backup_hash = entry.sha256.as_deref().unwrap_or_default();
            if current_hash != journal.connection_sha256 && current_hash != backup_hash {
                return Err("connection 在事务后被外部修改，拒绝覆盖".into());
            }
        }
        atomic_write(&target, &bytes)?;
    } else if target.exists() {
        let bytes = fs::read(&target).map_err(|error| format!("无法读取 connection：{error}"))?;
        if sha256_bytes(&bytes) != journal.connection_sha256 {
            return Err("connection 在事务后被修改，拒绝删除".into());
        }
        fs::remove_file(&target).map_err(|error| format!("无法删除事务 connection：{error}"))?;
        sync_directory(target.parent().ok_or("connection 路径无效")?)?;
    }
    Ok(())
}

fn finish_committed(root: &VaultRoot, journal: &InstallJournal) -> Result<(), String> {
    let staging = root.safe_path(Path::new(&journal.staging_relative))?;
    if staging.exists() {
        fs::remove_dir_all(&staging).map_err(|error| format!("无法清理已提交临时树：{error}"))?;
    }
    let journal_path = root.safe_path(&journal_relative(&journal.txid))?;
    if journal_path.exists() {
        fs::remove_file(&journal_path)
            .map_err(|error| format!("无法清理已提交 journal：{error}"))?;
    }
    sync_directory(journal_path.parent().ok_or("journal 路径无效")?)
}

fn tree_sha256(path: &Path) -> Result<String, String> {
    let mut files = Vec::new();
    collect_files(path, path, &mut files)?;
    files.sort_by(|a, b| a.0.cmp(&b.0));
    let mut hasher = Sha256::new();
    for (relative, bytes) in files {
        hasher.update(relative.as_bytes());
        hasher.update([0]);
        hasher.update(bytes);
        hasher.update([0]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

fn collect_files(
    base: &Path,
    path: &Path,
    files: &mut Vec<(String, Vec<u8>)>,
) -> Result<(), String> {
    for entry in fs::read_dir(path).map_err(|error| format!("无法扫描事务目录：{error}"))?
    {
        let entry = entry.map_err(|error| format!("无法读取事务目录项：{error}"))?;
        let kind = entry
            .file_type()
            .map_err(|error| format!("无法读取事务文件类型：{error}"))?;
        if kind.is_symlink() {
            return Err(format!("事务目录包含符号链接：{}", entry.path().display()));
        }
        if kind.is_dir() {
            collect_files(base, &entry.path(), files)?;
        } else {
            let entry_path = entry.path();
            let relative = entry_path
                .strip_prefix(base)
                .map_err(|_| "事务文件越界")?
                .to_string_lossy()
                .into_owned();
            files.push((
                relative,
                fs::read(&entry_path).map_err(|error| format!("无法读取事务文件：{error}"))?,
            ));
        }
    }
    Ok(())
}

fn write_with_backup(root: &VaultRoot, relative: &Path, bytes: &[u8]) -> Result<(), String> {
    let target = root.safe_path(relative)?;
    if target.exists() {
        let txid = Ulid::new().to_string();
        let date = Utc::now().format("%Y-%m-%d").to_string();
        let backup_relative = PathBuf::from(".lifeos/backups")
            .join(date)
            .join(&txid)
            .join(relative);
        let backup = root.safe_path(&backup_relative)?;
        if let Some(parent) = backup.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("无法创建 Vault 备份目录：{error}"))?;
        }
        fs::copy(&target, &backup).map_err(|error| format!("无法备份 Vault 文件：{error}"))?;
        OpenOptions::new()
            .read(true)
            .open(&backup)
            .and_then(|file| file.sync_all())
            .map_err(|error| format!("无法同步 Vault 备份：{error}"))?;
    }
    atomic_write(&target, bytes)
}

fn write_new_file(root: &VaultRoot, relative: &Path, bytes: &[u8]) -> Result<(), String> {
    let target = root.safe_path(relative)?;
    if target.exists() {
        return Err(format!("Vault 目标已存在：{}", relative.display()));
    }
    atomic_write(&target, bytes)
}

fn atomic_write(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target.parent().ok_or("Vault 文件路径无效")?;
    fs::create_dir_all(parent).map_err(|error| format!("无法创建 Vault 目录：{error}"))?;
    let name = target
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("Vault 文件名不是 UTF-8")?;
    let temp = parent.join(format!(".{name}.{}.tmp", Ulid::new()));
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|error| format!("无法创建 Vault 临时文件：{error}"))?;
        file.write_all(bytes)
            .and_then(|_| file.sync_all())
            .map_err(|error| format!("无法写入 Vault 临时文件：{error}"))?;
        fs::rename(&temp, target).map_err(|error| format!("无法原子替换 Vault 文件：{error}"))?;
        sync_directory(parent)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

fn sync_directory(path: &Path) -> Result<(), String> {
    OpenOptions::new()
        .read(true)
        .open(path)
        .and_then(|directory| directory.sync_all())
        .map_err(|error| format!("无法同步 Vault 目录：{error}"))
}

fn markdown_files(root: &Path) -> Result<Vec<PathBuf>, String> {
    fn visit(path: &Path, files: &mut Vec<PathBuf>) -> Result<(), String> {
        for entry in fs::read_dir(path).map_err(|error| format!("无法扫描 Vault：{error}"))? {
            let entry = entry.map_err(|error| format!("无法读取 Vault 目录项：{error}"))?;
            let metadata = entry
                .file_type()
                .map_err(|error| format!("无法读取 Vault 类型：{error}"))?;
            if metadata.is_symlink() {
                return Err(format!(
                    "Vault 受管目录包含符号链接：{}",
                    entry.path().display()
                ));
            }
            if metadata.is_dir() {
                visit(&entry.path(), files)?;
            } else if entry
                .path()
                .extension()
                .is_some_and(|extension| extension == "md")
            {
                files.push(entry.path());
            }
        }
        Ok(())
    }
    let mut files = Vec::new();
    visit(root, &mut files)?;
    files.sort();
    Ok(files)
}

fn normalized_json(snapshot: &WorkspaceSnapshot) -> Result<serde_json::Value, String> {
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
    serde_json::to_value(snapshot).map_err(|error| format!("无法归一化工作区：{error}"))
}

fn conflict_for_error(
    baseline: &FileBaseline,
    pending: &str,
    reason: String,
) -> Box<VaultConflict> {
    Box::new(VaultConflict {
        relative_path: baseline.relative_path.clone(),
        reason,
        baseline_content: baseline.content.clone(),
        vault_content: String::new(),
        pending_content: pending.into(),
        baseline_sha256: baseline.sha256.clone(),
        vault_sha256: String::new(),
        pending_sha256: sha256_bytes(pending.as_bytes()),
    })
}

fn acquire_vault_lock(root: &VaultRoot) -> Result<VaultWriteLock, String> {
    let path = root.safe_path(Path::new(".lifeos/vault.lock"))?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("无法创建 Vault 锁目录：{error}"))?;
    }
    for attempt in 0..2 {
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                writeln!(file, "{}", std::process::id())
                    .and_then(|_| file.sync_all())
                    .map_err(|error| format!("无法写入 Vault 锁：{error}"))?;
                return Ok(VaultWriteLock { path });
            }
            Err(error)
                if error.kind() == std::io::ErrorKind::AlreadyExists
                    && attempt == 0
                    && vault_lock_is_stale(&path) =>
            {
                fs::remove_file(&path)
                    .map_err(|error| format!("无法清理失效 Vault 锁：{error}"))?;
            }
            Err(error) => return Err(format!("Vault 正由另一进程写入：{error}")),
        }
    }
    Err("Vault 正由另一进程写入".into())
}

fn vault_lock_is_stale(path: &Path) -> bool {
    let pid = fs::read_to_string(path)
        .ok()
        .and_then(|raw| raw.trim().parse::<u32>().ok());
    pid.is_some_and(|pid| !vault_process_is_alive(pid))
}

#[cfg(unix)]
fn vault_process_is_alive(pid: u32) -> bool {
    let Ok(pid) = libc::pid_t::try_from(pid) else {
        return false;
    };
    let result = unsafe { libc::kill(pid, 0) };
    result == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

#[cfg(not(unix))]
fn vault_process_is_alive(_pid: u32) -> bool {
    true
}

fn ensure_no_unfinished_transaction(root: &VaultRoot) -> Result<(), String> {
    ensure_no_activation_seal(root)?;
    let directory = root.safe_path(Path::new(".lifeos/journal"))?;
    if !directory.exists() {
        return Ok(());
    }
    for entry in
        fs::read_dir(directory).map_err(|error| format!("无法检查 Vault journal：{error}"))?
    {
        let path = entry
            .map_err(|error| format!("无法读取 journal 条目：{error}"))?
            .path();
        if path.extension().is_none_or(|value| value != "json") {
            continue;
        }
        let journal: InstallJournal = serde_json::from_slice(
            &fs::read(&path).map_err(|error| format!("无法读取 journal：{error}"))?,
        )
        .map_err(|error| format!("journal 损坏 {}：{error}", path.display()))?;
        return Err(if journal.state == InstallState::Committed {
            format!(
                "Vault 存在 Committed 事务 {}，必须先 Continue 完成清理",
                journal.txid
            )
        } else {
            format!("Vault 存在未完成事务 {}，必须先继续或回滚", journal.txid)
        });
    }
    Ok(())
}

fn ensure_no_activation_seal(root: &VaultRoot) -> Result<(), String> {
    if root.safe_path(Path::new(ACTIVATION_SEAL))?.exists() {
        Err("Vault 存在待完成的 activation seal，禁止业务写入".into())
    } else {
        Ok(())
    }
}

fn validate_relative_path(path: &Path) -> Result<(), String> {
    if path.as_os_str().is_empty() || path.is_absolute() {
        return Err("Vault 目标必须是非空相对路径".into());
    }
    for component in path.components() {
        let Component::Normal(value) = component else {
            return Err("Vault 目标路径包含 .、.. 或根路径".into());
        };
        let value = value.to_str().ok_or("Vault 路径必须是 UTF-8")?;
        if value.contains('\0') || value.is_empty() {
            return Err("Vault 路径包含非法字符".into());
        }
    }
    Ok(())
}

fn validate_stable_id(id: &str) -> Result<(), String> {
    if id.is_empty()
        || !id.chars().all(|character| {
            character.is_ascii_alphanumeric() || character == '_' || character == '-'
        })
    {
        Err(format!("LifeOS ID 不能安全用于文件名：{id}"))
    } else {
        Ok(())
    }
}

fn validate_migration_txid(txid: &str) -> Result<(), String> {
    if txid.is_empty()
        || !txid
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
    {
        return Err("迁移 txid 包含不安全字符".into());
    }
    Ok(())
}

fn nearest_existing_ancestor(path: &Path) -> Result<&Path, String> {
    let mut current = path;
    while !current.exists() {
        current = current.parent().ok_or("Vault 目标没有可解析的父目录")?;
    }
    Ok(current)
}

fn path_to_string(path: &Path) -> Result<String, String> {
    path.to_str()
        .map(str::to_string)
        .ok_or("Vault 路径必须是 UTF-8".into())
}

fn modified_ns(metadata: &fs::Metadata) -> Result<u128, String> {
    metadata
        .modified()
        .map_err(|error| format!("无法读取修改时间：{error}"))?
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .map_err(|_| "文件修改时间早于 Unix epoch".into())
}

fn sha256_bytes(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn normalize_body(body: &str) -> String {
    body.replace("\r\n", "\n").replace('\r', "\n")
}

fn ensure_absent_or_empty(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Ok(());
    }
    let metadata =
        fs::symlink_metadata(path).map_err(|error| format!("无法检查目标目录：{error}"))?;
    if !metadata.is_dir() || metadata.file_type().is_symlink() {
        return Err(format!("Vault 正式路径不是安全空目录：{}", path.display()));
    }
    if fs::read_dir(path)
        .map_err(|error| format!("无法读取目标目录：{error}"))?
        .next()
        .is_some()
    {
        return Err(format!("Vault 正式目录非空：{}", path.display()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> WorkspaceSnapshot {
        let mut snapshot = WorkspaceSnapshot {
            name: "我的 中文 🧠 Vault".into(),
            ..WorkspaceSnapshot::default()
        };
        let project = snapshot
            .create_project("中文 项目 🚀".into(), "保留项目说明".into())
            .unwrap();
        let mut parent = None;
        for level in 1..=7 {
            parent = Some(
                snapshot
                    .create_note(
                        project.clone(),
                        parent,
                        "folder".into(),
                        format!("第 {level} 层 📁"),
                    )
                    .unwrap(),
            );
        }
        let document = snapshot
            .create_note(
                project.clone(),
                parent,
                "document".into(),
                "研究 笔记 ✨".into(),
            )
            .unwrap();
        snapshot
            .update_note(
                &document,
                "研究 笔记 ✨".into(),
                "# 正文\n中文与 Emoji 🌱".into(),
            )
            .unwrap();
        let goal = snapshot
            .create_goal(
                project.clone(),
                "完成目标".into(),
                "numeric".into(),
                Some(1.0),
                Some(10.0),
                Some("篇".into()),
                Some("2026-12-31".into()),
                vec![document.clone()],
            )
            .unwrap();
        snapshot
            .create_action(project, Some(goal), "下一步行动".into(), vec![document])
            .unwrap();
        snapshot.validate().unwrap();
        snapshot
    }

    fn setup() -> (tempfile::TempDir, VaultRoot, PathBuf, WorkspaceSnapshot) {
        let directory = tempfile::tempdir().unwrap();
        let vault_path = directory.path().join("Vault");
        fs::create_dir(&vault_path).unwrap();
        let source_path = directory.path().join("workspace-v1.json");
        let snapshot = fixture();
        fs::write(&source_path, serde_json::to_vec_pretty(&snapshot).unwrap()).unwrap();
        let root = VaultRoot::open(&vault_path).unwrap();
        (directory, root, source_path, snapshot)
    }

    #[test]
    fn codec_preserves_unknown_yaml_and_rejects_damage() {
        let input = "---\nlifeos_schema: lifeos.note/v1\nlifeos_id: note_1\nrevision: 1\ncustom_field:\n  nested: true\n---\n正文 🌱";
        let (fields, body) = decode_markdown(input).unwrap();
        let encoded = encode_markdown(&fields, &body).unwrap();
        let (roundtrip, roundtrip_body) = decode_markdown(&encoded).unwrap();
        assert_eq!(fields.get("custom_field"), roundtrip.get("custom_field"));
        assert_eq!(roundtrip_body, "正文 🌱");
        assert!(decode_markdown("---\nfield: [\n---\n")
            .unwrap_err()
            .contains("YAML 损坏"));
        assert!(decode_markdown("---\na: 1\na: 2\n---\n")
            .unwrap_err()
            .contains("重复键"));
        assert!(decode_markdown("---\na: &x 1\nb: *x\n---\n")
            .unwrap_err()
            .contains("不受支持"));
    }

    #[test]
    fn dry_run_writes_nothing_and_apply_rebuilds_equivalent_snapshot() {
        let (_directory, root, source, snapshot) = setup();
        let before: Vec<_> = fs::read_dir(root.path()).unwrap().collect();
        let report = dry_run_json_to_vault(&root, &source).unwrap();
        assert!(!report.applied);
        assert_eq!(report.expected_files, 12);
        assert_eq!(before.len(), fs::read_dir(root.path()).unwrap().count());

        let applied = apply_json_to_vault(&root, &source).unwrap();
        assert!(applied.applied);
        assert!(source.exists());
        assert!(applied
            .mappings
            .iter()
            .any(|mapping| mapping.relative_path.contains("中文-项目-🚀")));
        let rebuilt = rebuild_workspace(&root).unwrap();
        assert_eq!(
            normalized_json(&snapshot).unwrap(),
            normalized_json(&rebuilt).unwrap()
        );

        let repeated = apply_json_to_vault(&root, &source).unwrap();
        assert!(repeated.applied);
        assert!(!repeated.warnings.is_empty());
    }

    #[test]
    fn rebuild_rejects_duplicate_ids() {
        let (_directory, root, source, _) = setup();
        let report = apply_json_to_vault(&root, &source).unwrap();
        let note = report
            .mappings
            .iter()
            .find(|mapping| mapping.object_type == "note")
            .unwrap();
        let original = root.safe_path(Path::new(&note.relative_path)).unwrap();
        let duplicate = original.parent().unwrap().join("重复副本.md");
        fs::copy(original, duplicate).unwrap();
        assert!(rebuild_workspace(&root).unwrap_err().contains("ID 重复"));
    }

    #[test]
    fn hash_change_conflicts_even_when_metadata_baseline_matches() {
        let (_directory, root, source, _) = setup();
        let report = apply_json_to_vault(&root, &source).unwrap();
        let note = report
            .mappings
            .iter()
            .find(|mapping| mapping.object_type == "note" && mapping.relative_path.ends_with(".md"))
            .unwrap();
        let mut baseline = baseline_file(&root, Path::new(&note.relative_path)).unwrap();
        let path = root.safe_path(Path::new(&note.relative_path)).unwrap();
        let mut changed = baseline.content.clone().into_bytes();
        let last = changed.len() - 1;
        changed[last] = if changed[last] == b'X' { b'Y' } else { b'X' };
        fs::write(&path, &changed).unwrap();
        let metadata = fs::metadata(&path).unwrap();
        baseline.mtime_ns = modified_ns(&metadata).unwrap();
        baseline.size = metadata.len();
        let (mut pending_fields, pending_body) = decode_markdown(&baseline.content).unwrap();
        pending_fields.insert("revision".into(), yaml(baseline.revision + 1).unwrap());
        let pending = encode_markdown(&pending_fields, &pending_body).unwrap();
        let conflict = verified_replace(&root, &baseline, &pending).unwrap_err();
        assert_eq!(conflict.reason, "Vault 文件内容已在基线后改变");
        assert_ne!(conflict.baseline_sha256, conflict.vault_sha256);
    }

    #[test]
    fn invalid_pending_replacement_never_changes_file_bytes() {
        let (_directory, root, source, _) = setup();
        let report = apply_json_to_vault(&root, &source).unwrap();
        let note = report
            .mappings
            .iter()
            .find(|mapping| mapping.object_type == "note")
            .unwrap();
        let relative = Path::new(&note.relative_path);
        let baseline = baseline_file(&root, relative).unwrap();
        let before = fs::read(root.safe_path(relative).unwrap()).unwrap();
        let (mut fields, body) = decode_markdown(&baseline.content).unwrap();
        fields.insert("lifeos_id".into(), yaml("note_other").unwrap());
        fields.insert("revision".into(), yaml(baseline.revision + 1).unwrap());
        let pending = encode_markdown(&fields, &body).unwrap();
        assert!(verified_replace(&root, &baseline, &pending)
            .unwrap_err()
            .reason
            .contains("lifeos_id"));
        assert_eq!(before, fs::read(root.safe_path(relative).unwrap()).unwrap());
    }

    #[test]
    fn scan_ignores_ordinary_markdown_but_rejects_cross_project_move() {
        let (_directory, root, source, mut snapshot) = setup();
        apply_json_to_vault(&root, &source).unwrap();
        let ordinary = root.safe_path(Path::new("02-项目/普通笔记.md")).unwrap();
        fs::write(&ordinary, "# 普通 Obsidian 文件\n无 frontmatter").unwrap();
        assert!(rebuild_workspace(&root).is_ok());

        let second = snapshot
            .create_project("第二项目".into(), "".into())
            .unwrap();
        let project = snapshot
            .projects
            .iter()
            .find(|item| item.id == second)
            .unwrap();
        let second_dir = root
            .safe_path(Path::new(&format!(
                "02-项目/{}",
                project_directory(project)
            )))
            .unwrap();
        fs::create_dir_all(second_dir.join("笔记")).unwrap();
        let project_file = planned_project(&snapshot, project).unwrap();
        write_new_file(
            &root,
            Path::new(&project_file.mapping.relative_path),
            project_file.content.as_bytes(),
        )
        .unwrap();
        let first_note = markdown_files(&root.safe_path(Path::new(PROJECTS_PATH)).unwrap())
            .unwrap()
            .into_iter()
            .find(|path| {
                path.file_name().is_some_and(|name| name != "项目.md")
                    && fs::read_to_string(path).is_ok_and(|raw| raw.contains("lifeos.note/v1"))
            })
            .unwrap();
        fs::rename(&first_note, second_dir.join("笔记/跨项目.md")).unwrap();
        assert!(rebuild_workspace(&root).unwrap_err().contains("跨项目移动"));
    }

    #[test]
    fn empty_workspace_migrates_and_rebuilds() {
        let directory = tempfile::tempdir().unwrap();
        let vault = directory.path().join("Vault");
        fs::create_dir(&vault).unwrap();
        let root = VaultRoot::open(&vault).unwrap();
        let source = directory.path().join("empty.json");
        let snapshot = WorkspaceSnapshot::default();
        fs::write(&source, serde_json::to_vec_pretty(&snapshot).unwrap()).unwrap();
        apply_json_to_vault(&root, &source).unwrap();
        assert_eq!(
            normalized_json(&snapshot).unwrap(),
            normalized_json(&rebuild_workspace(&root).unwrap()).unwrap()
        );
    }

    fn seed_committed_journal(root: &VaultRoot) {
        let connection_path = root
            .safe_path(Path::new(".lifeos/connection.json"))
            .unwrap();
        let connection = fs::read_to_string(&connection_path).unwrap();
        let value: serde_json::Value = serde_json::from_str(&connection).unwrap();
        let txid = value["txid"].as_str().unwrap();
        let date = Utc::now().format("%Y-%m-%d");
        let staging_relative = format!(".lifeos-import/{txid}");
        fs::create_dir_all(root.safe_path(Path::new(&staging_relative)).unwrap()).unwrap();
        let journal = InstallJournal {
            txid: txid.into(),
            state: InstallState::Committed,
            staging_relative,
            backup_manifest_relative: format!(".lifeos/backups/{date}/{txid}/manifest.json"),
            system_tree_sha256: tree_sha256(&root.safe_path(Path::new("00-系统")).unwrap())
                .unwrap(),
            projects_tree_sha256: tree_sha256(&root.safe_path(Path::new(PROJECTS_PATH)).unwrap())
                .unwrap(),
            connection_sha256: sha256_bytes(connection.as_bytes()),
            connection_content: connection,
        };
        write_journal(root, &journal).unwrap();
    }

    fn force_journal_state(root: &VaultRoot, state: InstallState) {
        seed_committed_journal(root);
        let journal_dir = root.safe_path(Path::new(".lifeos/journal")).unwrap();
        let path = fs::read_dir(journal_dir)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let mut journal: InstallJournal =
            serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        let staging = root
            .safe_path(Path::new(&journal.staging_relative))
            .unwrap();
        fs::create_dir_all(&staging).unwrap();
        if matches!(state, InstallState::Planned | InstallState::BackedUp) {
            fs::rename(
                root.safe_path(Path::new("00-系统")).unwrap(),
                staging.join("00-系统"),
            )
            .unwrap();
        }
        if matches!(
            state,
            InstallState::Planned | InstallState::BackedUp | InstallState::SwitchedSystem
        ) {
            fs::rename(
                root.safe_path(Path::new(PROJECTS_PATH)).unwrap(),
                staging.join(PROJECTS_PATH),
            )
            .unwrap();
        }
        if state != InstallState::Committed {
            fs::remove_file(
                root.safe_path(Path::new(".lifeos/connection.json"))
                    .unwrap(),
            )
            .unwrap();
        }
        journal.state = state;
        write_journal(root, &journal).unwrap();
    }

    #[test]
    fn every_journal_state_can_continue_or_rollback() {
        let states = [
            InstallState::Planned,
            InstallState::BackedUp,
            InstallState::SwitchedSystem,
            InstallState::SwitchedProjects,
            InstallState::Committed,
        ];
        for state in states {
            let (_directory, root, source, _) = setup();
            apply_json_to_vault(&root, &source).unwrap();
            force_journal_state(&root, state);
            recover_vault_transactions(&root, RecoveryAction::Continue).unwrap();
            assert!(rebuild_workspace(&root).is_ok());

            let (_directory, root, source, _) = setup();
            apply_json_to_vault(&root, &source).unwrap();
            force_journal_state(&root, state);
            if state == InstallState::Committed {
                assert!(recover_vault_transactions(&root, RecoveryAction::Rollback)
                    .unwrap_err()
                    .contains("Committed"));
                assert!(root.safe_path(Path::new(WORKSPACE_PATH)).unwrap().exists());
            } else {
                recover_vault_transactions(&root, RecoveryAction::Rollback).unwrap();
                assert!(!root.safe_path(Path::new(WORKSPACE_PATH)).unwrap().exists());
            }
        }
    }

    #[test]
    fn normal_apply_finishes_committed_cleanup_immediately() {
        let (_directory, root, source, _) = setup();
        let report = apply_json_to_vault(&root, &source).unwrap();
        assert!(!root
            .safe_path(&journal_relative(&report.txid))
            .unwrap()
            .exists());
        assert!(!root
            .safe_path(Path::new(&format!(".lifeos-import/{}", report.txid)))
            .unwrap()
            .exists());
    }

    #[test]
    fn committed_journal_rejects_rollback_under_vault_lock_and_only_continue_cleans_it() {
        let (_directory, root, source, _) = setup();
        apply_json_to_vault(&root, &source).unwrap();
        seed_committed_journal(&root);
        let (journal_path, _) = current_journal(&root);

        let error = recover_vault_transactions(&root, RecoveryAction::Rollback).unwrap_err();
        assert!(error.contains("Committed"));
        assert!(journal_path.exists());
        assert!(root.safe_path(Path::new(WORKSPACE_PATH)).unwrap().exists());

        recover_vault_transactions(&root, RecoveryAction::Continue).unwrap();
        assert!(!journal_path.exists());
        assert!(root.safe_path(Path::new(WORKSPACE_PATH)).unwrap().exists());
    }

    #[test]
    fn planned_without_manifest_can_rollback_or_continue() {
        let (_directory, root, source, _) = setup();
        apply_json_to_vault(&root, &source).unwrap();
        force_journal_state(&root, InstallState::Planned);
        let (journal_path, journal) = current_journal(&root);
        fs::remove_file(
            root.safe_path(Path::new(&journal.backup_manifest_relative))
                .unwrap(),
        )
        .unwrap();
        let staging = root
            .safe_path(Path::new(&journal.staging_relative))
            .unwrap();
        recover_vault_transactions(&root, RecoveryAction::Rollback).unwrap();
        assert!(!staging.exists());
        assert!(!journal_path.exists());
        assert!(!root.safe_path(Path::new(WORKSPACE_PATH)).unwrap().exists());

        let (_directory, root, source, _) = setup();
        apply_json_to_vault(&root, &source).unwrap();
        force_journal_state(&root, InstallState::Planned);
        let (_, journal) = current_journal(&root);
        fs::remove_file(
            root.safe_path(Path::new(&journal.backup_manifest_relative))
                .unwrap(),
        )
        .unwrap();
        recover_vault_transactions(&root, RecoveryAction::Continue).unwrap();
        assert!(rebuild_workspace(&root).is_ok());
        assert!(!root
            .safe_path(&journal_relative(&journal.txid))
            .unwrap()
            .exists());
    }

    #[test]
    fn planned_rollback_retries_after_staging_deleted_before_journal() {
        let (_directory, root, source, _) = setup();
        apply_json_to_vault(&root, &source).unwrap();
        force_journal_state(&root, InstallState::Planned);
        let (journal_path, journal) = current_journal(&root);
        fs::remove_file(
            root.safe_path(Path::new(&journal.backup_manifest_relative))
                .unwrap(),
        )
        .unwrap();
        fs::remove_dir_all(
            root.safe_path(Path::new(&journal.staging_relative))
                .unwrap(),
        )
        .unwrap();
        recover_vault_transactions(&root, RecoveryAction::Rollback).unwrap();
        assert!(!journal_path.exists());

        let (_directory, root, source, _) = setup();
        apply_json_to_vault(&root, &source).unwrap();
        force_journal_state(&root, InstallState::Planned);
        let (journal_path, journal) = current_journal(&root);
        fs::remove_file(
            root.safe_path(Path::new(&journal.backup_manifest_relative))
                .unwrap(),
        )
        .unwrap();
        fs::remove_dir_all(
            root.safe_path(Path::new(&journal.staging_relative))
                .unwrap(),
        )
        .unwrap();
        let switched = root.safe_path(Path::new("00-系统/foreign.md")).unwrap();
        fs::create_dir_all(switched.parent().unwrap()).unwrap();
        fs::write(switched, "not empty").unwrap();
        assert!(recover_vault_transactions(&root, RecoveryAction::Rollback)
            .unwrap_err()
            .contains("正式目录已发生切换"));
        assert!(journal_path.exists());
    }

    #[test]
    fn committed_recovery_only_performs_idempotent_cleanup() {
        let (_directory, root, source, _) = setup();
        apply_json_to_vault(&root, &source).unwrap();
        seed_committed_journal(&root);
        let (journal_path, journal) = current_journal(&root);
        let workspace = root.safe_path(Path::new(WORKSPACE_PATH)).unwrap();
        let mut changed = fs::read(&workspace).unwrap();
        changed.extend_from_slice(b"\nexternal-after-commit");
        fs::write(&workspace, &changed).unwrap();
        recover_vault_transactions(&root, RecoveryAction::Continue).unwrap();
        assert_eq!(changed, fs::read(workspace).unwrap());
        assert!(!journal_path.exists());
        assert!(!root
            .safe_path(Path::new(&journal.staging_relative))
            .unwrap()
            .exists());
    }

    #[test]
    fn rollback_retry_accepts_restored_empty_targets_with_complete_staging() {
        let (_directory, root, source, _) = setup();
        fs::create_dir_all(root.safe_path(Path::new("00-系统")).unwrap()).unwrap();
        fs::create_dir_all(root.safe_path(Path::new(PROJECTS_PATH)).unwrap()).unwrap();
        apply_json_to_vault(&root, &source).unwrap();
        seed_committed_journal(&root);
        let (_, mut journal) = current_journal(&root);
        let staging = root
            .safe_path(Path::new(&journal.staging_relative))
            .unwrap();
        fs::rename(
            root.safe_path(Path::new("00-系统")).unwrap(),
            staging.join("00-系统"),
        )
        .unwrap();
        fs::rename(
            root.safe_path(Path::new(PROJECTS_PATH)).unwrap(),
            staging.join(PROJECTS_PATH),
        )
        .unwrap();
        fs::remove_file(
            root.safe_path(Path::new(".lifeos/connection.json"))
                .unwrap(),
        )
        .unwrap();
        fs::create_dir_all(root.safe_path(Path::new("00-系统")).unwrap()).unwrap();
        fs::create_dir_all(root.safe_path(Path::new(PROJECTS_PATH)).unwrap()).unwrap();
        journal.state = InstallState::SwitchedProjects;
        write_journal(&root, &journal).unwrap();

        recover_vault_transactions(&root, RecoveryAction::Rollback).unwrap();
        assert!(root
            .safe_path(Path::new("00-系统"))
            .unwrap()
            .read_dir()
            .unwrap()
            .next()
            .is_none());
        assert!(root
            .safe_path(Path::new(PROJECTS_PATH))
            .unwrap()
            .read_dir()
            .unwrap()
            .next()
            .is_none());
    }

    #[test]
    fn relation_change_is_rejected_without_touching_bytes() {
        let (_directory, root, source, _) = setup();
        let report = apply_json_to_vault(&root, &source).unwrap();
        let note = report
            .mappings
            .iter()
            .find(|mapping| mapping.object_type == "note")
            .unwrap();
        let relative = Path::new(&note.relative_path);
        let baseline = baseline_file(&root, relative).unwrap();
        let before = fs::read(root.safe_path(relative).unwrap()).unwrap();
        let (mut fields, body) = decode_markdown(&baseline.content).unwrap();
        fields.insert("project_id".into(), yaml("prj_other").unwrap());
        fields.insert("revision".into(), yaml(baseline.revision + 1).unwrap());
        let pending = encode_markdown(&fields, &body).unwrap();
        let error = verified_replace(&root, &baseline, &pending).unwrap_err();
        assert!(error.reason.contains("project_id"));
        assert_eq!(before, fs::read(root.safe_path(relative).unwrap()).unwrap());
    }

    #[test]
    fn managed_file_outside_valid_project_directory_is_an_orphan_error() {
        let (_directory, root, source, _) = setup();
        let report = apply_json_to_vault(&root, &source).unwrap();
        let note = report
            .mappings
            .iter()
            .find(|mapping| mapping.object_type == "note")
            .unwrap();
        fs::copy(
            root.safe_path(Path::new(&note.relative_path)).unwrap(),
            root.safe_path(Path::new("02-项目/orphan.md")).unwrap(),
        )
        .unwrap();
        assert!(rebuild_workspace(&root)
            .unwrap_err()
            .contains("orphan/move"));
    }

    fn current_journal(root: &VaultRoot) -> (PathBuf, InstallJournal) {
        let journal_dir = root.safe_path(Path::new(".lifeos/journal")).unwrap();
        if !journal_dir.exists() || fs::read_dir(&journal_dir).unwrap().next().is_none() {
            seed_committed_journal(root);
        }
        let path = fs::read_dir(journal_dir)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let journal = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        (path, journal)
    }

    #[test]
    fn missing_manifest_blocks_continue_and_new_writes_without_mutation() {
        let (_directory, root, source, _) = setup();
        apply_json_to_vault(&root, &source).unwrap();
        force_journal_state(&root, InstallState::BackedUp);
        let (journal_path, journal) = current_journal(&root);
        fs::remove_file(
            root.safe_path(Path::new(&journal.backup_manifest_relative))
                .unwrap(),
        )
        .unwrap();
        let staged_workspace = root
            .safe_path(Path::new(&journal.staging_relative))
            .unwrap()
            .join(WORKSPACE_PATH);
        let before = fs::read(&staged_workspace).unwrap();
        assert!(recover_vault_transactions(&root, RecoveryAction::Continue)
            .unwrap_err()
            .contains("manifest 缺失"));
        assert_eq!(before, fs::read(&staged_workspace).unwrap());
        assert!(journal_path.exists());
        assert!(apply_json_to_vault(&root, &source)
            .unwrap_err()
            .contains("未完成事务"));
    }

    #[test]
    fn rollback_preflight_failure_preserves_facts_journal_staging_and_backup() {
        let (_directory, root, source, _) = setup();
        apply_json_to_vault(&root, &source).unwrap();
        let (journal_path, journal) = current_journal(&root);
        fs::write(
            root.safe_path(Path::new(".lifeos/connection.json"))
                .unwrap(),
            b"external-change",
        )
        .unwrap();
        assert!(recover_vault_transactions(&root, RecoveryAction::Rollback)
            .unwrap_err()
            .contains("Committed"));
        assert!(root.safe_path(Path::new(WORKSPACE_PATH)).unwrap().exists());
        assert!(root
            .safe_path(Path::new(&journal.staging_relative))
            .unwrap()
            .exists());
        assert!(root
            .safe_path(Path::new(&journal.backup_manifest_relative))
            .unwrap()
            .exists());
        assert!(journal_path.exists());
    }

    #[test]
    fn vault_lock_and_unfinished_journal_exclude_other_writers() {
        let (_directory, root, source, _) = setup();
        let lock = root.safe_path(Path::new(".lifeos/vault.lock")).unwrap();
        fs::create_dir_all(lock.parent().unwrap()).unwrap();
        fs::write(&lock, format!("{}\n", std::process::id())).unwrap();
        assert!(apply_json_to_vault(&root, &source)
            .unwrap_err()
            .contains("另一进程"));
        fs::remove_file(&lock).unwrap();

        let report = apply_json_to_vault(&root, &source).unwrap();
        force_journal_state(&root, InstallState::SwitchedProjects);
        let note = report
            .mappings
            .iter()
            .find(|mapping| mapping.object_type == "note")
            .unwrap();
        let relative = Path::new(&note.relative_path);
        let baseline = baseline_file(&root, relative).unwrap();
        let before = fs::read(root.safe_path(relative).unwrap()).unwrap();
        let (mut fields, body) = decode_markdown(&baseline.content).unwrap();
        fields.insert("revision".into(), yaml(baseline.revision + 1).unwrap());
        let pending = encode_markdown(&fields, &body).unwrap();
        assert!(verified_replace(&root, &baseline, &pending)
            .unwrap_err()
            .reason
            .contains("未完成事务"));
        assert_eq!(before, fs::read(root.safe_path(relative).unwrap()).unwrap());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_root_and_managed_symlink_target() {
        use std::os::unix::fs::symlink;
        let directory = tempfile::tempdir().unwrap();
        let vault = directory.path().join("vault");
        let outside = directory.path().join("outside");
        fs::create_dir(&vault).unwrap();
        fs::create_dir(&outside).unwrap();
        let linked_root = directory.path().join("linked-vault");
        symlink(&vault, &linked_root).unwrap();
        assert!(VaultRoot::open(&linked_root)
            .unwrap_err()
            .contains("符号链接"));

        let root = VaultRoot::open(&vault).unwrap();
        symlink(&outside, vault.join("02-项目")).unwrap();
        assert!(root
            .safe_path(Path::new("02-项目/a.md"))
            .unwrap_err()
            .contains("越界"));
    }
}
