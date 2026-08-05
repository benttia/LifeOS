use chrono::{DateTime, Datelike, FixedOffset, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Component, Path};
use ulid::Ulid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSnapshot {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub revision: u64,
    pub projects: Vec<Project>,
    pub notes: Vec<Note>,
    pub goals: Vec<Goal>,
    pub actions: Vec<Action>,
    #[serde(default)]
    pub workflows: Vec<Workflow>,
    #[serde(default)]
    pub time_plans: Vec<TimePlan>,
    #[serde(default)]
    pub time_sessions: Vec<TimeSession>,
    #[serde(default)]
    pub finance_accounts: Vec<FinanceAccount>,
    #[serde(default)]
    pub finance_categories: Vec<FinanceCategory>,
    #[serde(default)]
    pub project_budgets: Vec<ProjectBudget>,
    #[serde(default)]
    pub finance_transactions: Vec<FinanceTransaction>,
    #[serde(default)]
    pub habits: Vec<Habit>,
    #[serde(default)]
    pub habit_logs: Vec<HabitLog>,
    #[serde(default)]
    pub habit_pauses: Vec<HabitPause>,
    #[serde(default)]
    pub journal_entries: Vec<JournalEntry>,
    #[serde(default)]
    pub review_entries: Vec<ReviewEntry>,
    #[serde(default)]
    pub creator_contents: Vec<CreatorContent>,
    #[serde(default)]
    pub creator_publications: Vec<CreatorPublication>,
    #[serde(default)]
    pub creator_metrics: Vec<CreatorMetricSnapshot>,
    #[serde(default)]
    pub creator_weekly_reviews: Vec<CreatorWeeklyReview>,
    #[serde(default)]
    pub exam_campaigns: Vec<ExamCampaign>,
    #[serde(default)]
    pub exam_phase_plans: Vec<ExamPhasePlan>,
    #[serde(default)]
    pub exam_trainings: Vec<ExamTraining>,
    #[serde(default)]
    pub exam_mistakes: Vec<ExamMistake>,
    #[serde(default)]
    pub exam_mock_exams: Vec<ExamMockExam>,
    #[serde(default)]
    pub exam_reviews: Vec<ExamReview>,
    #[serde(default)]
    pub beauty_profiles: Vec<BeautyProfile>,
    #[serde(default)]
    pub weight_entries: Vec<WeightEntry>,
    #[serde(default)]
    pub posture_items: Vec<PostureItem>,
    #[serde(default)]
    pub beauty_trainings: Vec<BeautyTraining>,
    #[serde(default)]
    pub health_photos: Vec<HealthPhoto>,
    #[serde(default)]
    pub beauty_reviews: Vec<BeautyReview>,
    #[serde(default)]
    pub card_candidates: Vec<CardCandidate>,
    #[serde(default)]
    pub knowledge_cards: Vec<KnowledgeCard>,
    #[serde(default)]
    pub attachments: Vec<Attachment>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub description: String,
    pub status: String,
    #[serde(default)]
    pub workflow_id: Option<String>,
    #[serde(default)]
    pub current_stage_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Workflow {
    pub id: String,
    pub name: String,
    pub stages: Vec<WorkflowStage>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowStage {
    pub id: String,
    pub name: String,
    pub tone: String,
    pub sort_order: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowStageDraft {
    pub id: Option<String>,
    pub name: String,
    pub tone: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TimePlan {
    pub id: String,
    pub title: String,
    pub action_id: Option<String>,
    pub project_id: Option<String>,
    pub start_at: String,
    pub end_at: String,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TimeSession {
    pub id: String,
    pub title: String,
    pub action_id: Option<String>,
    pub plan_id: Option<String>,
    pub project_id: Option<String>,
    pub date: String,
    pub start_at: Option<String>,
    pub end_at: Option<String>,
    pub duration_minutes: Option<u32>,
    pub precision: String,
    pub capture_mode: String,
    pub note: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FinanceAccount {
    pub id: String,
    pub name: String,
    pub r#type: String,
    pub currency: String,
    pub opening_balance_minor: Option<i64>,
    pub billing_start_day: Option<u8>,
    pub billing_end_day: Option<u8>,
    pub due_day: Option<u8>,
    pub active: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FinanceCategory {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub active: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBudget {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub amount_minor: i64,
    pub currency: String,
    pub category_id: Option<String>,
    pub start_date: String,
    pub end_date: Option<String>,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FinanceTransaction {
    pub id: String,
    pub r#type: String,
    pub occurred_at: String,
    pub amount_minor: i64,
    pub currency: String,
    pub account_id: String,
    pub target_account_id: Option<String>,
    pub channel: Option<String>,
    pub category_id: Option<String>,
    pub project_id: Option<String>,
    pub project_budget_id: Option<String>,
    pub merchant: Option<String>,
    pub note: Option<String>,
    pub status: String,
    pub linked_transaction_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Habit {
    pub id: String,
    pub name: String,
    pub group: String,
    pub rule_text: Option<String>,
    pub frequency_type: String,
    #[serde(default)]
    pub weekdays: Vec<u8>,
    pub weekly_target: Option<u8>,
    pub start_date: String,
    pub active: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HabitLog {
    pub id: String,
    pub habit_id: String,
    pub date: String,
    pub status: String,
    pub note: Option<String>,
    pub recorded_at: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HabitPause {
    pub id: String,
    pub habit_id: String,
    pub start_date: String,
    /// Exclusive. None means the pause is currently open.
    pub end_date: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JournalEntry {
    pub id: String,
    pub date: String,
    pub mood: Option<u8>,
    pub energy: Option<u8>,
    pub prompt_version: String,
    pub status: String,
    pub answers: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReviewEntry {
    pub id: String,
    pub scope: String,
    pub period_start: String,
    pub period_end: String,
    pub project_id: Option<String>,
    pub prompt_version: String,
    pub status: String,
    pub answers: Vec<String>,
    #[serde(default)]
    pub source_journal_ids: Vec<String>,
    #[serde(default)]
    pub source_note_ids: Vec<String>,
    #[serde(default)]
    pub source_card_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CreatorContent {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub series: Option<String>,
    pub theme: Option<String>,
    pub stage: String,
    pub sequence_no: Option<u32>,
    pub manuscript_note_id: Option<String>,
    #[serde(default)]
    pub material_note_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CreatorPublication {
    pub id: String,
    pub content_id: String,
    pub platform: String,
    pub status: String,
    pub title: String,
    pub copy: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub planned_date: Option<String>,
    pub published_at: Option<String>,
    pub url: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CreatorMetricSnapshot {
    pub id: String,
    pub publication_id: String,
    pub captured_date: String,
    pub views: Option<u64>,
    pub likes: Option<u64>,
    pub comments: Option<u64>,
    pub favorites: Option<u64>,
    pub shares: Option<u64>,
    pub followers_gained: Option<i64>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CreatorWeeklyReview {
    pub id: String,
    pub project_id: String,
    pub week_start: String,
    pub week_end: String,
    pub status: String,
    pub answers: Vec<String>,
    #[serde(default)]
    pub source_metric_ids: Vec<String>,
    #[serde(default)]
    pub next_action_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExamCampaign {
    pub id: String,
    pub project_id: String,
    pub goal_id: Option<String>,
    pub exam_name: String,
    pub exam_date: Option<String>,
    pub current_phase: String,
    pub primary_module: String,
    pub d1_date: Option<String>,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExamPhasePlan {
    pub id: String,
    pub campaign_id: String,
    pub name: String,
    pub sort_order: usize,
    pub status: String,
    pub primary_module: String,
    pub goal: String,
    pub entry_criteria: String,
    pub completion_criteria: String,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExamTraining {
    pub id: String,
    pub campaign_id: String,
    pub action_id: String,
    pub time_session_id: String,
    pub date: String,
    pub module: String,
    pub submodule: Option<String>,
    pub mode: String,
    pub duration_minutes: u32,
    pub question_count: u32,
    pub correct_count: u32,
    pub reviewed_mistake_count: u32,
    pub bottleneck: Option<String>,
    pub note_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExamMistake {
    pub id: String,
    pub campaign_id: String,
    pub training_id: String,
    pub module: String,
    pub question_ref: String,
    pub error_cause: String,
    pub correct_method: String,
    pub status: String,
    pub redo_date: Option<String>,
    pub note_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExamMockExam {
    pub id: String,
    pub campaign_id: String,
    pub name: String,
    pub date: String,
    pub duration_minutes: u32,
    pub question_count: u32,
    pub correct_count: u32,
    pub score: Option<f64>,
    pub section_summary: String,
    pub next_action_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExamReview {
    pub id: String,
    pub campaign_id: String,
    pub scope: String,
    pub period_start: String,
    pub period_end: String,
    pub status: String,
    pub answers: Vec<String>,
    pub source_training_ids: Vec<String>,
    pub source_mistake_ids: Vec<String>,
    pub source_mock_exam_ids: Vec<String>,
    pub next_action_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BeautyProfile {
    pub id: String,
    pub project_id: String,
    pub goal_id: Option<String>,
    pub target_weight_kg: f64,
    pub current_theme: String,
    pub current_stage: String,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WeightEntry {
    pub id: String,
    pub profile_id: String,
    pub date: String,
    pub weight_kg: f64,
    pub appetite: Option<u8>,
    pub energy: Option<u8>,
    pub note: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PostureItem {
    pub id: String,
    pub profile_id: String,
    pub name: String,
    pub status: String,
    pub current_stage: String,
    pub plan: String,
    pub frequency: String,
    pub subjective: Option<String>,
    pub professional_note: Option<String>,
    pub assessment_date: Option<String>,
    pub next_review_date: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BeautyTraining {
    pub id: String,
    pub profile_id: String,
    pub action_id: String,
    pub time_session_id: String,
    pub date: String,
    pub kind: String,
    pub theme: String,
    pub duration_minutes: u32,
    pub intensity: Option<u8>,
    pub subjective: Option<String>,
    pub note_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HealthPhoto {
    pub id: String,
    pub profile_id: String,
    pub attachment_id: String,
    pub date: String,
    pub stage: String,
    pub view: String,
    pub weight_kg: Option<f64>,
    pub observation: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BeautyReview {
    pub id: String,
    pub profile_id: String,
    pub period_start: String,
    pub period_end: String,
    pub status: String,
    pub answers: Vec<String>,
    #[serde(default)]
    pub source_weight_entry_ids: Vec<String>,
    #[serde(default)]
    pub source_training_ids: Vec<String>,
    #[serde(default)]
    pub source_photo_ids: Vec<String>,
    #[serde(default)]
    pub next_action_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CardCandidate {
    pub id: String,
    pub source_journal_id: String,
    pub source_prompt_index: u8,
    pub source_excerpt: String,
    pub r#type: String,
    pub title: String,
    pub content: String,
    pub status: String,
    pub rejection_reason: Option<String>,
    pub formal_card_id: Option<String>,
    pub reviewed_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeCard {
    pub id: String,
    pub r#type: String,
    pub title: String,
    pub summary: Option<String>,
    pub content: String,
    pub source_candidate_id: String,
    pub source_journal_id: String,
    pub source_excerpt: String,
    pub evidence: Option<String>,
    pub applicable_scenario: Option<String>,
    pub boundary: Option<String>,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub project_id: String,
    pub parent_id: Option<String>,
    pub kind: String,
    pub title: String,
    pub content: String,
    pub sort_order: usize,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub r#type: String,
    pub status: String,
    pub current_value: Option<f64>,
    pub target_value: Option<f64>,
    pub unit: Option<String>,
    pub deadline: Option<String>,
    #[serde(default)]
    pub source_note_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Action {
    pub id: String,
    pub project_id: String,
    pub goal_id: Option<String>,
    pub title: String,
    pub status: String,
    pub priority: String,
    pub planned_date: Option<String>,
    #[serde(default)]
    pub core_rank: Option<u8>,
    pub completed_at: Option<String>,
    #[serde(default)]
    pub source_note_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: String,
    pub project_id: String,
    pub note_id: String,
    pub file_name: String,
    pub media_type: Option<String>,
    pub byte_size: u64,
    pub sha256: String,
    pub relative_path: String,
    pub created_at: String,
}

impl Default for WorkspaceSnapshot {
    fn default() -> Self {
        let stamp = now();
        let mut snapshot = Self {
            schema_version: 1,
            id: new_id("ws"),
            name: "我的 LifeOS".into(),
            revision: 0,
            projects: vec![],
            notes: vec![],
            goals: vec![],
            actions: vec![],
            workflows: vec![],
            time_plans: vec![],
            time_sessions: vec![],
            finance_accounts: vec![],
            finance_categories: vec![],
            project_budgets: vec![],
            finance_transactions: vec![],
            habits: vec![],
            habit_logs: vec![],
            habit_pauses: vec![],
            journal_entries: vec![],
            review_entries: vec![],
            creator_contents: vec![],
            creator_publications: vec![],
            creator_metrics: vec![],
            creator_weekly_reviews: vec![],
            exam_campaigns: vec![],
            exam_phase_plans: vec![],
            exam_trainings: vec![],
            exam_mistakes: vec![],
            exam_mock_exams: vec![],
            exam_reviews: vec![],
            beauty_profiles: vec![],
            weight_entries: vec![],
            posture_items: vec![],
            beauty_trainings: vec![],
            health_photos: vec![],
            beauty_reviews: vec![],
            card_candidates: vec![],
            knowledge_cards: vec![],
            attachments: vec![],
            created_at: stamp.clone(),
            updated_at: stamp,
        };
        snapshot
            .initialize_finance_defaults()
            .expect("default finance configuration must be valid");
        snapshot
            .initialize_habit_defaults()
            .expect("default habit configuration must be valid");
        snapshot
    }
}

impl WorkspaceSnapshot {
    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != 1 {
            return Err(format!("暂不支持工作区数据版本 {}", self.schema_version));
        }
        validate_timestamp(&self.created_at, "工作区创建时间")?;
        validate_timestamp(&self.updated_at, "工作区更新时间")?;

        let mut ids = HashSet::new();
        register_id(&mut ids, &self.id, "工作区")?;
        for project in &self.projects {
            register_id(&mut ids, &project.id, "项目")?;
        }
        for note in &self.notes {
            register_id(&mut ids, &note.id, "笔记")?;
        }
        for goal in &self.goals {
            register_id(&mut ids, &goal.id, "目标")?;
        }
        let mut core_slots = HashSet::new();
        for action in &self.actions {
            register_id(&mut ids, &action.id, "行动")?;
        }
        for workflow in &self.workflows {
            register_id(&mut ids, &workflow.id, "工作流")?;
            for stage in &workflow.stages {
                register_id(&mut ids, &stage.id, "工作流阶段")?;
            }
        }
        for plan in &self.time_plans {
            register_id(&mut ids, &plan.id, "计划时间块")?;
        }
        for session in &self.time_sessions {
            register_id(&mut ids, &session.id, "实际时间段")?;
        }
        for account in &self.finance_accounts {
            register_id(&mut ids, &account.id, "财务账户")?;
        }
        for category in &self.finance_categories {
            register_id(&mut ids, &category.id, "财务分类")?;
        }
        for budget in &self.project_budgets {
            register_id(&mut ids, &budget.id, "项目预算")?;
        }
        for transaction in &self.finance_transactions {
            register_id(&mut ids, &transaction.id, "财务流水")?;
        }
        for habit in &self.habits {
            register_id(&mut ids, &habit.id, "习惯")?;
        }
        for log in &self.habit_logs {
            register_id(&mut ids, &log.id, "习惯记录")?;
        }
        for pause in &self.habit_pauses {
            register_id(&mut ids, &pause.id, "习惯暂停")?;
        }
        for entry in &self.journal_entries {
            register_id(&mut ids, &entry.id, "日记")?;
        }
        for entry in &self.review_entries {
            register_id(&mut ids, &entry.id, "复盘")?;
        }
        for content in &self.creator_contents {
            register_id(&mut ids, &content.id, "创作内容")?;
        }
        for publication in &self.creator_publications {
            register_id(&mut ids, &publication.id, "创作发布")?;
        }
        for metric in &self.creator_metrics {
            register_id(&mut ids, &metric.id, "创作数据快照")?;
        }
        for review in &self.creator_weekly_reviews {
            register_id(&mut ids, &review.id, "创作周复盘")?;
        }
        for campaign in &self.exam_campaigns {
            register_id(&mut ids, &campaign.id, "备考项目")?;
        }
        for phase in &self.exam_phase_plans {
            register_id(&mut ids, &phase.id, "备考阶段")?;
        }
        for training in &self.exam_trainings {
            register_id(&mut ids, &training.id, "训练记录")?;
        }
        for mistake in &self.exam_mistakes {
            register_id(&mut ids, &mistake.id, "错题记录")?;
        }
        for mock_exam in &self.exam_mock_exams {
            register_id(&mut ids, &mock_exam.id, "模考记录")?;
        }
        for review in &self.exam_reviews {
            register_id(&mut ids, &review.id, "备考复盘")?;
        }
        for profile in &self.beauty_profiles {
            register_id(&mut ids, &profile.id, "健康档案")?;
        }
        for entry in &self.weight_entries {
            register_id(&mut ids, &entry.id, "体重记录")?;
        }
        for item in &self.posture_items {
            register_id(&mut ids, &item.id, "体态项目")?;
        }
        for training in &self.beauty_trainings {
            register_id(&mut ids, &training.id, "健康训练")?;
        }
        for photo in &self.health_photos {
            register_id(&mut ids, &photo.id, "健康照片")?;
        }
        for review in &self.beauty_reviews {
            register_id(&mut ids, &review.id, "健康复盘")?;
        }
        for candidate in &self.card_candidates {
            register_id(&mut ids, &candidate.id, "候选卡片")?;
        }
        for card in &self.knowledge_cards {
            register_id(&mut ids, &card.id, "正式卡片")?;
        }
        self.validate_habits()?;
        self.validate_journal_entries()?;
        self.validate_review_entries()?;
        self.validate_creator_workspace()?;
        self.validate_exam_workspace()?;
        self.validate_beauty_workspace()?;
        self.validate_cards()?;
        for attachment in &self.attachments {
            register_id(&mut ids, &attachment.id, "附件")?;
        }

        let projects: HashMap<&str, &Project> = self
            .projects
            .iter()
            .map(|project| (project.id.as_str(), project))
            .collect();
        let workflows: HashMap<&str, &Workflow> = self
            .workflows
            .iter()
            .map(|workflow| (workflow.id.as_str(), workflow))
            .collect();
        for workflow in &self.workflows {
            required(workflow.name.clone(), "工作流名称", 80)?;
            if workflow.stages.is_empty() || workflow.stages.len() > 12 {
                return Err(format!("工作流 {} 必须包含 1—12 个阶段", workflow.id));
            }
            validate_timestamp(&workflow.created_at, "工作流创建时间")?;
            validate_timestamp(&workflow.updated_at, "工作流更新时间")?;
            let mut names = HashSet::new();
            for (index, stage) in workflow.stages.iter().enumerate() {
                required(stage.name.clone(), "阶段名称", 40)?;
                require_enum(
                    &stage.tone,
                    &["neutral", "blue", "peach", "sage", "rose"],
                    "阶段颜色",
                )?;
                if stage.sort_order != index {
                    return Err(format!("工作流 {} 的阶段排序不连续", workflow.id));
                }
                if !names.insert(stage.name.trim()) {
                    return Err(format!("工作流 {} 的阶段名称重复", workflow.id));
                }
            }
        }
        for project in &self.projects {
            if project.workspace_id != self.id {
                return Err(format!("项目 {} 不属于当前工作区", project.id));
            }
            require_enum(
                &project.status,
                &["active", "paused", "completed", "archived"],
                "项目状态",
            )?;
            validate_timestamp(&project.created_at, "项目创建时间")?;
            validate_timestamp(&project.updated_at, "项目更新时间")?;
            match (&project.workflow_id, &project.current_stage_id) {
                (None, None) => {}
                (Some(workflow_id), Some(stage_id)) => {
                    let workflow = workflows
                        .get(workflow_id.as_str())
                        .ok_or_else(|| format!("项目 {} 引用了不存在的工作流", project.id))?;
                    if !workflow.stages.iter().any(|stage| &stage.id == stage_id) {
                        return Err(format!("项目 {} 的当前阶段不属于所选工作流", project.id));
                    }
                }
                _ => {
                    return Err(format!(
                        "项目 {} 的工作流与当前阶段必须同时设置",
                        project.id
                    ))
                }
            }
        }

        let notes: HashMap<&str, &Note> = self
            .notes
            .iter()
            .map(|note| (note.id.as_str(), note))
            .collect();
        for note in &self.notes {
            if !projects.contains_key(note.project_id.as_str()) {
                return Err(format!("笔记 {} 引用了不存在的项目", note.id));
            }
            require_enum(&note.kind, &["folder", "document"], "笔记类型")?;
            validate_timestamp(&note.created_at, "笔记创建时间")?;
            validate_timestamp(&note.updated_at, "笔记更新时间")?;
            if note.kind == "folder" && !note.content.trim().is_empty() {
                return Err(format!("文件夹 {} 不能包含正文", note.id));
            }
            if let Some(parent_id) = &note.parent_id {
                let parent = notes
                    .get(parent_id.as_str())
                    .ok_or_else(|| format!("笔记 {} 的父级不存在", note.id))?;
                if parent.project_id != note.project_id {
                    return Err(format!("笔记 {} 不能跨项目建立层级", note.id));
                }
                if parent.kind != "folder" {
                    return Err(format!("笔记 {} 的父级不是文件夹", note.id));
                }
            }

            let mut visited = HashSet::new();
            let mut current = Some(note);
            let mut depth = 0;
            while let Some(item) = current {
                if !visited.insert(item.id.as_str()) {
                    return Err(format!("笔记层级存在循环，涉及笔记 {}", item.id));
                }
                depth += 1;
                if depth > 8 {
                    return Err(format!("笔记 {} 超过最大 8 层深度", note.id));
                }
                current = item
                    .parent_id
                    .as_deref()
                    .and_then(|parent_id| notes.get(parent_id).copied());
            }
        }

        let goals: HashMap<&str, &Goal> = self
            .goals
            .iter()
            .map(|goal| (goal.id.as_str(), goal))
            .collect();
        for goal in &self.goals {
            if !projects.contains_key(goal.project_id.as_str()) {
                return Err(format!("目标 {} 引用了不存在的项目", goal.id));
            }
            require_enum(&goal.r#type, &["numeric", "staged"], "目标类型")?;
            require_enum(
                &goal.status,
                &["active", "paused", "completed", "abandoned"],
                "目标状态",
            )?;
            validate_timestamp(&goal.created_at, "目标创建时间")?;
            validate_timestamp(&goal.updated_at, "目标更新时间")?;
            if goal.current_value.is_some_and(|value| !value.is_finite()) {
                return Err(format!("目标 {} 的当前值不是有效数字", goal.id));
            }
            if goal.r#type == "numeric"
                && goal
                    .target_value
                    .is_none_or(|value| !value.is_finite() || value <= 0.0)
            {
                return Err(format!("数值目标 {} 缺少有效目标值", goal.id));
            }
            if goal.r#type == "numeric"
                && goal.target_value.unwrap_or(0.0) <= goal.current_value.unwrap_or(0.0)
            {
                return Err(format!("数值目标 {} 的目标值必须大于当前值", goal.id));
            }
            validate_deadline(goal.deadline.as_deref())?;
            validate_source_notes(
                &goal.source_note_ids,
                &goal.project_id,
                &notes,
                "目标",
                &goal.id,
            )?;
        }

        for action in &self.actions {
            if !projects.contains_key(action.project_id.as_str()) {
                return Err(format!("行动 {} 引用了不存在的项目", action.id));
            }
            require_enum(
                &action.status,
                &["inbox", "planned", "in_progress", "completed", "cancelled"],
                "行动状态",
            )?;
            require_enum(&action.priority, &["low", "normal", "high"], "行动优先级")?;
            validate_timestamp(&action.created_at, "行动创建时间")?;
            validate_timestamp(&action.updated_at, "行动更新时间")?;
            validate_deadline(action.planned_date.as_deref())?;
            if let Some(rank) = action.core_rank {
                if !(1..=3).contains(&rank) {
                    return Err(format!("行动 {} 的核心任务序号必须为 1—3", action.id));
                }
                let date = action
                    .planned_date
                    .as_deref()
                    .ok_or_else(|| format!("核心行动 {} 必须先安排日期", action.id))?;
                if action.status != "cancelled" && !core_slots.insert((date, rank)) {
                    return Err(format!("{} 的核心任务序号 {} 重复", date, rank));
                }
            }
            if let Some(completed_at) = &action.completed_at {
                validate_timestamp(completed_at, "行动完成时间")?;
            }
            if let Some(goal_id) = &action.goal_id {
                let goal = goals
                    .get(goal_id.as_str())
                    .ok_or_else(|| format!("行动 {} 引用了不存在的目标", action.id))?;
                if goal.project_id != action.project_id {
                    return Err(format!("行动 {} 的目标不属于同一项目", action.id));
                }
            }
            match (action.status.as_str(), action.completed_at.is_some()) {
                ("completed", false) => {
                    return Err(format!("已完成行动 {} 缺少完成时间", action.id));
                }
                ("completed", true) => {}
                (_, true) => {
                    return Err(format!("未完成行动 {} 不应包含完成时间", action.id));
                }
                (_, false) => {}
            }
            validate_source_notes(
                &action.source_note_ids,
                &action.project_id,
                &notes,
                "行动",
                &action.id,
            )?;
        }

        let actions: HashMap<&str, &Action> = self
            .actions
            .iter()
            .map(|item| (item.id.as_str(), item))
            .collect();
        let plans: HashMap<&str, &TimePlan> = self
            .time_plans
            .iter()
            .map(|item| (item.id.as_str(), item))
            .collect();
        for plan in &self.time_plans {
            required(plan.title.clone(), "计划时间名称", 120)?;
            require_enum(
                &plan.status,
                &["planned", "completed", "cancelled"],
                "计划时间状态",
            )?;
            let start = parse_timestamp(&plan.start_at, "计划开始时间")?;
            let end = parse_timestamp(&plan.end_at, "计划结束时间")?;
            if end <= start {
                return Err(format!("计划时间块 {} 的结束时间必须晚于开始时间", plan.id));
            }
            validate_optional_project_action(
                plan.project_id.as_deref(),
                plan.action_id.as_deref(),
                &projects,
                &actions,
                "计划时间块",
                &plan.id,
            )?;
            validate_timestamp(&plan.created_at, "计划时间创建时间")?;
            validate_timestamp(&plan.updated_at, "计划时间更新时间")?;
        }
        let mut running = 0;
        for session in &self.time_sessions {
            required(session.title.clone(), "实际时间名称", 120)?;
            validate_deadline(Some(&session.date))?;
            require_enum(&session.precision, &["exact", "approximate"], "时间精度")?;
            require_enum(
                &session.capture_mode,
                &["timer", "manual", "backfill"],
                "时间记录方式",
            )?;
            validate_optional_project_action(
                session.project_id.as_deref(),
                session.action_id.as_deref(),
                &projects,
                &actions,
                "实际时间段",
                &session.id,
            )?;
            if let Some(plan_id) = &session.plan_id {
                let plan = plans
                    .get(plan_id.as_str())
                    .ok_or_else(|| format!("实际时间段 {} 引用了不存在的计划块", session.id))?;
                if session.project_id.is_some() && plan.project_id != session.project_id {
                    return Err(format!("实际时间段 {} 与计划块项目不一致", session.id));
                }
                if session.action_id.is_some() && plan.action_id != session.action_id {
                    return Err(format!("实际时间段 {} 与计划块行动不一致", session.id));
                }
            }
            match session.precision.as_str() {
                "exact" => {
                    if session.duration_minutes.is_some() {
                        return Err(format!("精确时间段 {} 不应保存估算分钟", session.id));
                    }
                    let start = session
                        .start_at
                        .as_deref()
                        .ok_or_else(|| format!("精确时间段 {} 缺少开始时间", session.id))?;
                    let start = parse_timestamp(start, "实际开始时间")?;
                    match session.end_at.as_deref() {
                        Some(end) => {
                            if parse_timestamp(end, "实际结束时间")? <= start {
                                return Err(format!(
                                    "实际时间段 {} 的结束时间必须晚于开始时间",
                                    session.id
                                ));
                            }
                        }
                        None => {
                            if session.capture_mode != "timer" {
                                return Err(format!(
                                    "只有计时器记录可以处于运行中：{}",
                                    session.id
                                ));
                            }
                            running += 1;
                        }
                    }
                }
                "approximate" => {
                    if session.start_at.is_some()
                        || session.end_at.is_some()
                        || session
                            .duration_minutes
                            .is_none_or(|minutes| minutes == 0 || minutes > 1440)
                    {
                        return Err(format!("估算时间段 {} 必须只包含 1—1440 分钟", session.id));
                    }
                }
                _ => unreachable!(),
            }
            if session
                .note
                .as_ref()
                .is_some_and(|note| note.chars().count() > 500)
            {
                return Err(format!("实际时间段 {} 的备注不能超过 500 字", session.id));
            }
            validate_timestamp(&session.created_at, "实际时间创建时间")?;
            validate_timestamp(&session.updated_at, "实际时间更新时间")?;
        }
        if running > 1 {
            return Err("同一时刻只能有一个运行中的计时器".into());
        }

        let accounts: HashMap<&str, &FinanceAccount> = self
            .finance_accounts
            .iter()
            .map(|item| (item.id.as_str(), item))
            .collect();
        for account in &self.finance_accounts {
            required(account.name.clone(), "账户名称", 60)?;
            require_enum(&account.r#type, &["cash", "bank", "credit"], "账户类型")?;
            validate_currency(&account.currency)?;
            match account.r#type.as_str() {
                "credit"
                    if account.billing_start_day != Some(11)
                        || account.billing_end_day != Some(10)
                        || account.due_day != Some(29) =>
                {
                    return Err(format!(
                        "信用卡账户 {} 必须使用 11—10 账期和 29 日还款",
                        account.id
                    ));
                }
                "credit" => {}
                _ if account.billing_start_day.is_some()
                    || account.billing_end_day.is_some()
                    || account.due_day.is_some() =>
                {
                    return Err(format!("非信用卡账户 {} 不能包含账期配置", account.id));
                }
                _ => {}
            }
            validate_timestamp(&account.created_at, "账户创建时间")?;
            validate_timestamp(&account.updated_at, "账户更新时间")?;
        }

        let categories: HashMap<&str, &FinanceCategory> = self
            .finance_categories
            .iter()
            .map(|item| (item.id.as_str(), item))
            .collect();
        for category in &self.finance_categories {
            required(category.name.clone(), "财务分类名称", 40)?;
            require_enum(&category.kind, &["expense", "income"], "财务分类类型")?;
            validate_timestamp(&category.created_at, "财务分类创建时间")?;
            validate_timestamp(&category.updated_at, "财务分类更新时间")?;
        }

        let budgets: HashMap<&str, &ProjectBudget> = self
            .project_budgets
            .iter()
            .map(|item| (item.id.as_str(), item))
            .collect();
        for budget in &self.project_budgets {
            if !projects.contains_key(budget.project_id.as_str()) {
                return Err(format!("项目预算 {} 引用了不存在的项目", budget.id));
            }
            required(budget.name.clone(), "预算名称", 80)?;
            if budget.amount_minor <= 0 {
                return Err(format!("项目预算 {} 的金额必须大于 0", budget.id));
            }
            validate_currency(&budget.currency)?;
            validate_deadline(Some(&budget.start_date))?;
            validate_deadline(budget.end_date.as_deref())?;
            if budget
                .end_date
                .as_ref()
                .is_some_and(|end| end < &budget.start_date)
            {
                return Err(format!("项目预算 {} 的结束日期不能早于开始日期", budget.id));
            }
            require_enum(&budget.status, &["active", "closed"], "预算状态")?;
            if let Some(category_id) = &budget.category_id {
                let category = categories
                    .get(category_id.as_str())
                    .ok_or_else(|| format!("项目预算 {} 引用了不存在的分类", budget.id))?;
                if category.kind != "expense" {
                    return Err(format!("项目预算 {} 只能限定支出分类", budget.id));
                }
            }
            validate_timestamp(&budget.created_at, "预算创建时间")?;
            validate_timestamp(&budget.updated_at, "预算更新时间")?;
        }

        let transactions: HashMap<&str, &FinanceTransaction> = self
            .finance_transactions
            .iter()
            .map(|item| (item.id.as_str(), item))
            .collect();
        for transaction in &self.finance_transactions {
            require_enum(
                &transaction.r#type,
                &["expense", "income", "transfer", "refund"],
                "流水类型",
            )?;
            if transaction.amount_minor <= 0 {
                return Err(format!("财务流水 {} 的金额必须大于 0", transaction.id));
            }
            validate_currency(&transaction.currency)?;
            validate_timestamp(&transaction.occurred_at, "交易发生时间")?;
            validate_timestamp(&transaction.created_at, "流水创建时间")?;
            validate_timestamp(&transaction.updated_at, "流水更新时间")?;
            require_enum(&transaction.status, &["posted", "voided"], "流水状态")?;
            if !accounts.contains_key(transaction.account_id.as_str()) {
                return Err(format!("财务流水 {} 引用了不存在的账户", transaction.id));
            }
            if let Some(channel) = &transaction.channel {
                require_enum(
                    channel,
                    &["wechat", "alipay", "card", "cash", "other"],
                    "支付渠道",
                )?;
            }
            if transaction
                .merchant
                .as_ref()
                .is_some_and(|value| value.chars().count() > 100)
                || transaction
                    .note
                    .as_ref()
                    .is_some_and(|value| value.chars().count() > 500)
            {
                return Err(format!("财务流水 {} 的文本字段过长", transaction.id));
            }
            if let Some(project_id) = &transaction.project_id {
                if !projects.contains_key(project_id.as_str()) {
                    return Err(format!("财务流水 {} 引用了不存在的项目", transaction.id));
                }
            }
            if let Some(budget_id) = &transaction.project_budget_id {
                let budget = budgets
                    .get(budget_id.as_str())
                    .ok_or_else(|| format!("财务流水 {} 引用了不存在的项目预算", transaction.id))?;
                if transaction.project_id.as_deref() != Some(budget.project_id.as_str()) {
                    return Err(format!("财务流水 {} 的项目与预算不一致", transaction.id));
                }
                if budget.category_id.is_some() && budget.category_id != transaction.category_id {
                    return Err(format!("财务流水 {} 不符合预算限定分类", transaction.id));
                }
            }
            match transaction.r#type.as_str() {
                "expense" | "income" => {
                    if transaction.target_account_id.is_some()
                        || transaction.linked_transaction_id.is_some()
                    {
                        return Err(format!("收支流水 {} 包含不适用的关联字段", transaction.id));
                    }
                    let category_id = transaction
                        .category_id
                        .as_deref()
                        .ok_or_else(|| format!("收支流水 {} 缺少分类", transaction.id))?;
                    let category = categories
                        .get(category_id)
                        .ok_or_else(|| format!("财务流水 {} 引用了不存在的分类", transaction.id))?;
                    if category.kind != transaction.r#type {
                        return Err(format!("财务流水 {} 的分类类型不匹配", transaction.id));
                    }
                    if transaction.r#type == "income" && transaction.project_budget_id.is_some() {
                        return Err(format!("收入流水 {} 不能占用项目预算", transaction.id));
                    }
                }
                "transfer" => {
                    let target = transaction
                        .target_account_id
                        .as_deref()
                        .ok_or_else(|| format!("转账流水 {} 缺少转入账户", transaction.id))?;
                    if target == transaction.account_id || !accounts.contains_key(target) {
                        return Err(format!("转账流水 {} 的转入账户无效", transaction.id));
                    }
                    if transaction.category_id.is_some()
                        || transaction.linked_transaction_id.is_some()
                        || transaction.project_budget_id.is_some()
                    {
                        return Err(format!("转账流水 {} 包含不适用的关联字段", transaction.id));
                    }
                }
                "refund" => {
                    if transaction.target_account_id.is_some() {
                        return Err(format!("退款流水 {} 不能包含转入账户", transaction.id));
                    }
                    let linked_id = transaction
                        .linked_transaction_id
                        .as_deref()
                        .ok_or_else(|| format!("退款流水 {} 缺少原消费", transaction.id))?;
                    let original = transactions.get(linked_id).ok_or_else(|| {
                        format!("退款流水 {} 引用了不存在的原消费", transaction.id)
                    })?;
                    if original.r#type != "expense"
                        || original.status != "posted"
                        || transaction.category_id != original.category_id
                        || transaction.project_id != original.project_id
                        || transaction.project_budget_id != original.project_budget_id
                    {
                        return Err(format!(
                            "退款流水 {} 必须继承原消费的分类、项目和预算",
                            transaction.id
                        ));
                    }
                }
                _ => unreachable!(),
            }
        }
        for original in self
            .finance_transactions
            .iter()
            .filter(|item| item.r#type == "expense" && item.status == "posted")
        {
            let refunded: i64 = self
                .finance_transactions
                .iter()
                .filter(|item| {
                    item.r#type == "refund"
                        && item.status == "posted"
                        && item.linked_transaction_id.as_deref() == Some(original.id.as_str())
                })
                .map(|item| item.amount_minor)
                .sum();
            if refunded > original.amount_minor {
                return Err(format!("原消费 {} 的累计退款不能超过消费金额", original.id));
            }
        }

        for attachment in &self.attachments {
            if !projects.contains_key(attachment.project_id.as_str()) {
                return Err(format!("附件 {} 引用了不存在的项目", attachment.id));
            }
            let note = notes
                .get(attachment.note_id.as_str())
                .ok_or_else(|| format!("附件 {} 引用了不存在的笔记", attachment.id))?;
            if note.project_id != attachment.project_id || note.kind != "document" {
                return Err(format!("附件 {} 必须关联同项目文档", attachment.id));
            }
            required(attachment.file_name.clone(), "附件文件名", 255)?;
            if attachment.sha256.len() != 64
                || !attachment
                    .sha256
                    .chars()
                    .all(|value| value.is_ascii_hexdigit())
            {
                return Err(format!("附件 {} 的 SHA-256 无效", attachment.id));
            }
            validate_attachment_path(attachment)?;
            validate_timestamp(&attachment.created_at, "附件创建时间")?;
        }

        Ok(())
    }

    pub fn create_project(&mut self, name: String, description: String) -> Result<String, String> {
        let name = required(name, "项目名称", 80)?;
        if description.chars().count() > 500 {
            return Err("项目说明不能超过 500 字".into());
        }
        let stamp = now();
        let id = new_id("prj");
        self.projects.push(Project {
            id: id.clone(),
            workspace_id: self.id.clone(),
            name,
            description: description.trim().into(),
            status: "active".into(),
            workflow_id: None,
            current_stage_id: None,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    pub fn set_project_status(&mut self, project_id: &str, status: String) -> Result<(), String> {
        require_enum(
            &status,
            &["active", "paused", "completed", "archived"],
            "项目状态",
        )?;
        let project = self
            .projects
            .iter_mut()
            .find(|project| project.id == project_id)
            .ok_or("项目不存在")?;
        project.status = status;
        project.updated_at = now();
        Ok(())
    }

    pub fn save_workflow(
        &mut self,
        workflow_id: Option<String>,
        name: String,
        drafts: Vec<WorkflowStageDraft>,
    ) -> Result<String, String> {
        let name = required(name, "工作流名称", 80)?;
        if drafts.is_empty() || drafts.len() > 12 {
            return Err("工作流必须包含 1—12 个阶段".into());
        }
        let existing = workflow_id
            .as_deref()
            .map(|id| {
                self.workflows
                    .iter()
                    .find(|item| item.id == id)
                    .ok_or("工作流不存在")
            })
            .transpose()?
            .cloned();
        let mut names = HashSet::new();
        let mut stage_ids = HashSet::new();
        let stages = drafts
            .into_iter()
            .enumerate()
            .map(|(index, draft)| {
                let stage_name = required(draft.name, "阶段名称", 40)?;
                if !names.insert(stage_name.clone()) {
                    return Err("同一工作流的阶段名称不能重复".into());
                }
                require_enum(
                    &draft.tone,
                    &["neutral", "blue", "peach", "sage", "rose"],
                    "阶段颜色",
                )?;
                let id = match draft.id {
                    Some(id) => {
                        if existing.as_ref().is_none_or(|workflow| {
                            !workflow.stages.iter().any(|stage| stage.id == id)
                        }) {
                            return Err("阶段 ID 不属于当前工作流".into());
                        }
                        id
                    }
                    None => new_id("stage"),
                };
                if !stage_ids.insert(id.clone()) {
                    return Err("阶段 ID 不能重复".into());
                }
                Ok(WorkflowStage {
                    id,
                    name: stage_name,
                    tone: draft.tone,
                    sort_order: index,
                })
            })
            .collect::<Result<Vec<_>, String>>()?;
        if let Some(existing) = existing {
            let remaining: HashSet<&str> = stages.iter().map(|stage| stage.id.as_str()).collect();
            if let Some(project) = self.projects.iter().find(|project| {
                project.workflow_id.as_deref() == Some(existing.id.as_str())
                    && project
                        .current_stage_id
                        .as_deref()
                        .is_some_and(|stage| !remaining.contains(stage))
            }) {
                return Err(format!(
                    "阶段仍被项目 {} 使用，请先调整项目阶段",
                    project.name
                ));
            }
            let id = existing.id.clone();
            let workflow = self
                .workflows
                .iter_mut()
                .find(|item| item.id == id)
                .ok_or("工作流不存在")?;
            workflow.name = name;
            workflow.stages = stages;
            workflow.updated_at = now();
            Ok(id)
        } else {
            let stamp = now();
            let id = new_id("wf");
            self.workflows.push(Workflow {
                id: id.clone(),
                name,
                stages,
                created_at: stamp.clone(),
                updated_at: stamp,
            });
            Ok(id)
        }
    }

    pub fn apply_workflow(
        &mut self,
        project_id: &str,
        workflow_id: Option<String>,
        stage_id: Option<String>,
    ) -> Result<(), String> {
        match (&workflow_id, &stage_id) {
            (None, None) => {}
            (Some(workflow_id), Some(stage_id)) => {
                let workflow = self
                    .workflows
                    .iter()
                    .find(|item| &item.id == workflow_id)
                    .ok_or("工作流不存在")?;
                if !workflow.stages.iter().any(|stage| &stage.id == stage_id) {
                    return Err("阶段不属于所选工作流".into());
                }
            }
            _ => return Err("应用工作流时必须同时指定流程和阶段".into()),
        }
        let project = self
            .projects
            .iter_mut()
            .find(|item| item.id == project_id)
            .ok_or("项目不存在")?;
        project.workflow_id = workflow_id;
        project.current_stage_id = stage_id;
        project.updated_at = now();
        Ok(())
    }

    pub fn create_note(
        &mut self,
        project_id: String,
        parent_id: Option<String>,
        kind: String,
        title: String,
    ) -> Result<String, String> {
        self.require_project(&project_id)?;
        if kind != "folder" && kind != "document" {
            return Err("笔记类型无效".into());
        }
        if let Some(parent) = &parent_id {
            let parent_note = self
                .notes
                .iter()
                .find(|note| &note.id == parent)
                .ok_or("父级笔记不存在")?;
            if parent_note.project_id != project_id {
                return Err("不能跨项目建立笔记层级".into());
            }
            if parent_note.kind != "folder" {
                return Err("父级必须是文件夹".into());
            }
            if self.note_depth(parent) >= 8 {
                return Err("笔记最多支持 8 层".into());
            }
        }
        let title = required(title, "笔记标题", 120)?;
        let sort_order = self
            .notes
            .iter()
            .filter(|note| note.project_id == project_id && note.parent_id == parent_id)
            .count();
        let stamp = now();
        let id = new_id("note");
        self.notes.push(Note {
            id: id.clone(),
            project_id,
            parent_id,
            kind,
            title,
            content: String::new(),
            sort_order,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    pub fn update_note(
        &mut self,
        note_id: &str,
        title: String,
        content: String,
    ) -> Result<(), String> {
        let title = required(title, "笔记标题", 120)?;
        let note = self
            .notes
            .iter_mut()
            .find(|note| note.id == note_id)
            .ok_or("笔记不存在")?;
        if note.kind == "folder" && !content.trim().is_empty() {
            return Err("文件夹不能保存正文".into());
        }
        note.title = title;
        note.content = if note.kind == "document" {
            content
        } else {
            String::new()
        };
        note.updated_at = now();
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_goal(
        &mut self,
        project_id: String,
        title: String,
        goal_type: String,
        current_value: Option<f64>,
        target_value: Option<f64>,
        unit: Option<String>,
        deadline: Option<String>,
        source_note_ids: Vec<String>,
    ) -> Result<String, String> {
        self.require_project(&project_id)?;
        if goal_type != "numeric" && goal_type != "staged" {
            return Err("目标类型无效".into());
        }
        if goal_type == "numeric"
            && target_value.is_none_or(|value| !value.is_finite() || value <= 0.0)
        {
            return Err("数值目标需要大于 0 的目标值".into());
        }
        if goal_type == "numeric" && target_value.unwrap_or(0.0) <= current_value.unwrap_or(0.0) {
            return Err("目标值必须大于当前值".into());
        }
        validate_deadline(deadline.as_deref())?;
        let title = required(title, "目标名称", 120)?;
        self.require_source_notes(&project_id, &source_note_ids)?;
        let stamp = now();
        let id = new_id("goal");
        self.goals.push(Goal {
            id: id.clone(),
            project_id,
            title,
            r#type: goal_type,
            status: "active".into(),
            current_value,
            target_value,
            unit: clean_optional(unit, 20)?,
            deadline,
            source_note_ids,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_goal(
        &mut self,
        goal_id: &str,
        title: String,
        current_value: Option<f64>,
        target_value: Option<f64>,
        unit: Option<String>,
        deadline: Option<String>,
        status: String,
        source_note_ids: Vec<String>,
    ) -> Result<(), String> {
        let title = required(title, "目标名称", 120)?;
        require_enum(
            &status,
            &["active", "paused", "completed", "abandoned"],
            "目标状态",
        )?;
        let goal_index = self
            .goals
            .iter()
            .position(|goal| goal.id == goal_id)
            .ok_or("目标不存在")?;
        let goal = &self.goals[goal_index];
        if goal.r#type != "numeric" {
            return Err("阶段目标当前仅支持只读，不能编辑".into());
        }
        if target_value.is_none_or(|value| !value.is_finite() || value <= 0.0) {
            return Err("数值目标需要大于 0 的目标值".into());
        }
        if current_value.is_some_and(|value| !value.is_finite()) {
            return Err("目标当前值不是有效数字".into());
        }
        if target_value.unwrap_or(0.0) <= current_value.unwrap_or(0.0) {
            return Err("目标值必须大于当前值".into());
        }
        validate_deadline(deadline.as_deref())?;
        let project_id = goal.project_id.clone();
        self.require_source_notes(&project_id, &source_note_ids)?;
        let goal = self.goals.get_mut(goal_index).ok_or("目标不存在")?;
        goal.title = title;
        goal.current_value = current_value;
        goal.target_value = target_value;
        goal.unit = clean_optional(unit, 20)?;
        goal.deadline = deadline;
        goal.status = status;
        goal.source_note_ids = source_note_ids;
        goal.updated_at = now();
        Ok(())
    }

    pub fn create_action(
        &mut self,
        project_id: String,
        goal_id: Option<String>,
        title: String,
        source_note_ids: Vec<String>,
    ) -> Result<String, String> {
        self.require_project(&project_id)?;
        if let Some(goal_id) = &goal_id {
            let goal = self
                .goals
                .iter()
                .find(|goal| &goal.id == goal_id)
                .ok_or("目标不存在")?;
            if goal.project_id != project_id {
                return Err("目标不属于当前项目".into());
            }
        }
        let title = required(title, "行动名称", 120)?;
        self.require_source_notes(&project_id, &source_note_ids)?;
        let stamp = now();
        let id = new_id("act");
        self.actions.push(Action {
            id: id.clone(),
            project_id,
            goal_id,
            title,
            status: "inbox".into(),
            priority: "normal".into(),
            planned_date: None,
            core_rank: None,
            completed_at: None,
            source_note_ids,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    pub fn set_action_status(&mut self, action_id: &str, status: String) -> Result<(), String> {
        if !["inbox", "planned", "in_progress", "completed", "cancelled"].contains(&status.as_str())
        {
            return Err("行动状态无效".into());
        }
        if matches!(status.as_str(), "completed" | "cancelled")
            && self.time_sessions.iter().any(|session| {
                session.action_id.as_deref() == Some(action_id)
                    && session.capture_mode == "timer"
                    && session.end_at.is_none()
            })
        {
            return Err("行动仍在计时，请先暂停或使用“停止并完成”".into());
        }
        let action = self
            .actions
            .iter_mut()
            .find(|action| action.id == action_id)
            .ok_or("行动不存在")?;
        action.completed_at = (status == "completed").then(now);
        if status == "cancelled" {
            action.core_rank = None;
        }
        action.status = status;
        action.updated_at = now();
        Ok(())
    }

    pub fn schedule_action(
        &mut self,
        action_id: &str,
        planned_date: Option<String>,
        core_rank: Option<u8>,
    ) -> Result<(), String> {
        validate_deadline(planned_date.as_deref())?;
        if let Some(rank) = core_rank {
            if !(1..=3).contains(&rank) {
                return Err("核心任务序号必须为 1—3".into());
            }
            let date = planned_date.as_deref().ok_or("核心任务必须先安排日期")?;
            if self.actions.iter().any(|action| {
                action.id != action_id
                    && action.status != "cancelled"
                    && action.planned_date.as_deref() == Some(date)
                    && action.core_rank == Some(rank)
            }) {
                return Err(format!("{} 的核心任务序号 {} 已被占用", date, rank));
            }
        }
        let action = self
            .actions
            .iter_mut()
            .find(|action| action.id == action_id)
            .ok_or("行动不存在")?;
        if matches!(action.status.as_str(), "completed" | "cancelled") {
            return Err("已完成或已取消的行动不能直接重新排期，请先重新打开".into());
        }
        action.planned_date = planned_date;
        action.core_rank = core_rank;
        action.status = if action.planned_date.is_some() {
            "planned".into()
        } else {
            "inbox".into()
        };
        action.updated_at = now();
        Ok(())
    }

    pub fn create_time_plan(
        &mut self,
        title: String,
        action_id: Option<String>,
        project_id: Option<String>,
        start_at: String,
        end_at: String,
    ) -> Result<String, String> {
        let title = required(title, "计划时间名称", 120)?;
        let start = parse_timestamp(&start_at, "计划开始时间")?;
        let end = parse_timestamp(&end_at, "计划结束时间")?;
        if end <= start {
            return Err("计划结束时间必须晚于开始时间".into());
        }
        self.require_time_links(project_id.as_deref(), action_id.as_deref(), None)?;
        let stamp = now();
        let id = new_id("plan");
        self.time_plans.push(TimePlan {
            id: id.clone(),
            title,
            action_id,
            project_id,
            start_at,
            end_at,
            status: "planned".into(),
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    pub fn set_time_plan_status(&mut self, plan_id: &str, status: String) -> Result<(), String> {
        require_enum(
            &status,
            &["planned", "completed", "cancelled"],
            "计划时间状态",
        )?;
        let plan = self
            .time_plans
            .iter_mut()
            .find(|item| item.id == plan_id)
            .ok_or("计划时间块不存在")?;
        plan.status = status;
        plan.updated_at = now();
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_time_session(
        &mut self,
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
    ) -> Result<String, String> {
        let title = required(title, "实际时间名称", 120)?;
        validate_deadline(Some(&date))?;
        require_enum(&precision, &["exact", "approximate"], "时间精度")?;
        require_enum(
            &capture_mode,
            &["timer", "manual", "backfill"],
            "时间记录方式",
        )?;
        self.require_time_links(
            project_id.as_deref(),
            action_id.as_deref(),
            plan_id.as_deref(),
        )?;
        if precision == "exact" {
            let start = start_at.as_deref().ok_or("精确记录需要开始时间")?;
            let end = end_at.as_deref().ok_or("精确补录需要结束时间")?;
            if parse_timestamp(end, "实际结束时间")? <= parse_timestamp(start, "实际开始时间")?
            {
                return Err("实际结束时间必须晚于开始时间".into());
            }
            if duration_minutes.is_some() {
                return Err("精确记录不能同时填写估算分钟".into());
            }
        } else if start_at.is_some()
            || end_at.is_some()
            || duration_minutes.is_none_or(|minutes| minutes == 0 || minutes > 1440)
        {
            return Err("估算补录需要 1—1440 分钟且不能填写起止时间".into());
        }
        let note = clean_optional(note, 500)?;
        let stamp = now();
        let id = new_id("session");
        self.time_sessions.push(TimeSession {
            id: id.clone(),
            title,
            action_id,
            plan_id,
            project_id,
            date,
            start_at,
            end_at,
            duration_minutes,
            precision,
            capture_mode,
            note,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    pub fn start_timer(
        &mut self,
        title: String,
        action_id: Option<String>,
        plan_id: Option<String>,
        project_id: Option<String>,
        date: String,
    ) -> Result<String, String> {
        if self
            .time_sessions
            .iter()
            .any(|item| item.precision == "exact" && item.end_at.is_none())
        {
            return Err("已有运行中的计时器，请先停止".into());
        }
        let title = required(title, "计时名称", 120)?;
        validate_deadline(Some(&date))?;
        self.require_time_links(
            project_id.as_deref(),
            action_id.as_deref(),
            plan_id.as_deref(),
        )?;
        let stamp = now();
        if let Some(action_id) = action_id.as_deref() {
            let action = self
                .actions
                .iter_mut()
                .find(|item| item.id == action_id)
                .ok_or("行动不存在")?;
            if matches!(action.status.as_str(), "completed" | "cancelled") {
                return Err("已完成或已取消的行动不能开始计时，请先重新打开".into());
            }
            if action.planned_date.is_none() {
                action.planned_date = Some(date.clone());
            }
            action.status = "in_progress".into();
            action.completed_at = None;
            action.updated_at = stamp.clone();
        }
        let id = new_id("session");
        self.time_sessions.push(TimeSession {
            id: id.clone(),
            title,
            action_id,
            plan_id,
            project_id,
            date,
            start_at: Some(stamp.clone()),
            end_at: None,
            duration_minutes: None,
            precision: "exact".into(),
            capture_mode: "timer".into(),
            note: None,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    pub fn stop_timer(&mut self, session_id: &str) -> Result<(), String> {
        let session = self
            .time_sessions
            .iter_mut()
            .find(|item| item.id == session_id)
            .ok_or("计时记录不存在")?;
        if session.capture_mode != "timer" || session.end_at.is_some() {
            return Err("该记录不是运行中的计时器".into());
        }
        let end = now();
        if parse_timestamp(&end, "计时结束时间")?
            <= parse_timestamp(
                session.start_at.as_deref().ok_or("计时开始时间缺失")?,
                "计时开始时间",
            )?
        {
            return Err("系统时间异常，计时结束时间不晚于开始时间".into());
        }
        session.end_at = Some(end.clone());
        session.updated_at = end;
        Ok(())
    }

    pub fn finish_action_execution(
        &mut self,
        action_id: &str,
        session_id: Option<&str>,
    ) -> Result<(), String> {
        let action = self
            .actions
            .iter()
            .find(|item| item.id == action_id)
            .ok_or("行动不存在")?;
        if matches!(action.status.as_str(), "completed" | "cancelled") {
            return Err("已完成或已取消的行动不能重复完成".into());
        }

        let running = self.time_sessions.iter().find(|session| {
            session.action_id.as_deref() == Some(action_id)
                && session.capture_mode == "timer"
                && session.end_at.is_none()
        });
        let plan_id = if let Some(session_id) = session_id {
            let session = running.ok_or("该行动没有运行中的计时器")?;
            if session.id != session_id {
                return Err("运行中的计时器与行动不匹配".into());
            }
            session.plan_id.clone()
        } else {
            if running.is_some() {
                return Err("行动仍在计时，完成时必须同时停止计时器".into());
            }
            None
        };

        if let Some(session_id) = session_id {
            self.stop_timer(session_id)?;
        }
        if let Some(plan_id) = plan_id {
            let plan = self
                .time_plans
                .iter_mut()
                .find(|item| item.id == plan_id)
                .ok_or("关联计划时间块不存在")?;
            if plan.status == "planned" {
                plan.status = "completed".into();
                plan.updated_at = now();
            }
        }
        self.set_action_status(action_id, "completed".into())
    }

    pub fn initialize_finance_defaults(&mut self) -> Result<(), String> {
        if self.finance_accounts.is_empty() {
            for (name, account_type) in [("现金", "cash"), ("银行卡", "bank"), ("信用卡", "credit")]
            {
                self.save_finance_account(None, name.into(), account_type.into(), None, true)?;
            }
        }
        if self.finance_categories.is_empty() {
            for name in [
                "餐饮",
                "交通",
                "居住",
                "日用",
                "学习",
                "健康",
                "娱乐",
                "其他支出",
            ] {
                self.save_finance_category(None, name.into(), "expense".into(), true)?;
            }
            for name in ["工资", "副业", "其他收入"] {
                self.save_finance_category(None, name.into(), "income".into(), true)?;
            }
        }
        Ok(())
    }

    pub fn save_finance_account(
        &mut self,
        account_id: Option<String>,
        name: String,
        account_type: String,
        opening_balance_minor: Option<i64>,
        active: bool,
    ) -> Result<String, String> {
        let name = required(name, "账户名称", 60)?;
        require_enum(&account_type, &["cash", "bank", "credit"], "账户类型")?;
        let stamp = now();
        let billing = if account_type == "credit" {
            (Some(11), Some(10), Some(29))
        } else {
            (None, None, None)
        };
        if let Some(account_id) = account_id {
            let account = self
                .finance_accounts
                .iter_mut()
                .find(|item| item.id == account_id)
                .ok_or("财务账户不存在")?;
            account.name = name;
            account.r#type = account_type;
            account.opening_balance_minor = opening_balance_minor;
            account.billing_start_day = billing.0;
            account.billing_end_day = billing.1;
            account.due_day = billing.2;
            account.active = active;
            account.updated_at = stamp;
            Ok(account_id)
        } else {
            let id = new_id("account");
            self.finance_accounts.push(FinanceAccount {
                id: id.clone(),
                name,
                r#type: account_type,
                currency: "CNY".into(),
                opening_balance_minor,
                billing_start_day: billing.0,
                billing_end_day: billing.1,
                due_day: billing.2,
                active,
                created_at: stamp.clone(),
                updated_at: stamp,
            });
            Ok(id)
        }
    }

    pub fn save_finance_category(
        &mut self,
        category_id: Option<String>,
        name: String,
        kind: String,
        active: bool,
    ) -> Result<String, String> {
        let name = required(name, "财务分类名称", 40)?;
        require_enum(&kind, &["expense", "income"], "财务分类类型")?;
        let stamp = now();
        if let Some(category_id) = category_id {
            let category = self
                .finance_categories
                .iter_mut()
                .find(|item| item.id == category_id)
                .ok_or("财务分类不存在")?;
            category.name = name;
            category.kind = kind;
            category.active = active;
            category.updated_at = stamp;
            Ok(category_id)
        } else {
            let id = new_id("category");
            self.finance_categories.push(FinanceCategory {
                id: id.clone(),
                name,
                kind,
                active,
                created_at: stamp.clone(),
                updated_at: stamp,
            });
            Ok(id)
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_project_budget(
        &mut self,
        budget_id: Option<String>,
        project_id: String,
        name: String,
        amount_minor: i64,
        category_id: Option<String>,
        start_date: String,
        end_date: Option<String>,
        status: String,
    ) -> Result<String, String> {
        self.require_project(&project_id)?;
        let name = required(name, "预算名称", 80)?;
        if amount_minor <= 0 {
            return Err("预算金额必须大于 0".into());
        }
        validate_deadline(Some(&start_date))?;
        validate_deadline(end_date.as_deref())?;
        if end_date.as_ref().is_some_and(|end| end < &start_date) {
            return Err("预算结束日期不能早于开始日期".into());
        }
        require_enum(&status, &["active", "closed"], "预算状态")?;
        if let Some(category_id) = &category_id {
            let category = self
                .finance_categories
                .iter()
                .find(|item| &item.id == category_id)
                .ok_or("预算分类不存在")?;
            if category.kind != "expense" {
                return Err("预算只能限定支出分类".into());
            }
        }
        let stamp = now();
        if let Some(budget_id) = budget_id {
            let budget = self
                .project_budgets
                .iter_mut()
                .find(|item| item.id == budget_id)
                .ok_or("项目预算不存在")?;
            if budget.project_id != project_id {
                return Err("不能把预算移动到其他项目".into());
            }
            budget.name = name;
            budget.amount_minor = amount_minor;
            budget.category_id = category_id;
            budget.start_date = start_date;
            budget.end_date = end_date;
            budget.status = status;
            budget.updated_at = stamp;
            Ok(budget_id)
        } else {
            let id = new_id("budget");
            self.project_budgets.push(ProjectBudget {
                id: id.clone(),
                project_id,
                name,
                amount_minor,
                currency: "CNY".into(),
                category_id,
                start_date,
                end_date,
                status,
                created_at: stamp.clone(),
                updated_at: stamp,
            });
            Ok(id)
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_finance_transaction(
        &mut self,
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
    ) -> Result<String, String> {
        require_enum(
            &transaction_type,
            &["expense", "income", "transfer", "refund"],
            "流水类型",
        )?;
        validate_timestamp(&occurred_at, "交易发生时间")?;
        if amount_minor <= 0 {
            return Err("交易金额必须大于 0".into());
        }
        if !self
            .finance_accounts
            .iter()
            .any(|item| item.id == account_id && item.active)
        {
            return Err("交易账户不存在或已停用".into());
        }
        if let Some(channel) = &channel {
            require_enum(
                channel,
                &["wechat", "alipay", "card", "cash", "other"],
                "支付渠道",
            )?;
        }
        let (category_id, project_id, project_budget_id, linked_transaction_id) =
            if transaction_type == "refund" {
                let linked_id = linked_transaction_id
                    .as_deref()
                    .ok_or("退款必须关联原消费")?;
                let original = self
                    .finance_transactions
                    .iter()
                    .find(|item| {
                        item.id == linked_id && item.r#type == "expense" && item.status == "posted"
                    })
                    .ok_or("退款关联的原消费不存在或已作废")?;
                let refunded: i64 = self
                    .finance_transactions
                    .iter()
                    .filter(|item| {
                        item.r#type == "refund"
                            && item.status == "posted"
                            && item.linked_transaction_id.as_deref() == Some(linked_id)
                    })
                    .map(|item| item.amount_minor)
                    .sum();
                if refunded + amount_minor > original.amount_minor {
                    return Err("累计退款金额不能超过原消费".into());
                }
                (
                    original.category_id.clone(),
                    original.project_id.clone(),
                    original.project_budget_id.clone(),
                    Some(linked_id.to_string()),
                )
            } else {
                (category_id, project_id, project_budget_id, None)
            };
        if let Some(project_id) = &project_id {
            self.require_project(project_id)?;
        }
        if let Some(budget_id) = &project_budget_id {
            let budget = self
                .project_budgets
                .iter()
                .find(|item| &item.id == budget_id && item.status == "active")
                .ok_or("项目预算不存在或已关闭")?;
            if project_id.as_deref() != Some(budget.project_id.as_str()) {
                return Err("交易项目与预算不一致".into());
            }
            if budget.category_id.is_some() && budget.category_id != category_id {
                return Err("交易分类不符合预算限定分类".into());
            }
        }
        match transaction_type.as_str() {
            "expense" | "income" => {
                let category_id = category_id.as_deref().ok_or("收入或支出必须选择分类")?;
                let category = self
                    .finance_categories
                    .iter()
                    .find(|item| item.id == category_id && item.active)
                    .ok_or("交易分类不存在或已停用")?;
                if category.kind != transaction_type {
                    return Err("交易分类类型不匹配".into());
                }
                if target_account_id.is_some() {
                    return Err("收入或支出不能设置转入账户".into());
                }
                if transaction_type == "income" && project_budget_id.is_some() {
                    return Err("收入不能占用项目预算".into());
                }
            }
            "transfer" => {
                let target = target_account_id.as_deref().ok_or("转账必须选择转入账户")?;
                if target == account_id
                    || !self
                        .finance_accounts
                        .iter()
                        .any(|item| item.id == target && item.active)
                {
                    return Err("转入账户无效".into());
                }
                if category_id.is_some() || project_budget_id.is_some() {
                    return Err("转账不能设置收支分类或项目预算".into());
                }
            }
            "refund" => {
                if target_account_id.is_some() {
                    return Err("退款不能设置转入账户".into());
                }
            }
            _ => unreachable!(),
        }
        let stamp = now();
        let id = new_id("txn");
        self.finance_transactions.push(FinanceTransaction {
            id: id.clone(),
            r#type: transaction_type,
            occurred_at,
            amount_minor,
            currency: "CNY".into(),
            account_id,
            target_account_id,
            channel,
            category_id,
            project_id,
            project_budget_id,
            merchant: clean_optional(merchant, 100)?,
            note: clean_optional(note, 500)?,
            status: "posted".into(),
            linked_transaction_id,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    pub fn set_finance_transaction_status(
        &mut self,
        transaction_id: &str,
        status: String,
    ) -> Result<(), String> {
        require_enum(&status, &["posted", "voided"], "流水状态")?;
        let transaction = self
            .finance_transactions
            .iter()
            .find(|item| item.id == transaction_id)
            .ok_or("财务流水不存在")?;
        if transaction.r#type == "expense"
            && status == "voided"
            && self.finance_transactions.iter().any(|item| {
                item.r#type == "refund"
                    && item.status == "posted"
                    && item.linked_transaction_id.as_deref() == Some(transaction_id)
            })
        {
            return Err("存在有效退款时不能作废原消费，请先作废退款".into());
        }
        let transaction = self
            .finance_transactions
            .iter_mut()
            .find(|item| item.id == transaction_id)
            .ok_or("财务流水不存在")?;
        transaction.status = status;
        transaction.updated_at = now();
        Ok(())
    }

    pub fn initialize_habit_defaults(&mut self) -> Result<(), String> {
        if !self.habits.is_empty() {
            return Ok(());
        }
        let start_date = Utc::now().date_naive().format("%Y-%m-%d").to_string();
        for (name, group, rule_text, frequency_type, weekdays, weekly_target) in [
            (
                "23:00睡觉",
                "health",
                Some("23:00前入睡"),
                "daily",
                vec![],
                None,
            ),
            ("泡脚", "health", None, "daily", vec![], None),
            ("服药", "health", None, "daily", vec![], None),
            ("护肤", "health", None, "daily", vec![], None),
            ("健身", "health", None, "weekly_target", vec![], Some(3)),
            ("羽毛球", "health", None, "weekly_target", vec![], Some(1)),
            (
                "公考复习",
                "growth",
                Some("至少30分钟"),
                "daily",
                vec![],
                None,
            ),
            ("自媒体推进", "growth", None, "daily", vec![], None),
            ("账目确认", "growth", None, "daily", vec![], None),
        ] {
            self.save_habit(
                None,
                name.into(),
                group.into(),
                rule_text.map(str::to_string),
                frequency_type.into(),
                weekdays,
                weekly_target,
                start_date.clone(),
                true,
            )?;
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_habit(
        &mut self,
        habit_id: Option<String>,
        name: String,
        group: String,
        rule_text: Option<String>,
        frequency_type: String,
        mut weekdays: Vec<u8>,
        weekly_target: Option<u8>,
        start_date: String,
        active: bool,
    ) -> Result<String, String> {
        let name = required(name, "习惯名称", 60)?;
        let group = required(group, "习惯分组", 40)?;
        validate_deadline(Some(&start_date))?;
        require_enum(
            &frequency_type,
            &["daily", "weekdays", "weekly_target"],
            "习惯频率",
        )?;
        weekdays.sort_unstable();
        weekdays.dedup();
        match frequency_type.as_str() {
            "daily" if !weekdays.is_empty() || weekly_target.is_some() => {
                return Err("每日习惯不能设置星期或周目标".into())
            }
            "weekdays"
                if weekdays.is_empty()
                    || weekdays.iter().any(|day| !(1..=7).contains(day))
                    || weekly_target.is_some() =>
            {
                return Err("指定星期习惯必须选择 1—7 中的至少一天".into())
            }
            "weekly_target"
                if !weekdays.is_empty()
                    || weekly_target.is_none_or(|target| target == 0 || target > 7) =>
            {
                return Err("每周目标必须为 1—7 次".into())
            }
            _ => {}
        }
        let stamp = now();
        let rule_text = clean_optional(rule_text, 120)?;
        if let Some(habit_id) = habit_id {
            let habit = self
                .habits
                .iter_mut()
                .find(|item| item.id == habit_id)
                .ok_or("习惯不存在")?;
            habit.name = name;
            habit.group = group;
            habit.rule_text = rule_text;
            habit.frequency_type = frequency_type;
            habit.weekdays = weekdays;
            habit.weekly_target = weekly_target;
            habit.start_date = start_date;
            habit.active = active;
            habit.updated_at = stamp;
            Ok(habit_id)
        } else {
            let id = new_id("habit");
            self.habits.push(Habit {
                id: id.clone(),
                name,
                group,
                rule_text,
                frequency_type,
                weekdays,
                weekly_target,
                start_date,
                active,
                created_at: stamp.clone(),
                updated_at: stamp,
            });
            Ok(id)
        }
    }

    pub fn record_habit_log(
        &mut self,
        habit_id: &str,
        date: String,
        status: String,
        note: Option<String>,
    ) -> Result<String, String> {
        validate_deadline(Some(&date))?;
        require_enum(&status, &["completed", "missed"], "习惯记录状态")?;
        let habit = self
            .habits
            .iter()
            .find(|item| item.id == habit_id && item.active)
            .ok_or("习惯不存在或已停用")?;
        if date < habit.start_date {
            return Err("记录日期不能早于习惯开始日期".into());
        }
        if !habit_scheduled_on(habit, &date)? {
            return Err("非计划日不能记录结果".into());
        }
        if self.habit_pauses.iter().any(|pause| {
            pause.habit_id == habit_id
                && date >= pause.start_date
                && pause.end_date.as_ref().is_none_or(|end| date < *end)
        }) {
            return Err("暂停日期不能记录结果".into());
        }
        let stamp = now();
        let note = clean_optional(note, 300)?;
        if let Some(log) = self
            .habit_logs
            .iter_mut()
            .find(|item| item.habit_id == habit_id && item.date == date)
        {
            log.status = status;
            log.note = note;
            log.recorded_at = stamp.clone();
            log.updated_at = stamp;
            return Ok(log.id.clone());
        }
        let id = new_id("habitlog");
        self.habit_logs.push(HabitLog {
            id: id.clone(),
            habit_id: habit_id.into(),
            date,
            status,
            note,
            recorded_at: stamp.clone(),
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    pub fn clear_habit_log(&mut self, habit_id: &str, date: &str) -> Result<(), String> {
        validate_deadline(Some(date))?;
        let before = self.habit_logs.len();
        self.habit_logs
            .retain(|item| !(item.habit_id == habit_id && item.date == date));
        (self.habit_logs.len() < before)
            .then_some(())
            .ok_or_else(|| "该日期没有习惯记录".into())
    }

    pub fn set_habit_paused(
        &mut self,
        habit_id: &str,
        paused: bool,
        date: String,
    ) -> Result<(), String> {
        validate_deadline(Some(&date))?;
        let habit = self
            .habits
            .iter()
            .find(|item| item.id == habit_id && item.active)
            .ok_or("习惯不存在或已停用")?;
        if date < habit.start_date {
            return Err("暂停日期不能早于习惯开始日期".into());
        }
        let open = self
            .habit_pauses
            .iter()
            .position(|item| item.habit_id == habit_id && item.end_date.is_none());
        let stamp = now();
        if paused {
            if open.is_some() {
                return Err("习惯已经处于暂停状态".into());
            }
            let id = new_id("habitpause");
            self.habit_pauses.push(HabitPause {
                id,
                habit_id: habit_id.into(),
                start_date: date,
                end_date: None,
                created_at: stamp.clone(),
                updated_at: stamp,
            });
        } else {
            let index = open.ok_or("习惯当前未暂停")?;
            if date < self.habit_pauses[index].start_date {
                return Err("恢复日期不能早于暂停日期".into());
            }
            self.habit_pauses[index].end_date = Some(date);
            self.habit_pauses[index].updated_at = stamp;
        }
        Ok(())
    }

    pub fn save_journal_entry(
        &mut self,
        date: String,
        mood: Option<u8>,
        energy: Option<u8>,
        answers: Vec<String>,
    ) -> Result<String, String> {
        validate_deadline(Some(&date))?;
        validate_rating(mood, "心情")?;
        validate_rating(energy, "能量")?;
        let answers = normalize_journal_answers(answers)?;
        let stamp = now();
        if let Some(entry) = self
            .journal_entries
            .iter_mut()
            .find(|item| item.date == date)
        {
            entry.mood = mood;
            entry.energy = energy;
            entry.answers = answers;
            entry.updated_at = stamp;
            return Ok(entry.id.clone());
        }
        let id = new_id("journal");
        self.journal_entries.push(JournalEntry {
            id: id.clone(),
            date,
            mood,
            energy,
            prompt_version: "daily-v1".into(),
            status: "draft".into(),
            answers,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    pub fn set_journal_status(&mut self, date: &str, status: String) -> Result<(), String> {
        validate_deadline(Some(date))?;
        require_enum(&status, &["draft", "completed"], "日记状态")?;
        let entry = self
            .journal_entries
            .iter_mut()
            .find(|item| item.date == date)
            .ok_or("该日期尚未创建日记")?;
        entry.status = status;
        entry.updated_at = now();
        Ok(())
    }

    fn validate_journal_entries(&self) -> Result<(), String> {
        let mut dates = HashSet::new();
        for entry in &self.journal_entries {
            validate_deadline(Some(&entry.date))?;
            if !dates.insert(entry.date.as_str()) {
                return Err(format!("日期 {} 存在重复日记", entry.date));
            }
            validate_rating(entry.mood, "心情")?;
            validate_rating(entry.energy, "能量")?;
            if entry.prompt_version != "daily-v1" {
                return Err(format!("日记 {} 的问题版本不受支持", entry.id));
            }
            require_enum(&entry.status, &["draft", "completed"], "日记状态")?;
            normalize_journal_answers(entry.answers.clone())?;
            validate_timestamp(&entry.created_at, "日记创建时间")?;
            validate_timestamp(&entry.updated_at, "日记更新时间")?;
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_review_entry(
        &mut self,
        review_id: Option<String>,
        scope: String,
        period_start: String,
        period_end: String,
        project_id: Option<String>,
        answers: Vec<String>,
        source_journal_ids: Vec<String>,
        source_note_ids: Vec<String>,
        source_card_ids: Vec<String>,
    ) -> Result<String, String> {
        require_enum(&scope, &["monthly", "project"], "复盘范围")?;
        let start = NaiveDate::parse_from_str(&period_start, "%Y-%m-%d")
            .map_err(|_| "复盘开始日期必须是有效的 YYYY-MM-DD 日期".to_string())?;
        let end = NaiveDate::parse_from_str(&period_end, "%Y-%m-%d")
            .map_err(|_| "复盘结束日期必须是有效的 YYYY-MM-DD 日期".to_string())?;
        if end < start {
            return Err("复盘结束日期不能早于开始日期".into());
        }
        if scope == "monthly" && project_id.is_some() {
            return Err("月度复盘不能绑定单个项目".into());
        }
        if scope == "project" {
            self.require_project(project_id.as_deref().ok_or("项目复盘必须选择项目")?)?;
        }
        let answers = normalize_review_answers(answers)?;
        self.validate_review_links(
            &period_start,
            &period_end,
            project_id.as_deref(),
            &source_journal_ids,
            &source_note_ids,
            &source_card_ids,
            "待保存复盘",
        )?;
        let stamp = now();
        if let Some(review_id) = review_id {
            let review = self
                .review_entries
                .iter_mut()
                .find(|item| item.id == review_id)
                .ok_or("复盘不存在")?;
            if review.scope != scope
                || review.period_start != period_start
                || review.period_end != period_end
                || review.project_id != project_id
            {
                return Err("复盘范围、周期和项目创建后不能修改".into());
            }
            review.answers = answers;
            review.source_journal_ids = source_journal_ids;
            review.source_note_ids = source_note_ids;
            review.source_card_ids = source_card_ids;
            review.updated_at = stamp;
            return Ok(review.id.clone());
        }
        if self.review_entries.iter().any(|item| {
            item.scope == scope
                && item.period_start == period_start
                && item.project_id == project_id
        }) {
            return Err("相同范围和周期的复盘已经存在".into());
        }
        let id = new_id("review");
        self.review_entries.push(ReviewEntry {
            id: id.clone(),
            scope,
            period_start,
            period_end,
            project_id,
            prompt_version: "review-v1".into(),
            status: "draft".into(),
            answers,
            source_journal_ids,
            source_note_ids,
            source_card_ids,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    pub fn set_review_status(&mut self, review_id: &str, status: String) -> Result<(), String> {
        require_enum(&status, &["draft", "completed"], "复盘状态")?;
        let review = self
            .review_entries
            .iter_mut()
            .find(|item| item.id == review_id)
            .ok_or("复盘不存在")?;
        review.status = status;
        review.updated_at = now();
        Ok(())
    }

    fn validate_review_entries(&self) -> Result<(), String> {
        let mut unique = HashSet::new();
        for review in &self.review_entries {
            require_enum(&review.scope, &["monthly", "project"], "复盘范围")?;
            if !unique.insert((
                review.scope.as_str(),
                review.period_start.as_str(),
                review.project_id.as_deref(),
            )) {
                return Err(format!("复盘 {} 的范围与周期重复", review.id));
            }
            if review.scope == "monthly" && review.project_id.is_some() {
                return Err(format!("月度复盘 {} 不能绑定项目", review.id));
            }
            if review.scope == "project" {
                self.require_project(
                    review
                        .project_id
                        .as_deref()
                        .ok_or_else(|| format!("项目复盘 {} 缺少项目", review.id))?,
                )?;
            }
            if review.prompt_version != "review-v1" {
                return Err(format!("复盘 {} 的问题版本不受支持", review.id));
            }
            require_enum(&review.status, &["draft", "completed"], "复盘状态")?;
            normalize_review_answers(review.answers.clone())?;
            self.validate_review_links(
                &review.period_start,
                &review.period_end,
                review.project_id.as_deref(),
                &review.source_journal_ids,
                &review.source_note_ids,
                &review.source_card_ids,
                &review.id,
            )?;
            validate_timestamp(&review.created_at, "复盘创建时间")?;
            validate_timestamp(&review.updated_at, "复盘更新时间")?;
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn validate_review_links(
        &self,
        period_start: &str,
        period_end: &str,
        project_id: Option<&str>,
        source_journal_ids: &[String],
        source_note_ids: &[String],
        source_card_ids: &[String],
        review_id: &str,
    ) -> Result<(), String> {
        let start = NaiveDate::parse_from_str(period_start, "%Y-%m-%d")
            .map_err(|_| "复盘开始日期无效".to_string())?;
        let end = NaiveDate::parse_from_str(period_end, "%Y-%m-%d")
            .map_err(|_| "复盘结束日期无效".to_string())?;
        if end < start {
            return Err("复盘结束日期不能早于开始日期".into());
        }
        let journals: HashMap<&str, &JournalEntry> = self
            .journal_entries
            .iter()
            .map(|item| (item.id.as_str(), item))
            .collect();
        validate_unique_references(source_journal_ids, "复盘来源日记")?;
        for journal_id in source_journal_ids {
            let journal = journals
                .get(journal_id.as_str())
                .ok_or_else(|| format!("复盘 {review_id} 引用了不存在的日记"))?;
            if journal.date.as_str() < period_start || journal.date.as_str() > period_end {
                return Err(format!("复盘 {review_id} 的来源日记超出复盘周期"));
            }
        }
        let notes: HashMap<&str, &Note> = self
            .notes
            .iter()
            .map(|item| (item.id.as_str(), item))
            .collect();
        validate_unique_references(source_note_ids, "复盘来源笔记")?;
        for note_id in source_note_ids {
            let note = notes
                .get(note_id.as_str())
                .ok_or_else(|| format!("复盘 {review_id} 引用了不存在的笔记"))?;
            if note.kind != "document"
                || project_id.is_some_and(|project_id| note.project_id != project_id)
            {
                return Err(format!("复盘 {review_id} 的来源笔记范围无效"));
            }
        }
        let cards: HashSet<&str> = self
            .knowledge_cards
            .iter()
            .map(|item| item.id.as_str())
            .collect();
        validate_unique_references(source_card_ids, "复盘来源卡片")?;
        if source_card_ids
            .iter()
            .any(|card_id| !cards.contains(card_id.as_str()))
        {
            return Err(format!("复盘 {review_id} 引用了不存在的正式卡片"));
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_creator_content(
        &mut self,
        content_id: Option<String>,
        project_id: String,
        title: String,
        series: Option<String>,
        theme: Option<String>,
        stage: String,
        sequence_no: Option<u32>,
        manuscript_note_id: Option<String>,
        material_note_ids: Vec<String>,
    ) -> Result<String, String> {
        self.require_project(&project_id)?;
        let title = required(title, "内容标题", 160)?;
        require_enum(
            &stage,
            &["idea", "drafting", "ready", "published", "archived"],
            "创作状态",
        )?;
        if sequence_no == Some(0) {
            return Err("内容期数必须大于 0".into());
        }
        if sequence_no.is_some_and(|number| {
            self.creator_contents.iter().any(|item| {
                item.project_id == project_id
                    && item.sequence_no == Some(number)
                    && content_id.as_deref() != Some(item.id.as_str())
            })
        }) {
            return Err("同一创作项目中的内容期数不能重复".into());
        }
        let mut note_ids = material_note_ids.clone();
        if let Some(note_id) = &manuscript_note_id {
            note_ids.push(note_id.clone());
        }
        self.require_source_notes(&project_id, &note_ids)?;
        validate_unique_references(&material_note_ids, "创作素材笔记")?;
        if manuscript_note_id
            .as_ref()
            .is_some_and(|id| material_note_ids.contains(id))
        {
            return Err("母内容笔记不能同时作为素材笔记".into());
        }
        let series = clean_optional(series, 80)?;
        let theme = clean_optional(theme, 80)?;
        let stamp = now();
        if let Some(content_id) = content_id {
            let content = self
                .creator_contents
                .iter_mut()
                .find(|item| item.id == content_id)
                .ok_or("创作内容不存在")?;
            if content.project_id != project_id {
                return Err("创作内容创建后不能更换项目".into());
            }
            content.title = title;
            content.series = series;
            content.theme = theme;
            content.stage = stage;
            content.sequence_no = sequence_no;
            content.manuscript_note_id = manuscript_note_id;
            content.material_note_ids = material_note_ids;
            content.updated_at = stamp;
            return Ok(content.id.clone());
        }
        let id = new_id("content");
        self.creator_contents.push(CreatorContent {
            id: id.clone(),
            project_id,
            title,
            series,
            theme,
            stage,
            sequence_no,
            manuscript_note_id,
            material_note_ids,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_creator_publication(
        &mut self,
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
    ) -> Result<String, String> {
        let content_index = self
            .creator_contents
            .iter()
            .position(|item| item.id == content_id)
            .ok_or("创作内容不存在")?;
        require_enum(&platform, &["douyin", "xiaohongshu"], "发布平台")?;
        require_enum(&status, &["planned", "published"], "发布状态")?;
        let title = required(title, "平台标题", 160)?;
        let copy = required(copy, "发布文案", 20_000)?;
        let tags = normalize_creator_tags(tags)?;
        validate_deadline(planned_date.as_deref())?;
        if status == "published" {
            validate_timestamp(
                published_at
                    .as_deref()
                    .ok_or("已发布记录必须填写发布时间")?,
                "发布时间",
            )?;
        } else if published_at.is_some() || url.is_some() {
            return Err("待发布计划不能填写发布时间或链接".into());
        }
        let url = clean_optional(url, 2_000)?;
        if url
            .as_deref()
            .is_some_and(|value| !(value.starts_with("https://") || value.starts_with("http://")))
        {
            return Err("发布链接必须以 http:// 或 https:// 开头".into());
        }
        if self.creator_publications.iter().any(|item| {
            item.content_id == content_id
                && item.platform == platform
                && publication_id.as_deref() != Some(item.id.as_str())
        }) {
            return Err("同一母内容每个平台只能保留一个发布版本".into());
        }
        let stamp = now();
        let id = if let Some(publication_id) = publication_id {
            let publication = self
                .creator_publications
                .iter_mut()
                .find(|item| item.id == publication_id)
                .ok_or("发布记录不存在")?;
            if publication.content_id != content_id || publication.platform != platform {
                return Err("发布记录创建后不能更换母内容或平台".into());
            }
            publication.status = status.clone();
            publication.title = title;
            publication.copy = copy;
            publication.tags = tags;
            publication.planned_date = planned_date;
            publication.published_at = published_at;
            publication.url = url;
            publication.updated_at = stamp;
            publication.id.clone()
        } else {
            let id = new_id("publish");
            self.creator_publications.push(CreatorPublication {
                id: id.clone(),
                content_id,
                platform,
                status: status.clone(),
                title,
                copy,
                tags,
                planned_date,
                published_at,
                url,
                created_at: stamp.clone(),
                updated_at: stamp,
            });
            id
        };
        if status == "published" && self.creator_contents[content_index].stage != "archived" {
            self.creator_contents[content_index].stage = "published".into();
            self.creator_contents[content_index].updated_at = now();
        }
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_creator_metric(
        &mut self,
        metric_id: Option<String>,
        publication_id: String,
        captured_date: String,
        views: Option<u64>,
        likes: Option<u64>,
        comments: Option<u64>,
        favorites: Option<u64>,
        shares: Option<u64>,
        followers_gained: Option<i64>,
    ) -> Result<String, String> {
        let publication = self
            .creator_publications
            .iter()
            .find(|item| item.id == publication_id && item.status == "published")
            .ok_or("只有已发布的平台版本可以记录数据")?;
        validate_deadline(Some(&captured_date))?;
        if [views, likes, comments, favorites, shares]
            .into_iter()
            .all(|value| value.is_none())
            && followers_gained.is_none()
        {
            return Err("平台数据至少填写一项".into());
        }
        if let Some(published_at) = &publication.published_at {
            if captured_date.as_str() < &published_at[..10] {
                return Err("数据日期不能早于发布时间".into());
            }
        }
        if self.creator_metrics.iter().any(|item| {
            item.publication_id == publication_id
                && item.captured_date == captured_date
                && metric_id.as_deref() != Some(item.id.as_str())
        }) {
            return Err("同一发布版本同一天只能保留一份数据快照".into());
        }
        let stamp = now();
        if let Some(metric_id) = metric_id {
            let metric = self
                .creator_metrics
                .iter_mut()
                .find(|item| item.id == metric_id)
                .ok_or("平台数据快照不存在")?;
            if metric.publication_id != publication_id || metric.captured_date != captured_date {
                return Err("数据快照创建后不能更换发布版本或日期".into());
            }
            metric.views = views;
            metric.likes = likes;
            metric.comments = comments;
            metric.favorites = favorites;
            metric.shares = shares;
            metric.followers_gained = followers_gained;
            metric.updated_at = stamp;
            return Ok(metric.id.clone());
        }
        let id = new_id("metric");
        self.creator_metrics.push(CreatorMetricSnapshot {
            id: id.clone(),
            publication_id,
            captured_date,
            views,
            likes,
            comments,
            favorites,
            shares,
            followers_gained,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_creator_weekly_review(
        &mut self,
        review_id: Option<String>,
        project_id: String,
        week_start: String,
        week_end: String,
        status: String,
        answers: Vec<String>,
        source_metric_ids: Vec<String>,
        next_action_ids: Vec<String>,
    ) -> Result<String, String> {
        self.require_project(&project_id)?;
        validate_creator_week(&week_start, &week_end)?;
        require_enum(&status, &["draft", "completed"], "创作周复盘状态")?;
        let answers = normalize_creator_review_answers(answers)?;
        self.validate_creator_review_links(
            &project_id,
            &week_start,
            &week_end,
            &source_metric_ids,
            &next_action_ids,
        )?;
        if self.creator_weekly_reviews.iter().any(|item| {
            item.project_id == project_id
                && item.week_start == week_start
                && review_id.as_deref() != Some(item.id.as_str())
        }) {
            return Err("同一项目同一自然周只能保留一篇创作复盘".into());
        }
        let stamp = now();
        if let Some(review_id) = review_id {
            let review = self
                .creator_weekly_reviews
                .iter_mut()
                .find(|item| item.id == review_id)
                .ok_or("创作周复盘不存在")?;
            if review.project_id != project_id
                || review.week_start != week_start
                || review.week_end != week_end
            {
                return Err("创作周复盘的项目和周期创建后不能修改".into());
            }
            review.status = status;
            review.answers = answers;
            review.source_metric_ids = source_metric_ids;
            review.next_action_ids = next_action_ids;
            review.updated_at = stamp;
            return Ok(review.id.clone());
        }
        let id = new_id("creatorreview");
        self.creator_weekly_reviews.push(CreatorWeeklyReview {
            id: id.clone(),
            project_id,
            week_start,
            week_end,
            status,
            answers,
            source_metric_ids,
            next_action_ids,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    fn validate_creator_review_links(
        &self,
        project_id: &str,
        week_start: &str,
        week_end: &str,
        metric_ids: &[String],
        action_ids: &[String],
    ) -> Result<(), String> {
        validate_unique_references(metric_ids, "创作复盘数据来源")?;
        validate_unique_references(action_ids, "创作复盘下周行动")?;
        for metric_id in metric_ids {
            let metric = self
                .creator_metrics
                .iter()
                .find(|item| item.id == *metric_id)
                .ok_or("创作复盘引用了不存在的数据快照")?;
            let publication = self
                .creator_publications
                .iter()
                .find(|item| item.id == metric.publication_id)
                .ok_or("创作复盘数据来源缺少发布记录")?;
            let content = self
                .creator_contents
                .iter()
                .find(|item| item.id == publication.content_id)
                .ok_or("创作复盘数据来源缺少母内容")?;
            if content.project_id != project_id
                || metric.captured_date.as_str() < week_start
                || metric.captured_date.as_str() > week_end
            {
                return Err("创作复盘的数据来源超出项目或自然周范围".into());
            }
        }
        if action_ids.iter().any(|action_id| {
            !self
                .actions
                .iter()
                .any(|item| item.id == *action_id && item.project_id == project_id)
        }) {
            return Err("创作复盘下周行动必须属于当前项目".into());
        }
        Ok(())
    }

    fn validate_creator_workspace(&self) -> Result<(), String> {
        let mut sequence_slots = HashSet::new();
        for content in &self.creator_contents {
            self.require_project(&content.project_id)?;
            required(content.title.clone(), "内容标题", 160)?;
            require_enum(
                &content.stage,
                &["idea", "drafting", "ready", "published", "archived"],
                "创作状态",
            )?;
            if let Some(sequence_no) = content.sequence_no {
                if sequence_no == 0 || !sequence_slots.insert((&content.project_id, sequence_no)) {
                    return Err("创作内容期数无效或重复".into());
                }
            }
            let mut notes = content.material_note_ids.clone();
            if let Some(note_id) = &content.manuscript_note_id {
                notes.push(note_id.clone());
            }
            self.require_source_notes(&content.project_id, &notes)?;
            validate_unique_references(&content.material_note_ids, "创作素材笔记")?;
            if content
                .manuscript_note_id
                .as_ref()
                .is_some_and(|id| content.material_note_ids.contains(id))
            {
                return Err("母内容笔记不能同时作为素材笔记".into());
            }
            validate_timestamp(&content.created_at, "创作内容创建时间")?;
            validate_timestamp(&content.updated_at, "创作内容更新时间")?;
        }
        let content_ids: HashSet<&str> = self
            .creator_contents
            .iter()
            .map(|v| v.id.as_str())
            .collect();
        let mut publication_slots = HashSet::new();
        for publication in &self.creator_publications {
            if !content_ids.contains(publication.content_id.as_str())
                || !publication_slots.insert((&publication.content_id, &publication.platform))
            {
                return Err("创作发布的母内容不存在或平台版本重复".into());
            }
            require_enum(
                &publication.platform,
                &["douyin", "xiaohongshu"],
                "发布平台",
            )?;
            require_enum(&publication.status, &["planned", "published"], "发布状态")?;
            required(publication.title.clone(), "平台标题", 160)?;
            required(publication.copy.clone(), "发布文案", 20_000)?;
            normalize_creator_tags(publication.tags.clone())?;
            validate_deadline(publication.planned_date.as_deref())?;
            if publication.status == "published" {
                validate_timestamp(
                    publication
                        .published_at
                        .as_deref()
                        .ok_or("已发布记录缺少发布时间")?,
                    "发布时间",
                )?;
            } else if publication.published_at.is_some() || publication.url.is_some() {
                return Err("待发布计划不能填写发布时间或链接".into());
            }
            if publication.url.as_deref().is_some_and(|value| {
                !(value.starts_with("https://") || value.starts_with("http://"))
            }) {
                return Err("发布链接必须以 http:// 或 https:// 开头".into());
            }
            validate_timestamp(&publication.created_at, "发布记录创建时间")?;
            validate_timestamp(&publication.updated_at, "发布记录更新时间")?;
        }
        let publication_ids: HashSet<&str> = self
            .creator_publications
            .iter()
            .map(|v| v.id.as_str())
            .collect();
        let mut metric_slots = HashSet::new();
        for metric in &self.creator_metrics {
            let publication = self
                .creator_publications
                .iter()
                .find(|item| item.id == metric.publication_id && item.status == "published");
            if !publication_ids.contains(metric.publication_id.as_str())
                || publication.is_none()
                || !metric_slots.insert((&metric.publication_id, &metric.captured_date))
            {
                return Err("创作数据快照引用无效或日期重复".into());
            }
            validate_deadline(Some(&metric.captured_date))?;
            if [
                metric.views,
                metric.likes,
                metric.comments,
                metric.favorites,
                metric.shares,
            ]
            .into_iter()
            .all(|value| value.is_none())
                && metric.followers_gained.is_none()
            {
                return Err("平台数据至少填写一项".into());
            }
            if publication
                .and_then(|item| item.published_at.as_deref())
                .is_some_and(|published_at| metric.captured_date.as_str() < &published_at[..10])
            {
                return Err("数据日期不能早于发布时间".into());
            }
            validate_timestamp(&metric.created_at, "创作数据创建时间")?;
            validate_timestamp(&metric.updated_at, "创作数据更新时间")?;
        }
        let mut review_slots = HashSet::new();
        for review in &self.creator_weekly_reviews {
            if !review_slots.insert((&review.project_id, &review.week_start)) {
                return Err("同一项目同一自然周只能保留一篇创作复盘".into());
            }
            validate_creator_week(&review.week_start, &review.week_end)?;
            require_enum(&review.status, &["draft", "completed"], "创作周复盘状态")?;
            normalize_creator_review_answers(review.answers.clone())?;
            self.validate_creator_review_links(
                &review.project_id,
                &review.week_start,
                &review.week_end,
                &review.source_metric_ids,
                &review.next_action_ids,
            )?;
            validate_timestamp(&review.created_at, "创作周复盘创建时间")?;
            validate_timestamp(&review.updated_at, "创作周复盘更新时间")?;
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_exam_campaign(
        &mut self,
        campaign_id: Option<String>,
        project_id: String,
        goal_id: Option<String>,
        exam_name: String,
        exam_date: Option<String>,
        current_phase: String,
        primary_module: String,
        status: String,
    ) -> Result<String, String> {
        self.require_project(&project_id)?;
        let exam_name = required(exam_name, "目标考试", 120)?;
        let current_phase = required(current_phase, "当前阶段", 80)?;
        let primary_module = required(primary_module, "当前主攻模块", 80)?;
        require_enum(&status, &["active", "paused", "completed"], "备考状态")?;
        validate_deadline(exam_date.as_deref())?;
        if let Some(goal_id) = &goal_id {
            let goal = self
                .goals
                .iter()
                .find(|item| item.id == *goal_id)
                .ok_or("目标不存在")?;
            if goal.project_id != project_id {
                return Err("备考目标必须属于当前项目".into());
            }
        }
        if self.exam_campaigns.iter().any(|item| {
            item.project_id == project_id && campaign_id.as_deref() != Some(item.id.as_str())
        }) {
            return Err("同一项目只能有一个上岸作战室".into());
        }
        let stamp = now();
        if let Some(campaign_id) = campaign_id {
            let campaign = self
                .exam_campaigns
                .iter_mut()
                .find(|item| item.id == campaign_id)
                .ok_or("备考项目不存在")?;
            if campaign.project_id != project_id {
                return Err("备考项目创建后不能更换所属项目".into());
            }
            campaign.goal_id = goal_id;
            campaign.exam_name = exam_name;
            campaign.exam_date = exam_date;
            campaign.current_phase = current_phase;
            campaign.primary_module = primary_module;
            campaign.status = status;
            campaign.updated_at = stamp;
            return Ok(campaign.id.clone());
        }
        let id = new_id("exam");
        self.exam_campaigns.push(ExamCampaign {
            id: id.clone(),
            project_id,
            goal_id,
            exam_name,
            exam_date,
            current_phase,
            primary_module,
            d1_date: None,
            status,
            created_at: stamp.clone(),
            updated_at: stamp.clone(),
        });
        for (sort_order, name, module, goal, entry, completion) in [
            (
                0,
                "恢复启动",
                "资料分析",
                "建立真实学习基线",
                "完成第一次有效训练",
                "5个学习日、12小时、60道资料分析题和2次诊断",
            ),
            (
                1,
                "基础重建",
                "资料分析 / 判断推理 / 数量关系",
                "重建高收益模块基础",
                "恢复阶段门槛达成",
                "各主模块完成阶段小测",
            ),
            (
                2,
                "专项训练",
                "全模块",
                "稳定刷题与错题重做",
                "基础重建完成",
                "核心模块不计时正确率达到既定标准",
            ),
            (
                3,
                "限时模考",
                "套题与申论",
                "建立限时作答和复盘节奏",
                "专项训练完成",
                "形成稳定模考记录与阶段调整",
            ),
        ] {
            self.exam_phase_plans.push(ExamPhasePlan {
                id: new_id("phase"),
                campaign_id: id.clone(),
                name: name.into(),
                sort_order,
                status: if sort_order == 0 {
                    "active".into()
                } else {
                    "planned".into()
                },
                primary_module: module.into(),
                goal: goal.into(),
                entry_criteria: entry.into(),
                completion_criteria: completion.into(),
                start_date: None,
                end_date: None,
                created_at: stamp.clone(),
                updated_at: stamp.clone(),
            });
        }
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_exam_phase_plan(
        &mut self,
        phase_id: String,
        name: String,
        status: String,
        primary_module: String,
        goal: String,
        entry_criteria: String,
        completion_criteria: String,
        start_date: Option<String>,
        end_date: Option<String>,
    ) -> Result<(), String> {
        require_enum(&status, &["planned", "active", "completed"], "阶段状态")?;
        validate_date_range(start_date.as_deref(), end_date.as_deref(), "阶段计划")?;
        let phase = self
            .exam_phase_plans
            .iter_mut()
            .find(|item| item.id == phase_id)
            .ok_or("备考阶段不存在")?;
        phase.name = required(name, "阶段名称", 80)?;
        phase.status = status;
        phase.primary_module = required(primary_module, "阶段主攻模块", 160)?;
        phase.goal = required(goal, "阶段目标", 500)?;
        phase.entry_criteria = required(entry_criteria, "进入条件", 500)?;
        phase.completion_criteria = required(completion_criteria, "完成条件", 500)?;
        phase.start_date = start_date;
        phase.end_date = end_date;
        phase.updated_at = now();
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_exam_training(
        &mut self,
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
    ) -> Result<String, String> {
        validate_deadline(Some(&date))?;
        require_enum(
            &mode,
            &["standard", "busy", "minimum", "launch"],
            "训练档位",
        )?;
        if duration_minutes == 0 || duration_minutes > 1440 {
            return Err("训练时长必须为 1—1440 分钟".into());
        }
        if correct_count > question_count || reviewed_mistake_count > question_count {
            return Err("正确题数或复盘错题数不能超过总题量".into());
        }
        let module = required(module, "训练模块", 80)?;
        let submodule = clean_optional(submodule, 80)?;
        let bottleneck = clean_optional(bottleneck, 500)?;
        let campaign = self
            .exam_campaigns
            .iter()
            .find(|item| item.id == campaign_id && item.status != "completed")
            .ok_or("有效备考项目不存在")?
            .clone();
        if let Some(note_id) = &note_id {
            self.require_source_notes(&campaign.project_id, std::slice::from_ref(note_id))?;
        }
        let title = format!(
            "{} · {}训练",
            module,
            match mode.as_str() {
                "standard" => "标准",
                "busy" => "忙碌",
                "minimum" => "最低",
                _ => "5分钟启动",
            }
        );
        let action_id = self.create_action(
            campaign.project_id.clone(),
            campaign.goal_id.clone(),
            title.clone(),
            note_id.clone().into_iter().collect(),
        )?;
        self.schedule_action(&action_id, Some(date.clone()), None)?;
        let time_session_id = self.record_time_session(
            title,
            Some(action_id.clone()),
            None,
            Some(campaign.project_id.clone()),
            date.clone(),
            None,
            None,
            Some(duration_minutes),
            "approximate".into(),
            "manual".into(),
            bottleneck.clone(),
        )?;
        self.set_action_status(&action_id, "completed".into())?;
        let stamp = now();
        let id = new_id("training");
        self.exam_trainings.push(ExamTraining {
            id: id.clone(),
            campaign_id: campaign_id.clone(),
            action_id,
            time_session_id,
            date: date.clone(),
            module,
            submodule,
            mode: mode.clone(),
            duration_minutes,
            question_count,
            correct_count,
            reviewed_mistake_count,
            bottleneck,
            note_id,
            created_at: stamp.clone(),
            updated_at: stamp.clone(),
        });
        if mode != "launch" {
            let campaign = self
                .exam_campaigns
                .iter_mut()
                .find(|item| item.id == campaign_id)
                .ok_or("备考项目不存在")?;
            if campaign.d1_date.is_none() {
                campaign.d1_date = Some(date);
            }
            campaign.updated_at = stamp;
        }
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_exam_mistake(
        &mut self,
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
    ) -> Result<String, String> {
        require_enum(&status, &["pending", "redo", "mastered"], "错题状态")?;
        validate_deadline(redo_date.as_deref())?;
        let campaign = self
            .exam_campaigns
            .iter()
            .find(|item| item.id == campaign_id)
            .ok_or("备考项目不存在")?;
        if !self
            .exam_trainings
            .iter()
            .any(|item| item.id == training_id && item.campaign_id == campaign_id)
        {
            return Err("错题必须关联当前备考项目的训练记录".into());
        }
        if let Some(note_id) = &note_id {
            self.require_source_notes(&campaign.project_id, std::slice::from_ref(note_id))?;
        }
        let module = required(module, "错题模块", 80)?;
        let question_ref = required(question_ref, "题目标识", 200)?;
        let error_cause = required(error_cause, "错误原因", 2_000)?;
        let correct_method = required(correct_method, "正确方法", 2_000)?;
        let stamp = now();
        if let Some(mistake_id) = mistake_id {
            let item = self
                .exam_mistakes
                .iter_mut()
                .find(|item| item.id == mistake_id)
                .ok_or("错题不存在")?;
            if item.campaign_id != campaign_id || item.training_id != training_id {
                return Err("错题创建后不能更换备考项目或训练来源".into());
            }
            item.module = module;
            item.question_ref = question_ref;
            item.error_cause = error_cause;
            item.correct_method = correct_method;
            item.status = status;
            item.redo_date = redo_date;
            item.note_id = note_id;
            item.updated_at = stamp;
            return Ok(item.id.clone());
        }
        let id = new_id("mistake");
        self.exam_mistakes.push(ExamMistake {
            id: id.clone(),
            campaign_id,
            training_id,
            module,
            question_ref,
            error_cause,
            correct_method,
            status,
            redo_date,
            note_id,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_exam_mock_exam(
        &mut self,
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
    ) -> Result<String, String> {
        let campaign = self
            .exam_campaigns
            .iter()
            .find(|item| item.id == campaign_id)
            .ok_or("备考项目不存在")?;
        validate_deadline(Some(&date))?;
        if duration_minutes == 0
            || duration_minutes > 1440
            || question_count == 0
            || correct_count > question_count
        {
            return Err("模考时长或题量无效".into());
        }
        if score.is_some_and(|v| !v.is_finite() || !(0.0..=1000.0).contains(&v)) {
            return Err("模考分数无效".into());
        }
        validate_unique_references(&next_action_ids, "模考后续行动")?;
        if next_action_ids.iter().any(|id| {
            !self
                .actions
                .iter()
                .any(|a| a.id == *id && a.project_id == campaign.project_id)
        }) {
            return Err("模考后续行动必须属于当前项目".into());
        }
        let name = required(name, "模考名称", 120)?;
        let section_summary = required(section_summary, "模考分项复盘", 10_000)?;
        let stamp = now();
        if let Some(mock_exam_id) = mock_exam_id {
            let item = self
                .exam_mock_exams
                .iter_mut()
                .find(|i| i.id == mock_exam_id)
                .ok_or("模考记录不存在")?;
            if item.campaign_id != campaign_id {
                return Err("模考记录创建后不能更换备考项目".into());
            }
            item.name = name;
            item.date = date;
            item.duration_minutes = duration_minutes;
            item.question_count = question_count;
            item.correct_count = correct_count;
            item.score = score;
            item.section_summary = section_summary;
            item.next_action_ids = next_action_ids;
            item.updated_at = stamp;
            return Ok(item.id.clone());
        }
        let id = new_id("mock");
        self.exam_mock_exams.push(ExamMockExam {
            id: id.clone(),
            campaign_id,
            name,
            date,
            duration_minutes,
            question_count,
            correct_count,
            score,
            section_summary,
            next_action_ids,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_exam_review(
        &mut self,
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
    ) -> Result<String, String> {
        let campaign = self
            .exam_campaigns
            .iter()
            .find(|i| i.id == campaign_id)
            .ok_or("备考项目不存在")?;
        require_enum(&scope, &["weekly", "phase"], "备考复盘范围")?;
        require_enum(&status, &["draft", "completed"], "备考复盘状态")?;
        validate_date_range(Some(&period_start), Some(&period_end), "备考复盘")?;
        if scope == "weekly" {
            validate_creator_week(&period_start, &period_end)?;
        }
        let answers = normalize_review_answers(answers)?;
        for (ids, label) in [
            (&source_training_ids, "训练来源"),
            (&source_mistake_ids, "错题来源"),
            (&source_mock_exam_ids, "模考来源"),
            (&next_action_ids, "下周行动"),
        ] {
            validate_unique_references(ids, label)?;
        }
        if source_training_ids.iter().any(|id| {
            !self.exam_trainings.iter().any(|i| {
                i.id == *id
                    && i.campaign_id == campaign_id
                    && i.date >= period_start
                    && i.date <= period_end
            })
        }) {
            return Err("备考复盘训练来源超出项目或周期".into());
        }
        if source_mistake_ids.iter().any(|id| {
            !self
                .exam_mistakes
                .iter()
                .any(|i| i.id == *id && i.campaign_id == campaign_id)
        }) || source_mock_exam_ids.iter().any(|id| {
            !self.exam_mock_exams.iter().any(|i| {
                i.id == *id
                    && i.campaign_id == campaign_id
                    && i.date >= period_start
                    && i.date <= period_end
            })
        }) {
            return Err("备考复盘证据超出当前备考项目".into());
        }
        if next_action_ids.iter().any(|id| {
            !self
                .actions
                .iter()
                .any(|i| i.id == *id && i.project_id == campaign.project_id)
        }) {
            return Err("备考复盘行动必须属于当前项目".into());
        }
        if self.exam_reviews.iter().any(|i| {
            i.campaign_id == campaign_id
                && i.scope == scope
                && i.period_start == period_start
                && review_id.as_deref() != Some(i.id.as_str())
        }) {
            return Err("同一备考项目同一周期只能保留一篇复盘".into());
        }
        let stamp = now();
        if let Some(review_id) = review_id {
            let item = self
                .exam_reviews
                .iter_mut()
                .find(|i| i.id == review_id)
                .ok_or("备考复盘不存在")?;
            if item.campaign_id != campaign_id
                || item.scope != scope
                || item.period_start != period_start
                || item.period_end != period_end
            {
                return Err("备考复盘创建后不能更换范围或周期".into());
            }
            item.status = status;
            item.answers = answers;
            item.source_training_ids = source_training_ids;
            item.source_mistake_ids = source_mistake_ids;
            item.source_mock_exam_ids = source_mock_exam_ids;
            item.next_action_ids = next_action_ids;
            item.updated_at = stamp;
            return Ok(item.id.clone());
        }
        let id = new_id("examreview");
        self.exam_reviews.push(ExamReview {
            id: id.clone(),
            campaign_id,
            scope,
            period_start,
            period_end,
            status,
            answers,
            source_training_ids,
            source_mistake_ids,
            source_mock_exam_ids,
            next_action_ids,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    fn validate_exam_workspace(&self) -> Result<(), String> {
        let mut projects = HashSet::new();
        for item in &self.exam_campaigns {
            self.require_project(&item.project_id)?;
            if !projects.insert(item.project_id.as_str()) {
                return Err("同一项目只能有一个上岸作战室".into());
            }
            required(item.exam_name.clone(), "目标考试", 120)?;
            required(item.current_phase.clone(), "当前阶段", 80)?;
            required(item.primary_module.clone(), "当前主攻模块", 80)?;
            require_enum(&item.status, &["active", "paused", "completed"], "备考状态")?;
            validate_deadline(item.exam_date.as_deref())?;
            validate_deadline(item.d1_date.as_deref())?;
            validate_timestamp(&item.created_at, "备考项目创建时间")?;
            validate_timestamp(&item.updated_at, "备考项目更新时间")?;
        }
        for phase in &self.exam_phase_plans {
            if !self
                .exam_campaigns
                .iter()
                .any(|i| i.id == phase.campaign_id)
            {
                return Err("备考阶段引用了不存在的备考项目".into());
            }
            require_enum(
                &phase.status,
                &["planned", "active", "completed"],
                "阶段状态",
            )?;
            validate_date_range(
                phase.start_date.as_deref(),
                phase.end_date.as_deref(),
                "阶段计划",
            )?;
        }
        for training in &self.exam_trainings {
            let campaign = self
                .exam_campaigns
                .iter()
                .find(|i| i.id == training.campaign_id)
                .ok_or("训练引用了不存在的备考项目")?;
            if !self.actions.iter().any(|i| {
                i.id == training.action_id
                    && i.project_id == campaign.project_id
                    && i.status == "completed"
            }) || !self.time_sessions.iter().any(|i| {
                i.id == training.time_session_id
                    && i.action_id.as_deref() == Some(training.action_id.as_str())
            }) {
                return Err("训练记录缺少已完成行动或实际时间".into());
            }
            validate_deadline(Some(&training.date))?;
            require_enum(
                &training.mode,
                &["standard", "busy", "minimum", "launch"],
                "训练档位",
            )?;
            if training.duration_minutes == 0
                || training.correct_count > training.question_count
                || training.reviewed_mistake_count > training.question_count
            {
                return Err("训练题量或时长无效".into());
            }
        }
        for mistake in &self.exam_mistakes {
            if !self
                .exam_trainings
                .iter()
                .any(|i| i.id == mistake.training_id && i.campaign_id == mistake.campaign_id)
            {
                return Err("错题训练来源无效".into());
            }
            require_enum(
                &mistake.status,
                &["pending", "redo", "mastered"],
                "错题状态",
            )?;
            validate_deadline(mistake.redo_date.as_deref())?;
        }
        for mock_exam in &self.exam_mock_exams {
            if !self
                .exam_campaigns
                .iter()
                .any(|i| i.id == mock_exam.campaign_id)
                || mock_exam.duration_minutes == 0
                || mock_exam.question_count == 0
                || mock_exam.correct_count > mock_exam.question_count
            {
                return Err("模考记录无效".into());
            }
            validate_deadline(Some(&mock_exam.date))?;
        }
        for review in &self.exam_reviews {
            if !self
                .exam_campaigns
                .iter()
                .any(|i| i.id == review.campaign_id)
            {
                return Err("备考复盘引用了不存在的备考项目".into());
            }
            require_enum(&review.scope, &["weekly", "phase"], "备考复盘范围")?;
            require_enum(&review.status, &["draft", "completed"], "备考复盘状态")?;
            normalize_review_answers(review.answers.clone())?;
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_beauty_profile(
        &mut self,
        profile_id: Option<String>,
        project_id: String,
        goal_id: Option<String>,
        target_weight_kg: f64,
        current_theme: String,
        current_stage: String,
        status: String,
    ) -> Result<String, String> {
        self.require_project(&project_id)?;
        if !target_weight_kg.is_finite() || !(20.0..=300.0).contains(&target_weight_kg) {
            return Err("目标体重必须为 20—300 kg".into());
        }
        let current_theme = required(current_theme, "当前训练主题", 120)?;
        let current_stage = required(current_stage, "当前阶段", 80)?;
        require_enum(&status, &["active", "paused", "completed"], "健康档案状态")?;
        if let Some(goal_id) = &goal_id {
            let goal = self
                .goals
                .iter()
                .find(|item| item.id == *goal_id)
                .ok_or("目标不存在")?;
            if goal.project_id != project_id {
                return Err("体重目标必须属于当前健康项目".into());
            }
        }
        if self.beauty_profiles.iter().any(|item| {
            item.project_id == project_id && profile_id.as_deref() != Some(item.id.as_str())
        }) {
            return Err("同一项目只能有一个变美训练营".into());
        }
        let stamp = now();
        if let Some(profile_id) = profile_id {
            let profile = self
                .beauty_profiles
                .iter_mut()
                .find(|item| item.id == profile_id)
                .ok_or("健康档案不存在")?;
            if profile.project_id != project_id {
                return Err("健康档案创建后不能更换所属项目".into());
            }
            profile.goal_id = goal_id;
            profile.target_weight_kg = target_weight_kg;
            profile.current_theme = current_theme;
            profile.current_stage = current_stage;
            profile.status = status;
            profile.updated_at = stamp;
            return Ok(profile.id.clone());
        }
        let id = new_id("beauty");
        self.beauty_profiles.push(BeautyProfile {
            id: id.clone(),
            project_id,
            goal_id,
            target_weight_kg,
            current_theme,
            current_stage,
            status,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_weight_entry(
        &mut self,
        entry_id: Option<String>,
        profile_id: String,
        date: String,
        weight_kg: f64,
        appetite: Option<u8>,
        energy: Option<u8>,
        note: Option<String>,
    ) -> Result<String, String> {
        if !self
            .beauty_profiles
            .iter()
            .any(|item| item.id == profile_id)
        {
            return Err("健康档案不存在".into());
        }
        validate_deadline(Some(&date))?;
        if !weight_kg.is_finite() || !(20.0..=300.0).contains(&weight_kg) {
            return Err("体重必须为 20—300 kg".into());
        }
        for (value, label) in [(appetite, "食欲"), (energy, "精力")] {
            if value.is_some_and(|value| !(1..=5).contains(&value)) {
                return Err(format!("{label}必须为 1—5"));
            }
        }
        if self.weight_entries.iter().any(|item| {
            item.profile_id == profile_id
                && item.date == date
                && entry_id.as_deref() != Some(item.id.as_str())
        }) {
            return Err("同一天只能保留一条体重记录".into());
        }
        let note = clean_optional(note, 1_000)?;
        let stamp = now();
        if let Some(entry_id) = entry_id {
            let entry = self
                .weight_entries
                .iter_mut()
                .find(|item| item.id == entry_id)
                .ok_or("体重记录不存在")?;
            if entry.profile_id != profile_id {
                return Err("体重记录创建后不能更换健康档案".into());
            }
            entry.date = date;
            entry.weight_kg = weight_kg;
            entry.appetite = appetite;
            entry.energy = energy;
            entry.note = note;
            entry.updated_at = stamp;
            return Ok(entry.id.clone());
        }
        let id = new_id("weight");
        self.weight_entries.push(WeightEntry {
            id: id.clone(),
            profile_id,
            date,
            weight_kg,
            appetite,
            energy,
            note,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_posture_item(
        &mut self,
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
    ) -> Result<String, String> {
        if !self
            .beauty_profiles
            .iter()
            .any(|item| item.id == profile_id)
        {
            return Err("健康档案不存在".into());
        }
        require_enum(
            &status,
            &["active", "observing", "resolved"],
            "体态项目状态",
        )?;
        validate_date_range(
            assessment_date.as_deref(),
            next_review_date.as_deref(),
            "体态复查",
        )?;
        let name = required(name, "体态项目", 80)?;
        let current_stage = required(current_stage, "当前阶段", 120)?;
        let plan = required(plan, "调整方案", 4_000)?;
        let frequency = required(frequency, "训练频率", 120)?;
        let subjective = clean_optional(subjective, 2_000)?;
        let professional_note = clean_optional(professional_note, 4_000)?;
        let stamp = now();
        if let Some(item_id) = item_id {
            let item = self
                .posture_items
                .iter_mut()
                .find(|item| item.id == item_id)
                .ok_or("体态项目不存在")?;
            if item.profile_id != profile_id {
                return Err("体态项目创建后不能更换健康档案".into());
            }
            item.name = name;
            item.status = status;
            item.current_stage = current_stage;
            item.plan = plan;
            item.frequency = frequency;
            item.subjective = subjective;
            item.professional_note = professional_note;
            item.assessment_date = assessment_date;
            item.next_review_date = next_review_date;
            item.updated_at = stamp;
            return Ok(item.id.clone());
        }
        let id = new_id("posture");
        self.posture_items.push(PostureItem {
            id: id.clone(),
            profile_id,
            name,
            status,
            current_stage,
            plan,
            frequency,
            subjective,
            professional_note,
            assessment_date,
            next_review_date,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_beauty_training(
        &mut self,
        profile_id: String,
        date: String,
        kind: String,
        theme: String,
        duration_minutes: u32,
        intensity: Option<u8>,
        subjective: Option<String>,
        note_id: Option<String>,
    ) -> Result<String, String> {
        validate_deadline(Some(&date))?;
        require_enum(
            &kind,
            &["posture", "fitness", "badminton", "recovery"],
            "训练类型",
        )?;
        if duration_minutes == 0 || duration_minutes > 1440 {
            return Err("训练时长必须为 1—1440 分钟".into());
        }
        if intensity.is_some_and(|value| !(1..=5).contains(&value)) {
            return Err("训练强度必须为 1—5".into());
        }
        let profile = self
            .beauty_profiles
            .iter()
            .find(|item| item.id == profile_id && item.status != "completed")
            .ok_or("有效健康档案不存在")?
            .clone();
        if let Some(note_id) = &note_id {
            self.require_source_notes(&profile.project_id, std::slice::from_ref(note_id))?;
        }
        let theme = required(theme, "训练主题", 160)?;
        let subjective = clean_optional(subjective, 1_000)?;
        let title = format!(
            "{} · {}",
            match kind.as_str() {
                "posture" => "体态训练",
                "fitness" => "健身",
                "badminton" => "羽毛球",
                _ => "恢复训练",
            },
            theme
        );
        let action_id = self.create_action(
            profile.project_id.clone(),
            profile.goal_id.clone(),
            title.clone(),
            note_id.clone().into_iter().collect(),
        )?;
        self.schedule_action(&action_id, Some(date.clone()), None)?;
        let time_session_id = self.record_time_session(
            title,
            Some(action_id.clone()),
            None,
            Some(profile.project_id),
            date.clone(),
            None,
            None,
            Some(duration_minutes),
            "approximate".into(),
            "manual".into(),
            subjective.clone(),
        )?;
        self.set_action_status(&action_id, "completed".into())?;
        let stamp = now();
        let id = new_id("beautytraining");
        self.beauty_trainings.push(BeautyTraining {
            id: id.clone(),
            profile_id,
            action_id,
            time_session_id,
            date,
            kind,
            theme,
            duration_minutes,
            intensity,
            subjective,
            note_id,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_health_photo(
        &mut self,
        profile_id: String,
        attachment_id: String,
        date: String,
        stage: String,
        view: String,
        weight_kg: Option<f64>,
        observation: Option<String>,
    ) -> Result<String, String> {
        let profile = self
            .beauty_profiles
            .iter()
            .find(|item| item.id == profile_id)
            .ok_or("健康档案不存在")?;
        let attachment = self
            .attachments
            .iter()
            .find(|item| item.id == attachment_id)
            .ok_or("照片附件不存在")?;
        if attachment.project_id != profile.project_id
            || !attachment
                .media_type
                .as_deref()
                .is_some_and(|value| value.starts_with("image/"))
        {
            return Err("健康照片必须是当前项目的图片附件".into());
        }
        validate_deadline(Some(&date))?;
        require_enum(&view, &["front", "side", "back", "detail"], "照片视角")?;
        if weight_kg.is_some_and(|value| !value.is_finite() || !(20.0..=300.0).contains(&value)) {
            return Err("照片体重必须为 20—300 kg".into());
        }
        let stage = required(stage, "照片阶段", 80)?;
        let observation = clean_optional(observation, 1_000)?;
        let stamp = now();
        let id = new_id("healthphoto");
        self.health_photos.push(HealthPhoto {
            id: id.clone(),
            profile_id,
            attachment_id,
            date,
            stage,
            view,
            weight_kg,
            observation,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_beauty_review(
        &mut self,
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
    ) -> Result<String, String> {
        let profile = self
            .beauty_profiles
            .iter()
            .find(|item| item.id == profile_id)
            .ok_or("健康档案不存在")?;
        validate_creator_week(&period_start, &period_end)?;
        require_enum(&status, &["draft", "completed"], "健康复盘状态")?;
        let answers = normalize_review_answers(answers)?;
        for (ids, label) in [
            (&source_weight_entry_ids, "体重来源"),
            (&source_training_ids, "训练来源"),
            (&source_photo_ids, "照片来源"),
            (&next_action_ids, "下周行动"),
        ] {
            validate_unique_references(ids, label)?;
        }
        if source_weight_entry_ids.iter().any(|id| {
            !self.weight_entries.iter().any(|item| {
                item.id == *id
                    && item.profile_id == profile_id
                    && item.date >= period_start
                    && item.date <= period_end
            })
        }) || source_training_ids.iter().any(|id| {
            !self.beauty_trainings.iter().any(|item| {
                item.id == *id
                    && item.profile_id == profile_id
                    && item.date >= period_start
                    && item.date <= period_end
            })
        }) || source_photo_ids.iter().any(|id| {
            !self.health_photos.iter().any(|item| {
                item.id == *id
                    && item.profile_id == profile_id
                    && item.date >= period_start
                    && item.date <= period_end
            })
        }) {
            return Err("健康复盘证据超出当前项目或自然周".into());
        }
        if next_action_ids.iter().any(|id| {
            !self
                .actions
                .iter()
                .any(|item| item.id == *id && item.project_id == profile.project_id)
        }) {
            return Err("健康复盘行动必须属于当前项目".into());
        }
        if self.beauty_reviews.iter().any(|item| {
            item.profile_id == profile_id
                && item.period_start == period_start
                && review_id.as_deref() != Some(item.id.as_str())
        }) {
            return Err("同一健康项目同一自然周只能保留一篇复盘".into());
        }
        let stamp = now();
        if let Some(review_id) = review_id {
            let item = self
                .beauty_reviews
                .iter_mut()
                .find(|item| item.id == review_id)
                .ok_or("健康复盘不存在")?;
            if item.profile_id != profile_id
                || item.period_start != period_start
                || item.period_end != period_end
            {
                return Err("健康复盘创建后不能更换周期".into());
            }
            item.status = status;
            item.answers = answers;
            item.source_weight_entry_ids = source_weight_entry_ids;
            item.source_training_ids = source_training_ids;
            item.source_photo_ids = source_photo_ids;
            item.next_action_ids = next_action_ids;
            item.updated_at = stamp;
            return Ok(item.id.clone());
        }
        let id = new_id("beautyreview");
        self.beauty_reviews.push(BeautyReview {
            id: id.clone(),
            profile_id,
            period_start,
            period_end,
            status,
            answers,
            source_weight_entry_ids,
            source_training_ids,
            source_photo_ids,
            next_action_ids,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    fn validate_beauty_workspace(&self) -> Result<(), String> {
        let mut projects = HashSet::new();
        for profile in &self.beauty_profiles {
            self.require_project(&profile.project_id)?;
            if !projects.insert(profile.project_id.as_str()) {
                return Err("同一项目只能有一个变美训练营".into());
            }
            if !profile.target_weight_kg.is_finite()
                || !(20.0..=300.0).contains(&profile.target_weight_kg)
            {
                return Err("健康目标体重无效".into());
            }
            require_enum(
                &profile.status,
                &["active", "paused", "completed"],
                "健康档案状态",
            )?;
        }
        let mut weight_slots = HashSet::new();
        for entry in &self.weight_entries {
            if !self
                .beauty_profiles
                .iter()
                .any(|item| item.id == entry.profile_id)
                || !entry.weight_kg.is_finite()
                || !(20.0..=300.0).contains(&entry.weight_kg)
                || !weight_slots.insert((&entry.profile_id, &entry.date))
            {
                return Err("体重记录无效或重复".into());
            }
            validate_deadline(Some(&entry.date))?;
        }
        for item in &self.posture_items {
            if !self
                .beauty_profiles
                .iter()
                .any(|profile| profile.id == item.profile_id)
            {
                return Err("体态项目引用无效".into());
            }
            require_enum(
                &item.status,
                &["active", "observing", "resolved"],
                "体态项目状态",
            )?;
            validate_date_range(
                item.assessment_date.as_deref(),
                item.next_review_date.as_deref(),
                "体态复查",
            )?;
        }
        for training in &self.beauty_trainings {
            let profile = self
                .beauty_profiles
                .iter()
                .find(|item| item.id == training.profile_id)
                .ok_or("健康训练引用无效")?;
            if !self.actions.iter().any(|item| {
                item.id == training.action_id
                    && item.project_id == profile.project_id
                    && item.status == "completed"
            }) || !self.time_sessions.iter().any(|item| {
                item.id == training.time_session_id
                    && item.action_id.as_deref() == Some(training.action_id.as_str())
            }) {
                return Err("健康训练缺少已完成行动或实际时间".into());
            }
            require_enum(
                &training.kind,
                &["posture", "fitness", "badminton", "recovery"],
                "训练类型",
            )?;
        }
        for photo in &self.health_photos {
            let profile = self
                .beauty_profiles
                .iter()
                .find(|item| item.id == photo.profile_id)
                .ok_or("健康照片引用无效")?;
            if !self.attachments.iter().any(|item| {
                item.id == photo.attachment_id
                    && item.project_id == profile.project_id
                    && item
                        .media_type
                        .as_deref()
                        .is_some_and(|value| value.starts_with("image/"))
            }) {
                return Err("健康照片附件无效".into());
            }
            require_enum(
                &photo.view,
                &["front", "side", "back", "detail"],
                "照片视角",
            )?;
        }
        let mut review_slots = HashSet::new();
        for review in &self.beauty_reviews {
            if !review_slots.insert((&review.profile_id, &review.period_start)) {
                return Err("健康复盘周期重复".into());
            }
            validate_creator_week(&review.period_start, &review.period_end)?;
            require_enum(&review.status, &["draft", "completed"], "健康复盘状态")?;
            normalize_review_answers(review.answers.clone())?;
        }
        Ok(())
    }

    pub fn create_card_candidate(
        &mut self,
        source_journal_id: String,
        source_prompt_index: u8,
        source_excerpt: String,
        card_type: String,
        title: String,
        content: String,
    ) -> Result<String, String> {
        let journal = self
            .journal_entries
            .iter()
            .find(|item| item.id == source_journal_id)
            .ok_or("来源日记不存在")?;
        let answer = journal
            .answers
            .get(source_prompt_index as usize)
            .ok_or("来源问题序号必须为 0—6")?;
        let source_excerpt = required(source_excerpt, "来源摘录", 10_000)?;
        if !answer.contains(&source_excerpt) {
            return Err("来源摘录必须完整存在于对应日记回答中".into());
        }
        validate_card_type(&card_type)?;
        let title = required(title, "候选标题", 120)?;
        let content = required(content, "候选正文", 20_000)?;
        let stamp = now();
        let id = new_id("candidate");
        self.card_candidates.push(CardCandidate {
            id: id.clone(),
            source_journal_id,
            source_prompt_index,
            source_excerpt,
            r#type: card_type,
            title,
            content,
            status: "pending".into(),
            rejection_reason: None,
            formal_card_id: None,
            reviewed_at: None,
            created_at: stamp.clone(),
            updated_at: stamp,
        });
        Ok(id)
    }

    pub fn update_card_candidate(
        &mut self,
        candidate_id: &str,
        card_type: String,
        title: String,
        content: String,
    ) -> Result<(), String> {
        validate_card_type(&card_type)?;
        let title = required(title, "候选标题", 120)?;
        let content = required(content, "候选正文", 20_000)?;
        let candidate = self
            .card_candidates
            .iter_mut()
            .find(|item| item.id == candidate_id)
            .ok_or("候选卡片不存在")?;
        if candidate.status != "pending" {
            return Err("只有待确认候选可以编辑".into());
        }
        candidate.r#type = card_type;
        candidate.title = title;
        candidate.content = content;
        candidate.updated_at = now();
        Ok(())
    }

    pub fn review_card_candidate(
        &mut self,
        candidate_id: &str,
        decision: String,
        rejection_reason: Option<String>,
    ) -> Result<Option<String>, String> {
        require_enum(&decision, &["accept", "reject"], "候选审核决定")?;
        let index = self
            .card_candidates
            .iter()
            .position(|item| item.id == candidate_id)
            .ok_or("候选卡片不存在")?;
        if self.card_candidates[index].status != "pending" {
            return Err("候选卡片已经审核".into());
        }
        let stamp = now();
        if decision == "reject" {
            self.card_candidates[index].status = "rejected".into();
            self.card_candidates[index].rejection_reason = clean_optional(rejection_reason, 500)?;
            self.card_candidates[index].reviewed_at = Some(stamp.clone());
            self.card_candidates[index].updated_at = stamp;
            return Ok(None);
        }
        if rejection_reason.is_some() {
            return Err("接受候选时不能填写拒绝原因".into());
        }
        let candidate = self.card_candidates[index].clone();
        let card_id = new_id("card");
        self.knowledge_cards.push(KnowledgeCard {
            id: card_id.clone(),
            r#type: candidate.r#type,
            title: candidate.title,
            summary: None,
            content: candidate.content,
            source_candidate_id: candidate.id.clone(),
            source_journal_id: candidate.source_journal_id,
            source_excerpt: candidate.source_excerpt,
            evidence: None,
            applicable_scenario: None,
            boundary: None,
            status: "active".into(),
            created_at: stamp.clone(),
            updated_at: stamp.clone(),
        });
        self.card_candidates[index].status = "accepted".into();
        self.card_candidates[index].formal_card_id = Some(card_id.clone());
        self.card_candidates[index].reviewed_at = Some(stamp.clone());
        self.card_candidates[index].updated_at = stamp;
        Ok(Some(card_id))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_knowledge_card(
        &mut self,
        card_id: &str,
        card_type: String,
        title: String,
        summary: Option<String>,
        content: String,
        evidence: Option<String>,
        applicable_scenario: Option<String>,
        boundary: Option<String>,
        status: String,
    ) -> Result<(), String> {
        validate_card_type(&card_type)?;
        let title = required(title, "卡片标题", 120)?;
        let content = required(content, "卡片正文", 20_000)?;
        require_enum(&status, &["active", "archived"], "正式卡片状态")?;
        let card = self
            .knowledge_cards
            .iter_mut()
            .find(|item| item.id == card_id)
            .ok_or("正式卡片不存在")?;
        if card.r#type != card_type {
            return Err("正式入库后不能修改卡片类型；请在候选审核阶段确认类型".into());
        }
        card.title = title;
        card.summary = clean_optional(summary, 300)?;
        card.content = content;
        card.evidence = clean_optional(evidence, 5_000)?;
        card.applicable_scenario = clean_optional(applicable_scenario, 2_000)?;
        card.boundary = clean_optional(boundary, 2_000)?;
        card.status = status;
        card.updated_at = now();
        Ok(())
    }

    fn validate_cards(&self) -> Result<(), String> {
        let journals: HashSet<&str> = self
            .journal_entries
            .iter()
            .map(|item| item.id.as_str())
            .collect();
        let candidates: HashMap<&str, &CardCandidate> = self
            .card_candidates
            .iter()
            .map(|item| (item.id.as_str(), item))
            .collect();
        let cards: HashMap<&str, &KnowledgeCard> = self
            .knowledge_cards
            .iter()
            .map(|item| (item.id.as_str(), item))
            .collect();
        for candidate in &self.card_candidates {
            let journal = self
                .journal_entries
                .iter()
                .find(|item| item.id == candidate.source_journal_id)
                .ok_or_else(|| format!("候选卡片 {} 的来源日记不存在", candidate.id))?;
            let answer = journal
                .answers
                .get(candidate.source_prompt_index as usize)
                .ok_or_else(|| format!("候选卡片 {} 的来源问题无效", candidate.id))?;
            if candidate.source_excerpt.trim().is_empty()
                || !answer.contains(&candidate.source_excerpt)
            {
                return Err(format!("候选卡片 {} 的来源摘录无法追溯", candidate.id));
            }
            validate_card_type(&candidate.r#type)?;
            required(candidate.title.clone(), "候选标题", 120)?;
            required(candidate.content.clone(), "候选正文", 20_000)?;
            require_enum(
                &candidate.status,
                &["pending", "accepted", "rejected"],
                "候选状态",
            )?;
            if (candidate.status == "accepted") != candidate.formal_card_id.is_some()
                || (candidate.status == "pending") != candidate.reviewed_at.is_none()
                || (candidate.status == "rejected" && candidate.formal_card_id.is_some())
            {
                return Err(format!("候选卡片 {} 的审核字段不一致", candidate.id));
            }
            if let Some(card_id) = &candidate.formal_card_id {
                let card = cards
                    .get(card_id.as_str())
                    .ok_or_else(|| format!("候选卡片 {} 的正式卡片不存在", candidate.id))?;
                if card.source_candidate_id != candidate.id {
                    return Err(format!("候选卡片 {} 与正式卡片来源不一致", candidate.id));
                }
            }
            validate_timestamp(&candidate.created_at, "候选卡片创建时间")?;
            validate_timestamp(&candidate.updated_at, "候选卡片更新时间")?;
            if let Some(value) = &candidate.reviewed_at {
                validate_timestamp(value, "候选卡片审核时间")?;
            }
        }
        for card in &self.knowledge_cards {
            validate_card_type(&card.r#type)?;
            required(card.title.clone(), "卡片标题", 120)?;
            required(card.content.clone(), "卡片正文", 20_000)?;
            require_enum(&card.status, &["active", "archived"], "正式卡片状态")?;
            if !journals.contains(card.source_journal_id.as_str()) {
                return Err(format!("正式卡片 {} 的来源日记不存在", card.id));
            }
            let candidate = candidates
                .get(card.source_candidate_id.as_str())
                .ok_or_else(|| format!("正式卡片 {} 的来源候选不存在", card.id))?;
            if candidate.status != "accepted"
                || candidate.formal_card_id.as_deref() != Some(card.id.as_str())
                || card.source_excerpt != candidate.source_excerpt
            {
                return Err(format!("正式卡片 {} 的来源链不一致", card.id));
            }
            validate_timestamp(&card.created_at, "正式卡片创建时间")?;
            validate_timestamp(&card.updated_at, "正式卡片更新时间")?;
        }
        Ok(())
    }

    fn validate_habits(&self) -> Result<(), String> {
        let habits: HashMap<&str, &Habit> = self
            .habits
            .iter()
            .map(|item| (item.id.as_str(), item))
            .collect();
        for habit in &self.habits {
            required(habit.name.clone(), "习惯名称", 60)?;
            required(habit.group.clone(), "习惯分组", 40)?;
            validate_deadline(Some(&habit.start_date))?;
            require_enum(
                &habit.frequency_type,
                &["daily", "weekdays", "weekly_target"],
                "习惯频率",
            )?;
            let mut days = habit.weekdays.clone();
            days.sort_unstable();
            days.dedup();
            match habit.frequency_type.as_str() {
                "daily" if !habit.weekdays.is_empty() || habit.weekly_target.is_some() => {
                    return Err(format!("习惯 {} 的每日频率配置无效", habit.id))
                }
                "weekdays"
                    if days != habit.weekdays
                        || days.is_empty()
                        || days.iter().any(|day| !(1..=7).contains(day))
                        || habit.weekly_target.is_some() =>
                {
                    return Err(format!("习惯 {} 的指定星期配置无效", habit.id))
                }
                "weekly_target"
                    if !days.is_empty()
                        || habit
                            .weekly_target
                            .is_none_or(|target| target == 0 || target > 7) =>
                {
                    return Err(format!("习惯 {} 的每周目标配置无效", habit.id))
                }
                _ => {}
            }
            if habit
                .rule_text
                .as_ref()
                .is_some_and(|value| value.chars().count() > 120)
            {
                return Err(format!("习惯 {} 的达标条件过长", habit.id));
            }
            validate_timestamp(&habit.created_at, "习惯创建时间")?;
            validate_timestamp(&habit.updated_at, "习惯更新时间")?;
        }
        let mut slots = HashSet::new();
        for log in &self.habit_logs {
            let habit = habits
                .get(log.habit_id.as_str())
                .ok_or_else(|| format!("习惯记录 {} 引用了不存在的习惯", log.id))?;
            validate_deadline(Some(&log.date))?;
            require_enum(&log.status, &["completed", "missed"], "习惯记录状态")?;
            if log.date < habit.start_date || !habit_scheduled_on(habit, &log.date)? {
                return Err(format!("习惯记录 {} 的归属日期无效", log.id));
            }
            if !slots.insert((log.habit_id.as_str(), log.date.as_str())) {
                return Err(format!(
                    "习惯 {} 在 {} 存在重复有效记录",
                    log.habit_id, log.date
                ));
            }
            if log
                .note
                .as_ref()
                .is_some_and(|value| value.chars().count() > 300)
            {
                return Err(format!("习惯记录 {} 的备注过长", log.id));
            }
            validate_timestamp(&log.recorded_at, "习惯实际录入时间")?;
            validate_timestamp(&log.created_at, "习惯记录创建时间")?;
            validate_timestamp(&log.updated_at, "习惯记录更新时间")?;
        }
        for pause in &self.habit_pauses {
            let habit = habits
                .get(pause.habit_id.as_str())
                .ok_or_else(|| format!("习惯暂停 {} 引用了不存在的习惯", pause.id))?;
            validate_deadline(Some(&pause.start_date))?;
            validate_deadline(pause.end_date.as_deref())?;
            if pause.start_date < habit.start_date
                || pause
                    .end_date
                    .as_ref()
                    .is_some_and(|end| end < &pause.start_date)
            {
                return Err(format!("习惯暂停 {} 的日期范围无效", pause.id));
            }
            validate_timestamp(&pause.created_at, "习惯暂停创建时间")?;
            validate_timestamp(&pause.updated_at, "习惯暂停更新时间")?;
        }
        for (index, left) in self.habit_pauses.iter().enumerate() {
            for right in self
                .habit_pauses
                .iter()
                .skip(index + 1)
                .filter(|item| item.habit_id == left.habit_id)
            {
                let left_end = left.end_date.as_deref().unwrap_or("9999-12-31");
                let right_end = right.end_date.as_deref().unwrap_or("9999-12-31");
                if left.start_date.as_str() < right_end && right.start_date.as_str() < left_end {
                    return Err(format!("习惯 {} 存在重叠暂停区间", left.habit_id));
                }
            }
        }
        for log in &self.habit_logs {
            if self.habit_pauses.iter().any(|pause| {
                pause.habit_id == log.habit_id
                    && log.date >= pause.start_date
                    && pause.end_date.as_ref().is_none_or(|end| log.date < *end)
            }) {
                return Err(format!("习惯记录 {} 位于暂停区间", log.id));
            }
        }
        Ok(())
    }

    fn require_time_links(
        &self,
        project_id: Option<&str>,
        action_id: Option<&str>,
        plan_id: Option<&str>,
    ) -> Result<(), String> {
        if let Some(project_id) = project_id {
            self.require_project(project_id)?;
        }
        if let Some(action_id) = action_id {
            let action = self
                .actions
                .iter()
                .find(|item| item.id == action_id)
                .ok_or("关联行动不存在")?;
            if project_id.is_some_and(|project_id| project_id != action.project_id) {
                return Err("时间记录与行动不属于同一项目".into());
            }
        }
        if let Some(plan_id) = plan_id {
            let plan = self
                .time_plans
                .iter()
                .find(|item| item.id == plan_id)
                .ok_or("关联计划块不存在")?;
            if project_id.is_some() && plan.project_id.as_deref() != project_id {
                return Err("时间记录与计划块项目不一致".into());
            }
            if action_id.is_some() && plan.action_id.as_deref() != action_id {
                return Err("时间记录与计划块行动不一致".into());
            }
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_attachment(
        &mut self,
        id: String,
        project_id: String,
        note_id: String,
        file_name: String,
        media_type: Option<String>,
        byte_size: u64,
        sha256: String,
        relative_path: String,
    ) -> Result<(), String> {
        if self.attachments.iter().any(|item| item.id == id) {
            return Err("附件 ID 已存在".into());
        }
        let note = self
            .notes
            .iter()
            .find(|item| item.id == note_id)
            .ok_or("笔记不存在")?;
        if note.project_id != project_id || note.kind != "document" {
            return Err("附件必须关联同项目文档".into());
        }
        let attachment = Attachment {
            id,
            project_id,
            note_id,
            file_name: required(file_name, "附件文件名", 255)?,
            media_type: clean_optional(media_type, 120)?,
            byte_size,
            sha256,
            relative_path,
            created_at: now(),
        };
        validate_attachment_path(&attachment)?;
        if attachment.sha256.len() != 64
            || !attachment
                .sha256
                .chars()
                .all(|value| value.is_ascii_hexdigit())
        {
            return Err("附件 SHA-256 无效".into());
        }
        self.attachments.push(attachment);
        Ok(())
    }

    fn require_project(&self, project_id: &str) -> Result<(), String> {
        self.projects
            .iter()
            .any(|project| project.id == project_id)
            .then_some(())
            .ok_or_else(|| "项目不存在".into())
    }
    fn require_source_notes(
        &self,
        project_id: &str,
        source_note_ids: &[String],
    ) -> Result<(), String> {
        let notes: HashMap<&str, &Note> = self
            .notes
            .iter()
            .map(|note| (note.id.as_str(), note))
            .collect();
        validate_source_notes(source_note_ids, project_id, &notes, "内容", "新建记录")
    }
    fn note_depth(&self, note_id: &str) -> usize {
        let mut depth = 1;
        let mut current = self.notes.iter().find(|note| note.id == note_id);
        while let Some(Some(parent_id)) = current.map(|note| note.parent_id.as_ref()) {
            depth += 1;
            current = self.notes.iter().find(|note| &note.id == parent_id);
            if depth > 8 {
                break;
            }
        }
        depth
    }
}

pub fn touch(snapshot: &mut WorkspaceSnapshot) {
    snapshot.revision += 1;
    snapshot.updated_at = now();
}
fn now() -> String {
    Utc::now().to_rfc3339()
}
fn habit_scheduled_on(habit: &Habit, date: &str) -> Result<bool, String> {
    let parsed = NaiveDate::parse_from_str(date, "%Y-%m-%d")
        .map_err(|_| "习惯日期必须是有效的 YYYY-MM-DD 日期".to_string())?;
    Ok(match habit.frequency_type.as_str() {
        "daily" | "weekly_target" => true,
        "weekdays" => habit
            .weekdays
            .contains(&(parsed.weekday().number_from_monday() as u8)),
        _ => false,
    })
}
fn new_id(prefix: &str) -> String {
    format!("{}_{}", prefix, Ulid::new())
}
fn required(value: String, label: &str, max: usize) -> Result<String, String> {
    let value = value.trim().to_string();
    let length = value.chars().count();
    if length == 0 {
        Err(format!("{}不能为空", label))
    } else if length > max {
        Err(format!("{}不能超过 {} 字", label, max))
    } else {
        Ok(value)
    }
}
fn clean_optional(value: Option<String>, max: usize) -> Result<Option<String>, String> {
    match value
        .map(|item| item.trim().to_string())
        .filter(|item| !item.is_empty())
    {
        Some(item) if item.chars().count() > max => Err(format!("字段不能超过 {} 字", max)),
        other => Ok(other),
    }
}
fn normalize_creator_tags(tags: Vec<String>) -> Result<Vec<String>, String> {
    if tags.len() > 20 {
        return Err("平台标签不能超过 20 个".into());
    }
    let mut seen = HashSet::new();
    let mut normalized = Vec::new();
    for tag in tags {
        let tag = required(tag, "平台标签", 40)?;
        if !seen.insert(tag.clone()) {
            return Err("平台标签不能重复".into());
        }
        normalized.push(tag);
    }
    Ok(normalized)
}
fn normalize_creator_review_answers(answers: Vec<String>) -> Result<Vec<String>, String> {
    if answers.len() != 4 {
        return Err("创作周复盘必须包含四个固定问题的回答".into());
    }
    if answers.iter().any(|answer| answer.chars().count() > 10_000) {
        return Err("创作周复盘单段回答不能超过 10000 字".into());
    }
    Ok(answers)
}
fn validate_creator_week(start: &str, end: &str) -> Result<(), String> {
    let start = NaiveDate::parse_from_str(start, "%Y-%m-%d")
        .map_err(|_| "创作周复盘开始日期无效".to_string())?;
    let end = NaiveDate::parse_from_str(end, "%Y-%m-%d")
        .map_err(|_| "创作周复盘结束日期无效".to_string())?;
    if start.weekday().number_from_monday() != 1 || (end - start).num_days() != 6 {
        return Err("创作周复盘必须使用周一至周日的完整自然周".into());
    }
    Ok(())
}
fn validate_rating(value: Option<u8>, label: &str) -> Result<(), String> {
    if value.is_some_and(|value| !(1..=5).contains(&value)) {
        Err(format!("{label}必须为 1—5"))
    } else {
        Ok(())
    }
}
fn validate_card_type(value: &str) -> Result<(), String> {
    require_enum(value, &["viewpoint", "concept", "method"], "卡片类型")
}
fn normalize_journal_answers(answers: Vec<String>) -> Result<Vec<String>, String> {
    if answers.len() != 7 {
        return Err("日记必须包含七个固定问题的回答".into());
    }
    if answers.iter().any(|answer| answer.chars().count() > 10_000) {
        return Err("单段日记正文不能超过 10000 字".into());
    }
    Ok(answers)
}
fn normalize_review_answers(answers: Vec<String>) -> Result<Vec<String>, String> {
    if answers.len() != 4 {
        return Err("复盘必须包含四个固定问题的回答".into());
    }
    if answers.iter().any(|answer| answer.chars().count() > 10_000) {
        return Err("单段复盘正文不能超过 10000 字".into());
    }
    Ok(answers)
}
fn validate_unique_references(values: &[String], label: &str) -> Result<(), String> {
    let mut unique = HashSet::new();
    if values.iter().any(|value| !unique.insert(value.as_str())) {
        return Err(format!("{label}不能重复"));
    }
    Ok(())
}
fn validate_deadline(value: Option<&str>) -> Result<(), String> {
    if let Some(value) = value {
        NaiveDate::parse_from_str(value, "%Y-%m-%d")
            .map_err(|_| "截止日期必须是有效的 YYYY-MM-DD 日期".to_string())?;
    }
    Ok(())
}
fn validate_date_range(start: Option<&str>, end: Option<&str>, label: &str) -> Result<(), String> {
    validate_deadline(start)?;
    validate_deadline(end)?;
    if let (Some(start), Some(end)) = (start, end) {
        if end < start {
            return Err(format!("{label}的结束日期不能早于开始日期"));
        }
    }
    Ok(())
}
fn validate_currency(value: &str) -> Result<(), String> {
    if value != "CNY" {
        return Err("当前版本仅支持 CNY".into());
    }
    Ok(())
}
fn validate_timestamp(value: &str, label: &str) -> Result<(), String> {
    chrono::DateTime::parse_from_rfc3339(value)
        .map(|_| ())
        .map_err(|_| format!("{label}必须是有效的 RFC 3339 时间"))
}

fn parse_timestamp(value: &str, label: &str) -> Result<DateTime<FixedOffset>, String> {
    DateTime::parse_from_rfc3339(value).map_err(|_| format!("{label}不是有效的 RFC 3339 时间"))
}

fn validate_optional_project_action(
    project_id: Option<&str>,
    action_id: Option<&str>,
    projects: &HashMap<&str, &Project>,
    actions: &HashMap<&str, &Action>,
    label: &str,
    id: &str,
) -> Result<(), String> {
    if let Some(project_id) = project_id {
        if !projects.contains_key(project_id) {
            return Err(format!("{label} {id} 引用了不存在的项目"));
        }
    }
    if let Some(action_id) = action_id {
        let action = actions
            .get(action_id)
            .ok_or_else(|| format!("{label} {id} 引用了不存在的行动"))?;
        if project_id.is_some_and(|project_id| project_id != action.project_id) {
            return Err(format!("{label} {id} 与行动不属于同一项目"));
        }
    }
    Ok(())
}
fn register_id<'a>(ids: &mut HashSet<&'a str>, id: &'a str, label: &str) -> Result<(), String> {
    if id.trim().is_empty() {
        Err(format!("{label} ID 不能为空"))
    } else if !ids.insert(id) {
        Err(format!("{label} ID 重复：{id}"))
    } else {
        Ok(())
    }
}
fn require_enum(value: &str, allowed: &[&str], label: &str) -> Result<(), String> {
    if allowed.contains(&value) {
        Ok(())
    } else {
        Err(format!("{label}无效：{value}"))
    }
}

fn validate_source_notes(
    source_note_ids: &[String],
    project_id: &str,
    notes: &HashMap<&str, &Note>,
    label: &str,
    id: &str,
) -> Result<(), String> {
    let mut unique = HashSet::new();
    for note_id in source_note_ids {
        if !unique.insert(note_id.as_str()) {
            return Err(format!("{label} {id} 的来源笔记重复"));
        }
        let note = notes
            .get(note_id.as_str())
            .ok_or_else(|| format!("{label} {id} 引用了不存在的来源笔记"))?;
        if note.project_id != project_id || note.kind != "document" {
            return Err(format!("{label} {id} 的来源必须是同项目文档"));
        }
    }
    Ok(())
}

fn validate_attachment_path(attachment: &Attachment) -> Result<(), String> {
    let path = Path::new(&attachment.relative_path);
    let components = path.components().collect::<Vec<_>>();
    let normal = !path.is_absolute()
        && components
            .iter()
            .all(|item| matches!(item, Component::Normal(_)));
    let project_path = components.len() == 5
        && components[0].as_os_str() == "90-附件"
        && components[1].as_os_str() == "LifeOS"
        && components[2].as_os_str() == "项目附件"
        && components[3].as_os_str() == std::ffi::OsStr::new(&attachment.project_id)
        && components[4]
            .as_os_str()
            .to_string_lossy()
            .starts_with(&format!("{}--", attachment.id));
    let health_path = components.len() == 7
        && components[0].as_os_str() == "90-附件"
        && components[1].as_os_str() == "LifeOS"
        && components[2].as_os_str() == "健康进度照片"
        && NaiveDate::parse_from_str(&components[3].as_os_str().to_string_lossy(), "%Y-%m-%d")
            .is_ok()
        && components[6]
            .as_os_str()
            .to_string_lossy()
            .starts_with(&format!("{}--", attachment.id));
    if !normal || (!project_path && !health_path) {
        return Err(format!("附件 {} 的逻辑路径无效", attachment.id));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_project_note_goal_action_closed_loop() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws
            .create_project("写作计划".into(), "完成系列文章".into())
            .unwrap();
        let folder = ws
            .create_note(project.clone(), None, "folder".into(), "研究".into())
            .unwrap();
        let note = ws
            .create_note(
                project.clone(),
                Some(folder),
                "document".into(),
                "第一篇".into(),
            )
            .unwrap();
        ws.update_note(&note, "第一篇".into(), "# 草稿".into())
            .unwrap();
        let goal = ws
            .create_goal(
                project.clone(),
                "完成十篇".into(),
                "numeric".into(),
                Some(1.0),
                Some(10.0),
                Some("篇".into()),
                None,
                vec![note.clone()],
            )
            .unwrap();
        let action = ws
            .create_action(project, Some(goal), "完成提纲".into(), vec![note])
            .unwrap();
        ws.set_action_status(&action, "completed".into()).unwrap();
        assert_eq!(ws.notes.len(), 2);
        assert!(ws.actions[0].completed_at.is_some());
    }

    #[test]
    fn archives_and_restores_project_without_removing_related_content() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("长期项目".into(), "".into()).unwrap();
        ws.create_note(project.clone(), None, "document".into(), "项目笔记".into())
            .unwrap();
        ws.set_project_status(&project, "archived".into()).unwrap();
        assert_eq!(ws.projects[0].status, "archived");
        assert_eq!(ws.notes.len(), 1);
        ws.set_project_status(&project, "active".into()).unwrap();
        assert_eq!(ws.projects[0].status, "active");
    }

    #[test]
    fn attachment_requires_a_same_project_document_and_safe_managed_path() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("附件项目".into(), "".into()).unwrap();
        let note = ws
            .create_note(project.clone(), None, "document".into(), "资料".into())
            .unwrap();
        let attachment_id = "att_01TEST";
        ws.add_attachment(
            attachment_id.into(),
            project.clone(),
            note,
            "参考.pdf".into(),
            Some("application/pdf".into()),
            12,
            "a".repeat(64),
            format!("90-附件/LifeOS/项目附件/{project}/{attachment_id}--参考.pdf"),
        )
        .unwrap();
        assert_eq!(ws.attachments.len(), 1);
        ws.validate().unwrap();
        ws.attachments[0].relative_path = "../越界.pdf".into();
        assert!(ws.validate().unwrap_err().contains("逻辑路径无效"));
    }

    #[test]
    fn rejects_cross_project_goal_action() {
        let mut ws = WorkspaceSnapshot::default();
        let first = ws.create_project("A".into(), "".into()).unwrap();
        let second = ws.create_project("B".into(), "".into()).unwrap();
        let goal = ws
            .create_goal(
                first,
                "目标".into(),
                "staged".into(),
                None,
                None,
                None,
                None,
                vec![],
            )
            .unwrap();
        assert_eq!(
            ws.create_action(second, Some(goal), "行动".into(), vec![])
                .unwrap_err(),
            "目标不属于当前项目"
        );
    }

    #[test]
    fn validation_rejects_duplicate_ids_and_broken_references() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("A".into(), "".into()).unwrap();
        ws.projects[0].id = ws.id.clone();
        assert!(ws.validate().unwrap_err().contains("ID 重复"));

        ws.projects[0].id = project;
        let note = ws
            .create_note(
                ws.projects[0].id.clone(),
                None,
                "document".into(),
                "文档".into(),
            )
            .unwrap();
        ws.notes
            .iter_mut()
            .find(|item| item.id == note)
            .unwrap()
            .project_id = "missing".into();
        assert!(ws.validate().unwrap_err().contains("不存在的项目"));
    }

    #[test]
    fn validation_rejects_note_cycles_and_excessive_depth() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("A".into(), "".into()).unwrap();
        let first = ws
            .create_note(project.clone(), None, "folder".into(), "一".into())
            .unwrap();
        let second = ws
            .create_note(
                project.clone(),
                Some(first.clone()),
                "folder".into(),
                "二".into(),
            )
            .unwrap();
        ws.notes
            .iter_mut()
            .find(|item| item.id == first)
            .unwrap()
            .parent_id = Some(second);
        assert!(ws.validate().unwrap_err().contains("循环"));

        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("B".into(), "".into()).unwrap();
        let mut parent = None;
        for index in 0..9 {
            let id = format!("note_{index}");
            ws.notes.push(Note {
                id: id.clone(),
                project_id: project.clone(),
                parent_id: parent,
                kind: "folder".into(),
                title: format!("第 {index} 层"),
                content: String::new(),
                sort_order: 0,
                created_at: now(),
                updated_at: now(),
            });
            parent = Some(id);
        }
        assert!(ws.validate().unwrap_err().contains("最大 8 层"));
    }

    #[test]
    fn validation_rejects_invalid_enums_and_completed_at_mismatch() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("A".into(), "".into()).unwrap();
        ws.projects[0].status = "unknown".into();
        assert!(ws.validate().unwrap_err().contains("项目状态无效"));

        ws.projects[0].status = "active".into();
        let action = ws
            .create_action(project, None, "行动".into(), vec![])
            .unwrap();
        ws.actions
            .iter_mut()
            .find(|item| item.id == action)
            .unwrap()
            .completed_at = Some(now());
        assert!(ws.validate().unwrap_err().contains("不应包含完成时间"));
    }

    #[test]
    fn updates_numeric_goal_and_validates_document_sources() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("A".into(), "".into()).unwrap();
        let document = ws
            .create_note(project.clone(), None, "document".into(), "依据".into())
            .unwrap();
        let folder = ws
            .create_note(project.clone(), None, "folder".into(), "资料".into())
            .unwrap();
        let goal = ws
            .create_goal(
                project,
                "目标".into(),
                "numeric".into(),
                Some(1.0),
                Some(10.0),
                None,
                Some("2026-12-31".into()),
                vec![document.clone()],
            )
            .unwrap();
        ws.update_goal(
            &goal,
            "新目标".into(),
            Some(5.0),
            Some(12.0),
            Some("篇".into()),
            None,
            "paused".into(),
            vec![document],
        )
        .unwrap();
        assert_eq!(ws.goals[0].status, "paused");
        assert_eq!(ws.goals[0].target_value, Some(12.0));
        assert!(ws
            .update_goal(
                &goal,
                "错误".into(),
                Some(12.0),
                Some(12.0),
                None,
                None,
                "active".into(),
                vec![]
            )
            .unwrap_err()
            .contains("大于当前值"));
        assert!(ws
            .update_goal(
                &goal,
                "错误".into(),
                Some(1.0),
                Some(12.0),
                None,
                Some("2026-02-30".into()),
                "active".into(),
                vec![]
            )
            .unwrap_err()
            .contains("有效"));
        assert!(ws
            .create_action(
                ws.projects[0].id.clone(),
                None,
                "错误来源".into(),
                vec![folder]
            )
            .unwrap_err()
            .contains("同项目文档"));
    }

    #[test]
    fn schedules_actions_into_unique_daily_core_slots_without_auto_rollover() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("今日工作台".into(), "".into()).unwrap();
        let first = ws
            .create_action(project.clone(), None, "第一项".into(), vec![])
            .unwrap();
        let second = ws
            .create_action(project, None, "第二项".into(), vec![])
            .unwrap();
        assert_eq!(ws.actions[0].status, "inbox");
        ws.schedule_action(&first, Some("2026-08-04".into()), Some(1))
            .unwrap();
        assert_eq!(ws.actions[0].planned_date.as_deref(), Some("2026-08-04"));
        assert_eq!(ws.actions[0].core_rank, Some(1));
        assert!(ws
            .schedule_action(&second, Some("2026-08-04".into()), Some(1))
            .unwrap_err()
            .contains("已被占用"));
        ws.schedule_action(&second, Some("2026-08-04".into()), Some(2))
            .unwrap();
        ws.set_action_status(&first, "cancelled".into()).unwrap();
        assert_eq!(ws.actions[0].core_rank, None);
        ws.schedule_action(&second, None, None).unwrap();
        assert_eq!(ws.actions[1].status, "inbox");
        assert_eq!(ws.actions[1].planned_date, None);
        ws.validate().unwrap();
    }

    #[test]
    fn editable_workflow_applies_to_project_and_protects_referenced_stages() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("工作流项目".into(), "".into()).unwrap();
        let workflow = ws
            .save_workflow(
                None,
                "内容流程".into(),
                vec![
                    WorkflowStageDraft {
                        id: None,
                        name: "准备".into(),
                        tone: "neutral".into(),
                    },
                    WorkflowStageDraft {
                        id: None,
                        name: "执行".into(),
                        tone: "sage".into(),
                    },
                ],
            )
            .unwrap();
        let first = ws.workflows[0].stages[0].id.clone();
        let second = ws.workflows[0].stages[1].id.clone();
        ws.apply_workflow(&project, Some(workflow.clone()), Some(first.clone()))
            .unwrap();
        assert_eq!(
            ws.projects[0].current_stage_id.as_deref(),
            Some(first.as_str())
        );
        assert!(ws
            .save_workflow(
                Some(workflow.clone()),
                "内容流程".into(),
                vec![WorkflowStageDraft {
                    id: Some(second.clone()),
                    name: "执行".into(),
                    tone: "sage".into()
                }]
            )
            .unwrap_err()
            .contains("先调整项目阶段"));
        ws.apply_workflow(&project, Some(workflow.clone()), Some(second.clone()))
            .unwrap();
        ws.save_workflow(
            Some(workflow),
            "内容生产".into(),
            vec![WorkflowStageDraft {
                id: Some(second),
                name: "执行中".into(),
                tone: "blue".into(),
            }],
        )
        .unwrap();
        assert_eq!(ws.workflows[0].name, "内容生产");
        assert_eq!(ws.workflows[0].stages[0].sort_order, 0);
        ws.validate().unwrap();
    }

    #[test]
    fn separates_plans_exact_sessions_approximate_backfill_and_single_timer() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("时间项目".into(), "".into()).unwrap();
        let action = ws
            .create_action(project.clone(), None, "执行".into(), vec![])
            .unwrap();
        let plan = ws
            .create_time_plan(
                "上午专注".into(),
                Some(action.clone()),
                Some(project.clone()),
                "2026-08-04T09:00:00+08:00".into(),
                "2026-08-04T10:30:00+08:00".into(),
            )
            .unwrap();
        ws.record_time_session(
            "跨午夜工作".into(),
            Some(action.clone()),
            None,
            Some(project.clone()),
            "2026-08-04".into(),
            Some("2026-08-04T23:30:00+08:00".into()),
            Some("2026-08-05T00:30:00+08:00".into()),
            None,
            "exact".into(),
            "backfill".into(),
            None,
        )
        .unwrap();
        ws.record_time_session(
            "估算整理".into(),
            None,
            None,
            Some(project.clone()),
            "2026-08-04".into(),
            None,
            None,
            Some(25),
            "approximate".into(),
            "backfill".into(),
            Some("只记大概时长".into()),
        )
        .unwrap();
        let timer = ws
            .start_timer(
                "实时计时".into(),
                Some(action.clone()),
                Some(plan.clone()),
                Some(project.clone()),
                "2026-08-04".into(),
            )
            .unwrap();
        assert_eq!(ws.actions[0].status, "in_progress");
        assert_eq!(ws.actions[0].planned_date.as_deref(), Some("2026-08-04"));
        assert!(ws
            .set_action_status(&action, "completed".into())
            .unwrap_err()
            .contains("仍在计时"));
        assert!(ws
            .start_timer("重复".into(), None, None, None, "2026-08-04".into())
            .unwrap_err()
            .contains("已有运行中"));
        ws.time_sessions
            .iter_mut()
            .find(|session| session.id == timer)
            .unwrap()
            .start_at = Some("2026-08-04T09:00:00+08:00".into());
        ws.stop_timer(&timer).unwrap();
        assert_eq!(ws.actions[0].status, "in_progress");
        let resumed = ws
            .start_timer(
                "继续执行".into(),
                Some(action.clone()),
                Some(plan),
                Some(project),
                "2026-08-04".into(),
            )
            .unwrap();
        ws.time_sessions
            .iter_mut()
            .find(|session| session.id == resumed)
            .unwrap()
            .start_at = Some("2026-08-04T10:00:00+08:00".into());
        ws.finish_action_execution(&action, Some(&resumed)).unwrap();
        assert_eq!(ws.actions[0].status, "completed");
        assert!(ws.actions[0].completed_at.is_some());
        assert_eq!(ws.time_plans[0].status, "completed");
        assert!(ws
            .time_sessions
            .iter()
            .all(|session| session.end_at.is_some() || session.precision == "approximate"));
        assert!(ws
            .record_time_session(
                "错误估算".into(),
                None,
                None,
                None,
                "2026-08-04".into(),
                None,
                None,
                Some(0),
                "approximate".into(),
                "backfill".into(),
                None
            )
            .is_err());
        ws.validate().unwrap();
    }

    #[test]
    fn finance_links_project_budget_transactions_refunds_and_credit_cycle_config() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("财务项目".into(), "".into()).unwrap();
        let bank = ws
            .finance_accounts
            .iter()
            .find(|item| item.r#type == "bank")
            .unwrap()
            .id
            .clone();
        let credit = ws
            .finance_accounts
            .iter()
            .find(|item| item.r#type == "credit")
            .unwrap()
            .clone();
        assert_eq!(
            (
                credit.billing_start_day,
                credit.billing_end_day,
                credit.due_day
            ),
            (Some(11), Some(10), Some(29))
        );
        let category = ws
            .finance_categories
            .iter()
            .find(|item| item.kind == "expense")
            .unwrap()
            .id
            .clone();
        let budget = ws
            .save_project_budget(
                None,
                project.clone(),
                "制作预算".into(),
                10_000,
                Some(category.clone()),
                "2026-08-01".into(),
                None,
                "active".into(),
            )
            .unwrap();
        let expense = ws
            .record_finance_transaction(
                "expense".into(),
                "2026-08-04T12:00:00+08:00".into(),
                6_000,
                credit.id.clone(),
                None,
                Some("wechat".into()),
                Some(category),
                Some(project),
                Some(budget.clone()),
                Some("器材店".into()),
                None,
                None,
            )
            .unwrap();
        ws.record_finance_transaction(
            "refund".into(),
            "2026-08-05T12:00:00+08:00".into(),
            1_000,
            credit.id.clone(),
            None,
            None,
            None,
            None,
            None,
            Some("部分退款".into()),
            None,
            Some(expense.clone()),
        )
        .unwrap();
        ws.record_finance_transaction(
            "transfer".into(),
            "2026-08-29T12:00:00+08:00".into(),
            5_000,
            bank,
            Some(credit.id),
            None,
            None,
            None,
            None,
            Some("信用卡还款".into()),
            None,
            None,
        )
        .unwrap();
        assert!(ws
            .record_finance_transaction(
                "refund".into(),
                "2026-08-06T12:00:00+08:00".into(),
                5_100,
                ws.finance_accounts[0].id.clone(),
                None,
                None,
                None,
                None,
                None,
                None,
                None,
                Some(expense.clone())
            )
            .unwrap_err()
            .contains("不能超过"));
        assert!(ws
            .set_finance_transaction_status(&expense, "voided".into())
            .unwrap_err()
            .contains("先作废退款"));
        assert_eq!(
            ws.finance_transactions
                .iter()
                .filter(|item| item.project_budget_id.as_deref() == Some(budget.as_str()))
                .map(|item| if item.r#type == "refund" {
                    -item.amount_minor
                } else {
                    item.amount_minor
                })
                .sum::<i64>(),
            5_000
        );
        ws.validate().unwrap();
    }

    #[test]
    fn legacy_schema_v1_defaults_missing_source_note_ids() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("兼容性".into(), "".into()).unwrap();
        ws.create_goal(
            project.clone(),
            "旧目标".into(),
            "numeric".into(),
            Some(0.0),
            Some(1.0),
            None,
            None,
            vec![],
        )
        .unwrap();
        ws.create_action(project, None, "旧行动".into(), vec![])
            .unwrap();
        let mut value = serde_json::to_value(ws).unwrap();
        value["goals"][0]
            .as_object_mut()
            .unwrap()
            .remove("sourceNoteIds");
        value["actions"][0]
            .as_object_mut()
            .unwrap()
            .remove("sourceNoteIds");
        value["actions"][0]
            .as_object_mut()
            .unwrap()
            .remove("coreRank");
        value.as_object_mut().unwrap().remove("workflows");
        value.as_object_mut().unwrap().remove("timePlans");
        value.as_object_mut().unwrap().remove("timeSessions");
        value.as_object_mut().unwrap().remove("financeAccounts");
        value.as_object_mut().unwrap().remove("financeCategories");
        value.as_object_mut().unwrap().remove("projectBudgets");
        value.as_object_mut().unwrap().remove("financeTransactions");
        value.as_object_mut().unwrap().remove("habits");
        value.as_object_mut().unwrap().remove("habitLogs");
        value.as_object_mut().unwrap().remove("habitPauses");
        value.as_object_mut().unwrap().remove("journalEntries");
        value.as_object_mut().unwrap().remove("reviewEntries");
        value.as_object_mut().unwrap().remove("cardCandidates");
        value.as_object_mut().unwrap().remove("knowledgeCards");
        value["projects"][0]
            .as_object_mut()
            .unwrap()
            .remove("workflowId");
        value["projects"][0]
            .as_object_mut()
            .unwrap()
            .remove("currentStageId");

        let restored: WorkspaceSnapshot = serde_json::from_value(value).unwrap();
        assert!(restored.goals[0].source_note_ids.is_empty());
        assert!(restored.actions[0].source_note_ids.is_empty());
        assert_eq!(restored.actions[0].core_rank, None);
        assert!(restored.workflows.is_empty());
        assert!(restored.time_plans.is_empty());
        assert!(restored.time_sessions.is_empty());
        assert!(restored.finance_accounts.is_empty());
        assert!(restored.finance_categories.is_empty());
        assert!(restored.project_budgets.is_empty());
        assert!(restored.finance_transactions.is_empty());
        assert!(restored.habits.is_empty());
        assert!(restored.habit_logs.is_empty());
        assert!(restored.habit_pauses.is_empty());
        assert!(restored.journal_entries.is_empty());
        assert!(restored.review_entries.is_empty());
        assert!(restored.card_candidates.is_empty());
        assert!(restored.knowledge_cards.is_empty());
        assert_eq!(restored.projects[0].workflow_id, None);
        restored.validate().unwrap();
    }

    #[test]
    fn habit_checkin_backfill_pause_and_frequency_form_one_consistent_history() {
        let mut ws = WorkspaceSnapshot::default();
        assert_eq!(ws.habits.len(), 9);
        let sleep = ws
            .habits
            .iter()
            .find(|item| item.name == "23:00睡觉")
            .unwrap()
            .id
            .clone();
        ws.habits
            .iter_mut()
            .find(|item| item.id == sleep)
            .unwrap()
            .start_date = "2026-08-01".into();
        ws.record_habit_log(&sleep, "2026-08-01".into(), "completed".into(), None)
            .unwrap();
        ws.record_habit_log(
            &sleep,
            "2026-08-01".into(),
            "missed".into(),
            Some("补充事实".into()),
        )
        .unwrap();
        assert_eq!(
            ws.habit_logs
                .iter()
                .filter(|item| item.habit_id == sleep && item.date == "2026-08-01")
                .count(),
            1
        );
        assert_eq!(
            ws.habit_logs
                .iter()
                .find(|item| item.habit_id == sleep)
                .unwrap()
                .status,
            "missed"
        );
        ws.set_habit_paused(&sleep, true, "2026-08-02".into())
            .unwrap();
        assert!(ws
            .record_habit_log(&sleep, "2026-08-02".into(), "completed".into(), None)
            .unwrap_err()
            .contains("暂停"));
        ws.set_habit_paused(&sleep, false, "2026-08-03".into())
            .unwrap();
        ws.record_habit_log(&sleep, "2026-08-03".into(), "completed".into(), None)
            .unwrap();
        let weekdays = ws
            .save_habit(
                None,
                "工作日阅读".into(),
                "growth".into(),
                None,
                "weekdays".into(),
                vec![1, 3, 5],
                None,
                "2026-08-01".into(),
                true,
            )
            .unwrap();
        assert!(ws
            .record_habit_log(&weekdays, "2026-08-04".into(), "completed".into(), None)
            .unwrap_err()
            .contains("非计划日"));
        ws.record_habit_log(&weekdays, "2026-08-05".into(), "completed".into(), None)
            .unwrap();
        ws.validate().unwrap();
    }

    #[test]
    fn journal_is_unique_per_date_and_completed_entries_remain_editable() {
        let mut ws = WorkspaceSnapshot::default();
        let answers = vec!["".to_string(); 7];
        let id = ws
            .save_journal_entry("2026-08-04".into(), Some(4), Some(3), answers)
            .unwrap();
        ws.set_journal_status("2026-08-04", "completed".into())
            .unwrap();
        let mut edited = vec!["".to_string(); 7];
        edited[0] = "完成了日记闭环".into();
        assert_eq!(
            ws.save_journal_entry("2026-08-04".into(), Some(5), None, edited)
                .unwrap(),
            id
        );
        assert_eq!(ws.journal_entries.len(), 1);
        assert_eq!(ws.journal_entries[0].status, "completed");
        assert_eq!(ws.journal_entries[0].answers[0], "完成了日记闭环");
        ws.validate().unwrap();
    }

    #[test]
    fn review_keeps_identity_stable_and_rejects_cross_project_evidence() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws.create_project("复盘项目".into(), "".into()).unwrap();
        let other = ws.create_project("其他项目".into(), "".into()).unwrap();
        let note = ws
            .create_note(project.clone(), None, "document".into(), "项目证据".into())
            .unwrap();
        let other_note = ws
            .create_note(other, None, "document".into(), "跨项目证据".into())
            .unwrap();
        let journal = ws
            .save_journal_entry("2026-08-05".into(), None, None, vec![String::new(); 7])
            .unwrap();
        let review = ws
            .save_review_entry(
                None,
                "project".into(),
                "2026-08-01".into(),
                "2026-08-31".into(),
                Some(project.clone()),
                vec![String::new(); 4],
                vec![journal.clone()],
                vec![note.clone()],
                vec![],
            )
            .unwrap();
        assert!(ws
            .save_review_entry(
                Some(review.clone()),
                "monthly".into(),
                "2026-08-01".into(),
                "2026-08-31".into(),
                None,
                vec![String::new(); 4],
                vec![journal.clone()],
                vec![],
                vec![],
            )
            .unwrap_err()
            .contains("不能修改"));
        assert!(ws
            .save_review_entry(
                Some(review),
                "project".into(),
                "2026-08-01".into(),
                "2026-08-31".into(),
                Some(project),
                vec![String::new(); 4],
                vec![journal],
                vec![other_note],
                vec![],
            )
            .unwrap_err()
            .contains("来源笔记范围无效"));
        ws.validate().unwrap();
    }

    #[test]
    fn manual_candidate_review_creates_a_traceable_card_without_changing_journal() {
        let mut ws = WorkspaceSnapshot::default();
        let mut answers = vec![String::new(); 7];
        answers[4] = "把原始事实和派生结论分开保存，系统才不会逐渐失真。".into();
        let journal_id = ws
            .save_journal_entry("2026-08-05".into(), None, None, answers.clone())
            .unwrap();
        let candidate_id = ws
            .create_card_candidate(
                journal_id.clone(),
                4,
                answers[4].clone(),
                "viewpoint".into(),
                "事实与结论分层".into(),
                answers[4].clone(),
            )
            .unwrap();
        let card_id = ws
            .review_card_candidate(&candidate_id, "accept".into(), None)
            .unwrap()
            .unwrap();
        assert_eq!(ws.journal_entries[0].answers, answers);
        assert_eq!(
            ws.card_candidates[0].formal_card_id.as_deref(),
            Some(card_id.as_str())
        );
        assert_eq!(ws.knowledge_cards[0].source_journal_id, journal_id);
        ws.update_knowledge_card(
            &card_id,
            "viewpoint".into(),
            "事实与结论必须分层".into(),
            Some("避免系统失真".into()),
            "原始事实不由派生结论覆盖。".into(),
            None,
            Some("个人数据系统".into()),
            Some("纠正原始事实不属于覆盖".into()),
            "active".into(),
        )
        .unwrap();
        ws.validate().unwrap();
    }

    #[test]
    fn rejected_candidate_keeps_lightweight_review_record() {
        let mut ws = WorkspaceSnapshot::default();
        let mut answers = vec![String::new(); 7];
        answers[6] = "今天有点累。".into();
        let journal_id = ws
            .save_journal_entry("2026-08-05".into(), None, None, answers.clone())
            .unwrap();
        let candidate_id = ws
            .create_card_candidate(
                journal_id,
                6,
                answers[6].clone(),
                "viewpoint".into(),
                "暂时感受".into(),
                answers[6].clone(),
            )
            .unwrap();
        assert!(ws
            .review_card_candidate(
                &candidate_id,
                "reject".into(),
                Some("只是一时情绪，没有可复用判断".into()),
            )
            .unwrap()
            .is_none());
        assert_eq!(ws.card_candidates[0].status, "rejected");
        assert!(ws.knowledge_cards.is_empty());
        ws.validate().unwrap();
    }

    #[test]
    fn creator_studio_closes_content_publication_metrics_and_weekly_action_loop() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws
            .create_project("个人创作室".into(), "真实创作项目".into())
            .unwrap();
        let manuscript = ws
            .create_note(project.clone(), None, "document".into(), "母内容".into())
            .unwrap();
        let material = ws
            .create_note(project.clone(), None, "document".into(), "素材".into())
            .unwrap();
        let content = ws
            .save_creator_content(
                None,
                project.clone(),
                "如何建立可持续创作节奏".into(),
                Some("创作方法".into()),
                None,
                "ready".into(),
                Some(45),
                Some(manuscript),
                vec![material],
            )
            .unwrap();
        let douyin = ws
            .save_creator_publication(
                None,
                content.clone(),
                "douyin".into(),
                "published".into(),
                "停止日更焦虑".into(),
                "先完成真实闭环，再提高频率。".into(),
                vec!["创作".into()],
                Some("2026-08-03".into()),
                Some("2026-08-03T12:00:00+08:00".into()),
                Some("https://example.com/douyin".into()),
            )
            .unwrap();
        ws.save_creator_publication(
            None,
            content.clone(),
            "xiaohongshu".into(),
            "published".into(),
            "我的创作节奏复盘".into(),
            "同一母内容的小红书独立版本。".into(),
            vec!["创作复盘".into()],
            Some("2026-08-04".into()),
            Some("2026-08-04T12:00:00+08:00".into()),
            Some("https://example.com/xhs".into()),
        )
        .unwrap();
        assert_eq!(
            ws.creator_contents
                .iter()
                .filter(|item| item.stage == "published")
                .count(),
            1,
            "跨平台发布不能重复计算母内容"
        );
        let metric = ws
            .save_creator_metric(
                None,
                douyin.clone(),
                "2026-08-05".into(),
                Some(1200),
                Some(88),
                Some(9),
                Some(15),
                Some(3),
                Some(12),
            )
            .unwrap();
        let action = ws
            .create_action(project.clone(), None, "下周验证标题表达".into(), vec![])
            .unwrap();
        let review = ws
            .save_creator_weekly_review(
                None,
                project.clone(),
                "2026-08-03".into(),
                "2026-08-09".into(),
                "completed".into(),
                vec![
                    "完成双平台发布".into(),
                    "标题更直接".into(),
                    "素材不足".into(),
                    "验证新标题".into(),
                ],
                vec![metric],
                vec![action],
            )
            .unwrap();
        assert_eq!(ws.creator_weekly_reviews[0].id, review);
        assert!(ws
            .save_creator_publication(
                None,
                content,
                "douyin".into(),
                "planned".into(),
                "重复".into(),
                "不能新增第二份抖音版本".into(),
                vec![],
                Some("2026-08-09".into()),
                None,
                None
            )
            .unwrap_err()
            .contains("只能保留一个"));
        assert!(ws
            .save_creator_metric(
                None,
                douyin,
                "2026-08-02".into(),
                Some(1),
                None,
                None,
                None,
                None,
                None
            )
            .unwrap_err()
            .contains("不能早于"));
        ws.validate().unwrap();
    }

    #[test]
    fn exam_studio_writes_training_into_action_time_mistake_mock_and_review() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws
            .create_project("2027 广东省考".into(), "真实备考".into())
            .unwrap();
        let note = ws
            .create_note(
                project.clone(),
                None,
                "document".into(),
                "资料分析训练笔记".into(),
            )
            .unwrap();
        let goal = ws
            .create_goal(
                project.clone(),
                "完成省考备考".into(),
                "numeric".into(),
                Some(0.0),
                Some(100.0),
                Some("阶段".into()),
                None,
                vec![note.clone()],
            )
            .unwrap();
        let campaign = ws
            .save_exam_campaign(
                None,
                project.clone(),
                Some(goal),
                "2027 广东省考".into(),
                None,
                "恢复启动".into(),
                "资料分析".into(),
                "active".into(),
            )
            .unwrap();
        assert_eq!(ws.exam_phase_plans.len(), 4);
        let training = ws
            .record_exam_training(
                campaign.clone(),
                "2026-08-05".into(),
                "资料分析".into(),
                Some("速算".into()),
                "minimum".into(),
                30,
                5,
                4,
                1,
                Some("分数比较速度慢".into()),
                Some(note),
            )
            .unwrap();
        assert_eq!(ws.exam_campaigns[0].d1_date.as_deref(), Some("2026-08-05"));
        assert_eq!(ws.actions.len(), 1);
        assert_eq!(ws.actions[0].status, "completed");
        assert_eq!(ws.time_sessions[0].duration_minutes, Some(30));
        let mistake = ws
            .save_exam_mistake(
                None,
                campaign.clone(),
                training.clone(),
                "资料分析".into(),
                "题册 01-05".into(),
                "基期比较方向判断错误".into(),
                "先定基期方向，再比较分数".into(),
                "pending".into(),
                Some("2026-08-08".into()),
                None,
            )
            .unwrap();
        let next_action = ws
            .create_action(project, None, "重做资料分析错题".into(), vec![])
            .unwrap();
        let mock_exam = ws
            .save_exam_mock_exam(
                None,
                campaign.clone(),
                "恢复阶段诊断 1".into(),
                "2026-08-06".into(),
                40,
                20,
                15,
                Some(75.0),
                "资料分析速度不足，判断推理较稳定。".into(),
                vec![next_action.clone()],
            )
            .unwrap();
        ws.save_exam_review(
            None,
            campaign,
            "weekly".into(),
            "2026-08-03".into(),
            "2026-08-09".into(),
            "completed".into(),
            vec![
                "完成最低模式训练和一次诊断".into(),
                "正确率尚可但速度慢".into(),
                "速算方法不稳定".into(),
                "重做错题并完成第二次诊断".into(),
            ],
            vec![training],
            vec![mistake],
            vec![mock_exam],
            vec![next_action],
        )
        .unwrap();
        assert_eq!(ws.exam_reviews.len(), 1);
        ws.validate().unwrap();
    }

    #[test]
    fn beauty_studio_closes_weight_posture_training_photo_and_review_loop() {
        let mut ws = WorkspaceSnapshot::default();
        let project = ws
            .create_project("变美计划".into(), "增重与体态改善".into())
            .unwrap();
        let note = ws
            .create_note(
                project.clone(),
                None,
                "document".into(),
                "健康变化记录".into(),
            )
            .unwrap();
        let profile = ws
            .save_beauty_profile(
                None,
                project.clone(),
                None,
                45.0,
                "增重与体态重建".into(),
                "建立真实基线".into(),
                "active".into(),
            )
            .unwrap();
        let weight = ws
            .save_weight_entry(
                None,
                profile.clone(),
                "2026-08-05".into(),
                38.5,
                Some(4),
                Some(3),
                Some("食欲稳定".into()),
            )
            .unwrap();
        ws.save_posture_item(
            None,
            profile.clone(),
            "头前引".into(),
            "active".into(),
            "建立主观基线".into(),
            "每次训练后记录颈肩感受".into(),
            "每周 3 次".into(),
            Some("久坐后紧张".into()),
            None,
            None,
            Some("2026-08-09".into()),
        )
        .unwrap();
        let training = ws
            .record_beauty_training(
                profile.clone(),
                "2026-08-05".into(),
                "posture".into(),
                "颈肩与核心激活".into(),
                35,
                Some(3),
                Some("训练后肩颈更放松".into()),
                Some(note.clone()),
            )
            .unwrap();
        let attachment_id = "att_01TESTHEALTHPHOTO0000000000".to_string();
        ws.add_attachment(
            attachment_id.clone(),
            project.clone(),
            note,
            "front.jpg".into(),
            Some("image/jpeg".into()),
            12,
            "a".repeat(64),
            format!(
                "90-附件/LifeOS/健康进度照片/2026-08-05/建立基线/front/{attachment_id}--front.jpg"
            ),
        )
        .unwrap();
        let photo = ws
            .add_health_photo(
                profile.clone(),
                attachment_id,
                "2026-08-05".into(),
                "建立基线".into(),
                "front".into(),
                Some(38.5),
                Some("仅记录站姿，不作诊断".into()),
            )
            .unwrap();
        let action = ws
            .create_action(project, None, "完成下周三次体态训练".into(), vec![])
            .unwrap();
        ws.save_beauty_review(
            None,
            profile,
            "2026-08-03".into(),
            "2026-08-09".into(),
            "completed".into(),
            vec![
                "体重建立基线".into(),
                "完成一次训练".into(),
                "继续观察久坐紧张".into(),
                "完成三次体态训练".into(),
            ],
            vec![weight],
            vec![training],
            vec![photo],
            vec![action],
        )
        .unwrap();
        assert_eq!(
            ws.actions
                .iter()
                .filter(|item| item.status == "completed")
                .count(),
            1
        );
        assert_eq!(ws.time_sessions[0].duration_minutes, Some(35));
        assert_eq!(ws.beauty_reviews.len(), 1);
        ws.validate().unwrap();
    }
}
