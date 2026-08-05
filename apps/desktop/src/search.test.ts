import { describe, expect, it } from "vitest";
import { actionRecordedMinutes, financeAccountBalances, financeMonthSummary, overlappingIntervalCount, projectBudgetActualMinor, searchWorkspace, unionMinutes } from "./App";
import type { WorkspaceSnapshot } from "./types";

const stamp = "2026-08-04T08:00:00Z";

function fixture(): WorkspaceSnapshot {
  return {
    schemaVersion: 1,
    id: "ws_search",
    name: "搜索测试",
    revision: 1,
    createdAt: stamp,
    updatedAt: stamp,
    projects: [
      { id: "prj_active", workspaceId: "ws_search", name: "写作项目", description: "内容创作", status: "active", workflowId: null, currentStageId: null, createdAt: stamp, updatedAt: stamp },
      { id: "prj_archived", workspaceId: "ws_search", name: "旧项目", description: "归档内容", status: "archived", workflowId: null, currentStageId: null, createdAt: stamp, updatedAt: stamp },
    ],
    notes: [
      { id: "note_active", projectId: "prj_active", parentId: null, kind: "document", title: "研究笔记", content: "这里记录用户访谈结论", sortOrder: 0, createdAt: stamp, updatedAt: stamp },
      { id: "note_archived", projectId: "prj_archived", parentId: null, kind: "document", title: "归档笔记", content: "用户访谈旧稿", sortOrder: 0, createdAt: stamp, updatedAt: stamp },
    ],
    goals: [{ id: "goal_active", projectId: "prj_active", title: "完成三篇", type: "numeric", status: "active", currentValue: 1, targetValue: 3, unit: "篇", deadline: null, sourceNoteIds: [], createdAt: stamp, updatedAt: stamp }],
    actions: [{ id: "act_active", projectId: "prj_active", goalId: "goal_active", title: "整理访谈", status: "planned", priority: "normal", plannedDate: null, coreRank: null, completedAt: null, sourceNoteIds: [], createdAt: stamp, updatedAt: stamp }],
    workflows: [],
    timePlans: [],
    timeSessions: [],
    financeAccounts: [],
    financeCategories: [],
    projectBudgets: [],
    financeTransactions: [],
    habits: [],
    habitLogs: [],
    habitPauses: [],
    journalEntries: [],
    reviewEntries: [],
    creatorContents: [],
    creatorPublications: [],
    creatorMetrics: [],
    creatorWeeklyReviews: [],
    examCampaigns: [],
    examPhasePlans: [],
    examTrainings: [],
    examMistakes: [],
    examMockExams: [],
    examReviews: [],
    beautyProfiles: [],
    weightEntries: [],
    postureItems: [],
    beautyTrainings: [],
    healthPhotos: [],
    beautyReviews: [],
    cardCandidates: [],
    knowledgeCards: [],
    attachments: [],
  };
}

describe("workspace search", () => {
  it("searches note bodies and opens the exact note", () => {
    const results = searchWorkspace(fixture(), "访谈");
    expect(results.map((item) => item.id)).toEqual(["note_active", "act_active"]);
    expect(results[0]).toMatchObject({ tab: "notes", noteId: "note_active", projectId: "prj_active" });
  });

  it("excludes archived projects from the default search scope", () => {
    expect(searchWorkspace(fixture(), "旧项目")).toEqual([]);
    expect(searchWorkspace(fixture(), "完成三篇")[0]).toMatchObject({ tab: "goals", id: "goal_active" });
  });
});

describe("time summary intervals", () => {
  it("does not double count overlaps and detects nested overlap groups", () => {
    const minute = 60_000;
    const intervals = [[0, 10 * minute], [1 * minute, 2 * minute], [3 * minute, 4 * minute], [12 * minute, 14 * minute]] as const;
    expect(unionMinutes(intervals)).toBe(12);
    expect(overlappingIntervalCount(intervals)).toBe(2);
  });

  it("derives action effort from completed approximate and running sessions", () => {
    const workspace = fixture();
    workspace.timeSessions = [
      { id: "session_1", title: "精确", actionId: "act_active", planId: null, projectId: "prj_active", date: "2026-08-04", startAt: "2026-08-04T08:00:00Z", endAt: "2026-08-04T08:30:00Z", durationMinutes: null, precision: "exact", captureMode: "backfill", note: null, createdAt: stamp, updatedAt: stamp },
      { id: "session_2", title: "重叠", actionId: "act_active", planId: null, projectId: "prj_active", date: "2026-08-04", startAt: "2026-08-04T08:10:00Z", endAt: "2026-08-04T08:20:00Z", durationMinutes: null, precision: "exact", captureMode: "backfill", note: null, createdAt: stamp, updatedAt: stamp },
      { id: "session_3", title: "估算", actionId: "act_active", planId: null, projectId: "prj_active", date: "2026-08-04", startAt: null, endAt: null, durationMinutes: 15, precision: "approximate", captureMode: "backfill", note: null, createdAt: stamp, updatedAt: stamp },
      { id: "session_4", title: "运行中", actionId: "act_active", planId: null, projectId: "prj_active", date: "2026-08-04", startAt: "2026-08-04T09:00:00Z", endAt: null, durationMinutes: null, precision: "exact", captureMode: "timer", note: null, createdAt: stamp, updatedAt: stamp },
      { id: "session_5", title: "时钟尚未刷新", actionId: "act_active", planId: null, projectId: "prj_active", date: "2026-08-04", startAt: "2026-08-04T10:00:00Z", endAt: null, durationMinutes: null, precision: "exact", captureMode: "timer", note: null, createdAt: stamp, updatedAt: stamp },
    ];
    expect(actionRecordedMinutes(workspace, "act_active", new Date("2026-08-04T09:20:00Z").getTime())).toBe(65);
  });
});

describe("finance derived summaries", () => {
  it("subtracts refunds and excludes transfers from income and spending", () => {
    const workspace = fixture();
    workspace.financeAccounts = [
      { id: "account_bank", name: "银行卡", type: "bank", currency: "CNY", openingBalanceMinor: 20000, billingStartDay: null, billingEndDay: null, dueDay: null, active: true, createdAt: stamp, updatedAt: stamp },
      { id: "account_credit", name: "信用卡", type: "credit", currency: "CNY", openingBalanceMinor: 0, billingStartDay: 11, billingEndDay: 10, dueDay: 29, active: true, createdAt: stamp, updatedAt: stamp },
    ];
    workspace.financeTransactions = [
      { id: "txn_expense", type: "expense", occurredAt: "2026-08-04T10:00:00+08:00", amountMinor: 10000, currency: "CNY", accountId: "account_credit", targetAccountId: null, channel: null, categoryId: "category_food", projectId: "prj_active", projectBudgetId: "budget_1", merchant: null, note: null, status: "posted", linkedTransactionId: null, createdAt: stamp, updatedAt: stamp },
      { id: "txn_refund", type: "refund", occurredAt: "2026-08-05T10:00:00+08:00", amountMinor: 2500, currency: "CNY", accountId: "account_credit", targetAccountId: null, channel: null, categoryId: "category_food", projectId: "prj_active", projectBudgetId: "budget_1", merchant: null, note: null, status: "posted", linkedTransactionId: "txn_expense", createdAt: stamp, updatedAt: stamp },
      { id: "txn_transfer", type: "transfer", occurredAt: "2026-08-06T10:00:00+08:00", amountMinor: 7500, currency: "CNY", accountId: "account_bank", targetAccountId: "account_credit", channel: null, categoryId: null, projectId: null, projectBudgetId: null, merchant: null, note: null, status: "posted", linkedTransactionId: null, createdAt: stamp, updatedAt: stamp },
    ];
    expect(financeMonthSummary(workspace, "2026-08")).toMatchObject({ income: 0, expense: 7500, balance: -7500, recorded: true });
    expect(projectBudgetActualMinor(workspace, "budget_1")).toBe(7500);
    expect(financeAccountBalances(workspace)).toEqual(new Map([["account_bank", 12500], ["account_credit", 0]]));
  });
});
