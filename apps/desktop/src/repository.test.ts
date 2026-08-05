import { describe, expect, it } from "vitest";
import { BrowserDevelopmentRepository, commandErrorOf, mergeStoreNotices, sameStoreToken, type BrowserLockManager, type CommandError, type StoreNotice } from "./repository";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  writes = 0;
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.writes += 1; this.values.set(key, value); }
}

class TestLockManager implements BrowserLockManager {
  private queues = new Map<string, Promise<void>>();
  calls = 0;
  request<T>(name: string, operation: () => Promise<T>): Promise<T> {
    this.calls += 1;
    const previous = this.queues.get(name) ?? Promise.resolve();
    const result = previous.then(operation, operation);
    this.queues.set(name, result.then(() => undefined, () => undefined));
    return result;
  }
}

describe("browser development repository store contract", () => {
  it("keeps manual monthly and project reviews with traceable sources", async () => {
    const repository = new BrowserDevelopmentRepository(new MemoryStorage(), new TestLockManager());
    const initial = await repository.load();
    const project = await repository.createProject(initial.token, "复盘项目", ""); const projectId = project.snapshot.projects[0].id;
    const note = await repository.createNote(project.token, { projectId, parentId: null, kind: "document", title: "项目证据" }); const noteId = note.snapshot.notes[0].id;
    const journal = await repository.saveJournalEntry(note.token, { date: "2026-08-05", mood: 4, energy: 3, answers: ["完成关键交付", "", "", "", "", "", ""] }); const journalId = journal.snapshot.journalEntries[0].id;
    const monthly = await repository.saveReviewEntry(journal.token, { reviewId: null, scope: "monthly", periodStart: "2026-08-01", periodEnd: "2026-08-31", projectId: null, answers: ["完成关键交付", "", "", "继续执行"], sourceJournalIds: [journalId], sourceNoteIds: [noteId], sourceCardIds: [] });
    const projectReview = await repository.saveReviewEntry(monthly.token, { reviewId: null, scope: "project", periodStart: "2026-08-01", periodEnd: "2026-08-31", projectId, answers: ["形成项目闭环", "", "", "完成验收"], sourceJournalIds: [journalId], sourceNoteIds: [noteId], sourceCardIds: [] });
    const review = projectReview.snapshot.reviewEntries.find((item) => item.scope === "project")!;
    const completed = await repository.setReviewStatus(projectReview.token, review.id, "completed");
    await expect(repository.saveReviewEntry(completed.token, { reviewId: review.id, scope: "monthly", periodStart: review.periodStart, periodEnd: review.periodEnd, projectId: null, answers: review.answers, sourceJournalIds: review.sourceJournalIds, sourceNoteIds: review.sourceNoteIds, sourceCardIds: [] })).rejects.toMatchObject({ code: "validation" });
    const reloaded = await repository.load();
    expect(reloaded.snapshot.reviewEntries).toHaveLength(2);
    expect(reloaded.snapshot.reviewEntries.find((item) => item.id === review.id)).toMatchObject({ status: "completed", projectId, sourceJournalIds: [journalId], sourceNoteIds: [noteId] });
  });

  it("keeps the manual journal candidate and formal card source chain after reload", async () => {
    const storage = new MemoryStorage();
    const repository = new BrowserDevelopmentRepository(storage, new TestLockManager());
    const initial = await repository.load();
    const answer = "今天确认：先把每天的真实记录保存下来，再从中提炼稳定的方法。";
    const journal = await repository.saveJournalEntry(initial.token, { date: "2026-08-05", mood: 4, energy: 4, answers: [answer, "", "", "", "", "", ""] });
    const journalId = journal.snapshot.journalEntries[0].id;
    const candidate = await repository.createCardCandidate(journal.token, { sourceJournalId: journalId, sourcePromptIndex: 0, sourceExcerpt: "先把每天的真实记录保存下来", cardType: "method", title: "先记录事实再提炼方法", content: "每天先保留原始事实记录，之后再人工整理为可复用的方法。" });
    const candidateId = candidate.snapshot.cardCandidates[0].id;
    const accepted = await repository.reviewCardCandidate(candidate.token, candidateId, "accept", null);
    const card = accepted.snapshot.knowledgeCards[0];

    expect(accepted.snapshot.cardCandidates[0]).toMatchObject({ status: "accepted", formalCardId: card.id });
    expect(card).toMatchObject({ type: "method", sourceCandidateId: candidateId, sourceJournalId: journalId, sourceExcerpt: "先把每天的真实记录保存下来" });
    await expect(repository.updateKnowledgeCard(accepted.token, { cardId: card.id, cardType: "viewpoint", title: card.title, summary: null, content: card.content, evidence: null, applicableScenario: null, boundary: null, status: "active" })).rejects.toMatchObject({ code: "validation" });
    await expect(repository.reviewCardCandidate(accepted.token, candidateId, "reject", "重复")).rejects.toMatchObject({ code: "validation" });

    const reloaded = await repository.load();
    expect(reloaded.snapshot.journalEntries[0].answers[0]).toBe(answer);
    expect(reloaded.snapshot.cardCandidates[0].formalCardId).toBe(card.id);
    expect(reloaded.snapshot.knowledgeCards[0].sourceCandidateId).toBe(candidateId);
  });

  it("keeps a rejected manual candidate and its optional reason after reload", async () => {
    const repository = new BrowserDevelopmentRepository(new MemoryStorage(), new TestLockManager());
    const initial = await repository.load();
    const answer = "这条内容与已有结论重复，只保留审核记录。";
    const journal = await repository.saveJournalEntry(initial.token, { date: "2026-08-05", mood: null, energy: null, answers: [answer, "", "", "", "", "", ""] });
    const candidate = await repository.createCardCandidate(journal.token, { sourceJournalId: journal.snapshot.journalEntries[0].id, sourcePromptIndex: 0, sourceExcerpt: answer, cardType: "viewpoint", title: "重复候选", content: answer });
    const rejected = await repository.reviewCardCandidate(candidate.token, candidate.snapshot.cardCandidates[0].id, "reject", "与已有卡片重复");
    const reloaded = await repository.load();

    expect(rejected.snapshot.cardCandidates[0]).toMatchObject({ status: "rejected", rejectionReason: "与已有卡片重复", formalCardId: null });
    expect(reloaded.snapshot.cardCandidates[0]).toMatchObject({ status: "rejected", rejectionReason: "与已有卡片重复" });
    expect(reloaded.snapshot.knowledgeCards).toEqual([]);
  });

  it("keeps one current habit result and preserves pause history", async () => {
    const repository = new BrowserDevelopmentRepository(new MemoryStorage(), new TestLockManager());
    const initial = await repository.load();
    expect(initial.snapshot.habits).toHaveLength(9);
    const habit = initial.snapshot.habits[0];
    const checked = await repository.recordHabitLog(initial.token, { habitId: habit.id, date: habit.startDate, status: "completed", note: null });
    const corrected = await repository.recordHabitLog(checked.token, { habitId: habit.id, date: habit.startDate, status: "missed", note: "事实修正" });
    expect(corrected.snapshot.habitLogs).toHaveLength(1);
    expect(corrected.snapshot.habitLogs[0]).toMatchObject({ status: "missed", note: "事实修正" });
    const next = new Date(`${habit.startDate}T12:00:00`); next.setDate(next.getDate() + 1); const pauseDate = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
    const paused = await repository.setHabitPaused(corrected.token, habit.id, true, pauseDate);
    await expect(repository.recordHabitLog(paused.token, { habitId: habit.id, date: pauseDate, status: "completed", note: null })).rejects.toMatchObject({ code: "validation" });
    next.setDate(next.getDate() + 1); const resumeDate = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
    const resumed = await repository.setHabitPaused(paused.token, habit.id, false, resumeDate);
    expect(resumed.snapshot.habitPauses[0]).toMatchObject({ startDate: pauseDate, endDate: resumeDate });
  });
  it("compares both revision and persisted generation when monitoring external edits", () => {
    const token = { workspaceRevision: 3, generationSha256: "generation-a" };
    expect(sameStoreToken(token, { ...token })).toBe(true);
    expect(sameStoreToken(token, { ...token, workspaceRevision: 4 })).toBe(false);
    expect(sameStoreToken(token, { ...token, generationSha256: "generation-b" })).toBe(false);
  });

  it("returns a SHA-256 generation token and advances it with the revision", async () => {
    const repository = new BrowserDevelopmentRepository(new MemoryStorage(), new TestLockManager());
    const initial = await repository.load();
    expect(initial.token.workspaceRevision).toBe(0);
    expect(initial.token.generationSha256).toMatch(/^[a-f0-9]{64}$/);

    const saved = await repository.createProject(initial.token, "测试项目", "");
    expect(saved.snapshot.revision).toBe(1);
    expect(saved.token.workspaceRevision).toBe(1);
    expect(saved.token.generationSha256).not.toBe(initial.token.generationSha256);
    expect(saved.notices).toEqual([]);
  });

  it("archives and restores projects without deleting their content", async () => {
    const repository = new BrowserDevelopmentRepository(new MemoryStorage(), new TestLockManager());
    const initial = await repository.load();
    const project = await repository.createProject(initial.token, "可归档项目", "");
    const projectId = project.snapshot.projects[0].id;
    const note = await repository.createNote(project.token, { projectId, parentId: null, kind: "document", title: "保留的笔记" });
    const archived = await repository.setProjectStatus(note.token, projectId, "archived");
    expect(archived.snapshot.projects[0].status).toBe("archived");
    expect(archived.snapshot.notes).toHaveLength(1);
    const restored = await repository.setProjectStatus(archived.token, projectId, "active");
    expect(restored.snapshot.projects[0].status).toBe("active");
    expect(restored.snapshot.notes[0].title).toBe("保留的笔记");
  });

  it("rejects same-revision bytes changed by another browser context", async () => {
    const storage = new MemoryStorage();
    const repository = new BrowserDevelopmentRepository(storage, new TestLockManager());
    const initial = await repository.load();
    const key = "lifeos-formal-workspace-v1";
    const changed = JSON.parse(storage.getItem(key)!) as { name: string };
    storage.setItem(key, JSON.stringify({ ...changed, name: "外部修改" }));

    await expect(repository.createProject(initial.token, "不得覆盖", "")).rejects.toMatchObject({
      code: "generationConflict",
      requiresReload: true,
    } satisfies Partial<CommandError>);
  });

  it("fails without deadlock or writes when the workspace disappears after a token is observed", async () => {
    const storage = new MemoryStorage();
    const locks = new TestLockManager();
    const repository = new BrowserDevelopmentRepository(storage, locks);
    const initial = await repository.load();
    storage.removeItem("lifeos-formal-workspace-v1");
    const writesBefore = storage.writes; const callsBefore = locks.calls;

    const result = repository.createProject(initial.token, "不得重建", "");
    await expect(Promise.race([result, new Promise((_, reject) => setTimeout(() => reject(new Error("deadlock timeout")), 250))])).rejects.toMatchObject({ code: "generationConflict" });
    expect(locks.calls - callsBefore).toBe(1);
    expect(storage.writes).toBe(writesBefore);
    expect(storage.getItem("lifeos-formal-workspace-v1")).toBeNull();
  });

  it("accepts a null numeric current value and reloads it unchanged", async () => {
    const repository = new BrowserDevelopmentRepository(new MemoryStorage(), new TestLockManager());
    const initial = await repository.load();
    const project = await repository.createProject(initial.token, "目标项目", "");
    const saved = await repository.createGoal(project.token, { projectId: project.snapshot.projects[0].id, title: "从零开始", currentValue: null, targetValue: 10, unit: "次", deadline: null, sourceNoteIds: [] });
    expect(saved.snapshot.goals[0].currentValue).toBeNull();
    expect((await repository.load()).snapshot.goals[0].currentValue).toBeNull();
  });

  it("moves inbox actions into unique daily core slots", async () => {
    const repository = new BrowserDevelopmentRepository(new MemoryStorage(), new TestLockManager());
    const initial = await repository.load();
    const project = await repository.createProject(initial.token, "每日行动", "");
    const projectId = project.snapshot.projects[0].id;
    const first = await repository.createAction(project.token, { projectId, goalId: null, title: "第一项", sourceNoteIds: [] });
    const second = await repository.createAction(first.token, { projectId, goalId: null, title: "第二项", sourceNoteIds: [] });
    expect(second.snapshot.actions.map((action) => action.status)).toEqual(["inbox", "inbox"]);
    const scheduled = await repository.scheduleAction(second.token, second.snapshot.actions[0].id, "2026-08-04", 1);
    await expect(repository.scheduleAction(scheduled.token, scheduled.snapshot.actions[1].id, "2026-08-04", 1)).rejects.toMatchObject({ code: "validation" });
    const coreTwo = await repository.scheduleAction(scheduled.token, scheduled.snapshot.actions[1].id, "2026-08-04", 2);
    expect(coreTwo.snapshot.actions.map((action) => action.coreRank)).toEqual([1, 2]);
  });

  it("edits a workflow applies it to a project and protects referenced stages", async () => {
    const repository = new BrowserDevelopmentRepository(new MemoryStorage(), new TestLockManager());
    const initial = await repository.load();
    const project = await repository.createProject(initial.token, "流程项目", "");
    const created = await repository.saveWorkflow(project.token, null, "项目流程", [{ id: null, name: "准备", tone: "neutral" }, { id: null, name: "执行", tone: "sage" }]);
    const workflow = created.snapshot.workflows[0];
    const applied = await repository.applyWorkflow(created.token, project.snapshot.projects[0].id, workflow.id, workflow.stages[0].id);
    expect(applied.snapshot.projects[0]).toMatchObject({ workflowId: workflow.id, currentStageId: workflow.stages[0].id });
    await expect(repository.saveWorkflow(applied.token, workflow.id, workflow.name, [{ id: workflow.stages[1].id, name: "执行", tone: "sage" }])).rejects.toMatchObject({ code: "validation" });
  });

  it("keeps planned and actual time separate and permits only one running timer", async () => {
    const repository = new BrowserDevelopmentRepository(new MemoryStorage(), new TestLockManager());
    const initial = await repository.load();
    const project = await repository.createProject(initial.token, "时间项目", ""); const projectId = project.snapshot.projects[0].id;
    const action = await repository.createAction(project.token, { projectId, goalId: null, title: "专注任务", sourceNoteIds: [] }); const actionId = action.snapshot.actions[0].id;
    const plan = await repository.createTimePlan(action.token, { title: "上午计划", projectId, actionId, startAt: "2026-08-04T09:00:00+08:00", endAt: "2026-08-04T10:00:00+08:00" });
    const approximate = await repository.recordTimeSession(plan.token, { title: "估算补录", projectId, actionId: null, planId: null, date: "2026-08-04", startAt: null, endAt: null, durationMinutes: 25, precision: "approximate", captureMode: "backfill", note: null });
    const timer = await repository.startTimer(approximate.token, { title: "正在执行", projectId, actionId, planId: plan.snapshot.timePlans[0].id, date: "2026-08-04" });
    expect(timer.snapshot.actions[0]).toMatchObject({ status: "in_progress", plannedDate: "2026-08-04" });
    await expect(repository.setActionStatus(timer.token, actionId, "completed")).rejects.toMatchObject({ code: "validation" });
    await expect(repository.startTimer(timer.token, { title: "重复计时", projectId: null, actionId: null, planId: null, date: "2026-08-04" })).rejects.toMatchObject({ code: "validation" });
    expect(timer.snapshot.timePlans).toHaveLength(1); expect(timer.snapshot.timeSessions).toHaveLength(2); expect(timer.snapshot.timeSessions[0].durationMinutes).toBe(25);
    await new Promise((resolve) => setTimeout(resolve, 2));
    const finished = await repository.finishActionExecution(timer.token, actionId, timer.snapshot.timeSessions[1].id);
    expect(finished.snapshot.actions[0].status).toBe("completed");
    expect(finished.snapshot.timePlans[0].status).toBe("completed");
    expect(finished.snapshot.timeSessions[1].endAt).not.toBeNull();
  });

  it("records project budget expense refund and transfer without double counting", async () => {
    const repository = new BrowserDevelopmentRepository(new MemoryStorage(), new TestLockManager());
    const initial = await repository.load();
    expect(initial.snapshot.financeAccounts.map((item) => item.type)).toEqual(["cash", "bank", "credit"]);
    const project = await repository.createProject(initial.token, "预算项目", "");
    const projectId = project.snapshot.projects[0].id;
    const account = project.snapshot.financeAccounts.find((item) => item.type === "credit")!;
    const bank = project.snapshot.financeAccounts.find((item) => item.type === "bank")!;
    const category = project.snapshot.financeCategories.find((item) => item.kind === "expense")!;
    const budget = await repository.saveProjectBudget(project.token, { budgetId: null, projectId, name: "制作预算", amountMinor: 10000, categoryId: category.id, startDate: "2026-08-01", endDate: null, status: "active" });
    const budgetId = budget.snapshot.projectBudgets[0].id;
    const expense = await repository.recordFinanceTransaction(budget.token, { transactionType: "expense", occurredAt: "2026-08-04T12:00:00+08:00", amountMinor: 6000, accountId: account.id, targetAccountId: null, channel: "wechat", categoryId: category.id, projectId, projectBudgetId: budgetId, merchant: "器材店", note: null, linkedTransactionId: null });
    const expenseId = expense.snapshot.financeTransactions[0].id;
    const refund = await repository.recordFinanceTransaction(expense.token, { transactionType: "refund", occurredAt: "2026-08-05T12:00:00+08:00", amountMinor: 1000, accountId: account.id, targetAccountId: null, channel: null, categoryId: null, projectId: null, projectBudgetId: null, merchant: "退款", note: null, linkedTransactionId: expenseId });
    const transfer = await repository.recordFinanceTransaction(refund.token, { transactionType: "transfer", occurredAt: "2026-08-29T12:00:00+08:00", amountMinor: 5000, accountId: bank.id, targetAccountId: account.id, channel: null, categoryId: null, projectId: null, projectBudgetId: null, merchant: "信用卡还款", note: null, linkedTransactionId: null });
    expect(transfer.snapshot.financeTransactions).toHaveLength(3);
    expect(transfer.snapshot.financeTransactions.filter((item) => item.projectBudgetId === budgetId).reduce((sum, item) => sum + (item.type === "refund" ? -item.amountMinor : item.amountMinor), 0)).toBe(5000);
    await expect(repository.recordFinanceTransaction(transfer.token, { transactionType: "refund", occurredAt: "2026-08-06T12:00:00+08:00", amountMinor: 5100, accountId: account.id, targetAccountId: null, channel: null, categoryId: null, projectId: null, projectBudgetId: null, merchant: null, note: null, linkedTransactionId: expenseId })).rejects.toMatchObject({ code: "validation" });
  });

  it("persists a real creator loop without double counting cross-platform publication", async () => {
    const storage = new MemoryStorage(); const repository = new BrowserDevelopmentRepository(storage, new TestLockManager());
    const initial = await repository.load(); const project = await repository.createProject(initial.token, "个人创作室", "真实创作项目"); const projectId = project.snapshot.projects[0].id;
    const manuscript = await repository.createNote(project.token, { projectId, parentId: null, kind: "document", title: "母内容" }); const manuscriptId = manuscript.snapshot.notes[0].id;
    const material = await repository.createNote(manuscript.token, { projectId, parentId: null, kind: "document", title: "素材" }); const materialId = material.snapshot.notes[1].id;
    const content = await repository.saveCreatorContent(material.token, { contentId: null, projectId, title: "如何建立可持续创作节奏", series: "创作方法", theme: null, stage: "ready", sequenceNo: 45, manuscriptNoteId: manuscriptId, materialNoteIds: [materialId] }); const contentId = content.snapshot.creatorContents[0].id;
    const douyin = await repository.saveCreatorPublication(content.token, { publicationId: null, contentId, platform: "douyin", status: "published", title: "停止日更焦虑", copy: "先完成真实闭环，再提高频率。", tags: ["创作"], plannedDate: "2026-08-03", publishedAt: "2026-08-03T12:00:00+08:00", url: "https://example.com/douyin" }); const douyinId = douyin.snapshot.creatorPublications[0].id;
    const xhs = await repository.saveCreatorPublication(douyin.token, { publicationId: null, contentId, platform: "xiaohongshu", status: "published", title: "我的创作节奏复盘", copy: "同一母内容的小红书独立版本。", tags: ["创作复盘"], plannedDate: "2026-08-04", publishedAt: "2026-08-04T12:00:00+08:00", url: "https://example.com/xhs" });
    expect(new Set(xhs.snapshot.creatorPublications.filter((item) => item.status === "published").map((item) => item.contentId)).size).toBe(1);
    const metric = await repository.saveCreatorMetric(xhs.token, { metricId: null, publicationId: douyinId, capturedDate: "2026-08-05", views: 1200, likes: 88, comments: 9, favorites: 15, shares: 3, followersGained: 12 });
    const action = await repository.createAction(metric.token, { projectId, goalId: null, title: "下周验证标题表达", sourceNoteIds: [] });
    const review = await repository.saveCreatorWeeklyReview(action.token, { reviewId: null, projectId, weekStart: "2026-08-03", weekEnd: "2026-08-09", status: "completed", answers: ["完成双平台发布", "标题更直接", "素材不足", "验证新标题"], sourceMetricIds: [metric.snapshot.creatorMetrics[0].id], nextActionIds: [action.snapshot.actions[0].id] });
    const reloaded = await repository.load(); expect(reloaded.token).toEqual(review.token); expect(reloaded.snapshot.creatorWeeklyReviews).toHaveLength(1); expect(reloaded.snapshot.creatorContents[0].manuscriptNoteId).toBe(manuscriptId);
    await expect(repository.saveCreatorPublication(reloaded.token, { publicationId: null, contentId, platform: "douyin", status: "planned", title: "重复", copy: "不能新增第二份抖音版本", tags: [], plannedDate: "2026-08-09", publishedAt: null, url: null })).rejects.toMatchObject({ code: "validation" });
  });

  it("persists an exam training loop with action time mistake mock and review evidence", async () => {
    const storage=new MemoryStorage();const repository=new BrowserDevelopmentRepository(storage,new TestLockManager());
    const initial=await repository.load();const project=await repository.createProject(initial.token,"2027 广东省考","真实备考");const projectId=project.snapshot.projects[0].id;
    const note=await repository.createNote(project.token,{projectId,parentId:null,kind:"document",title:"资料分析训练笔记"});const noteId=note.snapshot.notes[0].id;
    const campaignResult=await repository.saveExamCampaign(note.token,{campaignId:null,projectId,goalId:null,examName:"2027 广东省考",examDate:null,currentPhase:"恢复启动",primaryModule:"资料分析",status:"active"});const campaign=campaignResult.snapshot.examCampaigns[0];
    expect(campaignResult.snapshot.examPhasePlans).toHaveLength(4);
    const trained=await repository.recordExamTraining(campaignResult.token,{campaignId:campaign.id,date:"2026-08-05",module:"资料分析",submodule:"速算",mode:"minimum",durationMinutes:30,questionCount:5,correctCount:4,reviewedMistakeCount:1,bottleneck:"分数比较速度慢",noteId});
    expect(trained.snapshot.examCampaigns[0].d1Date).toBe("2026-08-05");expect(trained.snapshot.actions[0].status).toBe("completed");expect(trained.snapshot.timeSessions[0].durationMinutes).toBe(30);
    const training=trained.snapshot.examTrainings[0];const mistake=await repository.saveExamMistake(trained.token,{mistakeId:null,campaignId:campaign.id,trainingId:training.id,module:"资料分析",questionRef:"题册 01-05",errorCause:"方向判断错误",correctMethod:"先定基期方向",status:"pending",redoDate:"2026-08-08",noteId:null});
    const mock=await repository.saveExamMockExam(mistake.token,{mockExamId:null,campaignId:campaign.id,name:"恢复阶段诊断 1",date:"2026-08-06",durationMinutes:40,questionCount:20,correctCount:15,score:75,sectionSummary:"资料分析速度不足。",nextActionIds:[]});
    const action=await repository.createAction(mock.token,{projectId,goalId:null,title:"重做资料分析错题",sourceNoteIds:[]});
    const review=await repository.saveExamReview(action.token,{reviewId:null,campaignId:campaign.id,scope:"weekly",periodStart:"2026-08-03",periodEnd:"2026-08-09",status:"completed",answers:["完成训练和诊断","正确率尚可但速度慢","速算方法不稳定","重做错题"],sourceTrainingIds:[training.id],sourceMistakeIds:[mistake.snapshot.examMistakes[0].id],sourceMockExamIds:[mock.snapshot.examMockExams[0].id],nextActionIds:[action.snapshot.actions.at(-1)!.id]});
    const reloaded=await repository.load();expect(reloaded.token).toEqual(review.token);expect(reloaded.snapshot.examReviews).toHaveLength(1);expect(reloaded.snapshot.examTrainings[0].actionId).toBe(reloaded.snapshot.actions[0].id);
  });

  it("persists a manual beauty loop with weight posture training and review evidence", async () => {
    const storage=new MemoryStorage();const repository=new BrowserDevelopmentRepository(storage,new TestLockManager());
    const initial=await repository.load();const project=await repository.createProject(initial.token,"变美训练营","真实健康变化");const projectId=project.snapshot.projects[0].id;
    const note=await repository.createNote(project.token,{projectId,parentId:null,kind:"document",title:"健康变化记录"});const noteId=note.snapshot.notes[0].id;
    const profileResult=await repository.saveBeautyProfile(note.token,{profileId:null,projectId,goalId:null,targetWeightKg:45,currentTheme:"增重与体态重建",currentStage:"建立真实基线",status:"active"});const profile=profileResult.snapshot.beautyProfiles[0];
    const weight=await repository.saveWeightEntry(profileResult.token,{entryId:null,profileId:profile.id,date:"2026-08-05",weightKg:38.5,appetite:4,energy:3,note:"食欲稳定"});
    const posture=await repository.savePostureItem(weight.token,{itemId:null,profileId:profile.id,name:"头前引",status:"active",currentStage:"建立主观基线",plan:"记录颈肩感受",frequency:"每周 3 次",subjective:"久坐后紧张",professionalNote:null,assessmentDate:null,nextReviewDate:"2026-08-09"});
    const training=await repository.recordBeautyTraining(posture.token,{profileId:profile.id,date:"2026-08-05",kind:"posture",theme:"颈肩与核心激活",durationMinutes:35,intensity:3,subjective:"训练后更放松",noteId});
    expect(training.snapshot.actions[0].status).toBe("completed");expect(training.snapshot.timeSessions[0].durationMinutes).toBe(35);
    const action=await repository.createAction(training.token,{projectId,goalId:null,title:"完成下周三次体态训练",sourceNoteIds:[]});
    const review=await repository.saveBeautyReview(action.token,{reviewId:null,profileId:profile.id,periodStart:"2026-08-03",periodEnd:"2026-08-09",status:"completed",answers:["建立体重基线","完成一次训练","继续观察久坐紧张","完成三次训练"],sourceWeightEntryIds:[weight.snapshot.weightEntries[0].id],sourceTrainingIds:[training.snapshot.beautyTrainings[0].id],sourcePhotoIds:[],nextActionIds:[action.snapshot.actions.at(-1)!.id]});
    const reloaded=await repository.load();expect(reloaded.token).toEqual(review.token);expect(reloaded.snapshot.beautyReviews).toHaveLength(1);expect(reloaded.snapshot.postureItems[0].name).toBe("头前引");
  });

  it("validates a candidate completely before writing it", async () => {
    const storage = new MemoryStorage();
    const repository = new BrowserDevelopmentRepository(storage, new TestLockManager());
    const initial = await repository.load();
    const project = await repository.createProject(initial.token, "目标项目", "");
    const rawBefore = storage.getItem("lifeos-formal-workspace-v1"); const writesBefore = storage.writes;

    await expect(repository.createGoal(project.token, { projectId: project.snapshot.projects[0].id, title: "无效目标", currentValue: Number.NaN, targetValue: 10, unit: null, deadline: null, sourceNoteIds: [] })).rejects.toMatchObject({ code: "validation" });
    expect(storage.getItem("lifeos-formal-workspace-v1")).toBe(rawBefore);
    expect(storage.writes).toBe(writesBefore);
  });

  it("reports a corrupt backup as unavailable for restore", async () => {
    const storage = new MemoryStorage();
    storage.setItem("lifeos-formal-workspace-v1", "{broken");
    storage.setItem("lifeos-formal-workspace-v1-backup", JSON.stringify({ schemaVersion: 1, revision: 3 }));
    const repository = new BrowserDevelopmentRepository(storage, new TestLockManager());

    await expect(repository.load()).rejects.toMatchObject({ code: "storageUnavailable", canRestoreBackup: false });
  });

  it("fails closed when Web Locks are unavailable", async () => {
    const storage = new MemoryStorage();
    const seeded = new BrowserDevelopmentRepository(storage, new TestLockManager());
    const initial = await seeded.load();
    const repository = new BrowserDevelopmentRepository(storage, null);

    await expect(repository.createProject(initial.token, "不得写入", "")).rejects.toMatchObject({ code: "storageLocked" });
    expect((await seeded.load()).snapshot.projects).toEqual([]);
  });

  it("rechecks a tokenless restore inside the shared lock and preserves newer data", async () => {
    const storage = new MemoryStorage();
    const locks = new TestLockManager();
    const setup = new BrowserDevelopmentRepository(storage, locks);
    const initial = await setup.load();
    await setup.createProject(initial.token, "用于生成有效备份", "");
    storage.setItem("lifeos-formal-workspace-v1", "{corrupt");

    const instanceA = new BrowserDevelopmentRepository(storage, locks);
    const instanceB = new BrowserDevelopmentRepository(storage, locks);
    await expect(instanceA.load()).rejects.toMatchObject({ code: "storageUnavailable", canRestoreBackup: true });

    const restoredByB = await instanceB.restoreLatestBackup();
    const savedByB = await instanceB.createProject(restoredByB.token, "B 的新数据", "");
    await expect(instanceA.restoreLatestBackup()).rejects.toMatchObject({ code: "validation" });

    const final = await instanceB.load();
    expect(final.token).toEqual(savedByB.token);
    expect(final.snapshot.projects.map((project) => project.name)).toEqual(["B 的新数据"]);
  });
});

describe("store response helpers", () => {
  it("deduplicates committed cleanup warnings by transaction", () => {
    const warning: StoreNotice = { kind: "committedPendingCleanup", txid: "tx_1", message: "待清理" };
    expect(mergeStoreNotices([warning], [{ ...warning, message: "更新后的提示" }])).toEqual([{ ...warning, message: "更新后的提示" }]);
  });

  it("uses structured command errors instead of matching message text", () => {
    const conflict: CommandError = { code: "generationConflict", message: "任意文案", retryable: true, requiresReload: true, canRestoreBackup: false };
    expect(commandErrorOf(conflict)).toEqual(conflict);
    expect(commandErrorOf("revision 重新加载").code).toBe("unknown");
  });
});
