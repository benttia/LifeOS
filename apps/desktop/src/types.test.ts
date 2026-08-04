import { describe, expect, it } from "vitest";
import { buildNoteTree, goalProgress, habitCumulativeDays, habitDayState, type Goal, type Habit, type Note } from "./types";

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

  it("derives all five habit day states and cumulative completed days", () => {
    const habit: Habit = { id: "habit_1", name: "阅读", group: "growth", ruleText: null, frequencyType: "weekdays", weekdays: [1, 3, 5], weeklyTarget: null, startDate: "2026-08-01", active: true, createdAt: stamp, updatedAt: stamp };
    const facts = { habitLogs: [{ id: "log_1", habitId: habit.id, date: "2026-08-03", status: "completed" as const, note: null, recordedAt: stamp, createdAt: stamp, updatedAt: stamp }, { id: "log_2", habitId: habit.id, date: "2026-08-05", status: "missed" as const, note: null, recordedAt: stamp, createdAt: stamp, updatedAt: stamp }], habitPauses: [{ id: "pause_1", habitId: habit.id, startDate: "2026-08-07", endDate: "2026-08-08", createdAt: stamp, updatedAt: stamp }] };
    expect(habitDayState(facts, habit, "2026-08-03")).toBe("completed");
    expect(habitDayState(facts, habit, "2026-08-04")).toBe("not_scheduled");
    expect(habitDayState(facts, habit, "2026-08-05")).toBe("missed");
    expect(habitDayState(facts, habit, "2026-08-07")).toBe("paused");
    expect(habitDayState(facts, habit, "2026-08-10")).toBe("unrecorded");
    expect(habitCumulativeDays(facts, habit.id)).toBe(1);
  });
});
