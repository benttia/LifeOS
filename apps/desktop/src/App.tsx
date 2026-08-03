import { useEffect, useMemo, useState, type FormEvent } from "react";
import { repository } from "./repository";
import { buildNoteTree, goalProgress, type ActionStatus, type GoalType, type NoteKind, type NoteNode, type WorkspaceSnapshot } from "./types";

type Tab = "notes" | "goals" | "actions";

export function App() {
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("notes");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showProjectForm, setShowProjectForm] = useState(false);

  useEffect(() => {
    repository.load().then((next) => { setWorkspace(next); setProjectId(next.projects[0]?.id ?? null); }).catch((reason: unknown) => setError(messageOf(reason)));
  }, []);

  const project = workspace?.projects.find((item) => item.id === projectId) ?? null;

  async function run(operation: () => Promise<WorkspaceSnapshot>, after?: (next: WorkspaceSnapshot) => void) {
    setBusy(true); setError("");
    try { const next = await operation(); setWorkspace(next); after?.(next); }
    catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }

  if (!workspace) return <main className="boot"><span className="brand-orb">◒</span><h1>LifeOS</h1><p>{error || "正在打开你的本地工作区…"}</p></main>;

  return (
    <main className="shell">
      <aside className="sidebar">
        <header className="brand"><span className="brand-orb">◒</span><div><strong>LifeOS</strong><small>正式产品 · 本地工作区</small></div></header>
        <div className="side-heading"><span>项目</span><button aria-label="新建项目" onClick={() => setShowProjectForm(true)}>＋</button></div>
        <nav className="project-nav">
          {workspace.projects.filter((item) => item.status !== "archived").map((item) => <button className={item.id === projectId ? "active" : ""} key={item.id} onClick={() => { setProjectId(item.id); setTab("notes"); }}><span>◇</span><div><strong>{item.name}</strong><small>{workspace.notes.filter((note) => note.projectId === item.id && note.kind === "document").length} 篇笔记 · {workspace.actions.filter((action) => action.projectId === item.id && action.status !== "completed").length} 项行动</small></div></button>)}
        </nav>
        <footer><span>本地数据</span><b>Revision {workspace.revision}</b></footer>
      </aside>

      <section className="workspace">
        {error && <div className="error-banner" role="alert">{error}<button onClick={() => setError("")}>×</button></div>}
        {!project ? <EmptyWorkspace onCreate={() => setShowProjectForm(true)} /> : <>
          <header className="project-header"><div><span className="eyebrow">PROJECT WORKSPACE</span><h1>{project.name}</h1><p>{project.description || "在一个项目里连接资料、方向与下一步行动。"}</p></div><div className="header-stats"><span><b>{workspace.notes.filter((item) => item.projectId === project.id && item.kind === "document").length}</b> 笔记</span><span><b>{workspace.goals.filter((item) => item.projectId === project.id && item.status === "active").length}</b> 目标</span><span><b>{workspace.actions.filter((item) => item.projectId === project.id && item.status !== "completed").length}</b> 待办</span></div></header>
          <nav className="tabs" aria-label="项目内容"><button className={tab === "notes" ? "active" : ""} onClick={() => setTab("notes")}>笔记</button><button className={tab === "goals" ? "active" : ""} onClick={() => setTab("goals")}>目标</button><button className={tab === "actions" ? "active" : ""} onClick={() => setTab("actions")}>行动</button></nav>
          {tab === "notes" && <NotesWorkspace workspace={workspace} projectId={project.id} busy={busy} run={run} />}
          {tab === "goals" && <GoalsWorkspace workspace={workspace} projectId={project.id} busy={busy} run={run} onShowActions={() => setTab("actions")} />}
          {tab === "actions" && <ActionsWorkspace workspace={workspace} projectId={project.id} busy={busy} run={run} />}
        </>}
      </section>

      {showProjectForm && <ProjectDialog busy={busy} onClose={() => setShowProjectForm(false)} onSubmit={(name, description) => run(() => repository.createProject(name, description), (next) => { setProjectId(next.projects.at(-1)?.id ?? null); setShowProjectForm(false); })} />}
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

type Run = (operation: () => Promise<WorkspaceSnapshot>, after?: (next: WorkspaceSnapshot) => void) => Promise<void>;

function NotesWorkspace({ workspace, projectId, busy, run }: { workspace: WorkspaceSnapshot; projectId: string; busy: boolean; run: Run }) {
  const tree = useMemo(() => buildNoteTree(workspace.notes, projectId), [workspace.notes, projectId]);
  const projectNotes = workspace.notes.filter((item) => item.projectId === projectId);
  const [noteId, setNoteId] = useState<string | null>(projectNotes.find((item) => item.kind === "document")?.id ?? null);
  const selected = projectNotes.find((item) => item.id === noteId) ?? null;
  const [title, setTitle] = useState(selected?.title ?? ""); const [content, setContent] = useState(selected?.content ?? "");
  const [newTitle, setNewTitle] = useState(""); const [kind, setKind] = useState<NoteKind>("document"); const [parentId, setParentId] = useState<string | null>(null);

  useEffect(() => { setTitle(selected?.title ?? ""); setContent(selected?.content ?? ""); }, [selected?.id, selected?.title, selected?.content]);

  function create(event: FormEvent) { event.preventDefault(); run(() => repository.createNote({ projectId, parentId, kind, title: newTitle }), (next) => { const created = next.notes.at(-1); setNewTitle(""); if (created?.kind === "document") setNoteId(created.id); }); }

  return <div className="notes-layout"><aside className="note-panel"><header><div><span className="eyebrow">NOTE TREE</span><h2>项目笔记</h2></div><span>{projectNotes.length}</span></header><form className="quick-create" onSubmit={create}><input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="新笔记或文件夹名称" /><div><select value={kind} onChange={(event) => setKind(event.target.value as NoteKind)}><option value="document">文档</option><option value="folder">文件夹</option></select><select value={parentId ?? ""} onChange={(event) => setParentId(event.target.value || null)}><option value="">项目根级</option>{projectNotes.filter((item) => item.kind === "folder").map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select><button disabled={busy || !newTitle.trim()}>＋</button></div></form><div className="note-tree">{tree.length ? tree.map((node) => <NoteTreeItem node={node} selectedId={noteId} onSelect={setNoteId} key={node.id} />) : <SmallEmpty text="还没有笔记，从上方创建第一篇。" />}</div></aside><section className="editor-wrap">{selected?.kind === "document" ? <><header className="editor-head"><div><span className="eyebrow">DOCUMENT</span><small>更新于 {formatTime(selected.updatedAt)}</small></div><button className="primary" disabled={busy || !title.trim()} onClick={() => run(() => repository.updateNote({ noteId: selected.id, title, content }))}>{busy ? "保存中…" : "保存笔记"}</button></header><input className="title-input" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} /><textarea className="document-editor" value={content} onChange={(event) => setContent(event.target.value)} placeholder="从这里开始记录。支持 Markdown 文本。" /></> : <section className="editor-empty"><span>□</span><h2>{selected?.title ?? "选择一篇笔记"}</h2><p>{selected ? "这是一个文件夹。可在左侧将新文档放入其中。" : "笔记是项目的主要内容，目标和行动围绕内容展开。"}</p></section>}</section></div>;
}

function NoteTreeItem({ node, selectedId, onSelect }: { node: NoteNode; selectedId: string | null; onSelect: (id: string) => void }) {
  return <div className="tree-group"><button className={node.id === selectedId ? "active" : ""} onClick={() => onSelect(node.id)}><span>{node.kind === "folder" ? "▸" : "□"}</span>{node.title}</button>{node.children.length > 0 && <div className="tree-children">{node.children.map((child) => <NoteTreeItem node={child} selectedId={selectedId} onSelect={onSelect} key={child.id} />)}</div>}</div>;
}

function GoalsWorkspace({ workspace, projectId, busy, run, onShowActions }: { workspace: WorkspaceSnapshot; projectId: string; busy: boolean; run: Run; onShowActions: () => void }) {
  const goals = workspace.goals.filter((item) => item.projectId === projectId);
  const [title, setTitle] = useState(""); const [type, setType] = useState<GoalType>("numeric"); const [current, setCurrent] = useState("0"); const [target, setTarget] = useState("100"); const [unit, setUnit] = useState(""); const [deadline, setDeadline] = useState("");
  function create(event: FormEvent) { event.preventDefault(); run(() => repository.createGoal({ projectId, title, type, currentValue: type === "numeric" ? Number(current) : null, targetValue: type === "numeric" ? Number(target) : null, unit: unit.trim() || null, deadline: deadline || null }), () => setTitle("")); }
  return <div className="content-grid"><section className="form-card"><span className="eyebrow">NEW GOAL</span><h2>定义一个清晰结果</h2><p>目标描述项目要抵达哪里，行动描述接下来具体做什么。</p><form onSubmit={create}><label>目标名称<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：完成 100 期内容" /></label><label>目标类型<select value={type} onChange={(event) => setType(event.target.value as GoalType)}><option value="numeric">数值目标</option><option value="staged">阶段目标</option></select></label>{type === "numeric" && <div className="form-row"><label>当前值<input type="number" value={current} onChange={(event) => setCurrent(event.target.value)} /></label><label>目标值<input type="number" min="0.01" value={target} onChange={(event) => setTarget(event.target.value)} /></label></div>}<div className="form-row"><label>单位<input value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="期、人、kg" /></label><label>截止日期<input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} /></label></div><button className="primary" disabled={busy || !title.trim()}>创建目标</button></form></section><section className="collection"><header><div><span className="eyebrow">PROJECT GOALS</span><h2>项目目标</h2></div><span>{goals.length} 个</span></header>{goals.length ? goals.map((goal) => { const progress = goalProgress(goal); const count = workspace.actions.filter((item) => item.goalId === goal.id && item.status !== "completed").length; return <article className="goal-card" key={goal.id}><div className="goal-card-head"><span className="status">{goal.status === "active" ? "进行中" : goal.status}</span><button onClick={onShowActions}>{count} 项行动 →</button></div><h3>{goal.title}</h3>{progress == null ? <p>阶段目标 · 等待拆解里程碑</p> : <><div className="goal-value"><strong>{goal.currentValue}</strong><span>/ {goal.targetValue} {goal.unit}</span><b>{progress}%</b></div><div className="progress"><i style={{ width: `${progress}%` }} /></div></>}<footer>{goal.deadline ? `截止 ${goal.deadline}` : "未设置截止日期"}</footer></article>; }) : <SmallEmpty text="还没有目标。先定义一个可判断是否完成的结果。" />}</section></div>;
}

function ActionsWorkspace({ workspace, projectId, busy, run }: { workspace: WorkspaceSnapshot; projectId: string; busy: boolean; run: Run }) {
  const goals = workspace.goals.filter((item) => item.projectId === projectId && item.status === "active");
  const actions = workspace.actions.filter((item) => item.projectId === projectId);
  const [title, setTitle] = useState("");
  const [goalId, setGoalId] = useState("");
  const groups: Array<{ status: ActionStatus; label: string }> = [
    { status: "planned", label: "待开始" },
    { status: "in_progress", label: "进行中" },
    { status: "completed", label: "已完成" },
  ];

  function create(event: FormEvent) {
    event.preventDefault();
    run(() => repository.createAction({ projectId, goalId: goalId || null, title }), () => setTitle(""));
  }

  return <>
    <form className="action-create" onSubmit={create}>
      <div><span className="eyebrow">NEXT ACTION</span><h2>添加下一步行动</h2></div>
      <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="输入一个可以直接执行的动作" />
      <select value={goalId} onChange={(event) => setGoalId(event.target.value)}><option value="">仅关联项目</option>{goals.map((goal) => <option value={goal.id} key={goal.id}>{goal.title}</option>)}</select>
      <button className="primary" disabled={busy || !title.trim()}>添加行动</button>
    </form>
    <section className="action-board">
      {groups.map((group) => {
        const items = actions.filter((item) => item.status === group.status || (group.status === "planned" && item.status === "inbox"));
        return <section className="action-column" key={group.status}>
          <header><h3>{group.label}</h3><span>{items.length}</span></header>
          {items.map((action) => {
            const goal = goals.find((item) => item.id === action.goalId);
            return <article key={action.id}>
              <button className={action.status === "completed" ? "check done" : "check"} aria-label={action.status === "completed" ? "重新打开" : "标记完成"} onClick={() => run(() => repository.setActionStatus(action.id, action.status === "completed" ? "planned" : "completed"))}>✓</button>
              <div><strong>{action.title}</strong><small>{goal?.title ?? "项目行动"}</small></div>
              {action.status === "planned" && <button className="text-button" onClick={() => run(() => repository.setActionStatus(action.id, "in_progress"))}>开始</button>}
            </article>;
          })}
          {!items.length && <SmallEmpty text="暂无行动" />}
        </section>;
      })}
    </section>
  </>;
}

function SmallEmpty({ text }: { text: string }) { return <div className="small-empty"><span>·</span><p>{text}</p></div>; }
function messageOf(reason: unknown) { return reason instanceof Error ? reason.message : String(reason); }
function formatTime(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); }
