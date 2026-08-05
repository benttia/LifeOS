export type ProjectStatus = "active" | "paused" | "completed" | "archived";
export type NoteKind = "folder" | "document";
export type GoalType = "numeric" | "staged";
export type GoalStatus = "active" | "paused" | "completed" | "abandoned";
export type ActionStatus = "inbox" | "planned" | "in_progress" | "completed" | "cancelled";
export type Priority = "low" | "normal" | "high";

export type WorkflowTone = "neutral" | "blue" | "peach" | "sage" | "rose";
export type WorkflowStage = { id: string; name: string; tone: WorkflowTone; sortOrder: number };
export type Workflow = { id: string; name: string; stages: WorkflowStage[]; createdAt: string; updatedAt: string };
export type WorkflowStageDraft = { id: string | null; name: string; tone: WorkflowTone };
export type TimePlan = { id: string; title: string; actionId: string | null; projectId: string | null; startAt: string; endAt: string; status: "planned" | "completed" | "cancelled"; createdAt: string; updatedAt: string };
export type TimeSession = { id: string; title: string; actionId: string | null; planId: string | null; projectId: string | null; date: string; startAt: string | null; endAt: string | null; durationMinutes: number | null; precision: "exact" | "approximate"; captureMode: "timer" | "manual" | "backfill"; note: string | null; createdAt: string; updatedAt: string };
export type FinanceAccount = { id: string; name: string; type: "cash" | "bank" | "credit"; currency: "CNY"; openingBalanceMinor: number | null; billingStartDay: number | null; billingEndDay: number | null; dueDay: number | null; active: boolean; createdAt: string; updatedAt: string };
export type FinanceCategory = { id: string; name: string; kind: "expense" | "income"; active: boolean; createdAt: string; updatedAt: string };
export type ProjectBudget = { id: string; projectId: string; name: string; amountMinor: number; currency: "CNY"; categoryId: string | null; startDate: string; endDate: string | null; status: "active" | "closed"; createdAt: string; updatedAt: string };
export type FinanceTransaction = { id: string; type: "expense" | "income" | "transfer" | "refund"; occurredAt: string; amountMinor: number; currency: "CNY"; accountId: string; targetAccountId: string | null; channel: "wechat" | "alipay" | "card" | "cash" | "other" | null; categoryId: string | null; projectId: string | null; projectBudgetId: string | null; merchant: string | null; note: string | null; status: "posted" | "voided"; linkedTransactionId: string | null; createdAt: string; updatedAt: string };
export type HabitFrequency = "daily" | "weekdays" | "weekly_target";
export type Habit = { id: string; name: string; group: string; ruleText: string | null; frequencyType: HabitFrequency; weekdays: number[]; weeklyTarget: number | null; startDate: string; active: boolean; createdAt: string; updatedAt: string };
export type HabitLog = { id: string; habitId: string; date: string; status: "completed" | "missed"; note: string | null; recordedAt: string; createdAt: string; updatedAt: string };
export type HabitPause = { id: string; habitId: string; startDate: string; endDate: string | null; createdAt: string; updatedAt: string };
export type HabitDayState = "completed" | "missed" | "unrecorded" | "paused" | "not_scheduled";
export type JournalEntry = { id: string; date: string; mood: number | null; energy: number | null; promptVersion: "daily-v1"; status: "draft" | "completed"; answers: string[]; createdAt: string; updatedAt: string };
export type ReviewScope = "monthly" | "project";
export type ReviewEntry = { id: string; scope: ReviewScope; periodStart: string; periodEnd: string; projectId: string | null; promptVersion: "review-v1"; status: "draft" | "completed"; answers: string[]; sourceJournalIds: string[]; sourceNoteIds: string[]; sourceCardIds: string[]; createdAt: string; updatedAt: string };
export type CardType = "viewpoint" | "concept" | "method";
export type CardCandidate = { id: string; sourceJournalId: string; sourcePromptIndex: number; sourceExcerpt: string; type: CardType; title: string; content: string; status: "pending" | "accepted" | "rejected"; rejectionReason: string | null; formalCardId: string | null; reviewedAt: string | null; createdAt: string; updatedAt: string };
export type KnowledgeCard = { id: string; type: CardType; title: string; summary: string | null; content: string; sourceCandidateId: string; sourceJournalId: string; sourceExcerpt: string; evidence: string | null; applicableScenario: string | null; boundary: string | null; status: "active" | "archived"; createdAt: string; updatedAt: string };
export type CreatorStage = "idea" | "drafting" | "ready" | "published" | "archived";
export type CreatorPlatform = "douyin" | "xiaohongshu";
export type CreatorContent = { id: string; projectId: string; title: string; series: string | null; theme: string | null; stage: CreatorStage; sequenceNo: number | null; manuscriptNoteId: string | null; materialNoteIds: string[]; createdAt: string; updatedAt: string };
export type CreatorPublication = { id: string; contentId: string; platform: CreatorPlatform; status: "planned" | "published"; title: string; copy: string; tags: string[]; plannedDate: string | null; publishedAt: string | null; url: string | null; createdAt: string; updatedAt: string };
export type CreatorMetricSnapshot = { id: string; publicationId: string; capturedDate: string; views: number | null; likes: number | null; comments: number | null; favorites: number | null; shares: number | null; followersGained: number | null; createdAt: string; updatedAt: string };
export type CreatorWeeklyReview = { id: string; projectId: string; weekStart: string; weekEnd: string; status: "draft" | "completed"; answers: string[]; sourceMetricIds: string[]; nextActionIds: string[]; createdAt: string; updatedAt: string };
export type ExamCampaign = { id: string; projectId: string; goalId: string | null; examName: string; examDate: string | null; currentPhase: string; primaryModule: string; d1Date: string | null; status: "active" | "paused" | "completed"; createdAt: string; updatedAt: string };
export type ExamPhasePlan = { id: string; campaignId: string; name: string; sortOrder: number; status: "planned" | "active" | "completed"; primaryModule: string; goal: string; entryCriteria: string; completionCriteria: string; startDate: string | null; endDate: string | null; createdAt: string; updatedAt: string };
export type ExamTraining = { id: string; campaignId: string; actionId: string; timeSessionId: string; date: string; module: string; submodule: string | null; mode: "standard" | "busy" | "minimum" | "launch"; durationMinutes: number; questionCount: number; correctCount: number; reviewedMistakeCount: number; bottleneck: string | null; noteId: string | null; createdAt: string; updatedAt: string };
export type ExamMistake = { id: string; campaignId: string; trainingId: string; module: string; questionRef: string; errorCause: string; correctMethod: string; status: "pending" | "redo" | "mastered"; redoDate: string | null; noteId: string | null; createdAt: string; updatedAt: string };
export type ExamMockExam = { id: string; campaignId: string; name: string; date: string; durationMinutes: number; questionCount: number; correctCount: number; score: number | null; sectionSummary: string; nextActionIds: string[]; createdAt: string; updatedAt: string };
export type ExamReview = { id: string; campaignId: string; scope: "weekly" | "phase"; periodStart: string; periodEnd: string; status: "draft" | "completed"; answers: string[]; sourceTrainingIds: string[]; sourceMistakeIds: string[]; sourceMockExamIds: string[]; nextActionIds: string[]; createdAt: string; updatedAt: string };
export type BeautyProfile = { id: string; projectId: string; goalId: string | null; targetWeightKg: number; currentTheme: string; currentStage: string; status: "active" | "paused" | "completed"; createdAt: string; updatedAt: string };
export type WeightEntry = { id: string; profileId: string; date: string; weightKg: number; appetite: number | null; energy: number | null; note: string | null; createdAt: string; updatedAt: string };
export type PostureItem = { id: string; profileId: string; name: string; status: "active" | "observing" | "resolved"; currentStage: string; plan: string; frequency: string; subjective: string | null; professionalNote: string | null; assessmentDate: string | null; nextReviewDate: string | null; createdAt: string; updatedAt: string };
export type BeautyTraining = { id: string; profileId: string; actionId: string; timeSessionId: string; date: string; kind: "posture" | "fitness" | "badminton" | "recovery"; theme: string; durationMinutes: number; intensity: number | null; subjective: string | null; noteId: string | null; createdAt: string; updatedAt: string };
export type HealthPhoto = { id: string; profileId: string; attachmentId: string; date: string; stage: string; view: "front" | "side" | "back" | "detail"; weightKg: number | null; observation: string | null; createdAt: string; updatedAt: string };
export type BeautyReview = { id: string; profileId: string; periodStart: string; periodEnd: string; status: "draft" | "completed"; answers: string[]; sourceWeightEntryIds: string[]; sourceTrainingIds: string[]; sourcePhotoIds: string[]; nextActionIds: string[]; createdAt: string; updatedAt: string };
export type Project = { id: string; workspaceId: string; name: string; description: string; status: ProjectStatus; workflowId: string | null; currentStageId: string | null; createdAt: string; updatedAt: string };
export type Note = { id: string; projectId: string; parentId: string | null; kind: NoteKind; title: string; content: string; sortOrder: number; createdAt: string; updatedAt: string };
export type Goal = { id: string; projectId: string; title: string; type: GoalType; status: GoalStatus; currentValue: number | null; targetValue: number | null; unit: string | null; deadline: string | null; sourceNoteIds: string[]; createdAt: string; updatedAt: string };
export type Action = { id: string; projectId: string; goalId: string | null; title: string; status: ActionStatus; priority: Priority; plannedDate: string | null; coreRank: number | null; completedAt: string | null; sourceNoteIds: string[]; createdAt: string; updatedAt: string };
export type Attachment = { id: string; projectId: string; noteId: string; fileName: string; mediaType: string | null; byteSize: number; sha256: string; relativePath: string; createdAt: string };
export type WorkspaceSnapshot = { schemaVersion: number; id: string; name: string; revision: number; projects: Project[]; notes: Note[]; goals: Goal[]; actions: Action[]; workflows: Workflow[]; timePlans: TimePlan[]; timeSessions: TimeSession[]; financeAccounts: FinanceAccount[]; financeCategories: FinanceCategory[]; projectBudgets: ProjectBudget[]; financeTransactions: FinanceTransaction[]; habits: Habit[]; habitLogs: HabitLog[]; habitPauses: HabitPause[]; journalEntries: JournalEntry[]; reviewEntries: ReviewEntry[]; creatorContents: CreatorContent[]; creatorPublications: CreatorPublication[]; creatorMetrics: CreatorMetricSnapshot[]; creatorWeeklyReviews: CreatorWeeklyReview[]; examCampaigns: ExamCampaign[]; examPhasePlans: ExamPhasePlan[]; examTrainings: ExamTraining[]; examMistakes: ExamMistake[]; examMockExams: ExamMockExam[]; examReviews: ExamReview[]; beautyProfiles: BeautyProfile[]; weightEntries: WeightEntry[]; postureItems: PostureItem[]; beautyTrainings: BeautyTraining[]; healthPhotos: HealthPhoto[]; beautyReviews: BeautyReview[]; cardCandidates: CardCandidate[]; knowledgeCards: KnowledgeCard[]; attachments: Attachment[]; createdAt: string; updatedAt: string };

export type NoteNode = Note & { children: NoteNode[] };

export function buildNoteTree(notes: Note[], projectId: string): NoteNode[] {
  const scoped = notes.filter((note) => note.projectId === projectId);
  const nodes = new Map(scoped.map((note) => [note.id, { ...note, children: [] as NoteNode[] }]));
  const roots: NoteNode[] = [];
  for (const note of scoped) {
    const node = nodes.get(note.id)!;
    const parent = note.parentId ? nodes.get(note.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (items: NoteNode[]) => {
    items.sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title, "zh-CN"));
    items.forEach((item) => sort(item.children));
  };
  sort(roots);
  return roots;
}

export function goalProgress(goal: Goal) {
  if (goal.type !== "numeric" || goal.currentValue == null || goal.targetValue == null || goal.targetValue <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((goal.currentValue / goal.targetValue) * 100)));
}

export function isHabitScheduled(habit: Habit, date: string) {
  if (date < habit.startDate || !habit.active) return false;
  if (habit.frequencyType !== "weekdays") return true;
  const weekday = ((new Date(`${date}T12:00:00`).getDay() + 6) % 7) + 1;
  return habit.weekdays.includes(weekday);
}

export function habitDayState(workspace: Pick<WorkspaceSnapshot, "habitLogs" | "habitPauses">, habit: Habit, date: string): HabitDayState {
  const paused = workspace.habitPauses.some((item) => item.habitId === habit.id && date >= item.startDate && (item.endDate == null || date < item.endDate));
  if (paused) return "paused";
  if (!isHabitScheduled(habit, date)) return "not_scheduled";
  return workspace.habitLogs.find((item) => item.habitId === habit.id && item.date === date)?.status ?? "unrecorded";
}

export function habitCumulativeDays(workspace: Pick<WorkspaceSnapshot, "habitLogs">, habitId: string) {
  return workspace.habitLogs.filter((item) => item.habitId === habitId && item.status === "completed").length;
}
