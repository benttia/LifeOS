pub mod attachment;
pub mod connection;
pub mod document;
pub mod json_store;
pub mod migration;
pub mod router;
pub mod transaction;
pub mod vault_store;

use crate::domain::{WorkflowStageDraft, WorkspaceSnapshot};
use connection::{ConnectionSnapshot, StorageConnection};
use serde::{Deserialize, Serialize};
use std::{error::Error, fmt};

#[derive(Debug, Clone, PartialEq)]
pub enum DomainMutation {
    CreateProject {
        name: String,
        description: String,
    },
    SetProjectStatus {
        project_id: String,
        status: String,
    },
    SaveWorkflow {
        workflow_id: Option<String>,
        name: String,
        stages: Vec<WorkflowStageDraft>,
    },
    ApplyWorkflow {
        project_id: String,
        workflow_id: Option<String>,
        stage_id: Option<String>,
    },
    AddAttachment {
        id: String,
        project_id: String,
        note_id: String,
        file_name: String,
        media_type: Option<String>,
        byte_size: u64,
        sha256: String,
        relative_path: String,
    },
    CreateNote {
        project_id: String,
        parent_id: Option<String>,
        kind: String,
        title: String,
    },
    UpdateNote {
        note_id: String,
        title: String,
        content: String,
    },
    CreateGoal {
        project_id: String,
        title: String,
        goal_type: String,
        current_value: Option<f64>,
        target_value: Option<f64>,
        unit: Option<String>,
        deadline: Option<String>,
        source_note_ids: Vec<String>,
    },
    UpdateGoal {
        goal_id: String,
        title: String,
        current_value: Option<f64>,
        target_value: Option<f64>,
        unit: Option<String>,
        deadline: Option<String>,
        status: String,
        source_note_ids: Vec<String>,
    },
    CreateAction {
        project_id: String,
        goal_id: Option<String>,
        title: String,
        source_note_ids: Vec<String>,
    },
    SetActionStatus {
        action_id: String,
        status: String,
    },
    ScheduleAction {
        action_id: String,
        planned_date: Option<String>,
        core_rank: Option<u8>,
    },
    CreateTimePlan {
        title: String,
        action_id: Option<String>,
        project_id: Option<String>,
        start_at: String,
        end_at: String,
    },
    SetTimePlanStatus {
        plan_id: String,
        status: String,
    },
    RecordTimeSession {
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
    },
    StartTimer {
        title: String,
        action_id: Option<String>,
        plan_id: Option<String>,
        project_id: Option<String>,
        date: String,
    },
    StopTimer {
        session_id: String,
    },
    FinishActionExecution {
        action_id: String,
        session_id: Option<String>,
    },
    InitializeFinanceDefaults,
    SaveFinanceAccount {
        account_id: Option<String>,
        name: String,
        account_type: String,
        opening_balance_minor: Option<i64>,
        active: bool,
    },
    SaveFinanceCategory {
        category_id: Option<String>,
        name: String,
        kind: String,
        active: bool,
    },
    SaveProjectBudget {
        budget_id: Option<String>,
        project_id: String,
        name: String,
        amount_minor: i64,
        category_id: Option<String>,
        start_date: String,
        end_date: Option<String>,
        status: String,
    },
    RecordFinanceTransaction {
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
    },
    SetFinanceTransactionStatus {
        transaction_id: String,
        status: String,
    },
    InitializeHabitDefaults,
    SaveHabit {
        habit_id: Option<String>,
        name: String,
        group: String,
        rule_text: Option<String>,
        frequency_type: String,
        weekdays: Vec<u8>,
        weekly_target: Option<u8>,
        start_date: String,
        active: bool,
    },
    RecordHabitLog {
        habit_id: String,
        date: String,
        status: String,
        note: Option<String>,
    },
    ClearHabitLog {
        habit_id: String,
        date: String,
    },
    SetHabitPaused {
        habit_id: String,
        paused: bool,
        date: String,
    },
    SaveJournalEntry {
        date: String,
        mood: Option<u8>,
        energy: Option<u8>,
        answers: Vec<String>,
    },
    SetJournalStatus {
        date: String,
        status: String,
    },
    SaveReviewEntry {
        review_id: Option<String>,
        scope: String,
        period_start: String,
        period_end: String,
        project_id: Option<String>,
        answers: Vec<String>,
        source_journal_ids: Vec<String>,
        source_note_ids: Vec<String>,
        source_card_ids: Vec<String>,
    },
    SetReviewStatus {
        review_id: String,
        status: String,
    },
    SaveCreatorContent {
        content_id: Option<String>,
        project_id: String,
        title: String,
        series: Option<String>,
        theme: Option<String>,
        stage: String,
        sequence_no: Option<u32>,
        manuscript_note_id: Option<String>,
        material_note_ids: Vec<String>,
    },
    SaveCreatorPublication {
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
    },
    SaveCreatorMetric {
        metric_id: Option<String>,
        publication_id: String,
        captured_date: String,
        views: Option<u64>,
        likes: Option<u64>,
        comments: Option<u64>,
        favorites: Option<u64>,
        shares: Option<u64>,
        followers_gained: Option<i64>,
    },
    SaveCreatorWeeklyReview {
        review_id: Option<String>,
        project_id: String,
        week_start: String,
        week_end: String,
        status: String,
        answers: Vec<String>,
        source_metric_ids: Vec<String>,
        next_action_ids: Vec<String>,
    },
    SaveExamCampaign {
        campaign_id: Option<String>,
        project_id: String,
        goal_id: Option<String>,
        exam_name: String,
        exam_date: Option<String>,
        current_phase: String,
        primary_module: String,
        status: String,
    },
    SaveExamPhasePlan {
        phase_id: String,
        name: String,
        status: String,
        primary_module: String,
        goal: String,
        entry_criteria: String,
        completion_criteria: String,
        start_date: Option<String>,
        end_date: Option<String>,
    },
    RecordExamTraining {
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
    },
    SaveExamMistake {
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
    },
    SaveExamMockExam {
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
    },
    SaveExamReview {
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
    },
    SaveBeautyProfile {
        profile_id: Option<String>,
        project_id: String,
        goal_id: Option<String>,
        target_weight_kg: f64,
        current_theme: String,
        current_stage: String,
        status: String,
    },
    SaveWeightEntry {
        entry_id: Option<String>,
        profile_id: String,
        date: String,
        weight_kg: f64,
        appetite: Option<u8>,
        energy: Option<u8>,
        note: Option<String>,
    },
    SavePostureItem {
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
    },
    RecordBeautyTraining {
        profile_id: String,
        date: String,
        kind: String,
        theme: String,
        duration_minutes: u32,
        intensity: Option<u8>,
        subjective: Option<String>,
        note_id: Option<String>,
    },
    AddHealthPhotoWithAttachment {
        profile_id: String,
        date: String,
        stage: String,
        view: String,
        weight_kg: Option<f64>,
        observation: Option<String>,
        attachment_id: String,
        project_id: String,
        note_id: String,
        file_name: String,
        media_type: Option<String>,
        byte_size: u64,
        sha256: String,
        relative_path: String,
    },
    SaveBeautyReview {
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
    },
    CreateCardCandidate {
        source_journal_id: String,
        source_prompt_index: u8,
        source_excerpt: String,
        card_type: String,
        title: String,
        content: String,
    },
    UpdateCardCandidate {
        candidate_id: String,
        card_type: String,
        title: String,
        content: String,
    },
    ReviewCardCandidate {
        candidate_id: String,
        decision: String,
        rejection_reason: Option<String>,
    },
    UpdateKnowledgeCard {
        card_id: String,
        card_type: String,
        title: String,
        summary: Option<String>,
        content: String,
        evidence: Option<String>,
        applicable_scenario: Option<String>,
        boundary: Option<String>,
        status: String,
    },
}

#[derive(Debug, Clone)]
pub struct LoadedWorkspace {
    pub snapshot: WorkspaceSnapshot,
    pub connection: ConnectionSnapshot,
    pub token: StoreToken,
    pub notices: Vec<StoreNotice>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoreNotice {
    /// The domain mutation is durable and must not be reported as failed, but
    /// the next command/router layer must surface the warning and recovery need.
    CommittedPendingCleanup { txid: String, warning: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreToken {
    pub workspace_revision: u64,
    pub generation_sha256: String,
}

pub trait WorkspaceStore {
    fn load(&self) -> Result<LoadedWorkspace, StoreError>;
    fn restore_latest_backup(
        &self,
        expected_token: Option<StoreToken>,
    ) -> Result<LoadedWorkspace, StoreError>;
    fn mutate(
        &self,
        expected_token: StoreToken,
        mutation: DomainMutation,
    ) -> Result<LoadedWorkspace, StoreError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoreError {
    Io(String),
    CorruptConnection(String),
    UnsupportedConnectionVersion(u32),
    WriteLocked(Box<StorageConnection>),
    RevisionConflict { expected: u64, actual: u64 },
    GenerationConflict { expected: String, actual: String },
    RestoreConfirmationRequired,
    ConnectionGenerationConflict { expected: u64, actual: u64 },
    InvalidConnectionTransition { from: String, to: String },
    RecoveryRequired(String),
    VaultUnavailable(String),
    UnsupportedOperation(String),
    StorageLocked(String),
    Validation(String),
    Repository(String),
}

impl fmt::Display for StoreError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(message) => write!(formatter, "存储 I/O 错误：{message}"),
            Self::CorruptConnection(message) => {
                write!(formatter, "存储连接配置损坏，原文件已保留：{message}")
            }
            Self::UnsupportedConnectionVersion(version) => {
                write!(formatter, "不支持存储连接配置版本 {version}")
            }
            Self::WriteLocked(state) => write!(formatter, "当前存储状态禁止业务写入：{state:?}"),
            Self::RevisionConflict { expected, actual } => write!(
                formatter,
                "工作区 revision 冲突：期望 {expected}，当前 {actual}"
            ),
            Self::GenerationConflict { expected, actual } => write!(
                formatter,
                "工作区 generation 冲突：期望 {expected}，当前 {actual}"
            ),
            Self::RestoreConfirmationRequired => write!(
                formatter,
                "当前工作区可正常读取，恢复备份需要完整 StoreToken 确认"
            ),
            Self::ConnectionGenerationConflict { expected, actual } => write!(
                formatter,
                "连接 generation 冲突：期望 {expected}，当前 {actual}"
            ),
            Self::InvalidConnectionTransition { from, to } => {
                write!(formatter, "非法存储状态转换：{from} -> {to}")
            }
            Self::RecoveryRequired(message) => write!(formatter, "存储需要恢复：{message}"),
            Self::VaultUnavailable(message) => write!(formatter, "Vault 当前不可用：{message}"),
            Self::UnsupportedOperation(message) => write!(formatter, "不支持的存储操作：{message}"),
            Self::StorageLocked(message) => write!(formatter, "storage lock 不可用：{message}"),
            Self::Validation(message) => write!(formatter, "业务数据校验失败：{message}"),
            Self::Repository(message) => write!(formatter, "JSON 工作区错误：{message}"),
        }
    }
}

impl Error for StoreError {}
