import { describe, expect, it } from "vitest";
import { overlappingIntervalCount, searchWorkspace, unionMinutes } from "./App";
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
});
