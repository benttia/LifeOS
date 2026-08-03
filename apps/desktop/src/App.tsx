import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { commandErrorOf, mergeStoreNotices, repository, type CommandError, type GoalUpdate, type StoreNotice, type StoreToken, type WorkspaceResult } from "./repository";
import { buildNoteTree, goalProgress, type ActionStatus, type GoalStatus, type NoteKind, type NoteNode, type WorkspaceSnapshot } from "./types";

type Tab = "notes" | "goals" | "actions";

export function App() {
  const [store, setStore] = useState<{ snapshot: WorkspaceSnapshot; token: StoreToken; notices: StoreNotice[] } | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("notes");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<CommandError | null>(null);
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [noteDirty, setNoteDirty] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionGoalFilter, setActionGoalFilter] = useState("");
  const [sourceContext, setSourceContext] = useState<{ target: "goals" | "actions"; noteId: string } | null>(null);
  const storeRef = useRef(store);
  const busyRef = useRef(false);
  const requestRef = useRef(0);
  const workspace = store?.snapshot ?? null;

  function applyResult(result: WorkspaceResult) {
    const next = { snapshot: result.snapshot, token: result.token, notices: mergeStoreNotices(storeRef.current?.notices ?? [], result.notices) };
    storeRef.current = next;
    setStore(next);
  }

  function beginRequest() {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(true);
    return ++requestRef.current;
  }

  function finishRequest(requestId: number) {
    if (requestRef.current !== requestId) return;
    busyRef.current = false;
    setBusy(false);
  }

  useEffect(() => {
    const requestId = beginRequest();
    if (requestId == null) return;
    repository.load().then((result) => {
      if (requestRef.current !== requestId) return;
      applyResult(result);
      setProjectId(result.snapshot.projects[0]?.id ?? null);
    }).catch((reason: unknown) => setFailure(commandErrorOf(reason))).finally(() => finishRequest(requestId));
  }, []);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (noteDirty) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [noteDirty]);
  useEffect(() => {
    if (!window.__TAURI_INTERNALS__) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWindow().onCloseRequested(async (event) => {
      if (!noteDirty) return;
      event.preventDefault();
      if (window.confirm("当前笔记有未保存的修改。确定放弃修改并关闭 LifeOS 吗？")) {
        await getCurrentWindow().destroy();
      }
    }).then((next) => { if (disposed) next(); else unlisten = next; });
    return () => { disposed = true; unlisten?.(); };
  }, [noteDirty]);

  const project = workspace?.projects.find((item) => item.id === projectId) ?? null;

  async function run(operation: (token: StoreToken) => Promise<WorkspaceResult>, after?: (next: WorkspaceSnapshot) => void, success?: string) {
    const token = storeRef.current?.token;
    if (!token) return;
    const requestId = beginRequest();
    if (requestId == null) return;
    setFailure(null); setNotice("");
    try {
      const result = await operation(token);
      if (requestRef.current !== requestId) return;
      applyResult(result);
      after?.(result.snapshot);
      if (success) setNotice(success);
    } catch (reason) {
      setFailure(commandErrorOf(reason));
    } finally {
      finishRequest(requestId);
    }
  }

  function confirmLeave() { return !noteDirty || window.confirm("当前笔记有未保存的修改。放弃修改并继续吗？"); }
  function openProjectForm() { if (confirmLeave()) setShowProjectForm(true); }
  async function reload() {
    if (!confirmLeave()) return;
    const requestId = beginRequest();
    if (requestId == null) return;
    setFailure(null);
    try {
      const result = await repository.load();
      if (requestRef.current !== requestId) return;
      applyResult(result);
      setProjectId((current) => result.snapshot.projects.some((item) => item.id === current) ? current : result.snapshot.projects[0]?.id ?? null);
      setNoteDirty(false); setNotice("已重新加载本地工作区");
    } catch (reason) { setFailure(commandErrorOf(reason)); }
    finally { finishRequest(requestId); }
  }
  async function restore() {
    if (!window.confirm("将使用最近一份有效备份替换当前工作区。当前文件会先单独保留，确定继续吗？")) return;
    const requestId = beginRequest();
    if (requestId == null) return;
    setFailure(null);
    try {
      const result = await repository.restoreLatestBackup(storeRef.current?.token);
      if (requestRef.current !== requestId) return;
      applyResult(result);
      setProjectId(result.snapshot.projects[0]?.id ?? null); setNoteDirty(false); setNotice("已从最近备份恢复工作区");
    } catch (reason) { setFailure(commandErrorOf(reason)); }
    finally { finishRequest(requestId); }
  }

  if (!workspace) return <main className="boot"><span className="brand-orb">◒</span><h1>LifeOS</h1><p>{failure?.message || "正在打开你的本地工作区…"}</p>{failure?.canRestoreBackup && <button className="primary" disabled={busy} onClick={restore}>恢复最近备份</button>}</main>;

  return (
    <main className="shell">
      <aside className="sidebar">
        <header className="brand"><span className="brand-orb">◒</span><div><strong>LifeOS</strong><small>正式产品 · 本地工作区</small></div></header>
        <div className="side-heading"><span>项目</span><button aria-label="新建项目" onClick={openProjectForm}>＋</button></div>
        <nav className="project-nav">
          {workspace.projects.filter((item) => item.status !== "archived").map((item) => <button className={item.id === projectId ? "active" : ""} key={item.id} onClick={() => { if (!confirmLeave()) return; setNoteDirty(false); setActionGoalFilter(""); setProjectId(item.id); setTab("notes"); }}><span>◇</span><div><strong>{item.name}</strong><small>{workspace.notes.filter((note) => note.projectId === item.id && note.kind === "document").length} 篇笔记 · {workspace.actions.filter((action) => action.projectId === item.id && !["completed", "cancelled"].includes(action.status)).length} 项行动</small></div></button>)}
        </nav>
        <footer><span>本地数据</span><b>Revision {workspace.revision}</b></footer>
      </aside>

      <section className="workspace">
        {failure && <div className="error-banner" role="alert"><span>{failure.message}{failure.requiresReload ? " 请重新加载后再试。" : ""}</span><div>{failure.canRestoreBackup && <button className="text-button" disabled={busy} onClick={restore}>恢复备份</button>}<button className="text-button" disabled={busy} onClick={reload}>重新加载</button><button onClick={() => setFailure(null)}>×</button></div></div>}
        {notice && <div className="success-banner" role="status">{notice}<button onClick={() => setNotice("")}>×</button></div>}
        {(store?.notices ?? []).map((item) => <div className="storage-warning" role="status" key={`${item.kind}:${item.txid}`}><div><strong>数据已保存，存储清理待完成</strong><span>{item.message}</span></div><button aria-label="关闭存储警告" onClick={() => setStore((current) => { if (!current) return current; const next = { ...current, notices: current.notices.filter((notice) => !(notice.kind === item.kind && notice.txid === item.txid)) }; storeRef.current = next; return next; })}>×</button></div>)}
        {!project ? <EmptyWorkspace onCreate={openProjectForm} /> : <>
          <header className="project-header"><div><span className="eyebrow">PROJECT WORKSPACE</span><h1>{project.name}</h1><p>{project.description || "在一个项目里连接资料、方向与下一步行动。"}</p></div><div className="header-stats"><span><b>{workspace.notes.filter((item) => item.projectId === project.id && item.kind === "document").length}</b> 笔记</span><span><b>{workspace.goals.filter((item) => item.projectId === project.id && item.status === "active").length}</b> 目标</span><span><b>{workspace.actions.filter((item) => item.projectId === project.id && !["completed", "cancelled"].includes(item.status)).length}</b> 待办</span></div></header>
          <nav className="tabs" aria-label="项目内容"><button className={tab === "notes" ? "active" : ""} onClick={() => { if (tab === "notes") return; if (confirmLeave()) { setSourceContext(null); setNoteDirty(false); setTab("notes"); } }}>笔记</button><button className={tab === "goals" ? "active" : ""} onClick={() => { if (tab === "goals") return; if (confirmLeave()) { setSourceContext(null); setNoteDirty(false); setTab("goals"); } }}>目标</button><button className={tab === "actions" ? "active" : ""} onClick={() => { if (tab === "actions") return; if (confirmLeave()) { setSourceContext(null); setNoteDirty(false); setTab("actions"); } }}>行动</button><span className="tab-tools"><button disabled={busy} onClick={reload}>↻ 重新加载</button></span></nav>
          {tab === "notes" && <NotesWorkspace workspace={workspace} projectId={project.id} busy={busy} run={run} onDirtyChange={setNoteDirty} onCreateFromNote={(target, noteId) => { if (!confirmLeave()) return; setSourceContext({ target, noteId }); setNoteDirty(false); setTab(target); }} />}
          {tab === "goals" && <GoalsWorkspace workspace={workspace} projectId={project.id} busy={busy} run={run} initialSourceNoteId={sourceContext?.target === "goals" ? sourceContext.noteId : null} onShowActions={(goalId) => { setSourceContext(null); setActionGoalFilter(goalId); setTab("actions"); }} />}
          {tab === "actions" && <ActionsWorkspace workspace={workspace} projectId={project.id} busy={busy} run={run} initialSourceNoteId={sourceContext?.target === "actions" ? sourceContext.noteId : null} filterGoalId={actionGoalFilter} onFilterGoalId={setActionGoalFilter} />}
        </>}
      </section>

      {showProjectForm && <ProjectDialog busy={busy} onClose={() => setShowProjectForm(false)} onSubmit={(name, description) => run((token) => repository.createProject(token, name, description), (next) => { setProjectId(next.projects.at(-1)?.id ?? null); setShowProjectForm(false); }, "项目已创建") } />}
    </main>
  );
}

function EmptyWorkspace({ onCreate }: { onCreate: () => void }) {
  return <section className="empty-workspace"><span>◇</span><span className="eyebrow">START HERE</span><h1>先建立第一个项目</h1><p>项目是 LifeOS 的工作上下文。笔记承载主要内容，目标说明方向，行动负责推动结果。</p><button className="primary" onClick={onCreate}>＋ 新建项目</button></section>;
}

function ProjectDialog({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (name: string, description: string) => void }) {
  const [name, setName] = useState(""); const [description, setDescription] = useState("");
  return <div className="dialog-backdrop"><form className="dialog" onSubmit={(event) => { event.preventDefault(); onSubmit(name, description); }}><button type="button" className="dialog-close" onClick={onClose}>×</button><span className="eyebrow">NEW PROJECT</span><h2>创建项目</h2><label>项目名称<input autoFocus maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：内容创作计划" /></label><label>项目说明<textarea maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="这个项目想完成什么？" /></label><button className="primary" disabled={busy || !name.trim()}>{busy ? "正在创建…" : "创建并进入"}</button></form></div>;
}

type Run = (operation: (token: StoreToken) => Promise<WorkspaceResult>, after?: (next: WorkspaceSnapshot) => void, success?: string) => Promise<void>;

function NotesWorkspace({ workspace, projectId, busy, run, onDirtyChange, onCreateFromNote }: { workspace: WorkspaceSnapshot; projectId: string; busy: boolean; run: Run; onDirtyChange: (dirty: boolean) => void; onCreateFromNote: (target: "goals" | "actions", noteId: string) => void }) {
  const tree = useMemo(() => buildNoteTree(workspace.notes, projectId), [workspace.notes, projectId]);
  const projectNotes = workspace.notes.filter((item) => item.projectId === projectId);
  const [noteId, setNoteId] = useState<string | null>(projectNotes.find((item) => item.kind === "document")?.id ?? null);
  const selected = projectNotes.find((item) => item.id === noteId) ?? null;
  const [title, setTitle] = useState(selected?.title ?? ""); const [content, setContent] = useState(selected?.content ?? "");
  const [newTitle, setNewTitle] = useState(""); const [kind, setKind] = useState<NoteKind>("document"); const [parentId, setParentId] = useState<string | null>(null);
  const dirty = Boolean(selected?.kind === "document" && (title !== selected.title || content !== selected.content));

  useEffect(() => { setTitle(selected?.title ?? ""); setContent(selected?.content ?? ""); }, [selected?.id, selected?.title, selected?.content]);
  useEffect(() => { const first = workspace.notes.find((item) => item.projectId === projectId && item.kind === "document"); setNoteId(first?.id ?? null); setParentId(null); setNewTitle(""); onDirtyChange(false); }, [projectId]);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);

  function selectNote(id: string) { if (dirty && !window.confirm("当前笔记有未保存的修改。放弃修改并切换吗？")) return; setNoteId(id); }
  function create(event: FormEvent) { event.preventDefault(); run((token) => repository.createNote(token, { projectId, parentId, kind, title: newTitle }), (next) => { const created = next.notes.at(-1); setNewTitle(""); if (created?.kind === "document") setNoteId(created.id); }, "笔记已创建"); }

  return <div className="notes-layout"><aside className="note-panel"><header><div><span className="eyebrow">NOTE TREE</span><h2>项目笔记</h2></div><span>{projectNotes.length}</span></header><form className="quick-create" onSubmit={create}><input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="新笔记或文件夹名称" /><div><select value={kind} onChange={(event) => setKind(event.target.value as NoteKind)}><option value="document">文档</option><option value="folder">文件夹</option></select><select value={parentId ?? ""} onChange={(event) => setParentId(event.target.value || null)}><option value="">项目根级</option>{projectNotes.filter((item) => item.kind === "folder").map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select><button disabled={busy || !newTitle.trim()}>＋</button></div></form><div className="note-tree">{tree.length ? tree.map((node) => <NoteTreeItem node={node} selectedId={noteId} onSelect={selectNote} key={node.id} />) : <SmallEmpty text="还没有笔记，从上方创建第一篇。" />}</div></aside><section className="editor-wrap">{selected?.kind === "document" ? <><header className="editor-head"><div><span className="eyebrow">DOCUMENT</span><small>{dirty ? "有未保存修改" : `已保存 · 更新于 ${formatTime(selected.updatedAt)}`}</small></div><div className="editor-actions"><button className="text-button" disabled={busy || dirty} title={dirty ? "请先保存笔记" : "以当前笔记作为目标来源"} onClick={() => onCreateFromNote("goals", selected.id)}>提炼目标</button><button className="text-button" disabled={busy || dirty} title={dirty ? "请先保存笔记" : "以当前笔记作为行动来源"} onClick={() => onCreateFromNote("actions", selected.id)}>创建行动</button><button className="primary" disabled={busy || !title.trim() || !dirty} onClick={() => run((token) => repository.updateNote(token, { noteId: selected.id, title, content }), () => onDirtyChange(false), "笔记已保存")}>{busy ? "保存中…" : dirty ? "保存笔记" : "已保存"}</button></div></header><input className="title-input" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} /><textarea className="document-editor" value={content} onChange={(event) => setContent(event.target.value)} placeholder="从这里开始记录。支持 Markdown 文本。" /></> : <section className="editor-empty"><span>□</span><h2>{selected?.title ?? "选择一篇笔记"}</h2><p>{selected ? "这是一个文件夹。可在左侧将新文档放入其中。" : "笔记是项目的主要内容，目标和行动围绕内容展开。"}</p></section>}</section></div>;
}

function NoteTreeItem({ node, selectedId, onSelect }: { node: NoteNode; selectedId: string | null; onSelect: (id: string) => void }) {
  return <div className="tree-group"><button className={node.id === selectedId ? "active" : ""} onClick={() => onSelect(node.id)}><span>{node.kind === "folder" ? "▸" : "□"}</span>{node.title}</button>{node.children.length > 0 && <div className="tree-children">{node.children.map((child) => <NoteTreeItem node={child} selectedId={selectedId} onSelect={onSelect} key={child.id} />)}</div>}</div>;
}

function GoalsWorkspace({ workspace, projectId, busy, run, initialSourceNoteId, onShowActions }: { workspace: WorkspaceSnapshot; projectId: string; busy: boolean; run: Run; initialSourceNoteId: string | null; onShowActions: (goalId: string) => void }) {
  const goals = workspace.goals.filter((item) => item.projectId === projectId);
  const documents = workspace.notes.filter((item) => item.projectId === projectId && item.kind === "document");
  const [title, setTitle] = useState(""); const [current, setCurrent] = useState("0"); const [target, setTarget] = useState("100"); const [unit, setUnit] = useState(""); const [deadline, setDeadline] = useState(""); const [sources, setSources] = useState<string[]>(initialSourceNoteId ? [initialSourceNoteId] : []);
  const [editingId, setEditingId] = useState<string | null>(null);
  function create(event: FormEvent) { event.preventDefault(); run((token) => repository.createGoal(token, { projectId, title, currentValue: Number(current), targetValue: Number(target), unit: unit.trim() || null, deadline: deadline || null, sourceNoteIds: sources }), () => { setTitle(""); setSources([]); }, "目标已创建"); }
  return <div className="content-grid"><section className="form-card"><span className="eyebrow">NEW GOAL</span><h2>定义一个清晰结果</h2><p>本阶段创建数值目标；已有阶段目标继续保留并只读展示。</p><form onSubmit={create}><label>目标名称<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：完成 100 期内容" /></label><label>目标类型<input value="数值目标" disabled /></label><div className="form-row"><label>当前值<input type="number" value={current} onChange={(event) => setCurrent(event.target.value)} /></label><label>目标值<input type="number" min="0.01" value={target} onChange={(event) => setTarget(event.target.value)} /></label></div><div className="form-row"><label>单位<input value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="期、人、kg" /></label><label>截止日期<input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} /></label></div><SourceNotePicker notes={documents} selected={sources} onChange={setSources} /><button className="primary" disabled={busy || !title.trim() || Number(target) <= Number(current)}>创建目标</button></form></section><section className="collection"><header><div><span className="eyebrow">PROJECT GOALS</span><h2>项目目标</h2></div><span>{goals.length} 个</span></header>{goals.length ? goals.map((goal) => { const progress = goalProgress(goal); const count = workspace.actions.filter((item) => item.goalId === goal.id && !["completed", "cancelled"].includes(item.status)).length; return <article className="goal-card" key={goal.id}><div className="goal-card-head"><span className="status">{goalStatusLabel(goal.status)}</span><div>{goal.type === "numeric" && <button onClick={() => setEditingId(goal.id)}>编辑</button>}<button onClick={() => onShowActions(goal.id)}>{count} 项行动 →</button></div></div><h3>{goal.title}</h3>{progress == null ? <p>阶段目标 · 本阶段只读保留</p> : <><div className="goal-value"><strong>{goal.currentValue ?? 0}</strong><span>/ {goal.targetValue} {goal.unit}</span><b>{progress}%</b></div><div className="progress"><i style={{ width: `${progress}%` }} /></div></>}<footer>{goal.deadline ? `截止 ${goal.deadline}` : "未设置截止日期"} · {goal.sourceNoteIds.length ? `${goal.sourceNoteIds.length} 篇来源笔记` : "未关联来源笔记"}</footer>{editingId === goal.id && goal.type === "numeric" && <GoalEditor goal={goal} notes={documents} busy={busy} onCancel={() => setEditingId(null)} onSubmit={(input) => run((token) => repository.updateGoal(token, input), () => setEditingId(null), "目标已更新")} />}</article>; }) : <SmallEmpty text="还没有目标。先定义一个可判断是否完成的结果。" />}</section></div>;
}

function GoalEditor({ goal, notes, busy, onCancel, onSubmit }: { goal: WorkspaceSnapshot["goals"][number]; notes: WorkspaceSnapshot["notes"]; busy: boolean; onCancel: () => void; onSubmit: (input: GoalUpdate) => void }) {
  const [title, setTitle] = useState(goal.title); const [current, setCurrent] = useState(String(goal.currentValue ?? 0)); const [target, setTarget] = useState(String(goal.targetValue ?? 1)); const [unit, setUnit] = useState(goal.unit ?? ""); const [deadline, setDeadline] = useState(goal.deadline ?? ""); const [status, setStatus] = useState<GoalStatus>(goal.status); const [sources, setSources] = useState(goal.sourceNoteIds);
  return <form className="goal-edit" onSubmit={(event) => { event.preventDefault(); onSubmit({ goalId: goal.id, title, currentValue: Number(current), targetValue: Number(target), unit: unit.trim() || null, deadline: deadline || null, status, sourceNoteIds: sources }); }}><label>名称<input value={title} onChange={(event) => setTitle(event.target.value)} /></label><div className="form-row"><label>当前值<input type="number" value={current} onChange={(event) => setCurrent(event.target.value)} /></label><label>目标值<input type="number" value={target} onChange={(event) => setTarget(event.target.value)} /></label></div><div className="form-row"><label>单位<input value={unit} onChange={(event) => setUnit(event.target.value)} /></label><label>截止日期<input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} /></label></div><label>状态<select value={status} onChange={(event) => setStatus(event.target.value as GoalStatus)}><option value="active">进行中</option><option value="paused">已暂停</option><option value="completed">已完成</option><option value="abandoned">已放弃</option></select></label><SourceNotePicker notes={notes} selected={sources} onChange={setSources} /><div className="form-actions"><button type="button" className="text-button" onClick={onCancel}>取消</button><button className="primary" disabled={busy || !title.trim() || Number(target) <= Number(current)}>保存目标</button></div></form>;
}

function SourceNotePicker({ notes, selected, onChange }: { notes: WorkspaceSnapshot["notes"]; selected: string[]; onChange: (ids: string[]) => void }) {
  return <fieldset className="source-picker"><legend>来源笔记（可多选）</legend>{notes.length ? notes.map((note) => <label key={note.id}><input type="checkbox" checked={selected.includes(note.id)} onChange={(event) => onChange(event.target.checked ? [...selected, note.id] : selected.filter((id) => id !== note.id))} />{note.title}</label>) : <small>当前项目还没有可关联的文档</small>}</fieldset>;
}

function ActionsWorkspace({ workspace, projectId, busy, run, initialSourceNoteId, filterGoalId, onFilterGoalId }: { workspace: WorkspaceSnapshot; projectId: string; busy: boolean; run: Run; initialSourceNoteId: string | null; filterGoalId: string; onFilterGoalId: (goalId: string) => void }) {
  const goals = workspace.goals.filter((item) => item.projectId === projectId);
  const documents = workspace.notes.filter((item) => item.projectId === projectId && item.kind === "document");
  const actions = workspace.actions.filter((item) => item.projectId === projectId);
  const [title, setTitle] = useState("");
  const [goalId, setGoalId] = useState("");
  const [sources, setSources] = useState<string[]>(initialSourceNoteId ? [initialSourceNoteId] : []);
  const groups: Array<{ status: ActionStatus; label: string }> = [
    { status: "inbox", label: "待规划" },
    { status: "planned", label: "待开始" },
    { status: "in_progress", label: "进行中" },
    { status: "completed", label: "已完成" },
    { status: "cancelled", label: "已取消" },
  ];

  function create(event: FormEvent) {
    event.preventDefault();
    run((token) => repository.createAction(token, { projectId, goalId: goalId || null, title, sourceNoteIds: sources }), () => { setTitle(""); setSources([]); }, "行动已添加");
  }

  return <>
    <form className="action-create" onSubmit={create}>
      <div><span className="eyebrow">NEXT ACTION</span><h2>添加下一步行动</h2></div>
      <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="输入一个可以直接执行的动作" />
      <select value={goalId} onChange={(event) => setGoalId(event.target.value)}><option value="">仅关联项目</option>{goals.map((goal) => <option value={goal.id} key={goal.id}>{goal.title}</option>)}</select>
      <SourceNotePicker notes={documents} selected={sources} onChange={setSources} />
      <button className="primary" disabled={busy || !title.trim()}>添加行动</button>
    </form>
    <div className="board-filter"><label>按目标筛选 <select value={filterGoalId} onChange={(event) => onFilterGoalId(event.target.value)}><option value="">全部行动</option><option value="__none__">未关联目标</option>{goals.map((goal) => <option value={goal.id} key={goal.id}>{goal.title}</option>)}</select></label><span>{actions.filter((item) => !filterGoalId || (filterGoalId === "__none__" ? !item.goalId : item.goalId === filterGoalId)).length} 项</span></div>
    <section className="action-board">
      {groups.map((group) => {
        const items = actions.filter((item) => item.status === group.status && (!filterGoalId || (filterGoalId === "__none__" ? !item.goalId : item.goalId === filterGoalId)));
        return <section className="action-column" key={group.status}>
          <header><h3>{group.label}</h3><span>{items.length}</span></header>
          {items.map((action) => {
            const goal = goals.find((item) => item.id === action.goalId);
            return <article key={action.id}>
              <button className={action.status === "completed" ? "check done" : "check"} aria-label={action.status === "completed" ? "重新打开" : "标记完成"} onClick={() => run((token) => repository.setActionStatus(token, action.id, action.status === "completed" ? "planned" : "completed"), undefined, action.status === "completed" ? "行动已重新打开" : "行动已完成")}>✓</button>
              <div><strong>{action.title}</strong><small>{goal?.title ?? "项目行动"}{action.sourceNoteIds.length ? ` · ${action.sourceNoteIds.length} 篇来源` : ""}</small></div>
              <select className="status-select" aria-label="行动状态" value={action.status} onChange={(event) => run((token) => repository.setActionStatus(token, action.id, event.target.value as ActionStatus), undefined, "行动状态已更新")}>{groups.map((item) => <option key={item.status} value={item.status}>{item.label}</option>)}</select>
            </article>;
          })}
          {!items.length && <SmallEmpty text="暂无行动" />}
        </section>;
      })}
    </section>
  </>;
}

function SmallEmpty({ text }: { text: string }) { return <div className="small-empty"><span>·</span><p>{text}</p></div>; }
function goalStatusLabel(status: GoalStatus) { return ({ active: "进行中", paused: "已暂停", completed: "已完成", abandoned: "已放弃" } as const)[status]; }
function formatTime(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); }
