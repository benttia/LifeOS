import { invoke } from "@tauri-apps/api/core";
import type { ActionStatus, GoalStatus, NoteKind, WorkspaceSnapshot } from "./types";

export type GoalDraft = { projectId: string; title: string; currentValue: number | null; targetValue: number | null; unit: string | null; deadline: string | null; sourceNoteIds: string[] };
export type GoalUpdate = Omit<GoalDraft, "projectId"> & { goalId: string; status: GoalStatus };

export interface WorkspaceRepository {
  load(): Promise<WorkspaceSnapshot>;
  restoreLatestBackup(expectedRevision?: number): Promise<WorkspaceSnapshot>;
  createProject(expectedRevision: number, name: string, description: string): Promise<WorkspaceSnapshot>;
  createNote(expectedRevision: number, input: { projectId: string; parentId: string | null; kind: NoteKind; title: string }): Promise<WorkspaceSnapshot>;
  updateNote(expectedRevision: number, input: { noteId: string; title: string; content: string }): Promise<WorkspaceSnapshot>;
  createGoal(expectedRevision: number, input: GoalDraft): Promise<WorkspaceSnapshot>;
  updateGoal(expectedRevision: number, input: GoalUpdate): Promise<WorkspaceSnapshot>;
  createAction(expectedRevision: number, input: { projectId: string; goalId: string | null; title: string; sourceNoteIds: string[] }): Promise<WorkspaceSnapshot>;
  setActionStatus(expectedRevision: number, actionId: string, status: ActionStatus): Promise<WorkspaceSnapshot>;
}

class TauriWorkspaceRepository implements WorkspaceRepository {
  load = async () => normalize(await invoke<WorkspaceSnapshot>("load_workspace"));
  restoreLatestBackup = async (expectedRevision?: number) => normalize(await invoke<WorkspaceSnapshot>("restore_latest_backup", { input: { expectedRevision: expectedRevision ?? null } }));
  createProject = (expectedRevision: number, name: string, description: string) => invoke<WorkspaceSnapshot>("create_project", { input: { expectedRevision, name, description } });
  createNote = (expectedRevision: number, input: { projectId: string; parentId: string | null; kind: NoteKind; title: string }) => invoke<WorkspaceSnapshot>("create_note", { input: { expectedRevision, ...input } });
  updateNote = (expectedRevision: number, input: { noteId: string; title: string; content: string }) => invoke<WorkspaceSnapshot>("update_note", { input: { expectedRevision, ...input } });
  createGoal = (expectedRevision: number, input: GoalDraft) => invoke<WorkspaceSnapshot>("create_goal", { input: { expectedRevision, type: "numeric", ...input } });
  updateGoal = (expectedRevision: number, input: GoalUpdate) => invoke<WorkspaceSnapshot>("update_goal", { input: { expectedRevision, ...input } });
  createAction = (expectedRevision: number, input: { projectId: string; goalId: string | null; title: string; sourceNoteIds: string[] }) => invoke<WorkspaceSnapshot>("create_action", { input: { expectedRevision, ...input } });
  setActionStatus = (expectedRevision: number, actionId: string, status: ActionStatus) => invoke<WorkspaceSnapshot>("set_action_status", { input: { expectedRevision, actionId, status } });
}

const STORAGE_KEY = "lifeos-formal-workspace-v1";
const BACKUP_KEY = `${STORAGE_KEY}-backup`;
const now = () => new Date().toISOString();
const id = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
const emptyWorkspace = (): WorkspaceSnapshot => ({ schemaVersion: 1, id: id("ws"), name: "我的 LifeOS", revision: 0, projects: [], notes: [], goals: [], actions: [], createdAt: now(), updatedAt: now() });

class BrowserDevelopmentRepository implements WorkspaceRepository {
  async load() { const value = localStorage.getItem(STORAGE_KEY); return value ? normalize(JSON.parse(value) as WorkspaceSnapshot) : emptyWorkspace(); }
  async restoreLatestBackup(expectedRevision?: number) { const value = localStorage.getItem(BACKUP_KEY); if (!value) throw new Error("没有可恢复的工作区备份"); const snapshot = normalize(JSON.parse(value) as WorkspaceSnapshot); let currentRevision = 0; try { currentRevision = (await this.load()).revision; } catch { /* Recovery must remain available when the current file is corrupt. */ } if (expectedRevision != null && currentRevision !== expectedRevision) throw new Error(`工作区已被其他窗口更新，请重新加载后再试（期望 revision ${expectedRevision}，当前 revision ${currentRevision}）`); return this.saveDirect({ ...snapshot, revision: Math.max(snapshot.revision, currentRevision) + 1, updatedAt: now() }); }
  private async mutate(expectedRevision: number, operation: (snapshot: WorkspaceSnapshot) => WorkspaceSnapshot) { const ws = await this.load(); if (ws.revision !== expectedRevision) throw new Error(`工作区已被其他窗口更新，请重新加载后再试（期望 revision ${expectedRevision}，当前 revision ${ws.revision}）`); localStorage.setItem(BACKUP_KEY, JSON.stringify(ws)); return this.saveDirect({ ...operation(ws), revision: ws.revision + 1, updatedAt: now() }); }
  private async saveDirect(snapshot: WorkspaceSnapshot) { localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot)); return snapshot; }
  async createProject(expectedRevision: number, name: string, description: string) { return this.mutate(expectedRevision, (ws) => { const stamp = now(); return { ...ws, projects: [...ws.projects, { id: id("prj"), workspaceId: ws.id, name: required(name, "项目名称"), description: description.trim(), status: "active", createdAt: stamp, updatedAt: stamp }] }; }); }
  async createNote(expectedRevision: number, input: { projectId: string; parentId: string | null; kind: NoteKind; title: string }) { return this.mutate(expectedRevision, (ws) => { const stamp = now(); if (!ws.projects.some((item) => item.id === input.projectId)) throw new Error("项目不存在"); if (input.parentId && !ws.notes.some((item) => item.id === input.parentId && item.projectId === input.projectId && item.kind === "folder")) throw new Error("父级必须是同一项目中的文件夹"); return { ...ws, notes: [...ws.notes, { id: id("note"), ...input, title: required(input.title, "笔记标题"), content: "", sortOrder: ws.notes.filter((item) => item.projectId === input.projectId && item.parentId === input.parentId).length, createdAt: stamp, updatedAt: stamp }] }; }); }
  async updateNote(expectedRevision: number, input: { noteId: string; title: string; content: string }) { return this.mutate(expectedRevision, (ws) => { if (!ws.notes.some((item) => item.id === input.noteId)) throw new Error("笔记不存在"); return { ...ws, notes: ws.notes.map((item) => item.id === input.noteId ? { ...item, title: required(input.title, "笔记标题"), content: item.kind === "folder" ? "" : input.content, updatedAt: now() } : item) }; }); }
  async createGoal(expectedRevision: number, input: GoalDraft) { return this.mutate(expectedRevision, (ws) => { validateSources(ws, input.projectId, input.sourceNoteIds); validateNumericGoal(input.currentValue, input.targetValue); validateDate(input.deadline); const stamp = now(); return { ...ws, goals: [...ws.goals, { id: id("goal"), ...input, type: "numeric", title: required(input.title, "目标名称"), status: "active", createdAt: stamp, updatedAt: stamp }] }; }); }
  async updateGoal(expectedRevision: number, input: GoalUpdate) { return this.mutate(expectedRevision, (ws) => { const old = ws.goals.find((item) => item.id === input.goalId); if (!old) throw new Error("目标不存在"); if (old.type !== "numeric") throw new Error("阶段目标当前仅支持只读，不能编辑"); validateSources(ws, old.projectId, input.sourceNoteIds); validateNumericGoal(input.currentValue, input.targetValue); validateDate(input.deadline); const { goalId, ...changes } = input; return { ...ws, goals: ws.goals.map((item) => item.id === goalId ? { ...item, ...changes, title: required(changes.title, "目标名称"), updatedAt: now() } : item) }; }); }
  async createAction(expectedRevision: number, input: { projectId: string; goalId: string | null; title: string; sourceNoteIds: string[] }) { return this.mutate(expectedRevision, (ws) => { validateSources(ws, input.projectId, input.sourceNoteIds); if (input.goalId && !ws.goals.some((item) => item.id === input.goalId && item.projectId === input.projectId)) throw new Error("目标不属于当前项目"); const stamp = now(); return { ...ws, actions: [...ws.actions, { id: id("act"), ...input, title: required(input.title, "行动名称"), status: "planned", priority: "normal", plannedDate: null, completedAt: null, createdAt: stamp, updatedAt: stamp }] }; }); }
  async setActionStatus(expectedRevision: number, actionId: string, status: ActionStatus) { return this.mutate(expectedRevision, (ws) => { if (!ws.actions.some((item) => item.id === actionId)) throw new Error("行动不存在"); return { ...ws, actions: ws.actions.map((item) => item.id === actionId ? { ...item, status, completedAt: status === "completed" ? now() : null, updatedAt: now() } : item) }; }); }
}

function normalize(snapshot: WorkspaceSnapshot): WorkspaceSnapshot { return { ...snapshot, goals: snapshot.goals.map((goal) => ({ ...goal, sourceNoteIds: goal.sourceNoteIds ?? [] })), actions: snapshot.actions.map((action) => ({ ...action, sourceNoteIds: action.sourceNoteIds ?? [] })) }; }
function validateSources(ws: WorkspaceSnapshot, projectId: string, sourceNoteIds: string[]) { if (new Set(sourceNoteIds).size !== sourceNoteIds.length || sourceNoteIds.some((noteId) => !ws.notes.some((note) => note.id === noteId && note.projectId === projectId && note.kind === "document"))) throw new Error("来源必须是当前项目中的文档"); }
function validateNumericGoal(currentValue: number | null, targetValue: number | null) { if (targetValue == null || !Number.isFinite(targetValue) || targetValue <= (currentValue ?? 0)) throw new Error("目标值必须大于当前值"); }
function validateDate(value: string | null) { if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("截止日期必须是 YYYY-MM-DD"); }
function required(value: string, label: string) { const result = value.trim(); if (!result) throw new Error(`${label}不能为空`); return result; }
declare global { interface Window { __TAURI_INTERNALS__?: unknown } }
export const repository: WorkspaceRepository = window.__TAURI_INTERNALS__ ? new TauriWorkspaceRepository() : new BrowserDevelopmentRepository();
