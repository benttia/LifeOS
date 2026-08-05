import { invoke } from "@tauri-apps/api/core";
import type { ActionStatus, CardType, CreatorPlatform, CreatorStage, GoalStatus, HabitFrequency, NoteKind, ProjectStatus, ReviewScope, WorkflowStageDraft, WorkspaceSnapshot } from "./types";

export type GoalDraft = { projectId: string; title: string; currentValue: number | null; targetValue: number | null; unit: string | null; deadline: string | null; sourceNoteIds: string[] };
export type GoalUpdate = Omit<GoalDraft, "projectId"> & { goalId: string; status: GoalStatus };
export type FinanceAccountDraft = { accountId: string | null; name: string; accountType: "cash" | "bank" | "credit"; openingBalanceMinor: number | null; active: boolean };
export type FinanceCategoryDraft = { categoryId: string | null; name: string; kind: "expense" | "income"; active: boolean };
export type ProjectBudgetDraft = { budgetId: string | null; projectId: string; name: string; amountMinor: number; categoryId: string | null; startDate: string; endDate: string | null; status: "active" | "closed" };
export type FinanceTransactionDraft = { transactionType: "expense" | "income" | "transfer" | "refund"; occurredAt: string; amountMinor: number; accountId: string; targetAccountId: string | null; channel: "wechat" | "alipay" | "card" | "cash" | "other" | null; categoryId: string | null; projectId: string | null; projectBudgetId: string | null; merchant: string | null; note: string | null; linkedTransactionId: string | null };
export type HabitDraft = { habitId: string | null; name: string; group: string; ruleText: string | null; frequencyType: HabitFrequency; weekdays: number[]; weeklyTarget: number | null; startDate: string; active: boolean };
export type ReviewDraft = { reviewId: string | null; scope: ReviewScope; periodStart: string; periodEnd: string; projectId: string | null; answers: string[]; sourceJournalIds: string[]; sourceNoteIds: string[]; sourceCardIds: string[] };
export type CreatorContentDraft = { contentId: string | null; projectId: string; title: string; series: string | null; theme: string | null; stage: CreatorStage; sequenceNo: number | null; manuscriptNoteId: string | null; materialNoteIds: string[] };
export type CreatorPublicationDraft = { publicationId: string | null; contentId: string; platform: CreatorPlatform; status: "planned" | "published"; title: string; copy: string; tags: string[]; plannedDate: string | null; publishedAt: string | null; url: string | null };
export type CreatorMetricDraft = { metricId: string | null; publicationId: string; capturedDate: string; views: number | null; likes: number | null; comments: number | null; favorites: number | null; shares: number | null; followersGained: number | null };
export type CreatorWeeklyReviewDraft = { reviewId: string | null; projectId: string; weekStart: string; weekEnd: string; status: "draft" | "completed"; answers: string[]; sourceMetricIds: string[]; nextActionIds: string[] };
export type ExamCampaignDraft = { campaignId: string | null; projectId: string; goalId: string | null; examName: string; examDate: string | null; currentPhase: string; primaryModule: string; status: "active" | "paused" | "completed" };
export type ExamPhasePlanDraft = { phaseId: string; name: string; status: "planned" | "active" | "completed"; primaryModule: string; goal: string; entryCriteria: string; completionCriteria: string; startDate: string | null; endDate: string | null };
export type ExamTrainingDraft = { campaignId: string; date: string; module: string; submodule: string | null; mode: "standard" | "busy" | "minimum" | "launch"; durationMinutes: number; questionCount: number; correctCount: number; reviewedMistakeCount: number; bottleneck: string | null; noteId: string | null };
export type ExamMistakeDraft = { mistakeId: string | null; campaignId: string; trainingId: string; module: string; questionRef: string; errorCause: string; correctMethod: string; status: "pending" | "redo" | "mastered"; redoDate: string | null; noteId: string | null };
export type ExamMockExamDraft = { mockExamId: string | null; campaignId: string; name: string; date: string; durationMinutes: number; questionCount: number; correctCount: number; score: number | null; sectionSummary: string; nextActionIds: string[] };
export type ExamReviewDraft = { reviewId: string | null; campaignId: string; scope: "weekly" | "phase"; periodStart: string; periodEnd: string; status: "draft" | "completed"; answers: string[]; sourceTrainingIds: string[]; sourceMistakeIds: string[]; sourceMockExamIds: string[]; nextActionIds: string[] };
export type BeautyProfileDraft = { profileId: string | null; projectId: string; goalId: string | null; targetWeightKg: number; currentTheme: string; currentStage: string; status: "active" | "paused" | "completed" };
export type WeightEntryDraft = { entryId: string | null; profileId: string; date: string; weightKg: number; appetite: number | null; energy: number | null; note: string | null };
export type PostureItemDraft = { itemId: string | null; profileId: string; name: string; status: "active" | "observing" | "resolved"; currentStage: string; plan: string; frequency: string; subjective: string | null; professionalNote: string | null; assessmentDate: string | null; nextReviewDate: string | null };
export type BeautyTrainingDraft = { profileId: string; date: string; kind: "posture" | "fitness" | "badminton" | "recovery"; theme: string; durationMinutes: number; intensity: number | null; subjective: string | null; noteId: string | null };
export type HealthPhotoDraft = { profileId: string; noteId: string; sourcePath: string; date: string; stage: string; view: "front" | "side" | "back" | "detail"; weightKg: number | null; observation: string | null };
export type BeautyReviewDraft = { reviewId: string | null; profileId: string; periodStart: string; periodEnd: string; status: "draft" | "completed"; answers: string[]; sourceWeightEntryIds: string[]; sourceTrainingIds: string[]; sourcePhotoIds: string[]; nextActionIds: string[] };
export type StoreToken = { workspaceRevision: number; generationSha256: string };
export type StoreNotice = { kind: "committedPendingCleanup"; txid: string; message: string };
export type WorkspaceResult = { snapshot: WorkspaceSnapshot; token: StoreToken; notices: StoreNotice[] };

export function sameStoreToken(left: StoreToken, right: StoreToken) {
  return left.workspaceRevision === right.workspaceRevision
    && left.generationSha256 === right.generationSha256;
}
export type CommandError = {
  code: string;
  message: string;
  retryable: boolean;
  requiresReload: boolean;
  canRestoreBackup: boolean;
};

export interface WorkspaceRepository {
  load(): Promise<WorkspaceResult>;
  restoreLatestBackup(expectedToken?: StoreToken): Promise<WorkspaceResult>;
  createProject(expectedToken: StoreToken, name: string, description: string): Promise<WorkspaceResult>;
  setProjectStatus(expectedToken: StoreToken, projectId: string, status: ProjectStatus): Promise<WorkspaceResult>;
  saveWorkflow(expectedToken: StoreToken, workflowId: string | null, name: string, stages: WorkflowStageDraft[]): Promise<WorkspaceResult>;
  applyWorkflow(expectedToken: StoreToken, projectId: string, workflowId: string | null, stageId: string | null): Promise<WorkspaceResult>;
  importAttachment(expectedToken: StoreToken, noteId: string, sourcePath: string): Promise<WorkspaceResult>;
  revealAttachment(attachmentId: string): Promise<void>;
  createNote(expectedToken: StoreToken, input: { projectId: string; parentId: string | null; kind: NoteKind; title: string }): Promise<WorkspaceResult>;
  updateNote(expectedToken: StoreToken, input: { noteId: string; title: string; content: string }): Promise<WorkspaceResult>;
  createGoal(expectedToken: StoreToken, input: GoalDraft): Promise<WorkspaceResult>;
  updateGoal(expectedToken: StoreToken, input: GoalUpdate): Promise<WorkspaceResult>;
  createAction(expectedToken: StoreToken, input: { projectId: string; goalId: string | null; title: string; sourceNoteIds: string[] }): Promise<WorkspaceResult>;
  setActionStatus(expectedToken: StoreToken, actionId: string, status: ActionStatus): Promise<WorkspaceResult>;
  scheduleAction(expectedToken: StoreToken, actionId: string, plannedDate: string | null, coreRank: number | null): Promise<WorkspaceResult>;
  createTimePlan(expectedToken: StoreToken, input: { title: string; actionId: string | null; projectId: string | null; startAt: string; endAt: string }): Promise<WorkspaceResult>;
  setTimePlanStatus(expectedToken: StoreToken, planId: string, status: "planned" | "completed" | "cancelled"): Promise<WorkspaceResult>;
  recordTimeSession(expectedToken: StoreToken, input: { title: string; actionId: string | null; planId: string | null; projectId: string | null; date: string; startAt: string | null; endAt: string | null; durationMinutes: number | null; precision: "exact" | "approximate"; captureMode: "manual" | "backfill"; note: string | null }): Promise<WorkspaceResult>;
  startTimer(expectedToken: StoreToken, input: { title: string; actionId: string | null; planId: string | null; projectId: string | null; date: string }): Promise<WorkspaceResult>;
  stopTimer(expectedToken: StoreToken, sessionId: string): Promise<WorkspaceResult>;
  finishActionExecution(expectedToken: StoreToken, actionId: string, sessionId: string | null): Promise<WorkspaceResult>;
  initializeFinanceDefaults(expectedToken: StoreToken): Promise<WorkspaceResult>;
  saveFinanceAccount(expectedToken: StoreToken, input: FinanceAccountDraft): Promise<WorkspaceResult>;
  saveFinanceCategory(expectedToken: StoreToken, input: FinanceCategoryDraft): Promise<WorkspaceResult>;
  saveProjectBudget(expectedToken: StoreToken, input: ProjectBudgetDraft): Promise<WorkspaceResult>;
  recordFinanceTransaction(expectedToken: StoreToken, input: FinanceTransactionDraft): Promise<WorkspaceResult>;
  setFinanceTransactionStatus(expectedToken: StoreToken, transactionId: string, status: "posted" | "voided"): Promise<WorkspaceResult>;
  initializeHabitDefaults(expectedToken: StoreToken): Promise<WorkspaceResult>;
  saveHabit(expectedToken: StoreToken, input: HabitDraft): Promise<WorkspaceResult>;
  recordHabitLog(expectedToken: StoreToken, input: { habitId: string; date: string; status: "completed" | "missed"; note: string | null }): Promise<WorkspaceResult>;
  clearHabitLog(expectedToken: StoreToken, habitId: string, date: string): Promise<WorkspaceResult>;
  setHabitPaused(expectedToken: StoreToken, habitId: string, paused: boolean, date: string): Promise<WorkspaceResult>;
  saveJournalEntry(expectedToken: StoreToken, input: { date: string; mood: number | null; energy: number | null; answers: string[] }): Promise<WorkspaceResult>;
  setJournalStatus(expectedToken: StoreToken, date: string, status: "draft" | "completed"): Promise<WorkspaceResult>;
  saveReviewEntry(expectedToken: StoreToken, input: ReviewDraft): Promise<WorkspaceResult>;
  setReviewStatus(expectedToken: StoreToken, reviewId: string, status: "draft" | "completed"): Promise<WorkspaceResult>;
  saveCreatorContent(expectedToken: StoreToken, input: CreatorContentDraft): Promise<WorkspaceResult>;
  saveCreatorPublication(expectedToken: StoreToken, input: CreatorPublicationDraft): Promise<WorkspaceResult>;
  saveCreatorMetric(expectedToken: StoreToken, input: CreatorMetricDraft): Promise<WorkspaceResult>;
  saveCreatorWeeklyReview(expectedToken: StoreToken, input: CreatorWeeklyReviewDraft): Promise<WorkspaceResult>;
  saveExamCampaign(expectedToken: StoreToken, input: ExamCampaignDraft): Promise<WorkspaceResult>;
  saveExamPhasePlan(expectedToken: StoreToken, input: ExamPhasePlanDraft): Promise<WorkspaceResult>;
  recordExamTraining(expectedToken: StoreToken, input: ExamTrainingDraft): Promise<WorkspaceResult>;
  saveExamMistake(expectedToken: StoreToken, input: ExamMistakeDraft): Promise<WorkspaceResult>;
  saveExamMockExam(expectedToken: StoreToken, input: ExamMockExamDraft): Promise<WorkspaceResult>;
  saveExamReview(expectedToken: StoreToken, input: ExamReviewDraft): Promise<WorkspaceResult>;
  saveBeautyProfile(expectedToken: StoreToken, input: BeautyProfileDraft): Promise<WorkspaceResult>;
  saveWeightEntry(expectedToken: StoreToken, input: WeightEntryDraft): Promise<WorkspaceResult>;
  savePostureItem(expectedToken: StoreToken, input: PostureItemDraft): Promise<WorkspaceResult>;
  recordBeautyTraining(expectedToken: StoreToken, input: BeautyTrainingDraft): Promise<WorkspaceResult>;
  importHealthPhoto(expectedToken: StoreToken, input: HealthPhotoDraft): Promise<WorkspaceResult>;
  healthPhotoPreview(photoId: string): Promise<string | null>;
  saveBeautyReview(expectedToken: StoreToken, input: BeautyReviewDraft): Promise<WorkspaceResult>;
  createCardCandidate(expectedToken: StoreToken, input: { sourceJournalId: string; sourcePromptIndex: number; sourceExcerpt: string; cardType: CardType; title: string; content: string }): Promise<WorkspaceResult>;
  updateCardCandidate(expectedToken: StoreToken, input: { candidateId: string; cardType: CardType; title: string; content: string }): Promise<WorkspaceResult>;
  reviewCardCandidate(expectedToken: StoreToken, candidateId: string, decision: "accept" | "reject", rejectionReason: string | null): Promise<WorkspaceResult>;
  updateKnowledgeCard(expectedToken: StoreToken, input: { cardId: string; cardType: CardType; title: string; summary: string | null; content: string; evidence: string | null; applicableScenario: string | null; boundary: string | null; status: "active" | "archived" }): Promise<WorkspaceResult>;
}

class TauriWorkspaceRepository implements WorkspaceRepository {
  load = async () => normalizeResult(await invoke<WorkspaceResult>("load_workspace"));
  restoreLatestBackup = async (expectedToken?: StoreToken) => normalizeResult(await invoke<WorkspaceResult>("restore_latest_backup", { input: { expectedToken: expectedToken ?? null } }));
  createProject = async (expectedToken: StoreToken, name: string, description: string) => normalizeResult(await invoke<WorkspaceResult>("create_project", { input: { expectedToken, name, description } }));
  setProjectStatus = async (expectedToken: StoreToken, projectId: string, status: ProjectStatus) => normalizeResult(await invoke<WorkspaceResult>("set_project_status", { input: { expectedToken, projectId, status } }));
  saveWorkflow = async (expectedToken: StoreToken, workflowId: string | null, name: string, stages: WorkflowStageDraft[]) => normalizeResult(await invoke<WorkspaceResult>("save_workflow", { input: { expectedToken, workflowId, name, stages } }));
  applyWorkflow = async (expectedToken: StoreToken, projectId: string, workflowId: string | null, stageId: string | null) => normalizeResult(await invoke<WorkspaceResult>("apply_workflow", { input: { expectedToken, projectId, workflowId, stageId } }));
  importAttachment = async (expectedToken: StoreToken, noteId: string, sourcePath: string) => normalizeResult(await invoke<WorkspaceResult>("import_attachment", { input: { expectedToken, noteId, sourcePath } }));
  revealAttachment = async (attachmentId: string) => invoke<void>("reveal_attachment", { attachmentId });
  createNote = async (expectedToken: StoreToken, input: { projectId: string; parentId: string | null; kind: NoteKind; title: string }) => normalizeResult(await invoke<WorkspaceResult>("create_note", { input: { expectedToken, ...input } }));
  updateNote = async (expectedToken: StoreToken, input: { noteId: string; title: string; content: string }) => normalizeResult(await invoke<WorkspaceResult>("update_note", { input: { expectedToken, ...input } }));
  createGoal = async (expectedToken: StoreToken, input: GoalDraft) => normalizeResult(await invoke<WorkspaceResult>("create_goal", { input: { expectedToken, type: "numeric", ...input } }));
  updateGoal = async (expectedToken: StoreToken, input: GoalUpdate) => normalizeResult(await invoke<WorkspaceResult>("update_goal", { input: { expectedToken, ...input } }));
  createAction = async (expectedToken: StoreToken, input: { projectId: string; goalId: string | null; title: string; sourceNoteIds: string[] }) => normalizeResult(await invoke<WorkspaceResult>("create_action", { input: { expectedToken, ...input } }));
  setActionStatus = async (expectedToken: StoreToken, actionId: string, status: ActionStatus) => normalizeResult(await invoke<WorkspaceResult>("set_action_status", { input: { expectedToken, actionId, status } }));
  scheduleAction = async (expectedToken: StoreToken, actionId: string, plannedDate: string | null, coreRank: number | null) => normalizeResult(await invoke<WorkspaceResult>("schedule_action", { input: { expectedToken, actionId, plannedDate, coreRank } }));
  createTimePlan = async (expectedToken: StoreToken, input: { title: string; actionId: string | null; projectId: string | null; startAt: string; endAt: string }) => normalizeResult(await invoke<WorkspaceResult>("create_time_plan", { input: { expectedToken, ...input } }));
  setTimePlanStatus = async (expectedToken: StoreToken, planId: string, status: "planned" | "completed" | "cancelled") => normalizeResult(await invoke<WorkspaceResult>("set_time_plan_status", { input: { expectedToken, planId, status } }));
  recordTimeSession = async (expectedToken: StoreToken, input: { title: string; actionId: string | null; planId: string | null; projectId: string | null; date: string; startAt: string | null; endAt: string | null; durationMinutes: number | null; precision: "exact" | "approximate"; captureMode: "manual" | "backfill"; note: string | null }) => normalizeResult(await invoke<WorkspaceResult>("record_time_session", { input: { expectedToken, ...input } }));
  startTimer = async (expectedToken: StoreToken, input: { title: string; actionId: string | null; planId: string | null; projectId: string | null; date: string }) => normalizeResult(await invoke<WorkspaceResult>("start_timer", { input: { expectedToken, ...input } }));
  stopTimer = async (expectedToken: StoreToken, sessionId: string) => normalizeResult(await invoke<WorkspaceResult>("stop_timer", { input: { expectedToken, sessionId } }));
  finishActionExecution = async (expectedToken: StoreToken, actionId: string, sessionId: string | null) => normalizeResult(await invoke<WorkspaceResult>("finish_action_execution", { input: { expectedToken, actionId, sessionId } }));
  initializeFinanceDefaults = async (expectedToken: StoreToken) => normalizeResult(await invoke<WorkspaceResult>("initialize_finance_defaults", { input: { expectedToken } }));
  saveFinanceAccount = async (expectedToken: StoreToken, input: FinanceAccountDraft) => normalizeResult(await invoke<WorkspaceResult>("save_finance_account", { input: { expectedToken, ...input } }));
  saveFinanceCategory = async (expectedToken: StoreToken, input: FinanceCategoryDraft) => normalizeResult(await invoke<WorkspaceResult>("save_finance_category", { input: { expectedToken, ...input } }));
  saveProjectBudget = async (expectedToken: StoreToken, input: ProjectBudgetDraft) => normalizeResult(await invoke<WorkspaceResult>("save_project_budget", { input: { expectedToken, ...input } }));
  recordFinanceTransaction = async (expectedToken: StoreToken, input: FinanceTransactionDraft) => normalizeResult(await invoke<WorkspaceResult>("record_finance_transaction", { input: { expectedToken, ...input } }));
  setFinanceTransactionStatus = async (expectedToken: StoreToken, transactionId: string, status: "posted" | "voided") => normalizeResult(await invoke<WorkspaceResult>("set_finance_transaction_status", { input: { expectedToken, transactionId, status } }));
  initializeHabitDefaults = async (expectedToken: StoreToken) => normalizeResult(await invoke<WorkspaceResult>("initialize_habit_defaults", { input: { expectedToken } }));
  saveHabit = async (expectedToken: StoreToken, input: HabitDraft) => normalizeResult(await invoke<WorkspaceResult>("save_habit", { input: { expectedToken, ...input } }));
  recordHabitLog = async (expectedToken: StoreToken, input: { habitId: string; date: string; status: "completed" | "missed"; note: string | null }) => normalizeResult(await invoke<WorkspaceResult>("record_habit_log", { input: { expectedToken, ...input } }));
  clearHabitLog = async (expectedToken: StoreToken, habitId: string, date: string) => normalizeResult(await invoke<WorkspaceResult>("clear_habit_log", { input: { expectedToken, habitId, date } }));
  setHabitPaused = async (expectedToken: StoreToken, habitId: string, paused: boolean, date: string) => normalizeResult(await invoke<WorkspaceResult>("set_habit_paused", { input: { expectedToken, habitId, paused, date } }));
  saveJournalEntry = async (expectedToken: StoreToken, input: { date: string; mood: number | null; energy: number | null; answers: string[] }) => normalizeResult(await invoke<WorkspaceResult>("save_journal_entry", { input: { expectedToken, ...input } }));
  setJournalStatus = async (expectedToken: StoreToken, date: string, status: "draft" | "completed") => normalizeResult(await invoke<WorkspaceResult>("set_journal_status", { input: { expectedToken, date, status } }));
  saveReviewEntry = async (expectedToken: StoreToken, input: ReviewDraft) => normalizeResult(await invoke<WorkspaceResult>("save_review_entry", { input: { expectedToken, ...input } }));
  setReviewStatus = async (expectedToken: StoreToken, reviewId: string, status: "draft" | "completed") => normalizeResult(await invoke<WorkspaceResult>("set_review_status", { input: { expectedToken, reviewId, status } }));
  saveCreatorContent = async (expectedToken: StoreToken, input: CreatorContentDraft) => normalizeResult(await invoke<WorkspaceResult>("save_creator_content", { input: { expectedToken, ...input } }));
  saveCreatorPublication = async (expectedToken: StoreToken, input: CreatorPublicationDraft) => normalizeResult(await invoke<WorkspaceResult>("save_creator_publication", { input: { expectedToken, ...input } }));
  saveCreatorMetric = async (expectedToken: StoreToken, input: CreatorMetricDraft) => normalizeResult(await invoke<WorkspaceResult>("save_creator_metric", { input: { expectedToken, ...input } }));
  saveCreatorWeeklyReview = async (expectedToken: StoreToken, input: CreatorWeeklyReviewDraft) => normalizeResult(await invoke<WorkspaceResult>("save_creator_weekly_review", { input: { expectedToken, ...input } }));
  saveExamCampaign = async (expectedToken: StoreToken, input: ExamCampaignDraft) => normalizeResult(await invoke<WorkspaceResult>("save_exam_campaign", { input: { expectedToken, ...input } }));
  saveExamPhasePlan = async (expectedToken: StoreToken, input: ExamPhasePlanDraft) => normalizeResult(await invoke<WorkspaceResult>("save_exam_phase_plan", { input: { expectedToken, ...input } }));
  recordExamTraining = async (expectedToken: StoreToken, input: ExamTrainingDraft) => normalizeResult(await invoke<WorkspaceResult>("record_exam_training", { input: { expectedToken, ...input } }));
  saveExamMistake = async (expectedToken: StoreToken, input: ExamMistakeDraft) => normalizeResult(await invoke<WorkspaceResult>("save_exam_mistake", { input: { expectedToken, ...input } }));
  saveExamMockExam = async (expectedToken: StoreToken, input: ExamMockExamDraft) => normalizeResult(await invoke<WorkspaceResult>("save_exam_mock_exam", { input: { expectedToken, ...input } }));
  saveExamReview = async (expectedToken: StoreToken, input: ExamReviewDraft) => normalizeResult(await invoke<WorkspaceResult>("save_exam_review", { input: { expectedToken, ...input } }));
  saveBeautyProfile = async (expectedToken: StoreToken, input: BeautyProfileDraft) => normalizeResult(await invoke<WorkspaceResult>("save_beauty_profile", { input: { expectedToken, ...input } }));
  saveWeightEntry = async (expectedToken: StoreToken, input: WeightEntryDraft) => normalizeResult(await invoke<WorkspaceResult>("save_weight_entry", { input: { expectedToken, ...input } }));
  savePostureItem = async (expectedToken: StoreToken, input: PostureItemDraft) => normalizeResult(await invoke<WorkspaceResult>("save_posture_item", { input: { expectedToken, ...input } }));
  recordBeautyTraining = async (expectedToken: StoreToken, input: BeautyTrainingDraft) => normalizeResult(await invoke<WorkspaceResult>("record_beauty_training", { input: { expectedToken, ...input } }));
  importHealthPhoto = async (expectedToken: StoreToken, input: HealthPhotoDraft) => normalizeResult(await invoke<WorkspaceResult>("import_health_photo", { input: { expectedToken, ...input } }));
  healthPhotoPreview = async (photoId: string) => invoke<string>("health_photo_preview", { photoId });
  saveBeautyReview = async (expectedToken: StoreToken, input: BeautyReviewDraft) => normalizeResult(await invoke<WorkspaceResult>("save_beauty_review", { input: { expectedToken, ...input } }));
  createCardCandidate = async (expectedToken: StoreToken, input: { sourceJournalId: string; sourcePromptIndex: number; sourceExcerpt: string; cardType: CardType; title: string; content: string }) => normalizeResult(await invoke<WorkspaceResult>("create_card_candidate", { input: { expectedToken, ...input } }));
  updateCardCandidate = async (expectedToken: StoreToken, input: { candidateId: string; cardType: CardType; title: string; content: string }) => normalizeResult(await invoke<WorkspaceResult>("update_card_candidate", { input: { expectedToken, ...input } }));
  reviewCardCandidate = async (expectedToken: StoreToken, candidateId: string, decision: "accept" | "reject", rejectionReason: string | null) => normalizeResult(await invoke<WorkspaceResult>("review_card_candidate", { input: { expectedToken, candidateId, decision, rejectionReason } }));
  updateKnowledgeCard = async (expectedToken: StoreToken, input: { cardId: string; cardType: CardType; title: string; summary: string | null; content: string; evidence: string | null; applicableScenario: string | null; boundary: string | null; status: "active" | "archived" }) => normalizeResult(await invoke<WorkspaceResult>("update_knowledge_card", { input: { expectedToken, ...input } }));
}

const STORAGE_KEY = "lifeos-formal-workspace-v1";
const BACKUP_KEY = `${STORAGE_KEY}-backup`;
const LOCK_KEY = `${STORAGE_KEY}-write`;
const now = () => new Date().toISOString();
const id = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
const emptyWorkspace = (): WorkspaceSnapshot => addHabitDefaults(addFinanceDefaults({ schemaVersion: 1, id: id("ws"), name: "我的 LifeOS", revision: 0, projects: [], notes: [], goals: [], actions: [], workflows: [], timePlans: [], timeSessions: [], financeAccounts: [], financeCategories: [], projectBudgets: [], financeTransactions: [], habits: [], habitLogs: [], habitPauses: [], journalEntries: [], reviewEntries: [], creatorContents: [], creatorPublications: [], creatorMetrics: [], creatorWeeklyReviews: [], examCampaigns: [], examPhasePlans: [], examTrainings: [], examMistakes: [], examMockExams: [], examReviews: [], beautyProfiles: [], weightEntries: [], postureItems: [], beautyTrainings: [], healthPhotos: [], beautyReviews: [], cardCandidates: [], knowledgeCards: [], attachments: [], createdAt: now(), updatedAt: now() }));

/** Front-end development adapter only. Formal desktop runs always use Tauri. */
export class BrowserDevelopmentRepository implements WorkspaceRepository {
  constructor(private readonly storage: Storage, private readonly locks: BrowserLockManager | null = browserLockManager()) {}

  async load(): Promise<WorkspaceResult> {
    try {
      let raw = this.storage.getItem(STORAGE_KEY);
      if (raw == null) {
        return await this.withWriteLock(async () => {
          const current = this.storage.getItem(STORAGE_KEY);
          if (current != null) return this.resultFromRaw(current);
          return this.saveDirect(emptyWorkspace());
        });
      }
      return await this.resultFromRaw(raw);
    } catch (reason) {
      throw browserError("storageUnavailable", `无法读取浏览器开发工作区：${messageOf(reason)}`, false, false, this.hasBackup());
    }
  }

  async restoreLatestBackup(expectedToken?: StoreToken): Promise<WorkspaceResult> {
    return this.withWriteLock(async () => {
      const backupRaw = this.storage.getItem(BACKUP_KEY);
      if (!backupRaw) throw browserError("validation", "没有可恢复的工作区备份", false, false, false);
      let snapshot: WorkspaceSnapshot;
      try { snapshot = parseValidatedSnapshot(backupRaw); }
      catch (reason) { throw browserError("storageUnavailable", `浏览器开发备份损坏：${messageOf(reason)}`); }

      const currentRaw = this.storage.getItem(STORAGE_KEY);
      let currentSnapshot: WorkspaceSnapshot | null = null;
      if (currentRaw != null) {
        try { currentSnapshot = parseValidatedSnapshot(currentRaw); }
        catch { currentSnapshot = null; }
      }
      if (expectedToken) {
        if (!currentSnapshot || currentRaw == null) throw browserError("storageUnavailable", "当前工作区无法校验，不能使用已有令牌恢复", false, false, true);
        requireToken(expectedToken, { workspaceRevision: currentSnapshot.revision, generationSha256: await sha256(currentRaw) }, true);
      } else if (currentSnapshot) {
        throw browserError("validation", "当前工作区仍然有效，恢复备份必须提供最新令牌", false, false, true);
      } else if (currentRaw == null) {
        throw browserError("storageUnavailable", "当前工作区不存在，不能执行无令牌恢复", false, false, true);
      }

      const restored = { ...snapshot, revision: Math.max(snapshot.revision, currentSnapshot?.revision ?? snapshot.revision) + 1, updatedAt: now() };
      return this.saveDirect(restored);
    });
  }

  private async mutate(expectedToken: StoreToken, operation: (snapshot: WorkspaceSnapshot) => WorkspaceSnapshot) {
    return this.withWriteLock(async () => {
      const current = await this.loadCurrentUnlocked();
      requireToken(expectedToken, current.token, this.hasBackup());
      const prepared = await this.prepareResult({ ...operation(current.snapshot), revision: current.snapshot.revision + 1, updatedAt: now() });
      this.storage.setItem(BACKUP_KEY, JSON.stringify(current.snapshot));
      this.storage.setItem(STORAGE_KEY, prepared.raw);
      return prepared.result;
    });
  }

  private async saveDirect(snapshot: WorkspaceSnapshot) {
    const prepared = await this.prepareResult(snapshot);
    this.storage.setItem(STORAGE_KEY, prepared.raw);
    return prepared.result;
  }

  private async prepareResult(snapshot: WorkspaceSnapshot) {
    const normalized = normalize(snapshot);
    validateSnapshot(normalized);
    const raw = JSON.stringify(normalized);
    const result: WorkspaceResult = { snapshot: normalized, token: { workspaceRevision: normalized.revision, generationSha256: await sha256(raw) }, notices: [] };
    return { raw, result };
  }

  private async resultFromRaw(raw: string): Promise<WorkspaceResult> {
    const snapshot = parseValidatedSnapshot(raw);
    return { snapshot, token: { workspaceRevision: snapshot.revision, generationSha256: await sha256(raw) }, notices: [] };
  }

  private async loadCurrentUnlocked() {
    const raw = this.storage.getItem(STORAGE_KEY);
    if (raw == null) throw browserError("generationConflict", "工作区文件已被外部删除，请重新加载", true, true, this.hasBackup());
    return this.resultFromRaw(raw);
  }

  private hasBackup() {
    try {
      const raw = this.storage.getItem(BACKUP_KEY);
      if (raw == null) return false;
      parseValidatedSnapshot(raw);
      return true;
    }
    catch { return false; }
  }

  private withWriteLock<T>(operation: () => Promise<T>): Promise<T> {
    if (!this.locks) return Promise.reject(browserError("storageLocked", "浏览器不支持 Web Locks，开发仓库已禁止写入", false, false, this.hasBackup()));
    return this.locks.request(LOCK_KEY, operation);
  }

  createProject(expectedToken: StoreToken, name: string, description: string) { return this.mutate(expectedToken, (ws) => { const stamp = now(); return { ...ws, projects: [...ws.projects, { id: id("prj"), workspaceId: ws.id, name: required(name, "项目名称"), description: description.trim(), status: "active", workflowId: null, currentStageId: null, createdAt: stamp, updatedAt: stamp }] }; }); }
  setProjectStatus(expectedToken: StoreToken, projectId: string, status: ProjectStatus) { return this.mutate(expectedToken, (ws) => { if (!ws.projects.some((item) => item.id === projectId)) throw browserError("validation", "项目不存在"); return { ...ws, projects: ws.projects.map((item) => item.id === projectId ? { ...item, status, updatedAt: now() } : item) }; }); }
  saveWorkflow(expectedToken: StoreToken, workflowId: string | null, name: string, stages: WorkflowStageDraft[]) { return this.mutate(expectedToken, (ws) => { const cleanName = required(name, "工作流名称"); if (stages.length < 1 || stages.length > 12) throw browserError("validation", "工作流必须包含 1—12 个阶段"); const existing = workflowId ? ws.workflows.find((item) => item.id === workflowId) : null; if (workflowId && !existing) throw browserError("validation", "工作流不存在"); const names = new Set<string>(); const normalizedStages = stages.map((stage, sortOrder) => { const stageName = required(stage.name, "阶段名称"); if (names.has(stageName)) throw browserError("validation", "阶段名称不能重复"); names.add(stageName); if (!["neutral", "blue", "peach", "sage", "rose"].includes(stage.tone)) throw browserError("validation", "阶段颜色无效"); if (stage.id && !existing?.stages.some((item) => item.id === stage.id)) throw browserError("validation", "阶段 ID 不属于当前工作流"); return { id: stage.id ?? id("stage"), name: stageName, tone: stage.tone, sortOrder }; }); if (existing) { const remaining = new Set(normalizedStages.map((stage) => stage.id)); const project = ws.projects.find((item) => item.workflowId === existing.id && item.currentStageId && !remaining.has(item.currentStageId)); if (project) throw browserError("validation", `阶段仍被项目 ${project.name} 使用`); return { ...ws, workflows: ws.workflows.map((item) => item.id === existing.id ? { ...item, name: cleanName, stages: normalizedStages, updatedAt: now() } : item) }; } const stamp = now(); return { ...ws, workflows: [...ws.workflows, { id: id("wf"), name: cleanName, stages: normalizedStages, createdAt: stamp, updatedAt: stamp }] }; }); }
  applyWorkflow(expectedToken: StoreToken, projectId: string, workflowId: string | null, stageId: string | null) { return this.mutate(expectedToken, (ws) => { const project = ws.projects.find((item) => item.id === projectId); if (!project) throw browserError("validation", "项目不存在"); if ((workflowId == null) !== (stageId == null)) throw browserError("validation", "工作流和阶段必须同时设置"); if (workflowId) { const workflow = ws.workflows.find((item) => item.id === workflowId); if (!workflow || !workflow.stages.some((stage) => stage.id === stageId)) throw browserError("validation", "阶段不属于所选工作流"); } return { ...ws, projects: ws.projects.map((item) => item.id === projectId ? { ...item, workflowId, currentStageId: stageId, updatedAt: now() } : item) }; }); }
  importAttachment(_expectedToken: StoreToken, _noteId: string, _sourcePath: string): Promise<WorkspaceResult> { return Promise.reject(browserError("unsupportedOperation", "附件导入仅在 LifeOS 桌面 App 中可用")); }
  revealAttachment(_attachmentId: string): Promise<void> { return Promise.reject(browserError("unsupportedOperation", "附件定位仅在 LifeOS 桌面 App 中可用")); }
  createNote(expectedToken: StoreToken, input: { projectId: string; parentId: string | null; kind: NoteKind; title: string }) { return this.mutate(expectedToken, (ws) => { const stamp = now(); if (!ws.projects.some((item) => item.id === input.projectId)) throw browserError("validation", "项目不存在"); if (input.parentId && !ws.notes.some((item) => item.id === input.parentId && item.projectId === input.projectId && item.kind === "folder")) throw browserError("validation", "父级必须是同一项目中的文件夹"); return { ...ws, notes: [...ws.notes, { id: id("note"), ...input, title: required(input.title, "笔记标题"), content: "", sortOrder: ws.notes.filter((item) => item.projectId === input.projectId && item.parentId === input.parentId).length, createdAt: stamp, updatedAt: stamp }] }; }); }
  updateNote(expectedToken: StoreToken, input: { noteId: string; title: string; content: string }) { return this.mutate(expectedToken, (ws) => { if (!ws.notes.some((item) => item.id === input.noteId)) throw browserError("validation", "笔记不存在"); return { ...ws, notes: ws.notes.map((item) => item.id === input.noteId ? { ...item, title: required(input.title, "笔记标题"), content: item.kind === "folder" ? "" : input.content, updatedAt: now() } : item) }; }); }
  createGoal(expectedToken: StoreToken, input: GoalDraft) { return this.mutate(expectedToken, (ws) => { validateSources(ws, input.projectId, input.sourceNoteIds); validateNumericGoal(input.currentValue, input.targetValue); validateDate(input.deadline); const stamp = now(); return { ...ws, goals: [...ws.goals, { id: id("goal"), ...input, type: "numeric", title: required(input.title, "目标名称"), status: "active", createdAt: stamp, updatedAt: stamp }] }; }); }
  updateGoal(expectedToken: StoreToken, input: GoalUpdate) { return this.mutate(expectedToken, (ws) => { const old = ws.goals.find((item) => item.id === input.goalId); if (!old) throw browserError("validation", "目标不存在"); if (old.type !== "numeric") throw browserError("validation", "阶段目标当前仅支持只读，不能编辑"); validateSources(ws, old.projectId, input.sourceNoteIds); validateNumericGoal(input.currentValue, input.targetValue); validateDate(input.deadline); const { goalId, ...changes } = input; return { ...ws, goals: ws.goals.map((item) => item.id === goalId ? { ...item, ...changes, title: required(changes.title, "目标名称"), updatedAt: now() } : item) }; }); }
  createAction(expectedToken: StoreToken, input: { projectId: string; goalId: string | null; title: string; sourceNoteIds: string[] }) { return this.mutate(expectedToken, (ws) => { validateSources(ws, input.projectId, input.sourceNoteIds); if (input.goalId && !ws.goals.some((item) => item.id === input.goalId && item.projectId === input.projectId)) throw browserError("validation", "目标不属于当前项目"); const stamp = now(); return { ...ws, actions: [...ws.actions, { id: id("act"), ...input, title: required(input.title, "行动名称"), status: "inbox", priority: "normal", plannedDate: null, coreRank: null, completedAt: null, createdAt: stamp, updatedAt: stamp }] }; }); }
  setActionStatus(expectedToken: StoreToken, actionId: string, status: ActionStatus) { return this.mutate(expectedToken, (ws) => { if (!ws.actions.some((item) => item.id === actionId)) throw browserError("validation", "行动不存在"); if (["completed", "cancelled"].includes(status) && ws.timeSessions.some((item) => item.actionId === actionId && item.captureMode === "timer" && item.endAt == null)) throw browserError("validation", "行动仍在计时，请先暂停或使用“停止并完成”"); return { ...ws, actions: ws.actions.map((item) => item.id === actionId ? { ...item, status, coreRank: status === "cancelled" ? null : item.coreRank, completedAt: status === "completed" ? now() : null, updatedAt: now() } : item) }; }); }
  scheduleAction(expectedToken: StoreToken, actionId: string, plannedDate: string | null, coreRank: number | null) { return this.mutate(expectedToken, (ws) => { validateDate(plannedDate); if (coreRank != null && (!Number.isInteger(coreRank) || coreRank < 1 || coreRank > 3 || !plannedDate)) throw browserError("validation", "核心任务必须先安排日期，序号只能为 1—3"); const action = ws.actions.find((item) => item.id === actionId); if (!action) throw browserError("validation", "行动不存在"); if (["completed", "cancelled"].includes(action.status)) throw browserError("validation", "请先重新打开行动再排期"); if (coreRank != null && ws.actions.some((item) => item.id !== actionId && item.status !== "cancelled" && item.plannedDate === plannedDate && item.coreRank === coreRank)) throw browserError("validation", `核心任务序号 ${coreRank} 已被占用`); return { ...ws, actions: ws.actions.map((item) => item.id === actionId ? { ...item, plannedDate, coreRank, status: plannedDate ? "planned" : "inbox", updatedAt: now() } : item) }; }); }
  createTimePlan(expectedToken: StoreToken, input: { title: string; actionId: string | null; projectId: string | null; startAt: string; endAt: string }) { return this.mutate(expectedToken, (ws) => { validateTimeLinks(ws, input.projectId, input.actionId, null); const start = timestamp(input.startAt, "计划开始时间"); const end = timestamp(input.endAt, "计划结束时间"); if (end <= start) throw browserError("validation", "计划结束时间必须晚于开始时间"); const stamp = now(); return { ...ws, timePlans: [...ws.timePlans, { id: id("plan"), ...input, title: required(input.title, "计划时间名称"), status: "planned", createdAt: stamp, updatedAt: stamp }] }; }); }
  setTimePlanStatus(expectedToken: StoreToken, planId: string, status: "planned" | "completed" | "cancelled") { return this.mutate(expectedToken, (ws) => { if (!ws.timePlans.some((item) => item.id === planId)) throw browserError("validation", "计划时间块不存在"); return { ...ws, timePlans: ws.timePlans.map((item) => item.id === planId ? { ...item, status, updatedAt: now() } : item) }; }); }
  recordTimeSession(expectedToken: StoreToken, input: { title: string; actionId: string | null; planId: string | null; projectId: string | null; date: string; startAt: string | null; endAt: string | null; durationMinutes: number | null; precision: "exact" | "approximate"; captureMode: "manual" | "backfill"; note: string | null }) { return this.mutate(expectedToken, (ws) => { validateDate(input.date); validateTimeLinks(ws, input.projectId, input.actionId, input.planId); validateSessionInput(input); const stamp = now(); return { ...ws, timeSessions: [...ws.timeSessions, { id: id("session"), ...input, title: required(input.title, "实际时间名称"), createdAt: stamp, updatedAt: stamp }] }; }); }
  startTimer(expectedToken: StoreToken, input: { title: string; actionId: string | null; planId: string | null; projectId: string | null; date: string }) { return this.mutate(expectedToken, (ws) => { validateDate(input.date); validateTimeLinks(ws, input.projectId, input.actionId, input.planId); if (ws.timeSessions.some((item) => item.precision === "exact" && item.endAt == null)) throw browserError("validation", "已有运行中的计时器"); const action = input.actionId ? ws.actions.find((item) => item.id === input.actionId) : null; if (action && ["completed", "cancelled"].includes(action.status)) throw browserError("validation", "已完成或已取消的行动不能开始计时，请先重新打开"); const stamp = now(); return { ...ws, actions: action ? ws.actions.map((item) => item.id === action.id ? { ...item, plannedDate: item.plannedDate ?? input.date, status: "in_progress", completedAt: null, updatedAt: stamp } : item) : ws.actions, timeSessions: [...ws.timeSessions, { id: id("session"), ...input, title: required(input.title, "计时名称"), startAt: stamp, endAt: null, durationMinutes: null, precision: "exact", captureMode: "timer", note: null, createdAt: stamp, updatedAt: stamp }] }; }); }
  stopTimer(expectedToken: StoreToken, sessionId: string) { return this.mutate(expectedToken, (ws) => { const session = ws.timeSessions.find((item) => item.id === sessionId); if (!session || session.captureMode !== "timer" || session.endAt != null || !session.startAt) throw browserError("validation", "该记录不是运行中的计时器"); const endAt = now(); if (timestamp(endAt, "计时结束时间") <= timestamp(session.startAt, "计时开始时间")) throw browserError("validation", "系统时间异常"); return { ...ws, timeSessions: ws.timeSessions.map((item) => item.id === sessionId ? { ...item, endAt, updatedAt: endAt } : item) }; }); }
  finishActionExecution(expectedToken: StoreToken, actionId: string, sessionId: string | null) { return this.mutate(expectedToken, (ws) => { const action = ws.actions.find((item) => item.id === actionId); if (!action) throw browserError("validation", "行动不存在"); if (["completed", "cancelled"].includes(action.status)) throw browserError("validation", "已完成或已取消的行动不能重复完成"); const running = ws.timeSessions.find((item) => item.actionId === actionId && item.captureMode === "timer" && item.endAt == null); if (sessionId && (!running || running.id !== sessionId || !running.startAt)) throw browserError("validation", "运行中的计时器与行动不匹配"); if (!sessionId && running) throw browserError("validation", "行动仍在计时，完成时必须同时停止计时器"); const stamp = now(); if (running && timestamp(stamp, "计时结束时间") <= timestamp(running.startAt!, "计时开始时间")) throw browserError("validation", "系统时间异常"); return { ...ws, actions: ws.actions.map((item) => item.id === actionId ? { ...item, status: "completed", completedAt: stamp, updatedAt: stamp } : item), timeSessions: running ? ws.timeSessions.map((item) => item.id === running.id ? { ...item, endAt: stamp, updatedAt: stamp } : item) : ws.timeSessions, timePlans: running?.planId ? ws.timePlans.map((item) => item.id === running.planId && item.status === "planned" ? { ...item, status: "completed", updatedAt: stamp } : item) : ws.timePlans }; }); }
  initializeFinanceDefaults(expectedToken: StoreToken) { return this.mutate(expectedToken, (ws) => addFinanceDefaults(ws)); }
  saveFinanceAccount(expectedToken: StoreToken, input: FinanceAccountDraft) { return this.mutate(expectedToken, (ws) => { const name = required(input.name, "账户名称"); const stamp = now(); const billing = input.accountType === "credit" ? { billingStartDay: 11, billingEndDay: 10, dueDay: 29 } : { billingStartDay: null, billingEndDay: null, dueDay: null }; if (input.accountId) { if (!ws.financeAccounts.some((item) => item.id === input.accountId)) throw browserError("validation", "财务账户不存在"); return { ...ws, financeAccounts: ws.financeAccounts.map((item) => item.id === input.accountId ? { ...item, name, type: input.accountType, openingBalanceMinor: input.openingBalanceMinor, active: input.active, ...billing, updatedAt: stamp } : item) }; } return { ...ws, financeAccounts: [...ws.financeAccounts, { id: id("account"), name, type: input.accountType, currency: "CNY", openingBalanceMinor: input.openingBalanceMinor, active: input.active, ...billing, createdAt: stamp, updatedAt: stamp }] }; }); }
  saveFinanceCategory(expectedToken: StoreToken, input: FinanceCategoryDraft) { return this.mutate(expectedToken, (ws) => { const name = required(input.name, "财务分类名称"); const stamp = now(); if (input.categoryId) { if (!ws.financeCategories.some((item) => item.id === input.categoryId)) throw browserError("validation", "财务分类不存在"); return { ...ws, financeCategories: ws.financeCategories.map((item) => item.id === input.categoryId ? { ...item, name, kind: input.kind, active: input.active, updatedAt: stamp } : item) }; } return { ...ws, financeCategories: [...ws.financeCategories, { id: id("category"), name, kind: input.kind, active: input.active, createdAt: stamp, updatedAt: stamp }] }; }); }
  saveProjectBudget(expectedToken: StoreToken, input: ProjectBudgetDraft) { return this.mutate(expectedToken, (ws) => { if (!ws.projects.some((item) => item.id === input.projectId)) throw browserError("validation", "项目不存在"); if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw browserError("validation", "预算金额必须大于 0"); validateDate(input.startDate); validateDate(input.endDate); if (input.endDate && input.endDate < input.startDate) throw browserError("validation", "预算结束日期不能早于开始日期"); if (input.categoryId && !ws.financeCategories.some((item) => item.id === input.categoryId && item.kind === "expense")) throw browserError("validation", "预算分类必须是支出分类"); const stamp = now(); if (input.budgetId) { const existing = ws.projectBudgets.find((item) => item.id === input.budgetId); if (!existing || existing.projectId !== input.projectId) throw browserError("validation", "项目预算不存在或项目不匹配"); return { ...ws, projectBudgets: ws.projectBudgets.map((item) => item.id === input.budgetId ? { ...item, name: required(input.name, "预算名称"), amountMinor: input.amountMinor, categoryId: input.categoryId, startDate: input.startDate, endDate: input.endDate, status: input.status, updatedAt: stamp } : item) }; } return { ...ws, projectBudgets: [...ws.projectBudgets, { id: id("budget"), projectId: input.projectId, name: required(input.name, "预算名称"), amountMinor: input.amountMinor, currency: "CNY", categoryId: input.categoryId, startDate: input.startDate, endDate: input.endDate, status: input.status, createdAt: stamp, updatedAt: stamp }] }; }); }
  recordFinanceTransaction(expectedToken: StoreToken, input: FinanceTransactionDraft) { return this.mutate(expectedToken, (ws) => { if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw browserError("validation", "交易金额必须大于 0"); requireTimestamp(input.occurredAt, "交易发生时间"); if (!ws.financeAccounts.some((item) => item.id === input.accountId && item.active)) throw browserError("validation", "交易账户不存在或已停用"); let normalized = { ...input }; if (input.transactionType === "refund") { const original = ws.financeTransactions.find((item) => item.id === input.linkedTransactionId && item.type === "expense" && item.status === "posted"); if (!original) throw browserError("validation", "退款必须关联有效原消费"); const refunded = ws.financeTransactions.filter((item) => item.type === "refund" && item.status === "posted" && item.linkedTransactionId === original.id).reduce((sum, item) => sum + item.amountMinor, 0); if (refunded + input.amountMinor > original.amountMinor) throw browserError("validation", "累计退款不能超过原消费"); normalized = { ...normalized, categoryId: original.categoryId, projectId: original.projectId, projectBudgetId: original.projectBudgetId, targetAccountId: null }; } const stamp = now(); return { ...ws, financeTransactions: [...ws.financeTransactions, { id: id("txn"), type: normalized.transactionType, occurredAt: normalized.occurredAt, amountMinor: normalized.amountMinor, currency: "CNY", accountId: normalized.accountId, targetAccountId: normalized.targetAccountId, channel: normalized.channel, categoryId: normalized.categoryId, projectId: normalized.projectId, projectBudgetId: normalized.projectBudgetId, merchant: cleanText(normalized.merchant), note: cleanText(normalized.note), status: "posted", linkedTransactionId: normalized.transactionType === "refund" ? normalized.linkedTransactionId : null, createdAt: stamp, updatedAt: stamp }] }; }); }
  setFinanceTransactionStatus(expectedToken: StoreToken, transactionId: string, status: "posted" | "voided") { return this.mutate(expectedToken, (ws) => { const transaction = ws.financeTransactions.find((item) => item.id === transactionId); if (!transaction) throw browserError("validation", "财务流水不存在"); if (transaction.type === "expense" && status === "voided" && ws.financeTransactions.some((item) => item.type === "refund" && item.status === "posted" && item.linkedTransactionId === transactionId)) throw browserError("validation", "存在有效退款时不能作废原消费"); return { ...ws, financeTransactions: ws.financeTransactions.map((item) => item.id === transactionId ? { ...item, status, updatedAt: now() } : item) }; }); }
  initializeHabitDefaults(expectedToken: StoreToken) { return this.mutate(expectedToken, addHabitDefaults); }
  saveHabit(expectedToken: StoreToken, input: HabitDraft) { return this.mutate(expectedToken, (ws) => {
    const name = required(input.name, "习惯名称"); const group = required(input.group, "习惯分组"); validateDate(input.startDate);
    const weekdays = [...new Set(input.weekdays)].sort((a, b) => a - b);
    if (input.frequencyType === "daily" && (weekdays.length || input.weeklyTarget != null)) throw browserError("validation", "每日习惯不能设置星期或周目标");
    if (input.frequencyType === "weekdays" && (!weekdays.length || weekdays.some((day) => day < 1 || day > 7) || input.weeklyTarget != null)) throw browserError("validation", "指定星期习惯配置无效");
    if (input.frequencyType === "weekly_target" && (weekdays.length || input.weeklyTarget == null || input.weeklyTarget < 1 || input.weeklyTarget > 7)) throw browserError("validation", "每周目标必须为 1—7 次");
    const stamp = now(); const normalized = { name, group, ruleText: cleanText(input.ruleText), frequencyType: input.frequencyType, weekdays, weeklyTarget: input.weeklyTarget, startDate: input.startDate, active: input.active, updatedAt: stamp };
    if (input.habitId) { if (!ws.habits.some((item) => item.id === input.habitId)) throw browserError("validation", "习惯不存在"); return { ...ws, habits: ws.habits.map((item) => item.id === input.habitId ? { ...item, ...normalized } : item) }; }
    return { ...ws, habits: [...ws.habits, { id: id("habit"), ...normalized, createdAt: stamp }] };
  }); }
  recordHabitLog(expectedToken: StoreToken, input: { habitId: string; date: string; status: "completed" | "missed"; note: string | null }) { return this.mutate(expectedToken, (ws) => {
    validateDate(input.date); const habit = ws.habits.find((item) => item.id === input.habitId && item.active); if (!habit) throw browserError("validation", "习惯不存在或已停用");
    if (!browserHabitScheduled(habit, input.date)) throw browserError("validation", "非计划日不能记录结果");
    if (browserHabitPaused(ws, input.habitId, input.date)) throw browserError("validation", "暂停日期不能记录结果");
    const stamp = now(); const existing = ws.habitLogs.find((item) => item.habitId === input.habitId && item.date === input.date);
    if (existing) return { ...ws, habitLogs: ws.habitLogs.map((item) => item.id === existing.id ? { ...item, status: input.status, note: cleanText(input.note), recordedAt: stamp, updatedAt: stamp } : item) };
    return { ...ws, habitLogs: [...ws.habitLogs, { id: id("habitlog"), habitId: input.habitId, date: input.date, status: input.status, note: cleanText(input.note), recordedAt: stamp, createdAt: stamp, updatedAt: stamp }] };
  }); }
  clearHabitLog(expectedToken: StoreToken, habitId: string, date: string) { return this.mutate(expectedToken, (ws) => { validateDate(date); if (!ws.habitLogs.some((item) => item.habitId === habitId && item.date === date)) throw browserError("validation", "该日期没有习惯记录"); return { ...ws, habitLogs: ws.habitLogs.filter((item) => !(item.habitId === habitId && item.date === date)) }; }); }
  setHabitPaused(expectedToken: StoreToken, habitId: string, paused: boolean, date: string) { return this.mutate(expectedToken, (ws) => {
    validateDate(date); const habit = ws.habits.find((item) => item.id === habitId && item.active); if (!habit) throw browserError("validation", "习惯不存在或已停用"); if (date < habit.startDate) throw browserError("validation", "暂停日期不能早于习惯开始日期");
    const open = ws.habitPauses.find((item) => item.habitId === habitId && item.endDate == null); const stamp = now();
    if (paused) { if (open) throw browserError("validation", "习惯已经处于暂停状态"); return { ...ws, habitPauses: [...ws.habitPauses, { id: id("habitpause"), habitId, startDate: date, endDate: null, createdAt: stamp, updatedAt: stamp }] }; }
    if (!open) throw browserError("validation", "习惯当前未暂停"); if (date < open.startDate) throw browserError("validation", "恢复日期不能早于暂停日期"); return { ...ws, habitPauses: ws.habitPauses.map((item) => item.id === open.id ? { ...item, endDate: date, updatedAt: stamp } : item) };
  }); }
  saveJournalEntry(expectedToken: StoreToken, input: { date: string; mood: number | null; energy: number | null; answers: string[] }) { return this.mutate(expectedToken, (ws) => {
    validateDate(input.date); if (input.answers.length !== 7) throw browserError("validation", "日记必须包含七个固定问题的回答"); if ([input.mood, input.energy].some((value) => value != null && (!Number.isInteger(value) || value < 1 || value > 5))) throw browserError("validation", "心情和能量必须为 1—5"); const stamp = now(); const current = ws.journalEntries.find((item) => item.date === input.date); if (current) return { ...ws, journalEntries: ws.journalEntries.map((item) => item.id === current.id ? { ...item, mood: input.mood, energy: input.energy, answers: input.answers, updatedAt: stamp } : item) }; return { ...ws, journalEntries: [...ws.journalEntries, { id: id("journal"), date: input.date, mood: input.mood, energy: input.energy, promptVersion: "daily-v1", status: "draft", answers: input.answers, createdAt: stamp, updatedAt: stamp }] };
  }); }
  setJournalStatus(expectedToken: StoreToken, date: string, status: "draft" | "completed") { return this.mutate(expectedToken, (ws) => { validateDate(date); if (!ws.journalEntries.some((item) => item.date === date)) throw browserError("validation", "该日期尚未创建日记"); return { ...ws, journalEntries: ws.journalEntries.map((item) => item.date === date ? { ...item, status, updatedAt: now() } : item) }; }); }
  saveReviewEntry(expectedToken: StoreToken, input: ReviewDraft) { return this.mutate(expectedToken, (ws) => {
    validateReviewDraft(ws, input); const stamp = now();
    if (input.reviewId) { const review = ws.reviewEntries.find((item) => item.id === input.reviewId); if (!review) throw browserError("validation", "复盘不存在"); if (review.scope !== input.scope || review.periodStart !== input.periodStart || review.periodEnd !== input.periodEnd || review.projectId !== input.projectId) throw browserError("validation", "复盘范围、周期和项目创建后不能修改"); return { ...ws, reviewEntries: ws.reviewEntries.map((item) => item.id === input.reviewId ? { ...item, answers: input.answers, sourceJournalIds: input.sourceJournalIds, sourceNoteIds: input.sourceNoteIds, sourceCardIds: input.sourceCardIds, updatedAt: stamp } : item) }; }
    if (ws.reviewEntries.some((item) => item.scope === input.scope && item.periodStart === input.periodStart && item.projectId === input.projectId)) throw browserError("validation", "相同范围和周期的复盘已经存在");
    return { ...ws, reviewEntries: [...ws.reviewEntries, { id: id("review"), scope: input.scope, periodStart: input.periodStart, periodEnd: input.periodEnd, projectId: input.projectId, promptVersion: "review-v1", status: "draft", answers: input.answers, sourceJournalIds: input.sourceJournalIds, sourceNoteIds: input.sourceNoteIds, sourceCardIds: input.sourceCardIds, createdAt: stamp, updatedAt: stamp }] };
  }); }
  setReviewStatus(expectedToken: StoreToken, reviewId: string, status: "draft" | "completed") { return this.mutate(expectedToken, (ws) => { if (!ws.reviewEntries.some((item) => item.id === reviewId)) throw browserError("validation", "复盘不存在"); return { ...ws, reviewEntries: ws.reviewEntries.map((item) => item.id === reviewId ? { ...item, status, updatedAt: now() } : item) }; }); }
  saveCreatorContent(expectedToken: StoreToken, input: CreatorContentDraft) { return this.mutate(expectedToken, (ws) => {
    if (!ws.projects.some((item) => item.id === input.projectId)) throw browserError("validation", "创作项目不存在");
    const title = required(input.title, "内容标题"); if (title.length > 160) throw browserError("validation", "内容标题不能超过 160 字");
    if (input.sequenceNo != null && (!Number.isSafeInteger(input.sequenceNo) || input.sequenceNo < 1)) throw browserError("validation", "内容期数必须大于 0");
    if (ws.creatorContents.some((item) => item.projectId === input.projectId && item.sequenceNo === input.sequenceNo && input.sequenceNo != null && item.id !== input.contentId)) throw browserError("validation", "同一创作项目中的内容期数不能重复");
    const materialNoteIds = uniqueStrings(input.materialNoteIds, "创作素材笔记"); validateSources(ws, input.projectId, [...materialNoteIds, ...(input.manuscriptNoteId ? [input.manuscriptNoteId] : [])]);
    if (input.manuscriptNoteId && materialNoteIds.includes(input.manuscriptNoteId)) throw browserError("validation", "母内容笔记不能同时作为素材笔记");
    const stamp = now(); const normalized = { title, series: limitedText(input.series, 80, "系列"), theme: limitedText(input.theme, 80, "主题"), stage: input.stage, sequenceNo: input.sequenceNo, manuscriptNoteId: input.manuscriptNoteId, materialNoteIds, updatedAt: stamp };
    if (input.contentId) { const content = ws.creatorContents.find((item) => item.id === input.contentId); if (!content || content.projectId !== input.projectId) throw browserError("validation", "创作内容不存在或项目不匹配"); return { ...ws, creatorContents: ws.creatorContents.map((item) => item.id === input.contentId ? { ...item, ...normalized } : item) }; }
    return { ...ws, creatorContents: [...ws.creatorContents, { id: id("content"), projectId: input.projectId, ...normalized, createdAt: stamp }] };
  }); }
  saveCreatorPublication(expectedToken: StoreToken, input: CreatorPublicationDraft) { return this.mutate(expectedToken, (ws) => {
    const content = ws.creatorContents.find((item) => item.id === input.contentId); if (!content) throw browserError("validation", "创作内容不存在");
    const title = required(input.title, "平台标题"); const copy = required(input.copy, "发布文案"); if (title.length > 160 || copy.length > 20_000) throw browserError("validation", "平台标题或发布文案过长");
    const tags = uniqueStrings(input.tags.map((tag) => required(tag, "平台标签")), "平台标签"); if (tags.length > 20 || tags.some((tag) => tag.length > 40)) throw browserError("validation", "平台标签不能超过 20 个且每个不超过 40 字");
    validateDate(input.plannedDate); if (input.status === "published") { if (!input.publishedAt) throw browserError("validation", "已发布记录必须填写发布时间"); requireTimestamp(input.publishedAt, "发布时间"); } else if (input.publishedAt || input.url) throw browserError("validation", "待发布计划不能填写发布时间或链接");
    const url = limitedText(input.url, 2_000, "发布链接"); if (url && !/^https?:\/\//.test(url)) throw browserError("validation", "发布链接必须以 http:// 或 https:// 开头");
    if (ws.creatorPublications.some((item) => item.contentId === input.contentId && item.platform === input.platform && item.id !== input.publicationId)) throw browserError("validation", "同一母内容每个平台只能保留一个发布版本");
    const stamp = now(); const normalized = { status: input.status, title, copy, tags, plannedDate: input.plannedDate, publishedAt: input.publishedAt, url, updatedAt: stamp };
    let publications; if (input.publicationId) { const publication = ws.creatorPublications.find((item) => item.id === input.publicationId); if (!publication || publication.contentId !== input.contentId || publication.platform !== input.platform) throw browserError("validation", "发布记录不存在或母内容、平台不匹配"); publications = ws.creatorPublications.map((item) => item.id === input.publicationId ? { ...item, ...normalized } : item); } else publications = [...ws.creatorPublications, { id: id("publish"), contentId: input.contentId, platform: input.platform, ...normalized, createdAt: stamp }];
    return { ...ws, creatorPublications: publications, creatorContents: input.status === "published" && content.stage !== "archived" ? ws.creatorContents.map((item) => item.id === content.id ? { ...item, stage: "published", updatedAt: stamp } : item) : ws.creatorContents };
  }); }
  saveCreatorMetric(expectedToken: StoreToken, input: CreatorMetricDraft) { return this.mutate(expectedToken, (ws) => {
    const publication = ws.creatorPublications.find((item) => item.id === input.publicationId && item.status === "published"); if (!publication) throw browserError("validation", "只有已发布的平台版本可以记录数据"); validateDate(input.capturedDate);
    const values = [input.views, input.likes, input.comments, input.favorites, input.shares]; if (values.every((value) => value == null) && input.followersGained == null) throw browserError("validation", "平台数据至少填写一项"); if (values.some((value) => value != null && (!Number.isSafeInteger(value) || value < 0)) || (input.followersGained != null && !Number.isSafeInteger(input.followersGained))) throw browserError("validation", "平台数据必须是整数");
    if (publication.publishedAt && input.capturedDate < publication.publishedAt.slice(0, 10)) throw browserError("validation", "数据日期不能早于发布时间"); if (ws.creatorMetrics.some((item) => item.publicationId === input.publicationId && item.capturedDate === input.capturedDate && item.id !== input.metricId)) throw browserError("validation", "同一发布版本同一天只能保留一份数据快照");
    const stamp = now(); const normalized = { views: input.views, likes: input.likes, comments: input.comments, favorites: input.favorites, shares: input.shares, followersGained: input.followersGained, updatedAt: stamp };
    if (input.metricId) { const metric = ws.creatorMetrics.find((item) => item.id === input.metricId); if (!metric || metric.publicationId !== input.publicationId || metric.capturedDate !== input.capturedDate) throw browserError("validation", "数据快照不存在或发布版本、日期不匹配"); return { ...ws, creatorMetrics: ws.creatorMetrics.map((item) => item.id === input.metricId ? { ...item, ...normalized } : item) }; }
    return { ...ws, creatorMetrics: [...ws.creatorMetrics, { id: id("metric"), publicationId: input.publicationId, capturedDate: input.capturedDate, ...normalized, createdAt: stamp }] };
  }); }
  saveCreatorWeeklyReview(expectedToken: StoreToken, input: CreatorWeeklyReviewDraft) { return this.mutate(expectedToken, (ws) => {
    if (!ws.projects.some((item) => item.id === input.projectId)) throw browserError("validation", "创作项目不存在"); validateCreatorWeek(input.weekStart, input.weekEnd); if (input.answers.length !== 4 || input.answers.some((answer) => answer.length > 10_000)) throw browserError("validation", "创作周复盘必须包含四个固定问题且单段不超过 10000 字");
    const sourceMetricIds = uniqueStrings(input.sourceMetricIds, "创作复盘数据来源"); const nextActionIds = uniqueStrings(input.nextActionIds, "创作复盘下周行动"); validateCreatorReviewLinks(ws, input.projectId, input.weekStart, input.weekEnd, sourceMetricIds, nextActionIds);
    if (ws.creatorWeeklyReviews.some((item) => item.projectId === input.projectId && item.weekStart === input.weekStart && item.id !== input.reviewId)) throw browserError("validation", "同一项目同一自然周只能保留一篇创作复盘");
    const stamp = now(); const normalized = { status: input.status, answers: input.answers, sourceMetricIds, nextActionIds, updatedAt: stamp };
    if (input.reviewId) { const review = ws.creatorWeeklyReviews.find((item) => item.id === input.reviewId); if (!review || review.projectId !== input.projectId || review.weekStart !== input.weekStart || review.weekEnd !== input.weekEnd) throw browserError("validation", "创作周复盘不存在或项目、周期不匹配"); return { ...ws, creatorWeeklyReviews: ws.creatorWeeklyReviews.map((item) => item.id === input.reviewId ? { ...item, ...normalized } : item) }; }
    return { ...ws, creatorWeeklyReviews: [...ws.creatorWeeklyReviews, { id: id("creatorreview"), projectId: input.projectId, weekStart: input.weekStart, weekEnd: input.weekEnd, ...normalized, createdAt: stamp }] };
  }); }
  saveExamCampaign(expectedToken: StoreToken, input: ExamCampaignDraft) { return this.mutate(expectedToken, (ws) => {
    if (!ws.projects.some((item) => item.id === input.projectId)) throw browserError("validation", "备考项目不存在"); validateDate(input.examDate); const examName=required(input.examName,"目标考试"); const currentPhase=required(input.currentPhase,"当前阶段"); const primaryModule=required(input.primaryModule,"当前主攻模块"); if (input.goalId && !ws.goals.some((item)=>item.id===input.goalId && item.projectId===input.projectId)) throw browserError("validation","备考目标必须属于当前项目"); const stamp=now();
    if (input.campaignId) { const campaign=ws.examCampaigns.find((item)=>item.id===input.campaignId && item.projectId===input.projectId); if (!campaign) throw browserError("validation","备考项目不存在或项目不匹配"); return {...ws,examCampaigns:ws.examCampaigns.map((item)=>item.id===input.campaignId?{...item,goalId:input.goalId,examName,examDate:input.examDate,currentPhase,primaryModule,status:input.status,updatedAt:stamp}:item)}; }
    if (ws.examCampaigns.some((item)=>item.projectId===input.projectId)) throw browserError("validation","同一项目只能有一个上岸作战室"); const campaignId=id("exam"); const phases=[["恢复启动","资料分析","建立真实学习基线","完成第一次有效训练","5个学习日、12小时、60道资料分析题和2次诊断"],["基础重建","资料分析 / 判断推理 / 数量关系","重建高收益模块基础","恢复阶段门槛达成","各主模块完成阶段小测"],["专项训练","全模块","稳定刷题与错题重做","基础重建完成","核心模块不计时正确率达到既定标准"],["限时模考","套题与申论","建立限时作答和复盘节奏","专项训练完成","形成稳定模考记录与阶段调整"]] as const; return {...ws,examCampaigns:[...ws.examCampaigns,{id:campaignId,projectId:input.projectId,goalId:input.goalId,examName,examDate:input.examDate,currentPhase,primaryModule,d1Date:null,status:input.status,createdAt:stamp,updatedAt:stamp}],examPhasePlans:[...ws.examPhasePlans,...phases.map((phase,sortOrder)=>({id:id("phase"),campaignId,name:phase[0],sortOrder,status:(sortOrder===0?"active":"planned") as "active"|"planned",primaryModule:phase[1],goal:phase[2],entryCriteria:phase[3],completionCriteria:phase[4],startDate:null,endDate:null,createdAt:stamp,updatedAt:stamp}))]};
  }); }
  saveExamPhasePlan(expectedToken: StoreToken, input: ExamPhasePlanDraft) { return this.mutate(expectedToken,(ws)=>{ const phase=ws.examPhasePlans.find((item)=>item.id===input.phaseId); if(!phase) throw browserError("validation","备考阶段不存在"); validateDate(input.startDate); validateDate(input.endDate); if(input.startDate&&input.endDate&&input.endDate<input.startDate) throw browserError("validation","阶段结束日期不能早于开始日期"); return {...ws,examPhasePlans:ws.examPhasePlans.map((item)=>item.id===input.phaseId?{...item,name:required(input.name,"阶段名称"),status:input.status,primaryModule:required(input.primaryModule,"阶段主攻模块"),goal:required(input.goal,"阶段目标"),entryCriteria:required(input.entryCriteria,"进入条件"),completionCriteria:required(input.completionCriteria,"完成条件"),startDate:input.startDate,endDate:input.endDate,updatedAt:now()}:item)}; }); }
  recordExamTraining(expectedToken: StoreToken, input: ExamTrainingDraft) { return this.mutate(expectedToken,(ws)=>{ const campaign=ws.examCampaigns.find((item)=>item.id===input.campaignId&&item.status!=="completed"); if(!campaign) throw browserError("validation","有效备考项目不存在"); validateDate(input.date); if(input.durationMinutes<1||input.durationMinutes>1440||input.correctCount>input.questionCount||input.reviewedMistakeCount>input.questionCount) throw browserError("validation","训练时长或题量无效"); if(input.noteId) validateSources(ws,campaign.projectId,[input.noteId]); const stamp=now(); const actionId=id("act"); const sessionId=id("session"); const title=`${required(input.module,"训练模块")} · 训练`; return {...ws,examCampaigns:ws.examCampaigns.map((item)=>item.id===campaign.id&&item.d1Date==null&&input.mode!=="launch"?{...item,d1Date:input.date,updatedAt:stamp}:item),actions:[...ws.actions,{id:actionId,projectId:campaign.projectId,goalId:campaign.goalId,title,status:"completed",priority:"normal",plannedDate:input.date,coreRank:null,completedAt:stamp,sourceNoteIds:input.noteId?[input.noteId]:[],createdAt:stamp,updatedAt:stamp}],timeSessions:[...ws.timeSessions,{id:sessionId,title,actionId,planId:null,projectId:campaign.projectId,date:input.date,startAt:null,endAt:null,durationMinutes:input.durationMinutes,precision:"approximate",captureMode:"manual",note:cleanText(input.bottleneck),createdAt:stamp,updatedAt:stamp}],examTrainings:[...ws.examTrainings,{id:id("training"),campaignId:campaign.id,actionId,timeSessionId:sessionId,date:input.date,module:input.module,submodule:cleanText(input.submodule),mode:input.mode,durationMinutes:input.durationMinutes,questionCount:input.questionCount,correctCount:input.correctCount,reviewedMistakeCount:input.reviewedMistakeCount,bottleneck:cleanText(input.bottleneck),noteId:input.noteId,createdAt:stamp,updatedAt:stamp}]}; }); }
  saveExamMistake(expectedToken: StoreToken, input: ExamMistakeDraft) { return this.mutate(expectedToken,(ws)=>{ const training=ws.examTrainings.find((item)=>item.id===input.trainingId&&item.campaignId===input.campaignId); if(!training) throw browserError("validation","错题必须关联当前备考项目的训练记录"); validateDate(input.redoDate); const stamp=now(); const normalized={module:required(input.module,"错题模块"),questionRef:required(input.questionRef,"题目标识"),errorCause:required(input.errorCause,"错误原因"),correctMethod:required(input.correctMethod,"正确方法"),status:input.status,redoDate:input.redoDate,noteId:input.noteId,updatedAt:stamp}; if(input.mistakeId){if(!ws.examMistakes.some((item)=>item.id===input.mistakeId&&item.trainingId===input.trainingId)) throw browserError("validation","错题不存在"); return {...ws,examMistakes:ws.examMistakes.map((item)=>item.id===input.mistakeId?{...item,...normalized}:item)};} return {...ws,examMistakes:[...ws.examMistakes,{id:id("mistake"),campaignId:input.campaignId,trainingId:input.trainingId,...normalized,createdAt:stamp}]}; }); }
  saveExamMockExam(expectedToken: StoreToken,input:ExamMockExamDraft){return this.mutate(expectedToken,(ws)=>{if(!ws.examCampaigns.some((item)=>item.id===input.campaignId))throw browserError("validation","备考项目不存在");validateDate(input.date);if(input.durationMinutes<1||input.questionCount<1||input.correctCount>input.questionCount)throw browserError("validation","模考时长或题量无效");const stamp=now();const normalized={name:required(input.name,"模考名称"),date:input.date,durationMinutes:input.durationMinutes,questionCount:input.questionCount,correctCount:input.correctCount,score:input.score,sectionSummary:required(input.sectionSummary,"模考分项复盘"),nextActionIds:uniqueStrings(input.nextActionIds,"模考后续行动"),updatedAt:stamp};if(input.mockExamId){if(!ws.examMockExams.some((item)=>item.id===input.mockExamId))throw browserError("validation","模考记录不存在");return{...ws,examMockExams:ws.examMockExams.map((item)=>item.id===input.mockExamId?{...item,...normalized}:item)}}return{...ws,examMockExams:[...ws.examMockExams,{id:id("mock"),campaignId:input.campaignId,...normalized,createdAt:stamp}]};});}
  saveExamReview(expectedToken:StoreToken,input:ExamReviewDraft){return this.mutate(expectedToken,(ws)=>{if(!ws.examCampaigns.some((item)=>item.id===input.campaignId))throw browserError("validation","备考项目不存在");validateDate(input.periodStart);validateDate(input.periodEnd);if(input.answers.length!==4)throw browserError("validation","备考复盘必须回答四个固定问题");const stamp=now();const normalized={status:input.status,answers:input.answers,sourceTrainingIds:uniqueStrings(input.sourceTrainingIds,"训练来源"),sourceMistakeIds:uniqueStrings(input.sourceMistakeIds,"错题来源"),sourceMockExamIds:uniqueStrings(input.sourceMockExamIds,"模考来源"),nextActionIds:uniqueStrings(input.nextActionIds,"复盘行动"),updatedAt:stamp};if(input.reviewId){if(!ws.examReviews.some((item)=>item.id===input.reviewId))throw browserError("validation","备考复盘不存在");return{...ws,examReviews:ws.examReviews.map((item)=>item.id===input.reviewId?{...item,...normalized}:item)}}if(ws.examReviews.some((item)=>item.campaignId===input.campaignId&&item.scope===input.scope&&item.periodStart===input.periodStart))throw browserError("validation","同一周期复盘已存在");return{...ws,examReviews:[...ws.examReviews,{id:id("examreview"),campaignId:input.campaignId,scope:input.scope,periodStart:input.periodStart,periodEnd:input.periodEnd,...normalized,createdAt:stamp}]};});}
  saveBeautyProfile(expectedToken:StoreToken,input:BeautyProfileDraft){return this.mutate(expectedToken,(ws)=>{if(!ws.projects.some((item)=>item.id===input.projectId))throw browserError("validation","项目不存在");if(input.targetWeightKg<20||input.targetWeightKg>300)throw browserError("validation","目标体重无效");const stamp=now(),normalized={goalId:input.goalId,targetWeightKg:input.targetWeightKg,currentTheme:required(input.currentTheme,"当前训练主题"),currentStage:required(input.currentStage,"当前阶段"),status:input.status,updatedAt:stamp};if(input.profileId){if(!ws.beautyProfiles.some((item)=>item.id===input.profileId&&item.projectId===input.projectId))throw browserError("validation","健康档案不存在");return{...ws,beautyProfiles:ws.beautyProfiles.map((item)=>item.id===input.profileId?{...item,...normalized}:item)}}if(ws.beautyProfiles.some((item)=>item.projectId===input.projectId))throw browserError("validation","同一项目只能有一个变美训练营");return{...ws,beautyProfiles:[...ws.beautyProfiles,{id:id("beauty"),projectId:input.projectId,...normalized,createdAt:stamp}]};});}
  saveWeightEntry(expectedToken:StoreToken,input:WeightEntryDraft){return this.mutate(expectedToken,(ws)=>{if(!ws.beautyProfiles.some((item)=>item.id===input.profileId))throw browserError("validation","健康档案不存在");validateDate(input.date);if(input.weightKg<20||input.weightKg>300)throw browserError("validation","体重无效");const stamp=now(),normalized={date:input.date,weightKg:input.weightKg,appetite:input.appetite,energy:input.energy,note:cleanText(input.note),updatedAt:stamp};if(input.entryId)return{...ws,weightEntries:ws.weightEntries.map((item)=>item.id===input.entryId?{...item,...normalized}:item)};if(ws.weightEntries.some((item)=>item.profileId===input.profileId&&item.date===input.date))throw browserError("validation","同一天只能保留一条体重记录");return{...ws,weightEntries:[...ws.weightEntries,{id:id("weight"),profileId:input.profileId,...normalized,createdAt:stamp}]};});}
  savePostureItem(expectedToken:StoreToken,input:PostureItemDraft){return this.mutate(expectedToken,(ws)=>{if(!ws.beautyProfiles.some((item)=>item.id===input.profileId))throw browserError("validation","健康档案不存在");validateDate(input.assessmentDate);validateDate(input.nextReviewDate);const stamp=now(),normalized={name:required(input.name,"体态项目"),status:input.status,currentStage:required(input.currentStage,"当前阶段"),plan:required(input.plan,"调整方案"),frequency:required(input.frequency,"训练频率"),subjective:cleanText(input.subjective),professionalNote:cleanText(input.professionalNote),assessmentDate:input.assessmentDate,nextReviewDate:input.nextReviewDate,updatedAt:stamp};if(input.itemId)return{...ws,postureItems:ws.postureItems.map((item)=>item.id===input.itemId?{...item,...normalized}:item)};return{...ws,postureItems:[...ws.postureItems,{id:id("posture"),profileId:input.profileId,...normalized,createdAt:stamp}]};});}
  recordBeautyTraining(expectedToken:StoreToken,input:BeautyTrainingDraft){return this.mutate(expectedToken,(ws)=>{const profile=ws.beautyProfiles.find((item)=>item.id===input.profileId&&item.status!=="completed");if(!profile)throw browserError("validation","有效健康档案不存在");validateDate(input.date);if(input.durationMinutes<1||input.durationMinutes>1440)throw browserError("validation","训练时长无效");if(input.noteId)validateSources(ws,profile.projectId,[input.noteId]);const stamp=now(),actionId=id("act"),sessionId=id("session"),theme=required(input.theme,"训练主题"),title=`健康训练 · ${theme}`;return{...ws,actions:[...ws.actions,{id:actionId,projectId:profile.projectId,goalId:profile.goalId,title,status:"completed",priority:"normal",plannedDate:input.date,coreRank:null,completedAt:stamp,sourceNoteIds:input.noteId?[input.noteId]:[],createdAt:stamp,updatedAt:stamp}],timeSessions:[...ws.timeSessions,{id:sessionId,title,actionId,planId:null,projectId:profile.projectId,date:input.date,startAt:null,endAt:null,durationMinutes:input.durationMinutes,precision:"approximate",captureMode:"manual",note:cleanText(input.subjective),createdAt:stamp,updatedAt:stamp}],beautyTrainings:[...ws.beautyTrainings,{id:id("beautytraining"),profileId:input.profileId,actionId,timeSessionId:sessionId,date:input.date,kind:input.kind,theme,durationMinutes:input.durationMinutes,intensity:input.intensity,subjective:cleanText(input.subjective),noteId:input.noteId,createdAt:stamp,updatedAt:stamp}]};});}
  importHealthPhoto(_expectedToken:StoreToken,_input:HealthPhotoDraft){return Promise.reject(browserError("validation","健康照片仅可在桌面 App 中安全导入"));}
  healthPhotoPreview(_photoId:string){return Promise.resolve(null);}
  saveBeautyReview(expectedToken:StoreToken,input:BeautyReviewDraft){return this.mutate(expectedToken,(ws)=>{if(!ws.beautyProfiles.some((item)=>item.id===input.profileId))throw browserError("validation","健康档案不存在");validateDate(input.periodStart);validateDate(input.periodEnd);if(input.answers.length!==4)throw browserError("validation","健康复盘必须回答四个固定问题");const stamp=now(),normalized={status:input.status,answers:input.answers,sourceWeightEntryIds:uniqueStrings(input.sourceWeightEntryIds,"体重来源"),sourceTrainingIds:uniqueStrings(input.sourceTrainingIds,"训练来源"),sourcePhotoIds:uniqueStrings(input.sourcePhotoIds,"照片来源"),nextActionIds:uniqueStrings(input.nextActionIds,"下周行动"),updatedAt:stamp};if(input.reviewId)return{...ws,beautyReviews:ws.beautyReviews.map((item)=>item.id===input.reviewId?{...item,...normalized}:item)};if(ws.beautyReviews.some((item)=>item.profileId===input.profileId&&item.periodStart===input.periodStart))throw browserError("validation","同一周期复盘已存在");return{...ws,beautyReviews:[...ws.beautyReviews,{id:id("beautyreview"),profileId:input.profileId,periodStart:input.periodStart,periodEnd:input.periodEnd,...normalized,createdAt:stamp}]};});}
  createCardCandidate(expectedToken: StoreToken, input: { sourceJournalId: string; sourcePromptIndex: number; sourceExcerpt: string; cardType: CardType; title: string; content: string }) { return this.mutate(expectedToken, (ws) => { const journal = ws.journalEntries.find((item) => item.id === input.sourceJournalId); const answer = journal?.answers[input.sourcePromptIndex]; if (!journal || answer == null) throw browserError("validation", "来源日记或问题不存在"); const excerpt = required(input.sourceExcerpt, "来源摘录"); if (!answer.includes(excerpt)) throw browserError("validation", "来源摘录必须存在于日记回答中"); const stamp = now(); return { ...ws, cardCandidates: [...ws.cardCandidates, { id: id("candidate"), sourceJournalId: journal.id, sourcePromptIndex: input.sourcePromptIndex, sourceExcerpt: excerpt, type: input.cardType, title: required(input.title, "候选标题"), content: required(input.content, "候选正文"), status: "pending", rejectionReason: null, formalCardId: null, reviewedAt: null, createdAt: stamp, updatedAt: stamp }] }; }); }
  updateCardCandidate(expectedToken: StoreToken, input: { candidateId: string; cardType: CardType; title: string; content: string }) { return this.mutate(expectedToken, (ws) => { const candidate = ws.cardCandidates.find((item) => item.id === input.candidateId); if (!candidate || candidate.status !== "pending") throw browserError("validation", "只有待确认候选可以编辑"); return { ...ws, cardCandidates: ws.cardCandidates.map((item) => item.id === candidate.id ? { ...item, type: input.cardType, title: required(input.title, "候选标题"), content: required(input.content, "候选正文"), updatedAt: now() } : item) }; }); }
  reviewCardCandidate(expectedToken: StoreToken, candidateId: string, decision: "accept" | "reject", rejectionReason: string | null) { return this.mutate(expectedToken, (ws) => { const candidate = ws.cardCandidates.find((item) => item.id === candidateId); if (!candidate || candidate.status !== "pending") throw browserError("validation", "候选不存在或已经审核"); const stamp = now(); if (decision === "reject") return { ...ws, cardCandidates: ws.cardCandidates.map((item) => item.id === candidate.id ? { ...item, status: "rejected", rejectionReason: cleanText(rejectionReason), reviewedAt: stamp, updatedAt: stamp } : item) }; const cardId = id("card"); return { ...ws, cardCandidates: ws.cardCandidates.map((item) => item.id === candidate.id ? { ...item, status: "accepted", formalCardId: cardId, reviewedAt: stamp, updatedAt: stamp } : item), knowledgeCards: [...ws.knowledgeCards, { id: cardId, type: candidate.type, title: candidate.title, summary: null, content: candidate.content, sourceCandidateId: candidate.id, sourceJournalId: candidate.sourceJournalId, sourceExcerpt: candidate.sourceExcerpt, evidence: null, applicableScenario: null, boundary: null, status: "active", createdAt: stamp, updatedAt: stamp }] }; }); }
  updateKnowledgeCard(expectedToken: StoreToken, input: { cardId: string; cardType: CardType; title: string; summary: string | null; content: string; evidence: string | null; applicableScenario: string | null; boundary: string | null; status: "active" | "archived" }) { return this.mutate(expectedToken, (ws) => { const card = ws.knowledgeCards.find((item) => item.id === input.cardId); if (!card) throw browserError("validation", "正式卡片不存在"); if (card.type !== input.cardType) throw browserError("validation", "正式入库后不能修改卡片类型"); return { ...ws, knowledgeCards: ws.knowledgeCards.map((item) => item.id === input.cardId ? { ...item, title: required(input.title, "卡片标题"), summary: cleanText(input.summary), content: required(input.content, "卡片正文"), evidence: cleanText(input.evidence), applicableScenario: cleanText(input.applicableScenario), boundary: cleanText(input.boundary), status: input.status, updatedAt: now() } : item) }; }); }
}

export function commandErrorOf(reason: unknown): CommandError {
  if (isCommandError(reason)) return reason;
  if (reason instanceof Error && isCommandError(reason.cause)) return reason.cause;
  return { code: "unknown", message: messageOf(reason), retryable: false, requiresReload: false, canRestoreBackup: false };
}

export function mergeStoreNotices(current: StoreNotice[], incoming: StoreNotice[]) {
  const merged = new Map(current.map((notice) => [`${notice.kind}:${notice.txid}`, notice]));
  incoming.forEach((notice) => merged.set(`${notice.kind}:${notice.txid}`, notice));
  return [...merged.values()];
}

export interface BrowserLockManager {
  request<T>(name: string, operation: () => Promise<T>): Promise<T>;
}

function normalizeResult(result: WorkspaceResult): WorkspaceResult { return { ...result, snapshot: normalize(result.snapshot), notices: result.notices ?? [] }; }
function normalize(snapshot: WorkspaceSnapshot): WorkspaceSnapshot { return { ...snapshot, projects: snapshot.projects.map((project) => ({ ...project, workflowId: project.workflowId ?? null, currentStageId: project.currentStageId ?? null })), goals: snapshot.goals.map((goal) => ({ ...goal, sourceNoteIds: goal.sourceNoteIds ?? [] })), actions: snapshot.actions.map((action) => ({ ...action, coreRank: action.coreRank ?? null, sourceNoteIds: action.sourceNoteIds ?? [] })), workflows: snapshot.workflows ?? [], timePlans: snapshot.timePlans ?? [], timeSessions: snapshot.timeSessions ?? [], financeAccounts: snapshot.financeAccounts ?? [], financeCategories: snapshot.financeCategories ?? [], projectBudgets: snapshot.projectBudgets ?? [], financeTransactions: snapshot.financeTransactions ?? [], habits: snapshot.habits ?? [], habitLogs: snapshot.habitLogs ?? [], habitPauses: snapshot.habitPauses ?? [], journalEntries: snapshot.journalEntries ?? [], reviewEntries: snapshot.reviewEntries ?? [], creatorContents: snapshot.creatorContents ?? [], creatorPublications: snapshot.creatorPublications ?? [], creatorMetrics: snapshot.creatorMetrics ?? [], creatorWeeklyReviews: snapshot.creatorWeeklyReviews ?? [], examCampaigns: snapshot.examCampaigns ?? [], examPhasePlans: snapshot.examPhasePlans ?? [], examTrainings: snapshot.examTrainings ?? [], examMistakes: snapshot.examMistakes ?? [], examMockExams: snapshot.examMockExams ?? [], examReviews: snapshot.examReviews ?? [], beautyProfiles: snapshot.beautyProfiles ?? [], weightEntries: snapshot.weightEntries ?? [], postureItems: snapshot.postureItems ?? [], beautyTrainings: snapshot.beautyTrainings ?? [], healthPhotos: snapshot.healthPhotos ?? [], beautyReviews: snapshot.beautyReviews ?? [], cardCandidates: snapshot.cardCandidates ?? [], knowledgeCards: snapshot.knowledgeCards ?? [], attachments: snapshot.attachments ?? [] }; }
export function parseValidatedSnapshot(raw: string): WorkspaceSnapshot {
  const parsed = JSON.parse(raw) as WorkspaceSnapshot;
  const snapshot = normalize(parsed);
  validateSnapshot(snapshot);
  return snapshot;
}

function validateSnapshot(snapshot: WorkspaceSnapshot) {
  if (!snapshot || typeof snapshot !== "object") throw new Error("工作区根结构无效");
  requireString(snapshot.name, "工作区名称");
  if (snapshot.schemaVersion !== 1) throw new Error("工作区版本无效");
  if (!Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0) throw new Error("工作区 revision 无效");
  requireTimestamp(snapshot.createdAt, "工作区创建时间"); requireTimestamp(snapshot.updatedAt, "工作区更新时间");
  if (!Array.isArray(snapshot.projects) || !Array.isArray(snapshot.notes) || !Array.isArray(snapshot.goals) || !Array.isArray(snapshot.actions) || !Array.isArray(snapshot.workflows) || !Array.isArray(snapshot.timePlans) || !Array.isArray(snapshot.timeSessions) || !Array.isArray(snapshot.financeAccounts) || !Array.isArray(snapshot.financeCategories) || !Array.isArray(snapshot.projectBudgets) || !Array.isArray(snapshot.financeTransactions) || !Array.isArray(snapshot.habits) || !Array.isArray(snapshot.habitLogs) || !Array.isArray(snapshot.habitPauses) || !Array.isArray(snapshot.journalEntries) || !Array.isArray(snapshot.reviewEntries) || !Array.isArray(snapshot.creatorContents) || !Array.isArray(snapshot.creatorPublications) || !Array.isArray(snapshot.creatorMetrics) || !Array.isArray(snapshot.creatorWeeklyReviews) || !Array.isArray(snapshot.examCampaigns) || !Array.isArray(snapshot.examPhasePlans) || !Array.isArray(snapshot.examTrainings) || !Array.isArray(snapshot.examMistakes) || !Array.isArray(snapshot.examMockExams) || !Array.isArray(snapshot.examReviews) || !Array.isArray(snapshot.beautyProfiles) || !Array.isArray(snapshot.weightEntries) || !Array.isArray(snapshot.postureItems) || !Array.isArray(snapshot.beautyTrainings) || !Array.isArray(snapshot.healthPhotos) || !Array.isArray(snapshot.beautyReviews) || !Array.isArray(snapshot.cardCandidates) || !Array.isArray(snapshot.knowledgeCards) || !Array.isArray(snapshot.attachments)) throw new Error("工作区集合结构无效");

  const ids = new Set<string>(); requireUniqueId(snapshot.id, ids);
  const workflows = new Map(snapshot.workflows.map((workflow) => { requireUniqueId(workflow.id, ids); requireString(workflow.name, "工作流名称"); if (!Array.isArray(workflow.stages) || workflow.stages.length < 1 || workflow.stages.length > 12) throw new Error("工作流阶段数量无效"); const names = new Set<string>(); workflow.stages.forEach((stage, index) => { requireUniqueId(stage.id, ids); requireString(stage.name, "阶段名称"); if (names.has(stage.name)) throw new Error("阶段名称重复"); names.add(stage.name); requireEnum(stage.tone, ["neutral", "blue", "peach", "sage", "rose"], "阶段颜色"); if (stage.sortOrder !== index) throw new Error("阶段排序无效"); }); requireTimestamp(workflow.createdAt, "工作流创建时间"); requireTimestamp(workflow.updatedAt, "工作流更新时间"); return [workflow.id, workflow] as const; }));
  const projects = new Map(snapshot.projects.map((project) => {
    requireUniqueId(project.id, ids); requireString(project.name, "项目名称"); requireString(project.description, "项目说明", true);
    if (project.workspaceId !== snapshot.id) throw new Error("项目不属于当前工作区");
    requireEnum(project.status, ["active", "paused", "completed", "archived"], "项目状态");
    requireTimestamp(project.createdAt, "项目创建时间"); requireTimestamp(project.updatedAt, "项目更新时间");
    if ((project.workflowId == null) !== (project.currentStageId == null)) throw new Error("项目工作流引用不完整"); if (project.workflowId) { const workflow = workflows.get(project.workflowId); if (!workflow || !workflow.stages.some((stage) => stage.id === project.currentStageId)) throw new Error("项目阶段不属于工作流"); }
    return [project.id, project] as const;
  }));
  const notes = new Map(snapshot.notes.map((note) => {
    requireUniqueId(note.id, ids); if (!projects.has(note.projectId)) throw new Error("笔记项目不存在");
    requireEnum(note.kind, ["folder", "document"], "笔记类型"); requireString(note.title, "笔记标题"); requireString(note.content, "笔记正文", true);
    if (note.kind === "folder" && note.content.trim() !== "") throw new Error("文件夹正文必须为空");
    if (!Number.isSafeInteger(note.sortOrder) || note.sortOrder < 0) throw new Error("笔记排序无效");
    requireTimestamp(note.createdAt, "笔记创建时间"); requireTimestamp(note.updatedAt, "笔记更新时间");
    return [note.id, note] as const;
  }));
  for (const note of notes.values()) {
    if (!note.parentId) continue;
    const parent = notes.get(note.parentId);
    if (!parent || parent.kind !== "folder" || parent.projectId !== note.projectId) throw new Error("笔记父级无效");
    const visited = new Set([note.id]); let current = parent; let depth = 2;
    while (current.parentId) {
      if (visited.has(current.id) || depth > 8) throw new Error("笔记层级存在环或超过 8 层");
      visited.add(current.id); const next = notes.get(current.parentId);
      if (!next || next.kind !== "folder" || next.projectId !== note.projectId) throw new Error("笔记祖先无效");
      current = next; depth += 1;
    }
    if (depth > 8) throw new Error("笔记层级超过 8 层");
  }
  const goals = new Map(snapshot.goals.map((goal) => {
    requireUniqueId(goal.id, ids); if (!projects.has(goal.projectId)) throw new Error("目标项目不存在");
    requireString(goal.title, "目标名称"); requireEnum(goal.type, ["numeric", "staged"], "目标类型"); requireEnum(goal.status, ["active", "paused", "completed", "abandoned"], "目标状态");
    if (goal.currentValue != null && !Number.isFinite(goal.currentValue)) throw new Error("目标当前值无效");
    if (goal.type === "numeric") {
      if (!Number.isFinite(goal.targetValue) || (goal.targetValue as number) <= (goal.currentValue ?? 0)) throw new Error("数值目标区间无效");
    }
    if (goal.unit != null) requireString(goal.unit, "目标单位"); if (goal.deadline != null) validateDate(goal.deadline);
    validateSourceNotes(goal.sourceNoteIds, goal.projectId, notes); requireTimestamp(goal.createdAt, "目标创建时间"); requireTimestamp(goal.updatedAt, "目标更新时间");
    return [goal.id, goal] as const;
  }));
  const coreSlots = new Set<string>();
  for (const action of snapshot.actions) {
    requireUniqueId(action.id, ids); if (!projects.has(action.projectId)) throw new Error("行动项目不存在");
    if (action.goalId) { const goal = goals.get(action.goalId); if (!goal || goal.projectId !== action.projectId) throw new Error("行动目标无效"); }
    requireString(action.title, "行动名称"); requireEnum(action.status, ["inbox", "planned", "in_progress", "completed", "cancelled"], "行动状态"); requireEnum(action.priority, ["low", "normal", "high"], "行动优先级");
    if (action.plannedDate != null) validateDate(action.plannedDate); if (action.completedAt != null) requireTimestamp(action.completedAt, "行动完成时间");
    if (action.coreRank != null) { if (!Number.isInteger(action.coreRank) || action.coreRank < 1 || action.coreRank > 3 || !action.plannedDate) throw new Error("核心任务序号无效"); const slot = `${action.plannedDate}:${action.coreRank}`; if (action.status !== "cancelled") { if (coreSlots.has(slot)) throw new Error("核心任务序号重复"); coreSlots.add(slot); } }
    if (action.status === "completed" && action.completedAt == null) throw new Error("已完成行动缺少完成时间");
    if (action.status !== "completed" && action.completedAt != null) throw new Error("未完成行动不能带完成时间");
    validateSourceNotes(action.sourceNoteIds, action.projectId, notes); requireTimestamp(action.createdAt, "行动创建时间"); requireTimestamp(action.updatedAt, "行动更新时间");
  }
  const plans = new Map(snapshot.timePlans.map((plan) => {
    requireUniqueId(plan.id, ids); requireString(plan.title, "计划时间名称"); requireEnum(plan.status, ["planned", "completed", "cancelled"], "计划时间状态");
    if (timestamp(plan.endAt, "计划结束时间") <= timestamp(plan.startAt, "计划开始时间")) throw new Error("计划时间范围无效");
    validateTimeLinks(snapshot, plan.projectId, plan.actionId, null); requireTimestamp(plan.createdAt, "计划时间创建时间"); requireTimestamp(plan.updatedAt, "计划时间更新时间"); return [plan.id, plan] as const;
  }));
  let running = 0;
  for (const session of snapshot.timeSessions) {
    requireUniqueId(session.id, ids); requireString(session.title, "实际时间名称"); validateDate(session.date); requireEnum(session.precision, ["exact", "approximate"], "时间精度"); requireEnum(session.captureMode, ["timer", "manual", "backfill"], "时间记录方式");
    validateTimeLinks(snapshot, session.projectId, session.actionId, session.planId); if (session.planId && !plans.has(session.planId)) throw new Error("实际时间计划块不存在");
    validateSessionInput(session); if (session.precision === "exact" && session.endAt == null) running += 1;
    if (session.note != null && session.note.length > 500) throw new Error("实际时间备注过长"); requireTimestamp(session.createdAt, "实际时间创建时间"); requireTimestamp(session.updatedAt, "实际时间更新时间");
  }
  if (running > 1) throw new Error("运行中的计时器超过一个");
  validateFinance(snapshot, ids, projects);
  validateHabits(snapshot, ids);
  validateCreatorWorkspace(snapshot, ids, projects, notes);
  snapshot.journalEntries.forEach((entry) => requireUniqueId(entry.id, ids));
  snapshot.cardCandidates.forEach((candidate) => requireUniqueId(candidate.id, ids));
  snapshot.knowledgeCards.forEach((card) => requireUniqueId(card.id, ids));
  const reviewKeys = new Set<string>();
  for (const review of snapshot.reviewEntries) {
    requireUniqueId(review.id, ids); requireEnum(review.scope, ["monthly", "project"], "复盘范围"); requireEnum(review.status, ["draft", "completed"], "复盘状态");
    if (review.promptVersion !== "review-v1") throw new Error("复盘问题版本无效");
    validateReviewDraft(snapshot, { reviewId: review.id, scope: review.scope, periodStart: review.periodStart, periodEnd: review.periodEnd, projectId: review.projectId, answers: review.answers, sourceJournalIds: review.sourceJournalIds, sourceNoteIds: review.sourceNoteIds, sourceCardIds: review.sourceCardIds });
    const key = `${review.scope}:${review.periodStart}:${review.projectId ?? ""}`; if (reviewKeys.has(key)) throw new Error("复盘范围与周期重复"); reviewKeys.add(key);
    requireTimestamp(review.createdAt, "复盘创建时间"); requireTimestamp(review.updatedAt, "复盘更新时间");
  }
  for (const attachment of snapshot.attachments) {
    requireUniqueId(attachment.id, ids);
    const note = notes.get(attachment.noteId);
    if (!projects.has(attachment.projectId) || !note || note.projectId !== attachment.projectId || note.kind !== "document") throw new Error("附件关联无效");
    requireString(attachment.fileName, "附件文件名");
    if (attachment.mediaType != null) requireString(attachment.mediaType, "附件媒体类型");
    if (!Number.isSafeInteger(attachment.byteSize) || attachment.byteSize < 0) throw new Error("附件大小无效");
    if (!/^[a-f0-9]{64}$/i.test(attachment.sha256)) throw new Error("附件 SHA-256 无效");
    const expectedPrefix = `90-附件/LifeOS/项目附件/${attachment.projectId}/${attachment.id}--`;
    if (!attachment.relativePath.startsWith(expectedPrefix) || attachment.relativePath.includes("../") || attachment.relativePath.startsWith("/")) throw new Error("附件路径无效");
    requireTimestamp(attachment.createdAt, "附件创建时间");
  }
}

function validateSourceNotes(sourceIds: string[], projectId: string, notes: Map<string, WorkspaceSnapshot["notes"][number]>) {
  if (!Array.isArray(sourceIds) || new Set(sourceIds).size !== sourceIds.length) throw new Error("来源笔记列表无效");
  if (sourceIds.some((id) => { const note = notes.get(id); return !note || note.kind !== "document" || note.projectId !== projectId; })) throw new Error("来源笔记无效");
}
function requireUniqueId(value: string, ids: Set<string>) { requireString(value, "稳定 ID"); if (ids.has(value)) throw new Error("稳定 ID 重复"); ids.add(value); }
function requireString(value: unknown, label: string, allowEmpty = false): asserts value is string { if (typeof value !== "string" || (!allowEmpty && !value.trim())) throw new Error(`${label}无效`); }
function requireTimestamp(value: unknown, label: string) {
  requireString(value, label);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) throw new Error(`${label}必须是 RFC 3339 时间`);
  const year = Number(match[1]); const month = Number(match[2]); const day = Number(match[3]); const hour = Number(match[4]); const minute = Number(match[5]); const second = Number(match[6]);
  const offsetHour = match[8] == null ? 0 : Number(match[8]); const offsetMinute = match[9] == null ? 0 : Number(match[9]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0); const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > days[month - 1] || hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) throw new Error(`${label}必须是有效的 RFC 3339 时间`);
}
function requireEnum<T extends string>(value: unknown, allowed: readonly T[], label: string): asserts value is T { if (typeof value !== "string" || !allowed.includes(value as T)) throw new Error(`${label}无效`); }
function browserLockManager(): BrowserLockManager | null {
  if (typeof navigator === "undefined" || !navigator.locks) return null;
  return { request: (name, operation) => navigator.locks.request(name, operation) as unknown as ReturnType<typeof operation> };
}
function requireToken(expected: StoreToken, actual: StoreToken, canRestoreBackup = false) {
  if (expected.workspaceRevision !== actual.workspaceRevision) throw browserError("revisionConflict", `工作区 revision 冲突：期望 ${expected.workspaceRevision}，当前 ${actual.workspaceRevision}`, true, true, canRestoreBackup);
  if (expected.generationSha256 !== actual.generationSha256) throw browserError("generationConflict", "工作区文件已在其他窗口发生变化", true, true, canRestoreBackup);
}
async function sha256(value: string) {
  if (!globalThis.crypto?.subtle) throw browserError("storageUnavailable", "当前浏览器不支持 SHA-256，无法安全启用开发仓库");
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function browserError(code: string, message: string, retryable = false, requiresReload = false, canRestoreBackup = false): CommandError { return { code, message, retryable, requiresReload, canRestoreBackup }; }
function isCommandError(value: unknown): value is CommandError { if (!value || typeof value !== "object") return false; const item = value as Partial<CommandError>; return typeof item.code === "string" && typeof item.message === "string" && typeof item.retryable === "boolean" && typeof item.requiresReload === "boolean" && typeof item.canRestoreBackup === "boolean"; }
function validateSources(ws: WorkspaceSnapshot, projectId: string, sourceNoteIds: string[]) { if (new Set(sourceNoteIds).size !== sourceNoteIds.length || sourceNoteIds.some((noteId) => !ws.notes.some((note) => note.id === noteId && note.projectId === projectId && note.kind === "document"))) throw browserError("validation", "来源必须是当前项目中的文档"); }
function validateReviewDraft(ws: WorkspaceSnapshot, input: ReviewDraft) {
  validateDate(input.periodStart); validateDate(input.periodEnd); if (input.periodEnd < input.periodStart) throw browserError("validation", "复盘结束日期不能早于开始日期");
  if (input.scope === "monthly" && input.projectId != null) throw browserError("validation", "月度复盘不能绑定单个项目");
  if (input.scope === "project" && !ws.projects.some((item) => item.id === input.projectId)) throw browserError("validation", "项目复盘必须选择存在的项目");
  if (input.answers.length !== 4 || input.answers.some((answer) => answer.length > 10_000)) throw browserError("validation", "复盘必须包含四个固定问题且单段不超过 10000 字");
  for (const values of [input.sourceJournalIds, input.sourceNoteIds, input.sourceCardIds]) if (new Set(values).size !== values.length) throw browserError("validation", "复盘来源不能重复");
  if (input.sourceJournalIds.some((journalId) => { const journal = ws.journalEntries.find((item) => item.id === journalId); return !journal || journal.date < input.periodStart || journal.date > input.periodEnd; })) throw browserError("validation", "复盘来源日记不存在或超出周期");
  if (input.sourceNoteIds.some((noteId) => { const note = ws.notes.find((item) => item.id === noteId); return !note || note.kind !== "document" || (input.projectId != null && note.projectId !== input.projectId); })) throw browserError("validation", "复盘来源笔记范围无效");
  if (input.sourceCardIds.some((cardId) => !ws.knowledgeCards.some((item) => item.id === cardId))) throw browserError("validation", "复盘来源卡片不存在");
}
function validateNumericGoal(currentValue: number | null, targetValue: number | null) { if ((currentValue != null && !Number.isFinite(currentValue)) || targetValue == null || !Number.isFinite(targetValue) || targetValue <= (currentValue ?? 0)) throw browserError("validation", "目标值必须大于当前值"); }
function timestamp(value: string, label: string) { requireTimestamp(value, label); const parsed = Date.parse(value); if (!Number.isFinite(parsed)) throw browserError("validation", `${label}无效`); return parsed; }
function validateTimeLinks(ws: WorkspaceSnapshot, projectId: string | null, actionId: string | null, planId: string | null) { const action = actionId ? ws.actions.find((item) => item.id === actionId) : null; if (projectId && !ws.projects.some((item) => item.id === projectId)) throw browserError("validation", "时间记录项目不存在"); if (actionId && !action) throw browserError("validation", "时间记录行动不存在"); if (action && projectId && action.projectId !== projectId) throw browserError("validation", "时间记录与行动不属于同一项目"); if (planId) { const plan = ws.timePlans.find((item) => item.id === planId); if (!plan) throw browserError("validation", "时间记录计划块不存在"); if (projectId && plan.projectId !== projectId) throw browserError("validation", "时间记录与计划块项目不一致"); if (actionId && plan.actionId !== actionId) throw browserError("validation", "时间记录与计划块行动不一致"); } }
function validateSessionInput(input: { precision: "exact" | "approximate"; captureMode: "timer" | "manual" | "backfill"; startAt: string | null; endAt: string | null; durationMinutes: number | null }) { if (input.precision === "exact") { if (!input.startAt || input.durationMinutes != null) throw browserError("validation", "精确时间记录结构无效"); const start = timestamp(input.startAt, "实际开始时间"); if (input.endAt == null) { if (input.captureMode !== "timer") throw browserError("validation", "只有计时器可以保持运行中"); } else if (timestamp(input.endAt, "实际结束时间") <= start) throw browserError("validation", "实际结束时间必须晚于开始时间"); } else if (input.startAt != null || input.endAt != null || input.durationMinutes == null || !Number.isInteger(input.durationMinutes) || input.durationMinutes < 1 || input.durationMinutes > 1440) throw browserError("validation", "估算补录需要 1—1440 分钟"); }
function validateFinance(snapshot: WorkspaceSnapshot, ids: Set<string>, projects: Map<string, WorkspaceSnapshot["projects"][number]>) {
  const accounts = new Map(snapshot.financeAccounts.map((account) => { requireUniqueId(account.id, ids); requireString(account.name, "账户名称"); requireEnum(account.type, ["cash", "bank", "credit"], "账户类型"); if (account.currency !== "CNY") throw new Error("当前版本仅支持 CNY"); if (account.openingBalanceMinor != null && !Number.isSafeInteger(account.openingBalanceMinor)) throw new Error("账户期初余额无效"); if (account.type === "credit") { if (account.billingStartDay !== 11 || account.billingEndDay !== 10 || account.dueDay !== 29) throw new Error("信用卡账期无效"); } else if (account.billingStartDay != null || account.billingEndDay != null || account.dueDay != null) throw new Error("非信用卡不能设置账期"); requireTimestamp(account.createdAt, "账户创建时间"); requireTimestamp(account.updatedAt, "账户更新时间"); return [account.id, account] as const; }));
  const categories = new Map(snapshot.financeCategories.map((category) => { requireUniqueId(category.id, ids); requireString(category.name, "分类名称"); requireEnum(category.kind, ["expense", "income"], "分类类型"); requireTimestamp(category.createdAt, "分类创建时间"); requireTimestamp(category.updatedAt, "分类更新时间"); return [category.id, category] as const; }));
  const budgets = new Map(snapshot.projectBudgets.map((budget) => { requireUniqueId(budget.id, ids); if (!projects.has(budget.projectId)) throw new Error("预算项目不存在"); requireString(budget.name, "预算名称"); if (!Number.isSafeInteger(budget.amountMinor) || budget.amountMinor <= 0 || budget.currency !== "CNY") throw new Error("预算金额或币种无效"); validateDate(budget.startDate); validateDate(budget.endDate); if (budget.endDate && budget.endDate < budget.startDate) throw new Error("预算日期范围无效"); requireEnum(budget.status, ["active", "closed"], "预算状态"); if (budget.categoryId && categories.get(budget.categoryId)?.kind !== "expense") throw new Error("预算分类无效"); requireTimestamp(budget.createdAt, "预算创建时间"); requireTimestamp(budget.updatedAt, "预算更新时间"); return [budget.id, budget] as const; }));
  const transactions = new Map(snapshot.financeTransactions.map((transaction) => { requireUniqueId(transaction.id, ids); requireEnum(transaction.type, ["expense", "income", "transfer", "refund"], "流水类型"); requireEnum(transaction.status, ["posted", "voided"], "流水状态"); if (!Number.isSafeInteger(transaction.amountMinor) || transaction.amountMinor <= 0 || transaction.currency !== "CNY") throw new Error("流水金额或币种无效"); if (!accounts.has(transaction.accountId)) throw new Error("流水账户不存在"); requireTimestamp(transaction.occurredAt, "交易发生时间"); requireTimestamp(transaction.createdAt, "流水创建时间"); requireTimestamp(transaction.updatedAt, "流水更新时间"); if (transaction.channel != null) requireEnum(transaction.channel, ["wechat", "alipay", "card", "cash", "other"], "支付渠道"); if (transaction.projectId && !projects.has(transaction.projectId)) throw new Error("流水项目不存在"); if (transaction.projectBudgetId) { const budget = budgets.get(transaction.projectBudgetId); if (!budget || transaction.projectId !== budget.projectId || (budget.categoryId && budget.categoryId !== transaction.categoryId)) throw new Error("流水预算关联无效"); } return [transaction.id, transaction] as const; }));
  for (const transaction of transactions.values()) {
    if (transaction.type === "expense" || transaction.type === "income") { const category = transaction.categoryId ? categories.get(transaction.categoryId) : null; if (!category || category.kind !== transaction.type || transaction.targetAccountId || transaction.linkedTransactionId) throw new Error("收支流水结构无效"); if (transaction.type === "income" && transaction.projectBudgetId) throw new Error("收入不能占用预算"); }
    if (transaction.type === "transfer") { if (!transaction.targetAccountId || transaction.targetAccountId === transaction.accountId || !accounts.has(transaction.targetAccountId) || transaction.categoryId || transaction.linkedTransactionId || transaction.projectBudgetId) throw new Error("转账流水结构无效"); }
    if (transaction.type === "refund") { const original = transaction.linkedTransactionId ? transactions.get(transaction.linkedTransactionId) : null; if (!original || original.type !== "expense" || original.status !== "posted" || transaction.targetAccountId || transaction.categoryId !== original.categoryId || transaction.projectId !== original.projectId || transaction.projectBudgetId !== original.projectBudgetId) throw new Error("退款流水结构无效"); }
  }
  for (const original of transactions.values()) { if (original.type !== "expense" || original.status !== "posted") continue; const refunded = snapshot.financeTransactions.filter((item) => item.type === "refund" && item.status === "posted" && item.linkedTransactionId === original.id).reduce((sum, item) => sum + item.amountMinor, 0); if (refunded > original.amountMinor) throw new Error("累计退款超过原消费"); }
}
function validateHabits(snapshot: WorkspaceSnapshot, ids: Set<string>) {
  const habits = new Map(snapshot.habits.map((habit) => { requireUniqueId(habit.id, ids); requireString(habit.name, "习惯名称"); requireString(habit.group, "习惯分组"); validateDate(habit.startDate); requireEnum(habit.frequencyType, ["daily", "weekdays", "weekly_target"], "习惯频率"); const days = [...new Set(habit.weekdays)].sort((a, b) => a - b); if (habit.frequencyType === "daily" && (days.length || habit.weeklyTarget != null)) throw new Error("每日习惯配置无效"); if (habit.frequencyType === "weekdays" && (!days.length || days.some((day) => day < 1 || day > 7) || days.some((day, index) => day !== habit.weekdays[index]) || habit.weeklyTarget != null)) throw new Error("指定星期习惯配置无效"); if (habit.frequencyType === "weekly_target" && (days.length || habit.weeklyTarget == null || habit.weeklyTarget < 1 || habit.weeklyTarget > 7)) throw new Error("每周目标习惯配置无效"); requireTimestamp(habit.createdAt, "习惯创建时间"); requireTimestamp(habit.updatedAt, "习惯更新时间"); return [habit.id, habit] as const; }));
  const slots = new Set<string>();
  snapshot.habitLogs.forEach((log) => { requireUniqueId(log.id, ids); const habit = habits.get(log.habitId); if (!habit || !browserHabitScheduled(habit, log.date)) throw new Error("习惯记录日期无效"); validateDate(log.date); requireEnum(log.status, ["completed", "missed"], "习惯记录状态"); const slot = `${log.habitId}:${log.date}`; if (slots.has(slot)) throw new Error("习惯记录重复"); slots.add(slot); requireTimestamp(log.recordedAt, "习惯实际录入时间"); requireTimestamp(log.createdAt, "习惯记录创建时间"); requireTimestamp(log.updatedAt, "习惯记录更新时间"); });
  snapshot.habitPauses.forEach((pause) => { requireUniqueId(pause.id, ids); const habit = habits.get(pause.habitId); if (!habit) throw new Error("习惯暂停引用无效"); validateDate(pause.startDate); validateDate(pause.endDate); if (pause.startDate < habit.startDate || (pause.endDate && pause.endDate < pause.startDate)) throw new Error("习惯暂停日期范围无效"); requireTimestamp(pause.createdAt, "习惯暂停创建时间"); requireTimestamp(pause.updatedAt, "习惯暂停更新时间"); });
  snapshot.habitLogs.forEach((log) => { if (browserHabitPaused(snapshot, log.habitId, log.date)) throw new Error("暂停日期不能存在习惯记录"); });
}
function validateCreatorWorkspace(snapshot: WorkspaceSnapshot, ids: Set<string>, projects: Map<string, WorkspaceSnapshot["projects"][number]>, notes: Map<string, WorkspaceSnapshot["notes"][number]>) {
  const sequenceSlots = new Set<string>();
  const contents = new Map(snapshot.creatorContents.map((content) => {
    requireUniqueId(content.id, ids); if (!projects.has(content.projectId)) throw new Error("创作内容项目不存在"); requireString(content.title, "内容标题"); if (content.title.length > 160) throw new Error("内容标题过长"); requireEnum(content.stage, ["idea", "drafting", "ready", "published", "archived"], "创作状态");
    if (content.series != null && (!content.series.trim() || content.series.length > 80)) throw new Error("创作系列无效"); if (content.theme != null && (!content.theme.trim() || content.theme.length > 80)) throw new Error("创作主题无效");
    if (content.sequenceNo != null) { if (!Number.isSafeInteger(content.sequenceNo) || content.sequenceNo < 1) throw new Error("内容期数无效"); const slot = `${content.projectId}:${content.sequenceNo}`; if (sequenceSlots.has(slot)) throw new Error("内容期数重复"); sequenceSlots.add(slot); }
    validateSourceNotes(content.materialNoteIds, content.projectId, notes); if (content.manuscriptNoteId) validateSourceNotes([content.manuscriptNoteId], content.projectId, notes); if (content.manuscriptNoteId && content.materialNoteIds.includes(content.manuscriptNoteId)) throw new Error("母内容笔记不能同时作为素材笔记"); requireTimestamp(content.createdAt, "创作内容创建时间"); requireTimestamp(content.updatedAt, "创作内容更新时间"); return [content.id, content] as const;
  }));
  const publicationSlots = new Set<string>();
  const publications = new Map(snapshot.creatorPublications.map((publication) => {
    requireUniqueId(publication.id, ids); if (!contents.has(publication.contentId)) throw new Error("创作发布母内容不存在"); requireEnum(publication.platform, ["douyin", "xiaohongshu"], "发布平台"); requireEnum(publication.status, ["planned", "published"], "发布状态"); const slot = `${publication.contentId}:${publication.platform}`; if (publicationSlots.has(slot)) throw new Error("母内容平台版本重复"); publicationSlots.add(slot);
    requireString(publication.title, "平台标题"); requireString(publication.copy, "发布文案"); if (publication.title.length > 160 || publication.copy.length > 20_000) throw new Error("平台标题或文案过长"); const tags = uniqueStrings(publication.tags, "平台标签"); if (tags.length > 20 || tags.some((tag) => !tag.trim() || tag.length > 40)) throw new Error("平台标签无效"); validateDate(publication.plannedDate);
    if (publication.status === "published") { if (!publication.publishedAt) throw new Error("已发布记录缺少发布时间"); requireTimestamp(publication.publishedAt, "发布时间"); } else if (publication.publishedAt || publication.url) throw new Error("待发布计划不能包含发布时间或链接"); if (publication.url && (!/^https?:\/\//.test(publication.url) || publication.url.length > 2_000)) throw new Error("发布链接无效"); requireTimestamp(publication.createdAt, "发布记录创建时间"); requireTimestamp(publication.updatedAt, "发布记录更新时间"); return [publication.id, publication] as const;
  }));
  const metricSlots = new Set<string>();
  const metrics = new Map(snapshot.creatorMetrics.map((metric) => {
    requireUniqueId(metric.id, ids); const publication = publications.get(metric.publicationId); if (!publication || publication.status !== "published") throw new Error("创作数据发布记录无效"); validateDate(metric.capturedDate); const slot = `${metric.publicationId}:${metric.capturedDate}`; if (metricSlots.has(slot)) throw new Error("创作数据日期重复"); metricSlots.add(slot);
    const counts = [metric.views, metric.likes, metric.comments, metric.favorites, metric.shares]; if (counts.every((value) => value == null) && metric.followersGained == null) throw new Error("平台数据至少填写一项"); if (counts.some((value) => value != null && (!Number.isSafeInteger(value) || value < 0)) || (metric.followersGained != null && !Number.isSafeInteger(metric.followersGained))) throw new Error("平台数据必须是整数"); if (publication.publishedAt && metric.capturedDate < publication.publishedAt.slice(0, 10)) throw new Error("数据日期早于发布时间"); requireTimestamp(metric.createdAt, "创作数据创建时间"); requireTimestamp(metric.updatedAt, "创作数据更新时间"); return [metric.id, metric] as const;
  }));
  const reviewSlots = new Set<string>();
  snapshot.creatorWeeklyReviews.forEach((review) => { requireUniqueId(review.id, ids); if (!projects.has(review.projectId)) throw new Error("创作复盘项目不存在"); validateCreatorWeek(review.weekStart, review.weekEnd); requireEnum(review.status, ["draft", "completed"], "创作周复盘状态"); if (review.answers.length !== 4 || review.answers.some((answer) => typeof answer !== "string" || answer.length > 10_000)) throw new Error("创作周复盘回答无效"); const slot = `${review.projectId}:${review.weekStart}`; if (reviewSlots.has(slot)) throw new Error("创作周复盘周期重复"); reviewSlots.add(slot); validateCreatorReviewLinks(snapshot, review.projectId, review.weekStart, review.weekEnd, uniqueStrings(review.sourceMetricIds, "创作复盘数据来源"), uniqueStrings(review.nextActionIds, "创作复盘下周行动"), metrics, publications, contents); requireTimestamp(review.createdAt, "创作周复盘创建时间"); requireTimestamp(review.updatedAt, "创作周复盘更新时间"); });
  snapshot.examCampaigns.forEach((item)=>{requireUniqueId(item.id,ids);if(!projects.has(item.projectId))throw new Error("备考项目不存在");requireString(item.examName,"目标考试");requireString(item.currentPhase,"当前阶段");requireString(item.primaryModule,"当前主攻模块");validateDate(item.examDate);validateDate(item.d1Date);});
  snapshot.examPhasePlans.forEach((item)=>{requireUniqueId(item.id,ids);if(!snapshot.examCampaigns.some((campaign)=>campaign.id===item.campaignId))throw new Error("备考阶段项目不存在");});
  snapshot.examTrainings.forEach((item)=>{requireUniqueId(item.id,ids);if(!snapshot.examCampaigns.some((campaign)=>campaign.id===item.campaignId)||!snapshot.actions.some((action)=>action.id===item.actionId)||!snapshot.timeSessions.some((session)=>session.id===item.timeSessionId))throw new Error("训练闭环引用无效");});
  snapshot.examMistakes.forEach((item)=>{requireUniqueId(item.id,ids);if(!snapshot.examTrainings.some((training)=>training.id===item.trainingId&&training.campaignId===item.campaignId))throw new Error("错题训练来源无效");});
  snapshot.examMockExams.forEach((item)=>{requireUniqueId(item.id,ids);if(!snapshot.examCampaigns.some((campaign)=>campaign.id===item.campaignId))throw new Error("模考项目不存在");});
  snapshot.examReviews.forEach((item)=>{requireUniqueId(item.id,ids);if(!snapshot.examCampaigns.some((campaign)=>campaign.id===item.campaignId)||item.answers.length!==4)throw new Error("备考复盘无效");});
  snapshot.beautyProfiles.forEach((item)=>{requireUniqueId(item.id,ids);if(!projects.has(item.projectId)||item.targetWeightKg<20||item.targetWeightKg>300)throw new Error("健康档案无效");});
  snapshot.weightEntries.forEach((item)=>{requireUniqueId(item.id,ids);if(!snapshot.beautyProfiles.some((profile)=>profile.id===item.profileId))throw new Error("体重记录无效");});
  snapshot.postureItems.forEach((item)=>{requireUniqueId(item.id,ids);if(!snapshot.beautyProfiles.some((profile)=>profile.id===item.profileId))throw new Error("体态项目无效");});
  snapshot.beautyTrainings.forEach((item)=>{requireUniqueId(item.id,ids);if(!snapshot.beautyProfiles.some((profile)=>profile.id===item.profileId)||!snapshot.actions.some((action)=>action.id===item.actionId)||!snapshot.timeSessions.some((session)=>session.id===item.timeSessionId))throw new Error("健康训练闭环无效");});
  snapshot.healthPhotos.forEach((item)=>{requireUniqueId(item.id,ids);if(!snapshot.beautyProfiles.some((profile)=>profile.id===item.profileId)||!snapshot.attachments.some((attachment)=>attachment.id===item.attachmentId))throw new Error("健康照片无效");});
  snapshot.beautyReviews.forEach((item)=>{requireUniqueId(item.id,ids);if(!snapshot.beautyProfiles.some((profile)=>profile.id===item.profileId)||item.answers.length!==4)throw new Error("健康复盘无效");});
}
function validateCreatorReviewLinks(ws: WorkspaceSnapshot, projectId: string, weekStart: string, weekEnd: string, metricIds: string[], actionIds: string[], metricMap = new Map(ws.creatorMetrics.map((item) => [item.id, item])), publicationMap = new Map(ws.creatorPublications.map((item) => [item.id, item])), contentMap = new Map(ws.creatorContents.map((item) => [item.id, item]))) {
  for (const metricId of metricIds) { const metric = metricMap.get(metricId); const publication = metric ? publicationMap.get(metric.publicationId) : null; const content = publication ? contentMap.get(publication.contentId) : null; if (!metric || !content || content.projectId !== projectId || metric.capturedDate < weekStart || metric.capturedDate > weekEnd) throw browserError("validation", "创作复盘的数据来源超出项目或自然周范围"); }
  if (actionIds.some((actionId) => !ws.actions.some((action) => action.id === actionId && action.projectId === projectId))) throw browserError("validation", "创作复盘下周行动必须属于当前项目");
}
function validateCreatorWeek(start: string, end: string) { validateDate(start); validateDate(end); const date = new Date(`${start}T12:00:00Z`); const expectedEnd = new Date(date); expectedEnd.setUTCDate(date.getUTCDate() + 6); if (date.getUTCDay() !== 1 || expectedEnd.toISOString().slice(0, 10) !== end) throw browserError("validation", "创作周复盘必须使用周一至周日的完整自然周"); }
function uniqueStrings(values: string[], label: string) { if (!Array.isArray(values) || new Set(values).size !== values.length) throw browserError("validation", `${label}不能重复`); return [...values]; }
function limitedText(value: string | null, maximum: number, label: string) { const cleaned = cleanText(value); if (cleaned && cleaned.length > maximum) throw browserError("validation", `${label}不能超过 ${maximum} 字`); return cleaned; }
function addFinanceDefaults(ws: WorkspaceSnapshot): WorkspaceSnapshot {
  const stamp = now();
  const accounts = ws.financeAccounts.length ? ws.financeAccounts : ([
    ["现金", "cash"], ["银行卡", "bank"], ["信用卡", "credit"],
  ] as const).map(([name, type]) => ({ id: id("account"), name, type, currency: "CNY" as const, openingBalanceMinor: null, billingStartDay: type === "credit" ? 11 : null, billingEndDay: type === "credit" ? 10 : null, dueDay: type === "credit" ? 29 : null, active: true, createdAt: stamp, updatedAt: stamp }));
  const categories = ws.financeCategories.length ? ws.financeCategories : ([
    ...["餐饮", "交通", "居住", "日用", "学习", "健康", "娱乐", "其他支出"].map((name) => [name, "expense"] as const),
    ...["工资", "副业", "其他收入"].map((name) => [name, "income"] as const),
  ]).map(([name, kind]) => ({ id: id("category"), name, kind, active: true, createdAt: stamp, updatedAt: stamp }));
  return { ...ws, financeAccounts: accounts, financeCategories: categories };
}
function addHabitDefaults(ws: WorkspaceSnapshot): WorkspaceSnapshot {
  if (ws.habits.length) return ws;
  const stamp = now(); const startDate = stamp.slice(0, 10);
  const defaults: Array<[string, string, string | null, HabitFrequency, number | null]> = [
    ["23:00睡觉", "health", "23:00前入睡", "daily", null], ["泡脚", "health", null, "daily", null], ["服药", "health", null, "daily", null], ["护肤", "health", null, "daily", null], ["健身", "health", null, "weekly_target", 3], ["羽毛球", "health", null, "weekly_target", 1], ["公考复习", "growth", "至少30分钟", "daily", null], ["自媒体推进", "growth", null, "daily", null], ["账目确认", "growth", null, "daily", null],
  ];
  return { ...ws, habits: defaults.map(([name, group, ruleText, frequencyType, weeklyTarget]) => ({ id: id("habit"), name, group, ruleText, frequencyType, weekdays: [], weeklyTarget, startDate, active: true, createdAt: stamp, updatedAt: stamp })) };
}
function browserHabitScheduled(habit: WorkspaceSnapshot["habits"][number], date: string) { if (date < habit.startDate) return false; if (habit.frequencyType !== "weekdays") return true; const weekday = ((new Date(`${date}T12:00:00`).getDay() + 6) % 7) + 1; return habit.weekdays.includes(weekday); }
function browserHabitPaused(ws: Pick<WorkspaceSnapshot, "habitPauses">, habitId: string, date: string) { return ws.habitPauses.some((item) => item.habitId === habitId && date >= item.startDate && (item.endDate == null || date < item.endDate)); }
function cleanText(value: string | null) { const trimmed = value?.trim(); return trimmed ? trimmed : null; }
function validateDate(value: string | null) {
  if (!value) return;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw browserError("validation", "截止日期必须是有效的 YYYY-MM-DD 日期");
  const year = Number(match[1]); const month = Number(match[2]); const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) throw browserError("validation", "截止日期必须是有效的 YYYY-MM-DD 日期");
}
function required(value: string, label: string) { const result = value.trim(); if (!result) throw browserError("validation", `${label}不能为空`); return result; }
function messageOf(reason: unknown) { return reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "发生未知错误"; }

declare global { interface Window { __TAURI_INTERNALS__?: unknown } }
export const repository: WorkspaceRepository = typeof window === "undefined"
  ? undefined as unknown as WorkspaceRepository
  : window.__TAURI_INTERNALS__
    ? new TauriWorkspaceRepository()
    : new BrowserDevelopmentRepository(window.localStorage);
