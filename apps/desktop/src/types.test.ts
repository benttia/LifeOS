import { describe, expect, it } from "vitest";
import { buildNoteTree, goalProgress, isRevisionConflict, type Goal, type Note } from "./types";

const stamp = "2026-08-03T00:00:00+08:00";

describe("core workspace model", () => {
  it("builds a stable multi-level note tree", () => {
    const notes: Note[] = [
      { id: "child", projectId: "p1", parentId: "root", kind: "document", title: "正文", content: "", sortOrder: 0, createdAt: stamp, updatedAt: stamp },
      { id: "root", projectId: "p1", parentId: null, kind: "folder", title: "资料", content: "", sortOrder: 0, createdAt: stamp, updatedAt: stamp },
      { id: "other", projectId: "p2", parentId: null, kind: "document", title: "其他", content: "", sortOrder: 0, createdAt: stamp, updatedAt: stamp },
    ];
    const tree = buildNoteTree(notes, "p1");
    expect(tree).toHaveLength(1);
    expect(tree[0].children[0].title).toBe("正文");
  });

  it("calculates numeric goal progress without exceeding bounds", () => {
    const goal = { type: "numeric", currentValue: 12, targetValue: 10 } as Goal;
    expect(goalProgress(goal)).toBe(100);
    expect(goalProgress({ ...goal, type: "staged" })).toBeNull();
  });

  it("recognizes stale revision errors that require a reload", () => {
    expect(isRevisionConflict("工作区已被其他窗口更新，请重新加载后再试（期望 revision 1，当前 revision 2）")).toBe(true);
    expect(isRevisionConflict(new Error("笔记标题不能为空"))).toBe(false);
  });
});
