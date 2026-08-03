import { invoke } from "@tauri-apps/api/core";
import type { ActionStatus, GoalType, NoteKind, WorkspaceSnapshot } from "./types";

export interface WorkspaceRepository {
  load(): Promise<WorkspaceSnapshot>;
  createProject(name: string, description: string): Promise<WorkspaceSnapshot>;
  createNote(input: { projectId: string; parentId: string | null; kind: NoteKind; title: string }): Promise<WorkspaceSnapshot>;
  updateNote(input: { noteId: string; title: string; content: string }): Promise<WorkspaceSnapshot>;
  createGoal(input: { projectId: string; title: string; type: GoalType; currentValue: number | null; targetValue: number | null; unit: string | null; deadline: string | null }): Promise<WorkspaceSnapshot>;
  createAction(input: { projectId: string; goalId: string | null; title: string }): Promise<WorkspaceSnapshot>;
  setActionStatus(actionId: string, status: ActionStatus): Promise<WorkspaceSnapshot>;
}

class TauriWorkspaceRepository implements WorkspaceRepository {
  load = () => invoke<WorkspaceSnapshot>("load_workspace");
  createProject = (name: string, description: string) => invoke<WorkspaceSnapshot>("create_project", { input: { name, description } });
  createNote = (input: { projectId: string; parentId: string | null; kind: NoteKind; title: string }) => invoke<WorkspaceSnapshot>("create_note", { input });
  updateNote = (input: { noteId: string; title: string; content: string }) => invoke<WorkspaceSnapshot>("update_note", { input });
  createGoal = (input: { projectId: string; title: string; type: GoalType; currentValue: number | null; targetValue: number | null; unit: string | null; deadline: string | null }) => invoke<WorkspaceSnapshot>("create_goal", { input });
  createAction = (input: { projectId: string; goalId: string | null; title: string }) => invoke<WorkspaceSnapshot>("create_action", { input });
  setActionStatus = (actionId: string, status: ActionStatus) => invoke<WorkspaceSnapshot>("set_action_status", { input: { actionId, status } });
}

const STORAGE_KEY = "lifeos-formal-workspace-v1";
const now = () => new Date().toISOString();
const id = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
const emptyWorkspace = (): WorkspaceSnapshot => ({ schemaVersion: 1, id: id("ws"), name: "我的 LifeOS", revision: 0, projects: [], notes: [], goals: [], actions: [], createdAt: now(), updatedAt: now() });

class BrowserDevelopmentRepository implements WorkspaceRepository {
  async load() { const value = localStorage.getItem(STORAGE_KEY); return value ? JSON.parse(value) as WorkspaceSnapshot : this.save(emptyWorkspace()); }
  private async save(snapshot: WorkspaceSnapshot) { const next = { ...snapshot, revision: snapshot.revision + 1, updatedAt: now() }; localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); return next; }
  async createProject(name: string, description: string) { const ws = await this.load(); const stamp = now(); return this.save({ ...ws, projects: [...ws.projects, { id: id("prj"), workspaceId: ws.id, name: required(name, "项目名称"), description: description.trim(), status: "active", createdAt: stamp, updatedAt: stamp }] }); }
  async createNote(input: { projectId: string; parentId: string | null; kind: NoteKind; title: string }) { const ws = await this.load(); const stamp = now(); if (!ws.projects.some((item) => item.id === input.projectId)) throw new Error("项目不存在"); if (input.parentId && !ws.notes.some((item) => item.id === input.parentId && item.projectId === input.projectId && item.kind === "folder")) throw new Error("父级必须是同一项目中的文件夹"); return this.save({ ...ws, notes: [...ws.notes, { id: id("note"), ...input, title: required(input.title, "笔记标题"), content: "", sortOrder: ws.notes.filter((item) => item.projectId === input.projectId && item.parentId === input.parentId).length, createdAt: stamp, updatedAt: stamp }] }); }
  async updateNote(input: { noteId: string; title: string; content: string }) { const ws = await this.load(); if (!ws.notes.some((item) => item.id === input.noteId)) throw new Error("笔记不存在"); return this.save({ ...ws, notes: ws.notes.map((item) => item.id === input.noteId ? { ...item, title: required(input.title, "笔记标题"), content: item.kind === "folder" ? "" : input.content, updatedAt: now() } : item) }); }
  async createGoal(input: { projectId: string; title: string; type: GoalType; currentValue: number | null; targetValue: number | null; unit: string | null; deadline: string | null }) { const ws = await this.load(); const stamp = now(); if (input.type === "numeric" && (input.targetValue == null || input.targetValue <= 0)) throw new Error("数值目标需要有效目标值"); return this.save({ ...ws, goals: [...ws.goals, { id: id("goal"), ...input, title: required(input.title, "目标名称"), status: "active", createdAt: stamp, updatedAt: stamp }] }); }
  async createAction(input: { projectId: string; goalId: string | null; title: string }) { const ws = await this.load(); const stamp = now(); if (input.goalId && !ws.goals.some((item) => item.id === input.goalId && item.projectId === input.projectId)) throw new Error("目标不属于当前项目"); return this.save({ ...ws, actions: [...ws.actions, { id: id("act"), ...input, title: required(input.title, "行动名称"), status: "planned", priority: "normal", plannedDate: null, completedAt: null, createdAt: stamp, updatedAt: stamp }] }); }
  async setActionStatus(actionId: string, status: ActionStatus) { const ws = await this.load(); if (!ws.actions.some((item) => item.id === actionId)) throw new Error("行动不存在"); return this.save({ ...ws, actions: ws.actions.map((item) => item.id === actionId ? { ...item, status, completedAt: status === "completed" ? now() : null, updatedAt: now() } : item) }); }
}

function required(value: string, label: string) { const result = value.trim(); if (!result) throw new Error(`${label}不能为空`); return result; }

declare global { interface Window { __TAURI_INTERNALS__?: unknown } }
export const repository: WorkspaceRepository = window.__TAURI_INTERNALS__ ? new TauriWorkspaceRepository() : new BrowserDevelopmentRepository();
