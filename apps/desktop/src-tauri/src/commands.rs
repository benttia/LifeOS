use crate::{
    domain::WorkflowStageDraft,
    domain::WorkspaceSnapshot,
    storage::{
        attachment::{attachment_path, PreparedAttachment},
        connection::{ConnectionSnapshot, RecoveryContext, StorageConnection},
        migration::{MigrationCoordinator, MigrationOutcome},
        router::RepositoryRouter,
        DomainMutation, LoadedWorkspace, StoreError, StoreNotice, StoreToken, WorkspaceStore,
    },
    vault::MigrationReport,
    AppState,
};
use serde::{Deserialize, Serialize};
use std::{
    ffi::OsString,
    fs,
    path::{Component, Path, PathBuf},
};
use tauri::{AppHandle, Manager, State};

const APP_DATA_DIR_OVERRIDE_ENV: &str = "LIFEOS_APP_DATA_DIR";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceResult {
    snapshot: WorkspaceSnapshot,
    token: StoreToken,
    notices: Vec<CommandNotice>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandNotice {
    kind: &'static str,
    txid: String,
    message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandError {
    code: &'static str,
    message: String,
    retryable: bool,
    requires_reload: bool,
    can_restore_backup: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageStatus {
    state: &'static str,
    connection_generation: u64,
    vault_path: Option<String>,
    transaction_id: Option<String>,
    message: String,
    can_preview: bool,
    can_resume: bool,
    can_rollback: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationMappingSummary {
    object_type: String,
    relative_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationConflictSummary {
    relative_path: String,
    reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationSummary {
    expected_files: usize,
    mappings: Vec<MigrationMappingSummary>,
    conflicts: Vec<MigrationConflictSummary>,
    warnings: Vec<String>,
    applied: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageMigrationResult {
    status: StorageStatus,
    summary: Option<MigrationSummary>,
}

impl From<LoadedWorkspace> for WorkspaceResult {
    fn from(loaded: LoadedWorkspace) -> Self {
        Self {
            snapshot: loaded.snapshot,
            token: loaded.token,
            notices: loaded
                .notices
                .into_iter()
                .map(CommandNotice::from)
                .collect(),
        }
    }
}

impl From<StoreNotice> for CommandNotice {
    fn from(notice: StoreNotice) -> Self {
        match notice {
            StoreNotice::CommittedPendingCleanup { txid, warning } => Self {
                kind: "committedPendingCleanup",
                txid,
                message: warning,
            },
        }
    }
}

impl From<ConnectionSnapshot> for StorageStatus {
    fn from(snapshot: ConnectionSnapshot) -> Self {
        let generation = snapshot.generation;
        match snapshot.connection {
            StorageConnection::JsonActive => Self::new(
                "jsonActive",
                generation,
                None,
                None,
                "当前使用应用内 JSON 存储".into(),
                true,
                false,
                false,
            ),
            StorageConnection::MigrationLocked { txid, vault_path } => Self::new(
                "migrationLocked",
                generation,
                Some(vault_path),
                Some(txid),
                "迁移已锁定，等待继续或回滚".into(),
                false,
                true,
                true,
            ),
            StorageConnection::ContinueInProgress { txid, vault_path } => Self::new(
                "continueInProgress",
                generation,
                Some(vault_path),
                Some(txid),
                "迁移正在继续，只能恢复继续流程".into(),
                false,
                true,
                false,
            ),
            StorageConnection::RollbackInProgress { txid, vault_path } => Self::new(
                "rollbackInProgress",
                generation,
                Some(vault_path),
                Some(txid),
                "迁移正在回滚，只能恢复回滚流程".into(),
                false,
                false,
                true,
            ),
            StorageConnection::VaultReady {
                txid, vault_path, ..
            } => Self::new(
                "vaultReady",
                generation,
                Some(vault_path),
                Some(txid),
                "Vault 已验证，等待完成激活".into(),
                false,
                true,
                false,
            ),
            StorageConnection::VaultActive { vault_path, .. } => Self::new(
                "vaultActive",
                generation,
                Some(vault_path),
                None,
                "当前使用本地 Vault 存储".into(),
                false,
                false,
                false,
            ),
            StorageConnection::RecoveryRequired { txid, context, .. } => {
                Self::from_recovery(generation, txid, context)
            }
        }
    }
}

impl StorageStatus {
    #[allow(clippy::too_many_arguments)]
    fn new(
        state: &'static str,
        connection_generation: u64,
        vault_path: Option<String>,
        transaction_id: Option<String>,
        message: String,
        can_preview: bool,
        can_resume: bool,
        can_rollback: bool,
    ) -> Self {
        Self {
            state,
            connection_generation,
            vault_path,
            transaction_id,
            message,
            can_preview,
            can_resume,
            can_rollback,
        }
    }

    fn from_recovery(generation: u64, txid: String, context: RecoveryContext) -> Self {
        let (vault_path, message, can_resume, can_rollback) = match context {
            RecoveryContext::MigrationLocked { vault_path } => (
                vault_path,
                "迁移在锁定阶段中断，可以继续或回滚".into(),
                true,
                true,
            ),
            RecoveryContext::ContinueInProgress { vault_path } => (
                vault_path,
                "迁移在继续阶段中断，只能恢复继续流程".into(),
                true,
                false,
            ),
            RecoveryContext::RollbackInProgress { vault_path } => (
                vault_path,
                "迁移在回滚阶段中断，只能恢复回滚流程".into(),
                false,
                true,
            ),
            RecoveryContext::VaultReady { vault_path, .. } => (
                vault_path,
                "迁移已验证但激活中断，只能继续完成激活".into(),
                true,
                false,
            ),
        };
        Self::new(
            "recoveryRequired",
            generation,
            Some(vault_path),
            Some(txid),
            message,
            false,
            can_resume,
            can_rollback,
        )
    }

    fn with_cleanup_pending(mut self, txid: String, warning: Option<String>) -> Self {
        self.state = "vaultActiveCleanupPending";
        self.transaction_id = Some(txid);
        self.message =
            warning.unwrap_or_else(|| "Vault 已激活，但迁移清理尚未完成，请继续清理".into());
        self.can_preview = false;
        self.can_resume = true;
        self.can_rollback = false;
        self
    }
}

impl From<MigrationReport> for MigrationSummary {
    fn from(report: MigrationReport) -> Self {
        Self {
            expected_files: report.expected_files,
            mappings: report
                .mappings
                .into_iter()
                .map(|mapping| MigrationMappingSummary {
                    object_type: mapping.object_type,
                    relative_path: mapping.relative_path,
                })
                .collect(),
            conflicts: report
                .conflicts
                .into_iter()
                .map(|conflict| MigrationConflictSummary {
                    relative_path: conflict.relative_path,
                    reason: conflict.reason,
                })
                .collect(),
            warnings: report.warnings,
            applied: report.applied,
        }
    }
}

impl From<MigrationOutcome> for StorageMigrationResult {
    fn from(outcome: MigrationOutcome) -> Self {
        let status = StorageStatus::from(outcome.connection);
        Self {
            status: if outcome.cleanup_pending {
                status.with_cleanup_pending(outcome.txid, outcome.warning)
            } else {
                status
            },
            summary: outcome.report.map(MigrationSummary::from),
        }
    }
}

impl CommandError {
    fn new(
        code: &'static str,
        message: impl Into<String>,
        retryable: bool,
        requires_reload: bool,
        can_restore_backup: bool,
    ) -> Self {
        Self {
            code,
            message: message.into(),
            retryable,
            requires_reload,
            can_restore_backup,
        }
    }

    fn from_store_error(error: StoreError, can_restore_json_backup: bool) -> Self {
        match error {
            StoreError::Io(_) => {
                Self::new("io", "本地存储暂时不可用，请稍后重试", true, false, false)
            }
            StoreError::CorruptConnection(_) => Self::new(
                "corruptConnection",
                "存储连接配置损坏，需要检查本地数据",
                false,
                false,
                false,
            ),
            StoreError::UnsupportedConnectionVersion(version) => Self::new(
                "unsupportedConnectionVersion",
                format!("当前应用不支持存储连接配置版本 {version}"),
                false,
                false,
                false,
            ),
            StoreError::WriteLocked(_) => Self::new(
                "writeLocked",
                "存储切换或恢复正在进行，请稍后重试",
                true,
                true,
                false,
            ),
            StoreError::RevisionConflict { expected, actual } => Self::new(
                "revisionConflict",
                format!("工作区已更新（期望版本 {expected}，当前版本 {actual}）"),
                true,
                true,
                false,
            ),
            StoreError::GenerationConflict { .. } => Self::new(
                "generationConflict",
                "工作区文件已在外部发生变化，请重新加载",
                true,
                true,
                false,
            ),
            StoreError::RestoreConfirmationRequired => Self::new(
                "restoreConfirmationRequired",
                "当前工作区已可正常读取，请重新加载后使用最新版本确认恢复",
                false,
                true,
                false,
            ),
            StoreError::ConnectionGenerationConflict { .. } => Self::new(
                "connectionGenerationConflict",
                "存储连接状态已变化，请重新加载",
                true,
                true,
                false,
            ),
            StoreError::InvalidConnectionTransition { .. } => Self::new(
                "invalidConnectionTransition",
                "当前存储状态不允许此操作",
                false,
                true,
                false,
            ),
            StoreError::RecoveryRequired(_) => Self::new(
                "recoveryRequired",
                "存储需要恢复后才能继续使用",
                false,
                true,
                false,
            ),
            StoreError::VaultUnavailable(_) => Self::new(
                "vaultUnavailable",
                "当前工作区的本地 Vault 不可用",
                true,
                true,
                false,
            ),
            StoreError::UnsupportedOperation(_) => Self::new(
                "unsupportedOperation",
                "当前存储模式不支持此操作",
                false,
                false,
                false,
            ),
            StoreError::StorageLocked(_) => Self::new(
                "storageLocked",
                "本地存储正被其他操作占用，请稍后重试",
                true,
                true,
                false,
            ),
            StoreError::Validation(message) => {
                Self::new("validation", message, false, false, false)
            }
            StoreError::Repository(_) => Self::new(
                "repository",
                "工作区数据无法读取或校验失败",
                false,
                true,
                can_restore_json_backup,
            ),
        }
    }
}

impl From<StoreError> for CommandError {
    fn from(error: StoreError) -> Self {
        Self::from_store_error(error, false)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectInput {
    expected_token: StoreToken,
    name: String,
    description: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetProjectStatusInput {
    expected_token: StoreToken,
    project_id: String,
    status: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveWorkflowInput {
    expected_token: StoreToken,
    workflow_id: Option<String>,
    name: String,
    stages: Vec<WorkflowStageDraft>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyWorkflowInput {
    expected_token: StoreToken,
    project_id: String,
    workflow_id: Option<String>,
    stage_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportAttachmentInput {
    expected_token: StoreToken,
    note_id: String,
    source_path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateNoteInput {
    expected_token: StoreToken,
    project_id: String,
    parent_id: Option<String>,
    kind: String,
    title: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateNoteInput {
    expected_token: StoreToken,
    note_id: String,
    title: String,
    content: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateGoalInput {
    expected_token: StoreToken,
    project_id: String,
    title: String,
    r#type: String,
    current_value: Option<f64>,
    target_value: Option<f64>,
    unit: Option<String>,
    deadline: Option<String>,
    source_note_ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateGoalInput {
    expected_token: StoreToken,
    goal_id: String,
    title: String,
    current_value: Option<f64>,
    target_value: Option<f64>,
    unit: Option<String>,
    deadline: Option<String>,
    status: String,
    source_note_ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateActionInput {
    expected_token: StoreToken,
    project_id: String,
    goal_id: Option<String>,
    title: String,
    source_note_ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetActionStatusInput {
    expected_token: StoreToken,
    action_id: String,
    status: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleActionInput {
    pub expected_token: StoreToken,
    pub action_id: String,
    pub planned_date: Option<String>,
    pub core_rank: Option<u8>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTimePlanInput {
    expected_token: StoreToken,
    title: String,
    action_id: Option<String>,
    project_id: Option<String>,
    start_at: String,
    end_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetTimePlanStatusInput {
    expected_token: StoreToken,
    plan_id: String,
    status: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordTimeSessionInput {
    expected_token: StoreToken,
    title: String,
    action_id: Option<String>,
    plan_id: Option<String>,
    project_id: Option<String>,
    date: String,
    start_at: Option<String>,
    end_at: Option<String>,
    duration_minutes: Option<u32>,
    precision: String,
    capture_mode: String,
    note: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartTimerInput {
    expected_token: StoreToken,
    title: String,
    action_id: Option<String>,
    plan_id: Option<String>,
    project_id: Option<String>,
    date: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StopTimerInput {
    expected_token: StoreToken,
    session_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FinishActionExecutionInput {
    expected_token: StoreToken,
    action_id: String,
    session_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InitializeFinanceDefaultsInput {
    expected_token: StoreToken,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveFinanceAccountInput {
    expected_token: StoreToken,
    account_id: Option<String>,
    name: String,
    account_type: String,
    opening_balance_minor: Option<i64>,
    active: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveFinanceCategoryInput {
    expected_token: StoreToken,
    category_id: Option<String>,
    name: String,
    kind: String,
    active: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProjectBudgetInput {
    expected_token: StoreToken,
    budget_id: Option<String>,
    project_id: String,
    name: String,
    amount_minor: i64,
    category_id: Option<String>,
    start_date: String,
    end_date: Option<String>,
    status: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordFinanceTransactionInput {
    expected_token: StoreToken,
    transaction_type: String,
    occurred_at: String,
    amount_minor: i64,
    account_id: String,
    target_account_id: Option<String>,
    channel: Option<String>,
    category_id: Option<String>,
    project_id: Option<String>,
    project_budget_id: Option<String>,
    merchant: Option<String>,
    note: Option<String>,
    linked_transaction_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetFinanceTransactionStatusInput {
    expected_token: StoreToken,
    transaction_id: String,
    status: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InitializeHabitDefaultsInput {
    expected_token: StoreToken,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveHabitInput {
    expected_token: StoreToken,
    habit_id: Option<String>,
    name: String,
    group: String,
    rule_text: Option<String>,
    frequency_type: String,
    weekdays: Vec<u8>,
    weekly_target: Option<u8>,
    start_date: String,
    active: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordHabitLogInput {
    expected_token: StoreToken,
    habit_id: String,
    date: String,
    status: String,
    note: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearHabitLogInput {
    expected_token: StoreToken,
    habit_id: String,
    date: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetHabitPausedInput {
    expected_token: StoreToken,
    habit_id: String,
    paused: bool,
    date: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveJournalEntryInput {
    expected_token: StoreToken,
    date: String,
    mood: Option<u8>,
    energy: Option<u8>,
    answers: Vec<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetJournalStatusInput {
    expected_token: StoreToken,
    date: String,
    status: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveReviewEntryInput {
    expected_token: StoreToken,
    review_id: Option<String>,
    scope: String,
    period_start: String,
    period_end: String,
    project_id: Option<String>,
    answers: Vec<String>,
    source_journal_ids: Vec<String>,
    source_note_ids: Vec<String>,
    source_card_ids: Vec<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetReviewStatusInput {
    expected_token: StoreToken,
    review_id: String,
    status: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCreatorContentInput {
    expected_token: StoreToken,
    content_id: Option<String>,
    project_id: String,
    title: String,
    series: Option<String>,
    theme: Option<String>,
    stage: String,
    sequence_no: Option<u32>,
    manuscript_note_id: Option<String>,
    material_note_ids: Vec<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCreatorPublicationInput {
    expected_token: StoreToken,
    publication_id: Option<String>,
    content_id: String,
    platform: String,
    status: String,
    title: String,
    copy: String,
    tags: Vec<String>,
    planned_date: Option<String>,
    published_at: Option<String>,
    url: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCreatorMetricInput {
    expected_token: StoreToken,
    metric_id: Option<String>,
    publication_id: String,
    captured_date: String,
    views: Option<u64>,
    likes: Option<u64>,
    comments: Option<u64>,
    favorites: Option<u64>,
    shares: Option<u64>,
    followers_gained: Option<i64>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCreatorWeeklyReviewInput {
    expected_token: StoreToken,
    review_id: Option<String>,
    project_id: String,
    week_start: String,
    week_end: String,
    status: String,
    answers: Vec<String>,
    source_metric_ids: Vec<String>,
    next_action_ids: Vec<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveExamCampaignInput {
    expected_token: StoreToken,
    campaign_id: Option<String>,
    project_id: String,
    goal_id: Option<String>,
    exam_name: String,
    exam_date: Option<String>,
    current_phase: String,
    primary_module: String,
    status: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveExamPhasePlanInput {
    expected_token: StoreToken,
    phase_id: String,
    name: String,
    status: String,
    primary_module: String,
    goal: String,
    entry_criteria: String,
    completion_criteria: String,
    start_date: Option<String>,
    end_date: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordExamTrainingInput {
    expected_token: StoreToken,
    campaign_id: String,
    date: String,
    module: String,
    submodule: Option<String>,
    mode: String,
    duration_minutes: u32,
    question_count: u32,
    correct_count: u32,
    reviewed_mistake_count: u32,
    bottleneck: Option<String>,
    note_id: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveExamMistakeInput {
    expected_token: StoreToken,
    mistake_id: Option<String>,
    campaign_id: String,
    training_id: String,
    module: String,
    question_ref: String,
    error_cause: String,
    correct_method: String,
    status: String,
    redo_date: Option<String>,
    note_id: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveExamMockExamInput {
    expected_token: StoreToken,
    mock_exam_id: Option<String>,
    campaign_id: String,
    name: String,
    date: String,
    duration_minutes: u32,
    question_count: u32,
    correct_count: u32,
    score: Option<f64>,
    section_summary: String,
    next_action_ids: Vec<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveExamReviewInput {
    expected_token: StoreToken,
    review_id: Option<String>,
    campaign_id: String,
    scope: String,
    period_start: String,
    period_end: String,
    status: String,
    answers: Vec<String>,
    source_training_ids: Vec<String>,
    source_mistake_ids: Vec<String>,
    source_mock_exam_ids: Vec<String>,
    next_action_ids: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveBeautyProfileInput {
    expected_token: StoreToken,
    profile_id: Option<String>,
    project_id: String,
    goal_id: Option<String>,
    target_weight_kg: f64,
    current_theme: String,
    current_stage: String,
    status: String,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveWeightEntryInput {
    expected_token: StoreToken,
    entry_id: Option<String>,
    profile_id: String,
    date: String,
    weight_kg: f64,
    appetite: Option<u8>,
    energy: Option<u8>,
    note: Option<String>,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePostureItemInput {
    expected_token: StoreToken,
    item_id: Option<String>,
    profile_id: String,
    name: String,
    status: String,
    current_stage: String,
    plan: String,
    frequency: String,
    subjective: Option<String>,
    professional_note: Option<String>,
    assessment_date: Option<String>,
    next_review_date: Option<String>,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordBeautyTrainingInput {
    expected_token: StoreToken,
    profile_id: String,
    date: String,
    kind: String,
    theme: String,
    duration_minutes: u32,
    intensity: Option<u8>,
    subjective: Option<String>,
    note_id: Option<String>,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportHealthPhotoInput {
    expected_token: StoreToken,
    profile_id: String,
    note_id: String,
    source_path: String,
    date: String,
    stage: String,
    view: String,
    weight_kg: Option<f64>,
    observation: Option<String>,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveBeautyReviewInput {
    expected_token: StoreToken,
    review_id: Option<String>,
    profile_id: String,
    period_start: String,
    period_end: String,
    status: String,
    answers: Vec<String>,
    source_weight_entry_ids: Vec<String>,
    source_training_ids: Vec<String>,
    source_photo_ids: Vec<String>,
    next_action_ids: Vec<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCardCandidateInput {
    expected_token: StoreToken,
    source_journal_id: String,
    source_prompt_index: u8,
    source_excerpt: String,
    card_type: String,
    title: String,
    content: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCardCandidateInput {
    expected_token: StoreToken,
    candidate_id: String,
    card_type: String,
    title: String,
    content: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewCardCandidateInput {
    expected_token: StoreToken,
    candidate_id: String,
    decision: String,
    rejection_reason: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateKnowledgeCardInput {
    expected_token: StoreToken,
    card_id: String,
    card_type: String,
    title: String,
    summary: Option<String>,
    content: String,
    evidence: Option<String>,
    applicable_scenario: Option<String>,
    boundary: Option<String>,
    status: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreLatestBackupInput {
    expected_token: Option<StoreToken>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewVaultMigrationInput {
    vault_path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartVaultMigrationInput {
    expected_connection_generation: u64,
    vault_path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationTransactionInput {
    txid: String,
}

fn resolve_app_data_dir(
    default: PathBuf,
    override_value: Option<OsString>,
) -> Result<PathBuf, CommandError> {
    let Some(raw_override) = override_value else {
        return Ok(default);
    };
    let override_path = PathBuf::from(raw_override);
    let invalid_shape = !override_path.is_absolute()
        || override_path.parent().is_none()
        || override_path
            .components()
            .any(|component| matches!(component, Component::CurDir | Component::ParentDir));
    if invalid_shape {
        return Err(CommandError::from(StoreError::Io(
            "application data directory override invalid".into(),
        )));
    }
    match std::fs::symlink_metadata(&override_path) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => {
            Err(CommandError::from(StoreError::Io(
                "application data directory override invalid".into(),
            )))
        }
        Ok(_) => Ok(override_path),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(override_path),
        Err(_) => Err(CommandError::from(StoreError::Io(
            "application data directory override unavailable".into(),
        ))),
    }
}

fn app_data_dir(app: &AppHandle) -> Result<PathBuf, CommandError> {
    let default = app.path().app_data_dir().map_err(|_| {
        CommandError::from(StoreError::Io(
            "application data directory unavailable".into(),
        ))
    })?;
    resolve_app_data_dir(default, std::env::var_os(APP_DATA_DIR_OVERRIDE_ENV))
}

fn repository(app: &AppHandle) -> Result<RepositoryRouter, CommandError> {
    Ok(RepositoryRouter::new(&app_data_dir(app)?))
}

fn locked<T>(
    state: State<'_, AppState>,
    operation: impl FnOnce() -> Result<T, CommandError>,
) -> Result<T, CommandError> {
    let _guard = state.write_lock.lock().map_err(|_| {
        CommandError::from(StoreError::StorageLocked(
            "process write lock poisoned".into(),
        ))
    })?;
    operation()
}

fn load_store(store: &RepositoryRouter) -> Result<WorkspaceResult, CommandError> {
    store.load().map(WorkspaceResult::from).map_err(|error| {
        let can_restore =
            matches!(&error, StoreError::Repository(_)) && store.can_restore_json_backup();
        CommandError::from_store_error(error, can_restore)
    })
}

fn mutate_store(
    store: &dyn WorkspaceStore,
    expected_token: StoreToken,
    mutation: DomainMutation,
) -> Result<WorkspaceResult, CommandError> {
    store
        .mutate(expected_token, mutation)
        .map(WorkspaceResult::from)
        .map_err(Into::into)
}

fn storage_status_at(app_data: &Path) -> Result<StorageStatus, CommandError> {
    MigrationCoordinator::new(app_data)
        .connection_status()
        .map(|migration| {
            let status = StorageStatus::from(migration.connection.clone());
            if migration.cleanup_pending {
                let txid = match migration.connection.connection {
                    StorageConnection::VaultActive { migration_txid, .. } => migration_txid,
                    _ => unreachable!("cleanup pending requires VaultActive"),
                };
                status.with_cleanup_pending(txid, None)
            } else {
                status
            }
        })
        .map_err(Into::into)
}

fn preview_migration_at(
    app_data: &Path,
    vault_path: &Path,
) -> Result<MigrationSummary, CommandError> {
    MigrationCoordinator::new(app_data)
        .dry_run(vault_path)
        .map(MigrationSummary::from)
        .map_err(Into::into)
}

#[tauri::command]
pub fn get_storage_status(app: AppHandle) -> Result<StorageStatus, CommandError> {
    storage_status_at(&app_data_dir(&app)?)
}

#[tauri::command]
pub fn preview_vault_migration(
    app: AppHandle,
    input: PreviewVaultMigrationInput,
) -> Result<MigrationSummary, CommandError> {
    preview_migration_at(&app_data_dir(&app)?, Path::new(&input.vault_path))
}

#[tauri::command]
pub fn start_vault_migration(
    app: AppHandle,
    state: State<'_, AppState>,
    input: StartVaultMigrationInput,
) -> Result<StorageMigrationResult, CommandError> {
    locked(state, || {
        MigrationCoordinator::new(&app_data_dir(&app)?)
            .start(
                input.expected_connection_generation,
                Path::new(&input.vault_path),
            )
            .map(StorageMigrationResult::from)
            .map_err(Into::into)
    })
}

#[tauri::command]
pub fn resume_vault_migration(
    app: AppHandle,
    state: State<'_, AppState>,
    input: MigrationTransactionInput,
) -> Result<StorageMigrationResult, CommandError> {
    locked(state, || {
        MigrationCoordinator::new(&app_data_dir(&app)?)
            .resume(&input.txid)
            .map(StorageMigrationResult::from)
            .map_err(Into::into)
    })
}

#[tauri::command]
pub fn rollback_vault_migration(
    app: AppHandle,
    state: State<'_, AppState>,
    input: MigrationTransactionInput,
) -> Result<StorageStatus, CommandError> {
    locked(state, || {
        MigrationCoordinator::new(&app_data_dir(&app)?)
            .rollback(&input.txid)
            .map(StorageStatus::from)
            .map_err(Into::into)
    })
}

#[tauri::command]
pub fn load_workspace(app: AppHandle) -> Result<WorkspaceResult, CommandError> {
    load_store(&repository(&app)?)
}

#[tauri::command]
pub fn create_project(
    app: AppHandle,
    state: State<'_, AppState>,
    input: CreateProjectInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::CreateProject {
                name: input.name,
                description: input.description,
            },
        )
    })
}

#[tauri::command]
pub fn set_project_status(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SetProjectStatusInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SetProjectStatus {
                project_id: input.project_id,
                status: input.status,
            },
        )
    })
}

#[tauri::command]
pub fn save_workflow(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveWorkflowInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveWorkflow {
                workflow_id: input.workflow_id,
                name: input.name,
                stages: input.stages,
            },
        )
    })
}

#[tauri::command]
pub fn apply_workflow(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ApplyWorkflowInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::ApplyWorkflow {
                project_id: input.project_id,
                workflow_id: input.workflow_id,
                stage_id: input.stage_id,
            },
        )
    })
}

#[tauri::command]
pub fn import_attachment(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ImportAttachmentInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        let app_data = app_data_dir(&app)?;
        let repository = RepositoryRouter::new(&app_data);
        let current = repository.load()?;
        if current.token.workspace_revision != input.expected_token.workspace_revision {
            return Err(StoreError::RevisionConflict {
                expected: input.expected_token.workspace_revision,
                actual: current.token.workspace_revision,
            }
            .into());
        }
        if current.token.generation_sha256 != input.expected_token.generation_sha256 {
            return Err(StoreError::GenerationConflict {
                expected: input.expected_token.generation_sha256.clone(),
                actual: current.token.generation_sha256,
            }
            .into());
        }
        let note = current
            .snapshot
            .notes
            .iter()
            .find(|note| note.id == input.note_id)
            .ok_or_else(|| StoreError::Validation("笔记不存在".into()))?;
        if note.kind != "document" {
            return Err(StoreError::Validation("只有文档可以添加附件".into()).into());
        }
        let prepared = PreparedAttachment::from_source(
            Path::new(&input.source_path),
            &note.project_id,
            &note.id,
        )?;
        let attachment = prepared.metadata.clone();
        let intent = prepared.begin_intent(&app_data, &current.connection.connection)?;
        let installed = match prepared.install(&app_data, &current.connection.connection) {
            Ok(installed) => installed,
            Err(error) => {
                intent.complete()?;
                return Err(error.into());
            }
        };
        let mutation = DomainMutation::AddAttachment {
            id: attachment.id.clone(),
            project_id: attachment.project_id,
            note_id: attachment.note_id,
            file_name: attachment.file_name,
            media_type: attachment.media_type,
            byte_size: attachment.byte_size,
            sha256: attachment.sha256.clone(),
            relative_path: attachment.relative_path,
        };
        match repository.mutate(input.expected_token, mutation) {
            Ok(mut result) => {
                if let Err(error) = intent.complete() {
                    result.notices.push(StoreNotice::CommittedPendingCleanup {
                        txid: attachment.id,
                        warning: format!("附件已保存，但导入日志清理待恢复：{error}"),
                    });
                }
                Ok(result.into())
            }
            Err(error) => {
                installed.rollback(&attachment.sha256)?;
                intent.complete()?;
                Err(error.into())
            }
        }
    })
}

#[tauri::command]
pub fn reveal_attachment(app: AppHandle, attachment_id: String) -> Result<(), CommandError> {
    let app_data = app_data_dir(&app)?;
    let current = RepositoryRouter::new(&app_data).load()?;
    let attachment = current
        .snapshot
        .attachments
        .iter()
        .find(|attachment| attachment.id == attachment_id)
        .ok_or_else(|| StoreError::Validation("附件不存在".into()))?;
    let path = attachment_path(
        &app_data,
        &current.connection.connection,
        &attachment.relative_path,
    )?;
    #[cfg(target_os = "macos")]
    {
        let status = std::process::Command::new("/usr/bin/open")
            .arg("-R")
            .arg(path)
            .status()
            .map_err(|error| StoreError::Io(format!("无法调用 Finder：{error}")))?;
        if !status.success() {
            return Err(StoreError::Io("Finder 未能显示附件".into()).into());
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        Err(StoreError::UnsupportedOperation("当前平台暂不支持显示附件".into()).into())
    }
}

#[tauri::command]
pub fn create_note(
    app: AppHandle,
    state: State<'_, AppState>,
    input: CreateNoteInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::CreateNote {
                project_id: input.project_id,
                parent_id: input.parent_id,
                kind: input.kind,
                title: input.title,
            },
        )
    })
}

#[tauri::command]
pub fn update_note(
    app: AppHandle,
    state: State<'_, AppState>,
    input: UpdateNoteInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::UpdateNote {
                note_id: input.note_id,
                title: input.title,
                content: input.content,
            },
        )
    })
}

#[tauri::command]
pub fn create_goal(
    app: AppHandle,
    state: State<'_, AppState>,
    input: CreateGoalInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::CreateGoal {
                project_id: input.project_id,
                title: input.title,
                goal_type: input.r#type,
                current_value: input.current_value,
                target_value: input.target_value,
                unit: input.unit,
                deadline: input.deadline,
                source_note_ids: input.source_note_ids,
            },
        )
    })
}

#[tauri::command]
pub fn update_goal(
    app: AppHandle,
    state: State<'_, AppState>,
    input: UpdateGoalInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::UpdateGoal {
                goal_id: input.goal_id,
                title: input.title,
                current_value: input.current_value,
                target_value: input.target_value,
                unit: input.unit,
                deadline: input.deadline,
                status: input.status,
                source_note_ids: input.source_note_ids,
            },
        )
    })
}

#[tauri::command]
pub fn create_action(
    app: AppHandle,
    state: State<'_, AppState>,
    input: CreateActionInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::CreateAction {
                project_id: input.project_id,
                goal_id: input.goal_id,
                title: input.title,
                source_note_ids: input.source_note_ids,
            },
        )
    })
}

#[tauri::command]
pub fn set_action_status(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SetActionStatusInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SetActionStatus {
                action_id: input.action_id,
                status: input.status,
            },
        )
    })
}

#[tauri::command]
pub fn schedule_action(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ScheduleActionInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::ScheduleAction {
                action_id: input.action_id,
                planned_date: input.planned_date,
                core_rank: input.core_rank,
            },
        )
    })
}

#[tauri::command]
pub fn create_time_plan(
    app: AppHandle,
    state: State<'_, AppState>,
    input: CreateTimePlanInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::CreateTimePlan {
                title: input.title,
                action_id: input.action_id,
                project_id: input.project_id,
                start_at: input.start_at,
                end_at: input.end_at,
            },
        )
    })
}

#[tauri::command]
pub fn set_time_plan_status(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SetTimePlanStatusInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SetTimePlanStatus {
                plan_id: input.plan_id,
                status: input.status,
            },
        )
    })
}

#[tauri::command]
pub fn record_time_session(
    app: AppHandle,
    state: State<'_, AppState>,
    input: RecordTimeSessionInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::RecordTimeSession {
                title: input.title,
                action_id: input.action_id,
                plan_id: input.plan_id,
                project_id: input.project_id,
                date: input.date,
                start_at: input.start_at,
                end_at: input.end_at,
                duration_minutes: input.duration_minutes,
                precision: input.precision,
                capture_mode: input.capture_mode,
                note: input.note,
            },
        )
    })
}

#[tauri::command]
pub fn start_timer(
    app: AppHandle,
    state: State<'_, AppState>,
    input: StartTimerInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::StartTimer {
                title: input.title,
                action_id: input.action_id,
                plan_id: input.plan_id,
                project_id: input.project_id,
                date: input.date,
            },
        )
    })
}

#[tauri::command]
pub fn stop_timer(
    app: AppHandle,
    state: State<'_, AppState>,
    input: StopTimerInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::StopTimer {
                session_id: input.session_id,
            },
        )
    })
}

#[tauri::command]
pub fn finish_action_execution(
    app: AppHandle,
    state: State<'_, AppState>,
    input: FinishActionExecutionInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::FinishActionExecution {
                action_id: input.action_id,
                session_id: input.session_id,
            },
        )
    })
}

#[tauri::command]
pub fn initialize_finance_defaults(
    app: AppHandle,
    state: State<'_, AppState>,
    input: InitializeFinanceDefaultsInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::InitializeFinanceDefaults,
        )
    })
}

#[tauri::command]
pub fn save_finance_account(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveFinanceAccountInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveFinanceAccount {
                account_id: input.account_id,
                name: input.name,
                account_type: input.account_type,
                opening_balance_minor: input.opening_balance_minor,
                active: input.active,
            },
        )
    })
}

#[tauri::command]
pub fn save_finance_category(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveFinanceCategoryInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveFinanceCategory {
                category_id: input.category_id,
                name: input.name,
                kind: input.kind,
                active: input.active,
            },
        )
    })
}

#[tauri::command]
pub fn save_project_budget(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveProjectBudgetInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveProjectBudget {
                budget_id: input.budget_id,
                project_id: input.project_id,
                name: input.name,
                amount_minor: input.amount_minor,
                category_id: input.category_id,
                start_date: input.start_date,
                end_date: input.end_date,
                status: input.status,
            },
        )
    })
}

#[tauri::command]
pub fn record_finance_transaction(
    app: AppHandle,
    state: State<'_, AppState>,
    input: RecordFinanceTransactionInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::RecordFinanceTransaction {
                transaction_type: input.transaction_type,
                occurred_at: input.occurred_at,
                amount_minor: input.amount_minor,
                account_id: input.account_id,
                target_account_id: input.target_account_id,
                channel: input.channel,
                category_id: input.category_id,
                project_id: input.project_id,
                project_budget_id: input.project_budget_id,
                merchant: input.merchant,
                note: input.note,
                linked_transaction_id: input.linked_transaction_id,
            },
        )
    })
}

#[tauri::command]
pub fn set_finance_transaction_status(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SetFinanceTransactionStatusInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SetFinanceTransactionStatus {
                transaction_id: input.transaction_id,
                status: input.status,
            },
        )
    })
}

#[tauri::command]
pub fn initialize_habit_defaults(
    app: AppHandle,
    state: State<'_, AppState>,
    input: InitializeHabitDefaultsInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::InitializeHabitDefaults,
        )
    })
}

#[tauri::command]
pub fn save_habit(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveHabitInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveHabit {
                habit_id: input.habit_id,
                name: input.name,
                group: input.group,
                rule_text: input.rule_text,
                frequency_type: input.frequency_type,
                weekdays: input.weekdays,
                weekly_target: input.weekly_target,
                start_date: input.start_date,
                active: input.active,
            },
        )
    })
}

#[tauri::command]
pub fn record_habit_log(
    app: AppHandle,
    state: State<'_, AppState>,
    input: RecordHabitLogInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::RecordHabitLog {
                habit_id: input.habit_id,
                date: input.date,
                status: input.status,
                note: input.note,
            },
        )
    })
}

#[tauri::command]
pub fn clear_habit_log(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ClearHabitLogInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::ClearHabitLog {
                habit_id: input.habit_id,
                date: input.date,
            },
        )
    })
}

#[tauri::command]
pub fn set_habit_paused(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SetHabitPausedInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SetHabitPaused {
                habit_id: input.habit_id,
                paused: input.paused,
                date: input.date,
            },
        )
    })
}

#[tauri::command]
pub fn save_journal_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveJournalEntryInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveJournalEntry {
                date: input.date,
                mood: input.mood,
                energy: input.energy,
                answers: input.answers,
            },
        )
    })
}

#[tauri::command]
pub fn set_journal_status(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SetJournalStatusInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SetJournalStatus {
                date: input.date,
                status: input.status,
            },
        )
    })
}

#[tauri::command]
pub fn save_review_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveReviewEntryInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveReviewEntry {
                review_id: input.review_id,
                scope: input.scope,
                period_start: input.period_start,
                period_end: input.period_end,
                project_id: input.project_id,
                answers: input.answers,
                source_journal_ids: input.source_journal_ids,
                source_note_ids: input.source_note_ids,
                source_card_ids: input.source_card_ids,
            },
        )
    })
}

#[tauri::command]
pub fn set_review_status(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SetReviewStatusInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SetReviewStatus {
                review_id: input.review_id,
                status: input.status,
            },
        )
    })
}

#[tauri::command]
pub fn save_creator_content(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveCreatorContentInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveCreatorContent {
                content_id: input.content_id,
                project_id: input.project_id,
                title: input.title,
                series: input.series,
                theme: input.theme,
                stage: input.stage,
                sequence_no: input.sequence_no,
                manuscript_note_id: input.manuscript_note_id,
                material_note_ids: input.material_note_ids,
            },
        )
    })
}

#[tauri::command]
pub fn save_creator_publication(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveCreatorPublicationInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveCreatorPublication {
                publication_id: input.publication_id,
                content_id: input.content_id,
                platform: input.platform,
                status: input.status,
                title: input.title,
                copy: input.copy,
                tags: input.tags,
                planned_date: input.planned_date,
                published_at: input.published_at,
                url: input.url,
            },
        )
    })
}

#[tauri::command]
pub fn save_creator_metric(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveCreatorMetricInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveCreatorMetric {
                metric_id: input.metric_id,
                publication_id: input.publication_id,
                captured_date: input.captured_date,
                views: input.views,
                likes: input.likes,
                comments: input.comments,
                favorites: input.favorites,
                shares: input.shares,
                followers_gained: input.followers_gained,
            },
        )
    })
}

#[tauri::command]
pub fn save_creator_weekly_review(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveCreatorWeeklyReviewInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveCreatorWeeklyReview {
                review_id: input.review_id,
                project_id: input.project_id,
                week_start: input.week_start,
                week_end: input.week_end,
                status: input.status,
                answers: input.answers,
                source_metric_ids: input.source_metric_ids,
                next_action_ids: input.next_action_ids,
            },
        )
    })
}

#[tauri::command]
pub fn save_exam_campaign(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveExamCampaignInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveExamCampaign {
                campaign_id: input.campaign_id,
                project_id: input.project_id,
                goal_id: input.goal_id,
                exam_name: input.exam_name,
                exam_date: input.exam_date,
                current_phase: input.current_phase,
                primary_module: input.primary_module,
                status: input.status,
            },
        )
    })
}
#[tauri::command]
pub fn save_exam_phase_plan(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveExamPhasePlanInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveExamPhasePlan {
                phase_id: input.phase_id,
                name: input.name,
                status: input.status,
                primary_module: input.primary_module,
                goal: input.goal,
                entry_criteria: input.entry_criteria,
                completion_criteria: input.completion_criteria,
                start_date: input.start_date,
                end_date: input.end_date,
            },
        )
    })
}
#[tauri::command]
pub fn record_exam_training(
    app: AppHandle,
    state: State<'_, AppState>,
    input: RecordExamTrainingInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::RecordExamTraining {
                campaign_id: input.campaign_id,
                date: input.date,
                module: input.module,
                submodule: input.submodule,
                mode: input.mode,
                duration_minutes: input.duration_minutes,
                question_count: input.question_count,
                correct_count: input.correct_count,
                reviewed_mistake_count: input.reviewed_mistake_count,
                bottleneck: input.bottleneck,
                note_id: input.note_id,
            },
        )
    })
}
#[tauri::command]
pub fn save_exam_mistake(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveExamMistakeInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveExamMistake {
                mistake_id: input.mistake_id,
                campaign_id: input.campaign_id,
                training_id: input.training_id,
                module: input.module,
                question_ref: input.question_ref,
                error_cause: input.error_cause,
                correct_method: input.correct_method,
                status: input.status,
                redo_date: input.redo_date,
                note_id: input.note_id,
            },
        )
    })
}
#[tauri::command]
pub fn save_exam_mock_exam(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveExamMockExamInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveExamMockExam {
                mock_exam_id: input.mock_exam_id,
                campaign_id: input.campaign_id,
                name: input.name,
                date: input.date,
                duration_minutes: input.duration_minutes,
                question_count: input.question_count,
                correct_count: input.correct_count,
                score: input.score,
                section_summary: input.section_summary,
                next_action_ids: input.next_action_ids,
            },
        )
    })
}
#[tauri::command]
pub fn save_exam_review(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveExamReviewInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveExamReview {
                review_id: input.review_id,
                campaign_id: input.campaign_id,
                scope: input.scope,
                period_start: input.period_start,
                period_end: input.period_end,
                status: input.status,
                answers: input.answers,
                source_training_ids: input.source_training_ids,
                source_mistake_ids: input.source_mistake_ids,
                source_mock_exam_ids: input.source_mock_exam_ids,
                next_action_ids: input.next_action_ids,
            },
        )
    })
}

#[tauri::command]
pub fn save_beauty_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveBeautyProfileInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveBeautyProfile {
                profile_id: input.profile_id,
                project_id: input.project_id,
                goal_id: input.goal_id,
                target_weight_kg: input.target_weight_kg,
                current_theme: input.current_theme,
                current_stage: input.current_stage,
                status: input.status,
            },
        )
    })
}
#[tauri::command]
pub fn save_weight_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveWeightEntryInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveWeightEntry {
                entry_id: input.entry_id,
                profile_id: input.profile_id,
                date: input.date,
                weight_kg: input.weight_kg,
                appetite: input.appetite,
                energy: input.energy,
                note: input.note,
            },
        )
    })
}
#[tauri::command]
pub fn save_posture_item(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SavePostureItemInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SavePostureItem {
                item_id: input.item_id,
                profile_id: input.profile_id,
                name: input.name,
                status: input.status,
                current_stage: input.current_stage,
                plan: input.plan,
                frequency: input.frequency,
                subjective: input.subjective,
                professional_note: input.professional_note,
                assessment_date: input.assessment_date,
                next_review_date: input.next_review_date,
            },
        )
    })
}
#[tauri::command]
pub fn record_beauty_training(
    app: AppHandle,
    state: State<'_, AppState>,
    input: RecordBeautyTrainingInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::RecordBeautyTraining {
                profile_id: input.profile_id,
                date: input.date,
                kind: input.kind,
                theme: input.theme,
                duration_minutes: input.duration_minutes,
                intensity: input.intensity,
                subjective: input.subjective,
                note_id: input.note_id,
            },
        )
    })
}
#[tauri::command]
pub fn save_beauty_review(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveBeautyReviewInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::SaveBeautyReview {
                review_id: input.review_id,
                profile_id: input.profile_id,
                period_start: input.period_start,
                period_end: input.period_end,
                status: input.status,
                answers: input.answers,
                source_weight_entry_ids: input.source_weight_entry_ids,
                source_training_ids: input.source_training_ids,
                source_photo_ids: input.source_photo_ids,
                next_action_ids: input.next_action_ids,
            },
        )
    })
}

#[tauri::command]
pub fn import_health_photo(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ImportHealthPhotoInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        let app_data = app_data_dir(&app)?;
        let repository = RepositoryRouter::new(&app_data);
        let current = repository.load()?;
        if current.token.workspace_revision != input.expected_token.workspace_revision {
            return Err(StoreError::RevisionConflict {
                expected: input.expected_token.workspace_revision,
                actual: current.token.workspace_revision,
            }
            .into());
        }
        if current.token.generation_sha256 != input.expected_token.generation_sha256 {
            return Err(StoreError::GenerationConflict {
                expected: input.expected_token.generation_sha256.clone(),
                actual: current.token.generation_sha256,
            }
            .into());
        }
        let profile = current
            .snapshot
            .beauty_profiles
            .iter()
            .find(|item| item.id == input.profile_id)
            .ok_or_else(|| StoreError::Validation("健康档案不存在".into()))?;
        let note = current
            .snapshot
            .notes
            .iter()
            .find(|item| {
                item.id == input.note_id
                    && item.project_id == profile.project_id
                    && item.kind == "document"
            })
            .ok_or_else(|| StoreError::Validation("健康照片必须关联当前项目文档".into()))?;
        let prepared = PreparedAttachment::from_health_source(
            Path::new(&input.source_path),
            &profile.project_id,
            &note.id,
            &input.date,
            &input.stage,
            &input.view,
        )?;
        if !prepared
            .metadata
            .media_type
            .as_deref()
            .is_some_and(|value| value.starts_with("image/"))
        {
            return Err(StoreError::Validation("健康照片只支持图片文件".into()).into());
        }
        let attachment = prepared.metadata.clone();
        let intent = prepared.begin_intent(&app_data, &current.connection.connection)?;
        let installed = match prepared.install(&app_data, &current.connection.connection) {
            Ok(value) => value,
            Err(error) => {
                intent.complete()?;
                return Err(error.into());
            }
        };
        let mutation = DomainMutation::AddHealthPhotoWithAttachment {
            profile_id: input.profile_id,
            date: input.date,
            stage: input.stage,
            view: input.view,
            weight_kg: input.weight_kg,
            observation: input.observation,
            attachment_id: attachment.id.clone(),
            project_id: attachment.project_id,
            note_id: attachment.note_id,
            file_name: attachment.file_name,
            media_type: attachment.media_type,
            byte_size: attachment.byte_size,
            sha256: attachment.sha256.clone(),
            relative_path: attachment.relative_path,
        };
        match repository.mutate(input.expected_token, mutation) {
            Ok(mut result) => {
                if let Err(error) = intent.complete() {
                    result.notices.push(StoreNotice::CommittedPendingCleanup {
                        txid: attachment.id,
                        warning: format!("健康照片已保存，但导入日志清理待恢复：{error}"),
                    });
                }
                Ok(result.into())
            }
            Err(error) => {
                installed.rollback(&attachment.sha256)?;
                intent.complete()?;
                Err(error.into())
            }
        }
    })
}

#[tauri::command]
pub fn health_photo_preview(app: AppHandle, photo_id: String) -> Result<String, CommandError> {
    let app_data = app_data_dir(&app)?;
    let current = RepositoryRouter::new(&app_data).load()?;
    let photo = current
        .snapshot
        .health_photos
        .iter()
        .find(|item| item.id == photo_id)
        .ok_or_else(|| StoreError::Validation("健康照片不存在".into()))?;
    let attachment = current
        .snapshot
        .attachments
        .iter()
        .find(|item| item.id == photo.attachment_id)
        .ok_or_else(|| StoreError::Validation("健康照片附件不存在".into()))?;
    if attachment.byte_size > 20 * 1024 * 1024 {
        return Err(
            StoreError::Validation("照片超过 20 MB，仅支持在 Finder 中查看原图".into()).into(),
        );
    }
    let media_type = attachment
        .media_type
        .as_deref()
        .filter(|value| value.starts_with("image/"))
        .ok_or_else(|| StoreError::Validation("健康照片格式无效".into()))?;
    let path = attachment_path(
        &app_data,
        &current.connection.connection,
        &attachment.relative_path,
    )?;
    let bytes = fs::read(path)
        .map_err(|error| StoreError::Io(format!("无法读取健康照片缩略图：{error}")))?;
    Ok(format!(
        "data:{media_type};base64,{}",
        base64_encode(&bytes)
    ))
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut result = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let a = chunk[0];
        let b = chunk.get(1).copied().unwrap_or(0);
        let c = chunk.get(2).copied().unwrap_or(0);
        result.push(TABLE[(a >> 2) as usize] as char);
        result.push(TABLE[(((a & 0x03) << 4) | (b >> 4)) as usize] as char);
        result.push(if chunk.len() > 1 {
            TABLE[(((b & 0x0f) << 2) | (c >> 6)) as usize] as char
        } else {
            '='
        });
        result.push(if chunk.len() > 2 {
            TABLE[(c & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    result
}

#[tauri::command]
pub fn create_card_candidate(
    app: AppHandle,
    state: State<'_, AppState>,
    input: CreateCardCandidateInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::CreateCardCandidate {
                source_journal_id: input.source_journal_id,
                source_prompt_index: input.source_prompt_index,
                source_excerpt: input.source_excerpt,
                card_type: input.card_type,
                title: input.title,
                content: input.content,
            },
        )
    })
}

#[tauri::command]
pub fn update_card_candidate(
    app: AppHandle,
    state: State<'_, AppState>,
    input: UpdateCardCandidateInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::UpdateCardCandidate {
                candidate_id: input.candidate_id,
                card_type: input.card_type,
                title: input.title,
                content: input.content,
            },
        )
    })
}

#[tauri::command]
pub fn review_card_candidate(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ReviewCardCandidateInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::ReviewCardCandidate {
                candidate_id: input.candidate_id,
                decision: input.decision,
                rejection_reason: input.rejection_reason,
            },
        )
    })
}

#[tauri::command]
pub fn update_knowledge_card(
    app: AppHandle,
    state: State<'_, AppState>,
    input: UpdateKnowledgeCardInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        mutate_store(
            &repository(&app)?,
            input.expected_token,
            DomainMutation::UpdateKnowledgeCard {
                card_id: input.card_id,
                card_type: input.card_type,
                title: input.title,
                summary: input.summary,
                content: input.content,
                evidence: input.evidence,
                applicable_scenario: input.applicable_scenario,
                boundary: input.boundary,
                status: input.status,
            },
        )
    })
}

#[tauri::command]
pub fn restore_latest_backup(
    app: AppHandle,
    state: State<'_, AppState>,
    input: RestoreLatestBackupInput,
) -> Result<WorkspaceResult, CommandError> {
    locked(state, || {
        repository(&app)?
            .restore_latest_backup(input.expected_token)
            .map(WorkspaceResult::from)
            .map_err(Into::into)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::{
        connection::{ConnectionSnapshot, StorageConnection},
        router::RepositoryRouter,
    };
    use crate::vault::{MigrationMapping, VaultConflict};

    #[test]
    fn app_data_override_uses_an_explicit_safe_absolute_directory() {
        let default = PathBuf::from("/default/lifeos");
        let directory = tempfile::tempdir().unwrap();

        assert_eq!(
            resolve_app_data_dir(default.clone(), None).unwrap(),
            default
        );
        assert_eq!(
            resolve_app_data_dir(
                PathBuf::from("/unused/default"),
                Some(directory.path().as_os_str().to_owned()),
            )
            .unwrap(),
            directory.path()
        );

        let future_directory = directory.path().join("future");
        assert_eq!(
            resolve_app_data_dir(
                PathBuf::from("/unused/default"),
                Some(future_directory.as_os_str().to_owned()),
            )
            .unwrap(),
            future_directory
        );
    }

    #[test]
    fn app_data_override_rejects_broad_ambiguous_or_non_directory_targets() {
        let default = PathBuf::from("/default/lifeos");
        for invalid in ["", ".", "relative/path", "/", "/private/tmp/../escape"] {
            let error =
                resolve_app_data_dir(default.clone(), Some(OsString::from(invalid))).unwrap_err();
            assert_eq!(error.code, "io");
            assert_eq!(error.message, "本地存储暂时不可用，请稍后重试");
        }

        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("not-a-directory");
        std::fs::write(&file, b"evidence").unwrap();
        let error = resolve_app_data_dir(default, Some(file.into_os_string())).unwrap_err();
        assert_eq!(error.code, "io");
        assert_eq!(error.message, "本地存储暂时不可用，请稍后重试");
    }

    #[cfg(unix)]
    #[test]
    fn app_data_override_rejects_a_symlink_target() {
        use std::os::unix::fs::symlink;

        let directory = tempfile::tempdir().unwrap();
        let target = directory.path().join("target");
        let link = directory.path().join("link");
        std::fs::create_dir(&target).unwrap();
        symlink(&target, &link).unwrap();

        let error = resolve_app_data_dir(
            PathBuf::from("/default/lifeos"),
            Some(link.into_os_string()),
        )
        .unwrap_err();
        assert_eq!(error.code, "io");
        assert_eq!(error.message, "本地存储暂时不可用，请稍后重试");
    }

    #[test]
    fn workspace_result_serialization_hides_connection_details() {
        let result = WorkspaceResult::from(LoadedWorkspace {
            snapshot: WorkspaceSnapshot::default(),
            connection: ConnectionSnapshot {
                generation: 9,
                connection: StorageConnection::VaultActive {
                    migration_txid: "migration-secret".into(),
                    vault_path: "/secret/vault/path".into(),
                    workspace_id: "workspace".into(),
                    source_sha256: "source".into(),
                    connection_sha256: "connection".into(),
                    managed_generation_sha256: "managed".into(),
                    normalized_snapshot_sha256: "snapshot".into(),
                },
            },
            token: StoreToken {
                workspace_revision: 4,
                generation_sha256: "generation".into(),
            },
            notices: vec![StoreNotice::CommittedPendingCleanup {
                txid: "tx-1".into(),
                warning: "清理将在下次启动继续".into(),
            }],
        });

        let value = serde_json::to_value(result).unwrap();
        assert!(value.get("connection").is_none());
        assert!(!value.to_string().contains("/secret/vault/path"));
        assert_eq!(value["token"]["workspaceRevision"], 4);
        assert_eq!(value["token"]["generationSha256"], "generation");
        assert_eq!(value["notices"][0]["kind"], "committedPendingCleanup");
        assert_eq!(value["notices"][0]["txid"], "tx-1");
        assert_eq!(value["notices"][0]["message"], "清理将在下次启动继续");
    }

    #[test]
    fn storage_status_recovery_direction_comes_only_from_recovery_context() {
        let cases = [
            (
                RecoveryContext::MigrationLocked {
                    vault_path: "/vault/locked".into(),
                },
                true,
                true,
            ),
            (
                RecoveryContext::ContinueInProgress {
                    vault_path: "/vault/continue".into(),
                },
                true,
                false,
            ),
            (
                RecoveryContext::RollbackInProgress {
                    vault_path: "/vault/rollback".into(),
                },
                false,
                true,
            ),
            (
                RecoveryContext::VaultReady {
                    vault_path: "/vault/ready".into(),
                    workspace_id: "secret-workspace".into(),
                    source_sha256: "secret-source-hash".into(),
                    connection_sha256: "secret-connection-hash".into(),
                    managed_generation_sha256: "secret-generation-hash".into(),
                    normalized_snapshot_sha256: "secret-snapshot-hash".into(),
                },
                true,
                false,
            ),
        ];

        for (context, can_resume, can_rollback) in cases {
            let status = StorageStatus::from(ConnectionSnapshot {
                generation: 7,
                connection: StorageConnection::RecoveryRequired {
                    txid: "tx-safe".into(),
                    context,
                    reason: "internal proof /secret/path secret-source-hash".into(),
                },
            });
            assert_eq!(status.state, "recoveryRequired");
            assert_eq!(status.connection_generation, 7);
            assert_eq!(status.transaction_id.as_deref(), Some("tx-safe"));
            assert_eq!(status.can_resume, can_resume);
            assert_eq!(status.can_rollback, can_rollback);
            assert!(!status.can_preview);
            let serialized = serde_json::to_string(&status).unwrap();
            assert!(!serialized.contains("secret-source-hash"));
            assert!(!serialized.contains("internal proof"));
        }
    }

    #[test]
    fn migration_summary_serializes_only_the_public_whitelist() {
        let summary = MigrationSummary::from(MigrationReport {
            txid: "secret-txid".into(),
            source_sha256: "secret-source-hash".into(),
            expected_files: 2,
            mappings: vec![MigrationMapping {
                object_type: "project".into(),
                lifeos_id: "secret-object-id".into(),
                relative_path: "02-项目/project.md".into(),
            }],
            conflicts: vec![VaultConflict {
                relative_path: "02-项目/project.md".into(),
                reason: "目标文件已存在".into(),
                baseline_content: "secret-baseline-content".into(),
                vault_content: "secret-vault-content".into(),
                pending_content: "secret-pending-content".into(),
                baseline_sha256: "secret-baseline-hash".into(),
                vault_sha256: "secret-vault-hash".into(),
                pending_sha256: "secret-pending-hash".into(),
            }],
            warnings: vec!["安全提示".into()],
            applied: false,
        });

        let value = serde_json::to_value(summary).unwrap();
        assert_eq!(value["expectedFiles"], 2);
        assert_eq!(value["mappings"][0]["objectType"], "project");
        assert_eq!(value["mappings"][0]["relativePath"], "02-项目/project.md");
        assert_eq!(value["conflicts"][0]["reason"], "目标文件已存在");
        let serialized = value.to_string();
        for secret in [
            "secret-txid",
            "secret-source-hash",
            "secret-object-id",
            "secret-baseline-content",
            "secret-vault-content",
            "secret-pending-content",
            "secret-baseline-hash",
            "secret-vault-hash",
            "secret-pending-hash",
        ] {
            assert!(!serialized.contains(secret));
        }
    }

    #[test]
    fn committed_cleanup_pending_is_expressed_only_by_storage_status() {
        let result = StorageMigrationResult::from(MigrationOutcome {
            connection: ConnectionSnapshot {
                generation: 5,
                connection: StorageConnection::VaultActive {
                    migration_txid: "tx-cleanup".into(),
                    vault_path: "/safe/vault".into(),
                    workspace_id: "secret-workspace".into(),
                    source_sha256: "secret-source".into(),
                    connection_sha256: "secret-connection".into(),
                    managed_generation_sha256: "secret-managed".into(),
                    normalized_snapshot_sha256: "secret-snapshot".into(),
                },
            },
            report: None,
            cleanup_pending: true,
            warning: Some("Vault 已激活，但迁移清理尚未完成".into()),
            txid: "tx-cleanup".into(),
        });
        let value = serde_json::to_value(result).unwrap();
        assert_eq!(value["status"]["state"], "vaultActiveCleanupPending");
        assert_eq!(value["status"]["transactionId"], "tx-cleanup");
        assert_eq!(value["status"]["canResume"], true);
        assert_eq!(value["status"]["canRollback"], false);
        assert!(value.get("cleanupPending").is_none());
        assert!(value.get("warning").is_none());
        let serialized = value.to_string();
        assert!(!serialized.contains("secret-source"));
        assert!(!serialized.contains("secret-connection"));
        assert!(!serialized.contains("secret-managed"));
        assert!(!serialized.contains("secret-snapshot"));
    }

    #[test]
    fn store_errors_have_structured_stable_classification_without_secret_paths() {
        let conflict = CommandError::from(StoreError::RevisionConflict {
            expected: 2,
            actual: 3,
        });
        assert_eq!(conflict.code, "revisionConflict");
        assert!(conflict.retryable);
        assert!(conflict.requires_reload);

        let locked = CommandError::from(StoreError::WriteLocked(Box::new(
            StorageConnection::MigrationLocked {
                txid: "secret-tx".into(),
                vault_path: "/secret/vault/path".into(),
            },
        )));
        let value = serde_json::to_value(locked).unwrap();
        assert_eq!(value["code"], "writeLocked");
        assert_eq!(value["retryable"], true);
        assert_eq!(value["requiresReload"], true);
        assert_eq!(value["canRestoreBackup"], false);
        assert!(!value.to_string().contains("/secret/vault/path"));
        assert!(!value.to_string().contains("secret-tx"));

        let vault_repository_error = CommandError::from(StoreError::Repository(
            "Vault managed document is invalid".into(),
        ));
        assert_eq!(vault_repository_error.code, "repository");
        assert!(!vault_repository_error.can_restore_backup);
    }

    #[test]
    fn command_helpers_use_router_and_enforce_full_store_token_cas() {
        let directory = tempfile::tempdir().unwrap();
        let router = RepositoryRouter::new(directory.path());
        let initial = load_store(&router).unwrap();
        let stale = initial.token.clone();
        let saved = mutate_store(
            &router,
            initial.token,
            DomainMutation::CreateProject {
                name: "命令路由项目".into(),
                description: "通过 Router 写入".into(),
            },
        )
        .unwrap();

        assert_eq!(saved.snapshot.projects[0].name, "命令路由项目");
        assert_eq!(saved.token.workspace_revision, 1);
        let error = mutate_store(
            &router,
            stale,
            DomainMutation::CreateProject {
                name: "过期写入".into(),
                description: String::new(),
            },
        )
        .unwrap_err();
        assert_eq!(error.code, "revisionConflict");
        assert!(error.requires_reload);
    }

    #[test]
    fn validation_never_offers_backup_restore_even_when_json_backup_exists() {
        let directory = tempfile::tempdir().unwrap();
        let router = RepositoryRouter::new(directory.path());
        let initial = load_store(&router).unwrap();
        let first = mutate_store(
            &router,
            initial.token,
            DomainMutation::CreateProject {
                name: "第一个项目".into(),
                description: String::new(),
            },
        )
        .unwrap();
        let second = mutate_store(
            &router,
            first.token,
            DomainMutation::CreateProject {
                name: "第二个项目".into(),
                description: String::new(),
            },
        )
        .unwrap();
        assert!(!router.can_restore_json_backup());

        let error = mutate_store(
            &router,
            second.token,
            DomainMutation::CreateProject {
                name: String::new(),
                description: String::new(),
            },
        )
        .unwrap_err();
        assert_eq!(error.code, "validation");
        assert_eq!(error.message, "项目名称不能为空");
        assert!(!error.can_restore_backup);
    }

    #[test]
    fn corrupt_json_load_offers_restore_only_when_a_valid_backup_exists() {
        let directory = tempfile::tempdir().unwrap();
        let router = RepositoryRouter::new(directory.path());
        let initial = load_store(&router).unwrap();
        let first = mutate_store(
            &router,
            initial.token,
            DomainMutation::CreateProject {
                name: "第一个项目".into(),
                description: String::new(),
            },
        )
        .unwrap();
        mutate_store(
            &router,
            first.token,
            DomainMutation::CreateProject {
                name: "第二个项目".into(),
                description: String::new(),
            },
        )
        .unwrap();
        std::fs::write(
            directory.path().join("lifeos/workspace-v1.json"),
            b"corrupt current workspace",
        )
        .unwrap();

        let error = load_store(&router).unwrap_err();
        assert_eq!(error.code, "repository");
        assert!(error.can_restore_backup);

        let restored = router.restore_latest_backup(None).unwrap();
        assert_eq!(restored.snapshot.projects.len(), 1);

        std::fs::write(
            directory.path().join("lifeos/workspace-v1.json"),
            b"corrupt current workspace again",
        )
        .unwrap();
        for slot in 1..=3 {
            std::fs::write(
                directory
                    .path()
                    .join(format!("lifeos/workspace-v1.json.backup.{slot}")),
                b"corrupt backup",
            )
            .unwrap();
        }
        let error = load_store(&router).unwrap_err();
        assert_eq!(error.code, "repository");
        assert!(!error.can_restore_backup);
    }

    #[test]
    fn stale_tokenless_restore_cannot_overwrite_data_written_after_recovery() {
        let directory = tempfile::tempdir().unwrap();
        let router = RepositoryRouter::new(directory.path());
        let initial = router.load().unwrap();
        let first = router
            .mutate(
                initial.token,
                DomainMutation::CreateProject {
                    name: "备份中的项目".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        router
            .mutate(
                first.token,
                DomainMutation::CreateProject {
                    name: "损坏前的项目".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        let workspace_path = directory.path().join("lifeos/workspace-v1.json");
        let corrupt_evidence = b"A observed corrupt current";
        std::fs::write(&workspace_path, corrupt_evidence).unwrap();

        let a_error = load_store(&router).unwrap_err();
        assert!(a_error.can_restore_backup);
        let recovered = router.restore_latest_backup(None).unwrap();
        let preserved = std::fs::read_dir(directory.path().join("lifeos"))
            .unwrap()
            .filter_map(Result::ok)
            .find(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("workspace-v1.pre-restore.")
            })
            .unwrap();
        assert_eq!(std::fs::read(preserved.path()).unwrap(), corrupt_evidence);

        let written_by_b = router
            .mutate(
                recovered.token,
                DomainMutation::CreateProject {
                    name: "B 的新数据".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        let bytes_after_b = std::fs::read(&workspace_path).unwrap();
        assert!(!router.can_restore_json_backup());

        let stale_a = router.restore_latest_backup(None).unwrap_err();
        assert_eq!(stale_a, StoreError::RestoreConfirmationRequired);
        let command_error = CommandError::from(stale_a);
        assert_eq!(command_error.code, "restoreConfirmationRequired");
        assert!(command_error.requires_reload);
        assert!(!command_error.can_restore_backup);
        assert_eq!(std::fs::read(&workspace_path).unwrap(), bytes_after_b);

        let loaded = router.load().unwrap();
        assert_eq!(loaded.token, written_by_b.token);
        assert!(loaded
            .snapshot
            .projects
            .iter()
            .any(|project| project.name == "B 的新数据"));
    }

    #[test]
    fn health_photo_preview_base64_matches_standard_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
    }
}
