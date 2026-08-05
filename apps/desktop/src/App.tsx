import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { commandErrorOf, mergeStoreNotices, repository, sameStoreToken, type CommandError, type FinanceTransactionDraft, type GoalUpdate, type StoreNotice, type StoreToken, type WorkspaceResult } from "./repository";
import { migrationResultOutcome, storageActionVisibility, storageSettingsApi, storageStateLabel, writeFailureRefreshOutcome, type MigrationSummary, type StorageMigrationResult, type StorageStatus } from "./storage-settings";
import { buildNoteTree, goalProgress, habitCumulativeDays, habitDayState, isHabitScheduled, type ActionStatus, type CardCandidate, type CardType, type CreatorPlatform, type CreatorStage, type GoalStatus, type Habit, type HabitDayState, type HabitFrequency, type KnowledgeCard, type NoteKind, type NoteNode, type WorkflowStageDraft, type WorkflowTone, type WorkspaceSnapshot } from "./types";
import "./review.css";
import "./creator-studio.css";
import "./exam-studio.css";
import "./exam-studio-fixes.css";

type Tab = "notes" | "goals" | "actions" | "budget";
type Screen = "today" | "goals" | "time" | "finance" | "habits" | "journal" | "creator" | "exam" | "archive" | "projects" | "workflows";
type ExternalChange = { kind: "changed" | "invalid"; message: string };

const WORKSPACE_MONITOR_INTERVAL_MS = 2500;

export function App() {
  const [store, setStore] = useState<{ snapshot: WorkspaceSnapshot; token: StoreToken; notices: StoreNotice[] } | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("notes");
  const [screen, setScreen] = useState<Screen>("today");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<CommandError | null>(null);
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [showStorageSettings, setShowStorageSettings] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [noteDirty, setNoteDirty] = useState(false);
  const [notice, setNotice] = useState("");
  const [externalChange, setExternalChange] = useState<ExternalChange | null>(null);
  const [actionGoalFilter, setActionGoalFilter] = useState("");
  const [sourceContext, setSourceContext] = useState<{ target: "goals" | "actions"; noteId: string } | null>(null);
  const [requestedNoteId, setRequestedNoteId] = useState<string | null>(null);
  const storeRef = useRef(store);
  const busyRef = useRef(false);
  const requestRef = useRef(0);
  const workspace = store?.snapshot ?? null;
  const desktop = Boolean(window.__TAURI_INTERNALS__);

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
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setShowSearch(true);
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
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
  useEffect(() => {
    if (!desktop || !store) return;
    let disposed = false;
    let checking = false;
    const check = async () => {
      if (checking || busyRef.current) return;
      const current = storeRef.current;
      if (!current) return;
      checking = true;
      try {
        const latest = await repository.load();
        if (disposed || storeRef.current !== current) return;
        setExternalChange(sameStoreToken(current.token, latest.token) ? null : {
          kind: "changed",
          message: "检测到工作区文件已被其他应用修改。重新加载后才能继续安全编辑。",
        });
      } catch (reason) {
        if (disposed || storeRef.current !== current) return;
        const error = commandErrorOf(reason);
        setExternalChange({
          kind: "invalid",
          message: `检测到外部文件变化，但暂时无法读取：${error.message}`,
        });
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(() => void check(), WORKSPACE_MONITOR_INTERVAL_MS);
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [desktop, Boolean(store)]);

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

  async function executeStorage<T>(operation: () => Promise<T>): Promise<T | null> {
    const requestId = beginRequest();
    if (requestId == null) return null;
    try {
      return await operation();
    } finally {
      finishRequest(requestId);
    }
  }

  function confirmLeave() { return !noteDirty || window.confirm("当前笔记有未保存的修改。放弃修改并继续吗？"); }
  function openProjectForm() { if (confirmLeave()) setShowProjectForm(true); }
  function openProject(projectId: string, nextTab: Tab = "notes") {
    if (!confirmLeave()) return;
    setNoteDirty(false); setActionGoalFilter(""); setProjectId(projectId); setTab(nextTab); setScreen("projects");
  }
  function archiveProject() {
    if (!project || !confirmLeave()) return;
    if (!window.confirm(`归档项目“${project.name}”？项目内容会完整保留，可随时恢复。`)) return;
    void run(
      (token) => repository.setProjectStatus(token, project.id, "archived"),
      (next) => {
        setProjectId(next.projects.find((item) => item.status !== "archived")?.id ?? null);
        setNoteDirty(false);
      },
      "项目已归档",
    );
  }
  function openSearchResult(result: SearchResult) {
    if (!confirmLeave()) return;
    setProjectId(result.projectId);
    setTab(result.tab);
    setScreen("projects");
    setRequestedNoteId(result.noteId ?? null);
    setNoteDirty(false);
    setShowSearch(false);
  }
  async function reload(skipDirtyConfirm = false): Promise<boolean> {
    if (!skipDirtyConfirm && !confirmLeave()) return false;
    const requestId = beginRequest();
    if (requestId == null) return false;
    setFailure(null);
    try {
      const result = await repository.load();
      if (requestRef.current !== requestId) return false;
      applyResult(result);
      setProjectId((current) => result.snapshot.projects.some((item) => item.id === current) ? current : result.snapshot.projects[0]?.id ?? null);
      setNoteDirty(false); setExternalChange(null); setNotice("已重新加载本地工作区");
      return true;
    } catch (reason) { setFailure(commandErrorOf(reason)); return false; }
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

  if (!workspace) return <><main className="boot"><span className="brand-orb">◒</span><h1>LifeOS</h1><p>{failure?.message || "正在打开你的本地工作区…"}</p>{failure && <button className="text-button boot-storage-button" disabled={busy} onClick={() => setShowStorageSettings(true)}>存储设置 / 恢复</button>}{failure?.canRestoreBackup && <button className="primary" disabled={busy} onClick={restore}>恢复最近备份</button>}</main>{showStorageSettings && <StorageSettingsModal desktop={desktop} busy={busy} execute={executeStorage} confirmDiscard={confirmLeave} onReload={() => reload(true)} onClose={() => setShowStorageSettings(false)} />}</>;

  return (
    <main className="shell">
      <aside className="sidebar">
        <header className="brand"><span className="brand-orb">◒</span><div><strong>LifeOS</strong><small>正式产品 · 本地工作区</small></div></header>
        <nav className="main-nav" aria-label="全局工作台">
          <button className={screen === "today" ? "active" : ""} onClick={() => { if (confirmLeave()) { setNoteDirty(false); setScreen("today"); } }}><span>⌂</span><strong>今日工作台</strong></button>
          <button className={screen === "goals" ? "active" : ""} onClick={() => { if (confirmLeave()) { setNoteDirty(false); setScreen("goals"); } }}><span>◎</span><strong>目标管理</strong></button>
          <button className={screen === "time" ? "active" : ""} onClick={() => { if (confirmLeave()) { setNoteDirty(false); setScreen("time"); } }}><span>◷</span><strong>时间管理</strong></button>
          <button className={screen === "finance" ? "active" : ""} onClick={() => { if (confirmLeave()) { setNoteDirty(false); setScreen("finance"); } }}><span>¥</span><strong>金钱管理</strong></button>
          <button className={screen === "habits" ? "active" : ""} onClick={() => { if (confirmLeave()) { setNoteDirty(false); setScreen("habits"); } }}><span>▦</span><strong>习惯追踪</strong></button>
          <button className={screen === "journal" ? "active" : ""} onClick={() => { if (confirmLeave()) { setNoteDirty(false); setScreen("journal"); } }}><span>✎</span><strong>日记与复盘</strong></button>
          <button className={screen === "creator" ? "active" : ""} onClick={() => { if (confirmLeave()) { setNoteDirty(false); setScreen("creator"); } }}><span>✒</span><strong>个人创作室</strong></button>
          <button className={screen === "exam" ? "active" : ""} onClick={() => { if (confirmLeave()) { setNoteDirty(false); setScreen("exam"); } }}><span>⚑</span><strong>上岸作战室</strong></button>
          <button className={screen === "archive" ? "active" : ""} onClick={() => { if (confirmLeave()) { setNoteDirty(false); setScreen("archive"); } }}><span>▤</span><strong>成长档案馆</strong></button>
          <button className={screen === "projects" ? "active" : ""} onClick={() => { if (confirmLeave()) { setNoteDirty(false); setScreen("projects"); } }}><span>◇</span><strong>项目工作台</strong></button>
          <button className={screen === "workflows" ? "active" : ""} onClick={() => { if (confirmLeave()) { setNoteDirty(false); setScreen("workflows"); } }}><span>⌁</span><strong>工作流设置</strong></button>
        </nav>
        <div className="side-heading"><span>项目</span><div className="side-actions"><button aria-label="搜索" title="搜索（⌘K）" onClick={() => setShowSearch(true)}>⌕</button><button aria-label="新建项目" onClick={openProjectForm}>＋</button></div></div>
        <nav className="project-nav">
          {workspace.projects.filter((item) => item.status !== "archived").map((item) => <button className={screen === "projects" && item.id === projectId ? "active" : ""} key={item.id} onClick={() => openProject(item.id)}><span>◇</span><div><strong>{item.name}</strong><small>{workspace.notes.filter((note) => note.projectId === item.id && note.kind === "document").length} 篇笔记 · {workspace.actions.filter((action) => action.projectId === item.id && !["completed", "cancelled"].includes(action.status)).length} 项行动</small></div></button>)}
        </nav>
        {workspace.projects.some((item) => item.status === "archived") && <details className="archive-list"><summary>已归档项目 · {workspace.projects.filter((item) => item.status === "archived").length}</summary>{workspace.projects.filter((item) => item.status === "archived").map((item) => <div key={item.id}><span>{item.name}</span><button disabled={busy} onClick={() => void run((token) => repository.setProjectStatus(token, item.id, "active"), (next) => setProjectId(next.projects.find((project) => project.id === item.id)?.id ?? null), "项目已恢复")}>恢复</button></div>)}</details>}
        <footer className="sidebar-footer"><div><span>本地数据</span><b>Revision {workspace.revision}</b></div><button className="storage-settings-button" disabled={busy} onClick={() => setShowStorageSettings(true)}>⚙ 存储设置</button></footer>
      </aside>

      <section className="workspace">
        {externalChange && <div className="external-change-banner" role="alert"><div><strong>{externalChange.kind === "changed" ? "外部修改待同步" : "外部文件需要处理"}</strong><span>{externalChange.message}</span></div><button className="text-button" disabled={busy} onClick={() => void reload()}>{noteDirty ? "检查并重新加载" : "立即重新加载"}</button></div>}
        {failure && <div className="error-banner" role="alert"><span>{failure.message}{failure.requiresReload ? " 请重新加载后再试。" : ""}</span><div>{failure.canRestoreBackup && <button className="text-button" disabled={busy} onClick={restore}>恢复备份</button>}<button className="text-button" disabled={busy} onClick={() => void reload()}>重新加载</button><button onClick={() => setFailure(null)}>×</button></div></div>}
        {notice && <div className="success-banner" role="status">{notice}<button onClick={() => setNotice("")}>×</button></div>}
        {(store?.notices ?? []).map((item) => <div className="storage-warning" role="status" key={`${item.kind}:${item.txid}`}><div><strong>数据已保存，存储清理待完成</strong><span>{item.message}</span></div><button aria-label="关闭存储警告" onClick={() => setStore((current) => { if (!current) return current; const next = { ...current, notices: current.notices.filter((notice) => !(notice.kind === item.kind && notice.txid === item.txid)) }; storeRef.current = next; return next; })}>×</button></div>)}
        {screen === "today" ? <TodayWorkspace workspace={workspace} busy={busy} run={run} onOpenProject={openProject} onOpenJournal={() => { setNoteDirty(false); setScreen("journal"); }} /> : screen === "goals" ? <GlobalGoalsWorkspace workspace={workspace} onOpenProject={(id) => openProject(id, "goals")} /> : screen === "time" ? <TimeWorkspace workspace={workspace} busy={busy} run={run} /> : screen === "finance" ? <FinanceWorkspace workspace={workspace} busy={busy} run={run} /> : screen === "habits" ? <HabitWorkspace workspace={workspace} busy={busy} run={run} /> : screen === "journal" ? <JournalWorkspace workspace={workspace} busy={busy} run={run} onDirtyChange={setNoteDirty} /> : screen === "creator" ? <CreatorStudioWorkspace workspace={workspace} busy={busy} run={run} onCreateProject={openProjectForm} onOpenNote={(nextProjectId, noteId) => { setProjectId(nextProjectId); setRequestedNoteId(noteId); setTab("notes"); setScreen("projects"); }} /> : screen === "exam" ? <ExamStudioWorkspace workspace={workspace} busy={busy} run={run} onCreateProject={openProjectForm} /> : screen === "archive" ? <GrowthArchiveWorkspace workspace={workspace} busy={busy} run={run} /> : screen === "workflows" ? <WorkflowWorkspace workspace={workspace} busy={busy} run={run} onOpenProject={openProject} /> : !project ? <EmptyWorkspace onCreate={openProjectForm} /> : <>
          <header className="project-header"><div><span className="eyebrow">PROJECT WORKSPACE</span><h1>{project.name}</h1><p>{project.description || "在一个项目里连接资料、方向与下一步行动。"}</p></div><div className="project-header-side"><div className="header-stats"><span><b>{workspace.notes.filter((item) => item.projectId === project.id && item.kind === "document").length}</b> 笔记</span><span><b>{workspace.goals.filter((item) => item.projectId === project.id && item.status === "active").length}</b> 目标</span><span><b>{workspace.actions.filter((item) => item.projectId === project.id && !["completed", "cancelled"].includes(item.status)).length}</b> 待办</span></div><button className="archive-project-button" disabled={busy} onClick={archiveProject}>归档项目</button></div></header>
          <nav className="tabs" aria-label="项目内容"><button className={tab === "notes" ? "active" : ""} onClick={() => { if (tab === "notes") return; if (confirmLeave()) { setSourceContext(null); setNoteDirty(false); setTab("notes"); } }}>笔记</button><button className={tab === "goals" ? "active" : ""} onClick={() => { if (tab === "goals") return; if (confirmLeave()) { setSourceContext(null); setNoteDirty(false); setTab("goals"); } }}>目标</button><button className={tab === "actions" ? "active" : ""} onClick={() => { if (tab === "actions") return; if (confirmLeave()) { setSourceContext(null); setNoteDirty(false); setTab("actions"); } }}>行动</button><button className={tab === "budget" ? "active" : ""} onClick={() => { if (tab === "budget") return; if (confirmLeave()) { setSourceContext(null); setNoteDirty(false); setTab("budget"); } }}>预算</button><span className="tab-tools"><button onClick={() => setShowSearch(true)}>⌕ 搜索</button><button disabled={busy} onClick={() => void reload()}>↻ 重新加载</button></span></nav>
          {tab === "notes" && <NotesWorkspace workspace={workspace} projectId={project.id} requestedNoteId={requestedNoteId} desktop={desktop} busy={busy} run={run} onError={(reason) => setFailure(commandErrorOf(reason))} onDirtyChange={setNoteDirty} onCreateFromNote={(target, noteId) => { if (!confirmLeave()) return; setSourceContext({ target, noteId }); setNoteDirty(false); setTab(target); }} />}
          {tab === "goals" && <GoalsWorkspace workspace={workspace} projectId={project.id} busy={busy} run={run} initialSourceNoteId={sourceContext?.target === "goals" ? sourceContext.noteId : null} onShowActions={(goalId) => { setSourceContext(null); setActionGoalFilter(goalId); setTab("actions"); }} />}
          {tab === "actions" && <ActionsWorkspace workspace={workspace} projectId={project.id} busy={busy} run={run} initialSourceNoteId={sourceContext?.target === "actions" ? sourceContext.noteId : null} filterGoalId={actionGoalFilter} onFilterGoalId={setActionGoalFilter} />}
          {tab === "budget" && <ProjectBudgetWorkspace workspace={workspace} projectId={project.id} busy={busy} run={run} />}
        </>}
      </section>

      {showProjectForm && <ProjectDialog busy={busy} onClose={() => setShowProjectForm(false)} onSubmit={(name, description) => run((token) => repository.createProject(token, name, description), (next) => { setProjectId(next.projects.at(-1)?.id ?? null); setScreen("projects"); setShowProjectForm(false); }, "项目已创建") } />}
      {showSearch && <SearchDialog workspace={workspace} onOpen={openSearchResult} onClose={() => setShowSearch(false)} />}
      {showStorageSettings && <StorageSettingsModal desktop={desktop} busy={busy} execute={executeStorage} confirmDiscard={confirmLeave} onReload={() => reload(true)} onClose={() => setShowStorageSettings(false)} />}
    </main>
  );
}

type ExecuteStorage = <T>(operation: () => Promise<T>) => Promise<T | null>;

type SearchResult = {
  id: string;
  projectId: string;
  tab: Tab;
  noteId?: string;
  kind: string;
  title: string;
  excerpt: string;
};

function SearchDialog({ workspace, onOpen, onClose }: { workspace: WorkspaceSnapshot; onOpen: (result: SearchResult) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchWorkspace(workspace, query), [workspace, query]);
  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  return <div className="dialog-backdrop search-backdrop" role="presentation"><section className="dialog search-dialog" role="dialog" aria-modal="true" aria-labelledby="search-title"><button type="button" className="dialog-close" onClick={onClose}>×</button><span className="eyebrow">FULL TEXT SEARCH</span><h2 id="search-title">搜索工作区</h2><input ref={inputRef} className="search-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索项目、笔记正文、目标或行动…" /><div className="search-results">{!query.trim() ? <SmallEmpty text="输入关键词开始搜索，快捷键 ⌘K。" /> : results.length ? results.map((result) => <button key={`${result.kind}:${result.id}`} onClick={() => onOpen(result)}><span>{result.kind}</span><div><strong>{result.title}</strong><small>{result.excerpt}</small></div></button>) : <SmallEmpty text="没有找到匹配内容。" />}</div><footer>{query.trim() && <span>找到 {results.length} 项结果</span>}<small>当前搜索活动项目中的项目、笔记、目标和行动</small></footer></section></div>;
}

const CREATOR_STAGE_LABEL: Record<CreatorStage, string> = { idea: "待写选题", drafting: "写作中", ready: "已完稿", published: "已发布", archived: "已归档" };
const CREATOR_PLATFORM_LABEL: Record<CreatorPlatform, string> = { douyin: "抖音", xiaohongshu: "小红书" };
const CREATOR_REVIEW_PROMPTS = ["本周哪些内容真正完成了发布？", "哪些表达或平台数据值得保留？", "本周最大的阻塞是什么？", "下周只做哪几件关键事情？"];

function CreatorStudioWorkspace({ workspace, busy, run, onCreateProject, onOpenNote }: { workspace: WorkspaceSnapshot; busy: boolean; run: Run; onCreateProject: () => void; onOpenNote: (projectId: string, noteId: string) => void }) {
  const projects = workspace.projects.filter((item) => item.status !== "archived");
  const [projectId, setProjectId] = useState(workspace.creatorContents[0]?.projectId ?? projects[0]?.id ?? "");
  const [tab, setTab] = useState<"overview" | "content" | "publish" | "data" | "review">("overview");
  const scopedContents = workspace.creatorContents.filter((item) => item.projectId === projectId && item.stage !== "archived");
  const contentIds = new Set(scopedContents.map((item) => item.id));
  const publications = workspace.creatorPublications.filter((item) => contentIds.has(item.contentId));
  const publishedContentIds = new Set(publications.filter((item) => item.status === "published").map((item) => item.contentId));
  const project = workspace.projects.find((item) => item.id === projectId);
  if (!projects.length) return <EmptyWorkspace onCreate={onCreateProject} />;
  return <div className="creator-studio">
    <header className="creator-header"><div className="creator-mark">✒</div><div><span className="eyebrow">PERSONAL CREATOR STUDIO</span><h1>个人创作室</h1><p>正文留在项目笔记中；这里推进选题、双平台发布、数据记录与每周改进。</p></div><label>创作项目<select value={projectId} onChange={(event) => setProjectId(event.target.value)}>{projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></header>
    <nav className="creator-tabs">{([["overview", "创作总览"], ["content", "内容库"], ["publish", "发布记录"], ["data", "数据中心"], ["review", "周度分析"]] as const).map(([value, label]) => <button className={tab === value ? "active" : ""} onClick={() => setTab(value)} key={value}>{label}</button>)}</nav>
    {tab === "overview" && <CreatorOverview workspace={workspace} projectId={projectId} contents={scopedContents} publications={publications} publishedContentIds={publishedContentIds} onTab={setTab} />}
    {tab === "content" && <CreatorContentLibrary workspace={workspace} projectId={projectId} contents={scopedContents} busy={busy} run={run} onOpenNote={onOpenNote} />}
    {tab === "publish" && <CreatorPublicationWorkspace workspace={workspace} projectId={projectId} contents={scopedContents} busy={busy} run={run} />}
    {tab === "data" && <CreatorDataWorkspace workspace={workspace} contents={scopedContents} publications={publications} busy={busy} run={run} />}
    {tab === "review" && <CreatorReviewWorkspace workspace={workspace} projectId={projectId} busy={busy} run={run} />}
    {!project && <SmallEmpty text="选择一个有效项目后开始创作。" />}
  </div>;
}

function CreatorOverview({ workspace, projectId, contents, publications, publishedContentIds, onTab }: { workspace: WorkspaceSnapshot; projectId: string; contents: WorkspaceSnapshot["creatorContents"]; publications: WorkspaceSnapshot["creatorPublications"]; publishedContentIds: Set<string>; onTab: (tab: "overview" | "content" | "publish" | "data" | "review") => void }) {
  const planned = publications.filter((item) => item.status === "planned"); const published = publications.filter((item) => item.status === "published"); const metrics = workspace.creatorMetrics.filter((item) => publications.some((publication) => publication.id === item.publicationId));
  const latest = [...contents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5); const goalProgress = Math.min(100, publishedContentIds.size);
  return <div className="creator-overview">
    <section className="creator-kpis"><article><span>百日内容计划</span><strong>{publishedContentIds.size}<small> / 100 期</small></strong><div className="progress"><i style={{ width: `${goalProgress}%` }} /></div></article><article><span>当前内容库存</span><strong>{contents.length}<small> 条</small></strong><p>待写 {contents.filter((item) => item.stage === "idea").length} · 写作中 {contents.filter((item) => item.stage === "drafting").length} · 已完稿 {contents.filter((item) => item.stage === "ready").length}</p></article><article><span>平台发布版本</span><strong>{published.length}<small> 已发布</small></strong><p>抖音 {published.filter((item) => item.platform === "douyin").length} · 小红书 {published.filter((item) => item.platform === "xiaohongshu").length}</p></article><article><span>待推进</span><strong>{planned.length}<small> 个计划</small></strong><p>{metrics.length} 份手动数据快照</p></article></section>
    <div className="creator-overview-grid"><section className="creator-panel"><header><div><span className="eyebrow">CONTENT INVENTORY</span><h2>内容库存</h2></div><button onClick={() => onTab("content")}>管理全部内容</button></header><div className="creator-stage-row">{(["idea", "drafting", "ready", "published"] as CreatorStage[]).map((stage) => <article key={stage}><strong>{contents.filter((item) => item.stage === stage).length}</strong><span>{CREATOR_STAGE_LABEL[stage]}</span></article>)}</div></section><section className="creator-panel creator-attention"><header><div><span className="eyebrow">NEXT STEP</span><h2>需要关注</h2></div></header><p><b>{contents.filter((item) => !item.manuscriptNoteId).length}</b> 条内容尚未关联母内容笔记</p><p><b>{contents.filter((item) => item.stage === "ready" && !publications.some((publication) => publication.contentId === item.id)).length}</b> 篇完稿尚未建立发布版本</p><p><b>{published.filter((item) => !workspace.creatorMetrics.some((metric) => metric.publicationId === item.id)).length}</b> 个已发布版本还没有数据</p></section></div>
    <section className="creator-panel creator-recent"><header><div><span className="eyebrow">RECENT CONTENT</span><h2>最近内容</h2></div><button onClick={() => onTab("review")}>进入周复盘</button></header>{latest.length ? <div className="creator-table"><div className="creator-table-head"><span>内容</span><span>创作状态</span><span>平台版本</span><span>下一步</span></div>{latest.map((item) => { const versions = publications.filter((publication) => publication.contentId === item.id); return <div key={item.id}><span><strong>{item.title}</strong><small>{item.series || item.theme || `项目 ${projectId.slice(-5)}`}</small></span><span>{CREATOR_STAGE_LABEL[item.stage]}</span><span>{versions.length ? versions.map((version) => CREATOR_PLATFORM_LABEL[version.platform]).join(" / ") : "尚未创建"}</span><span>{item.stage === "idea" ? "关联笔记并开始写作" : item.stage === "ready" ? "建立平台发布版本" : versions.some((version) => version.status === "published") ? "记录数据并复盘" : "继续完善内容"}</span></div>; })}</div> : <SmallEmpty text="先到内容库录入第一条真实选题。" />}</section>
  </div>;
}

function CreatorContentLibrary({ workspace, projectId, contents, busy, run, onOpenNote }: { workspace: WorkspaceSnapshot; projectId: string; contents: WorkspaceSnapshot["creatorContents"]; busy: boolean; run: Run; onOpenNote: (projectId: string, noteId: string) => void }) {
  const [editingId, setEditingId] = useState<string | null>(null); const editing = workspace.creatorContents.find((item) => item.id === editingId);
  const [title, setTitle] = useState(""); const [series, setSeries] = useState(""); const [theme, setTheme] = useState(""); const [stage, setStage] = useState<CreatorStage>("idea"); const [sequenceNo, setSequenceNo] = useState(""); const [manuscriptNoteId, setManuscriptNoteId] = useState(""); const [materialNoteIds, setMaterialNoteIds] = useState<string[]>([]);
  const notes = workspace.notes.filter((item) => item.projectId === projectId && item.kind === "document");
  function edit(content?: typeof editing) { setEditingId(content?.id ?? null); setTitle(content?.title ?? ""); setSeries(content?.series ?? ""); setTheme(content?.theme ?? ""); setStage(content?.stage ?? "idea"); setSequenceNo(content?.sequenceNo == null ? "" : String(content.sequenceNo)); setManuscriptNoteId(content?.manuscriptNoteId ?? ""); setMaterialNoteIds(content?.materialNoteIds ?? []); }
  function submit(event: FormEvent) { event.preventDefault(); void run((token) => repository.saveCreatorContent(token, { contentId: editingId, projectId, title, series: series || null, theme: theme || null, stage, sequenceNo: sequenceNo ? Number(sequenceNo) : null, manuscriptNoteId: manuscriptNoteId || null, materialNoteIds }), () => edit(), editingId ? "内容已更新" : "选题已进入内容库"); }
  return <div className="creator-library"><form className="creator-panel creator-form" onSubmit={submit}><span className="eyebrow">CONTENT RECORD</span><h2>{editingId ? "编辑内容" : "录入真实选题"}</h2><label>内容标题<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="这条内容要解决什么真实问题？" /></label><div className="form-row"><label>系列<input value={series} onChange={(event) => setSeries(event.target.value)} placeholder="可选" /></label><label>主题<input value={theme} onChange={(event) => setTheme(event.target.value)} placeholder="可选" /></label></div><div className="form-row"><label>当前状态<select value={stage} onChange={(event) => setStage(event.target.value as CreatorStage)}>{Object.entries(CREATOR_STAGE_LABEL).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><label>百日计划期数<input type="number" min="1" value={sequenceNo} onChange={(event) => setSequenceNo(event.target.value)} placeholder="可选" /></label></div><label>母内容笔记<select value={manuscriptNoteId} onChange={(event) => setManuscriptNoteId(event.target.value)}><option value="">暂不关联</option>{notes.map((note) => <option key={note.id} value={note.id}>{note.title}</option>)}</select></label><label>素材笔记<div className="creator-note-picker">{notes.filter((note) => note.id !== manuscriptNoteId).map((note) => <button type="button" className={materialNoteIds.includes(note.id) ? "selected" : ""} onClick={() => setMaterialNoteIds(toggleReviewSource(materialNoteIds, note.id))} key={note.id}>{note.title}</button>)}</div></label><footer><button type="button" onClick={() => edit()}>清空</button><button className="primary" disabled={busy || !title.trim()}>{editingId ? "保存修改" : "加入内容库"}</button></footer></form><section className="creator-panel creator-content-list"><header><div><span className="eyebrow">OBSIDIAN CONTENT</span><h2>内容库</h2></div><span>{contents.length} 条</span></header>{contents.length ? contents.map((item) => <article key={item.id}><div><small>{item.sequenceNo ? `第 ${item.sequenceNo} 期` : "未编号"} · {CREATOR_STAGE_LABEL[item.stage]}</small><h3>{item.title}</h3><p>{item.series || "未设置系列"}{item.theme ? ` · ${item.theme}` : ""}</p></div><div className="creator-content-actions">{item.manuscriptNoteId ? <button onClick={() => onOpenNote(projectId, item.manuscriptNoteId!)}>打开母内容笔记</button> : <span>未关联母内容</span>}<button onClick={() => edit(item)}>编辑</button></div></article>) : <SmallEmpty text="这里不放演示数据。录入你的第一条真实选题开始闭环。" />}</section></div>;
}

function CreatorPublicationWorkspace({ workspace, projectId, contents, busy, run }: { workspace: WorkspaceSnapshot; projectId: string; contents: WorkspaceSnapshot["creatorContents"]; busy: boolean; run: Run }) {
  const [contentId, setContentId] = useState(contents[0]?.id ?? ""); const [platform, setPlatform] = useState<CreatorPlatform>("douyin"); const existing = workspace.creatorPublications.find((item) => item.contentId === contentId && item.platform === platform);
  useEffect(() => { if (!contents.some((item) => item.id === contentId)) setContentId(contents[0]?.id ?? ""); }, [projectId, contents.length]);
  return <div className="creator-publish"><section className="creator-panel creator-publication-list"><header><div><span className="eyebrow">MOTHER CONTENT</span><h2>选择母内容</h2></div></header>{contents.map((content) => { const versions = workspace.creatorPublications.filter((item) => item.contentId === content.id); return <button className={content.id === contentId ? "active" : ""} onClick={() => setContentId(content.id)} key={content.id}><strong>{content.title}</strong><small>{CREATOR_STAGE_LABEL[content.stage]} · {versions.length ? versions.map((item) => `${CREATOR_PLATFORM_LABEL[item.platform]}${item.status === "published" ? "已发" : "待发"}`).join(" / ") : "尚无平台版本"}</small></button>; })}{!contents.length && <SmallEmpty text="内容库为空，请先录入选题。" />}</section><section className="creator-panel creator-platform-editor"><nav>{(["douyin", "xiaohongshu"] as CreatorPlatform[]).map((item) => <button className={platform === item ? "active" : ""} onClick={() => setPlatform(item)} key={item}>{CREATOR_PLATFORM_LABEL[item]}</button>)}</nav>{contentId ? <CreatorPublicationEditor key={`${contentId}:${platform}:${existing?.updatedAt ?? "new"}`} contentId={contentId} platform={platform} existing={existing} busy={busy} run={run} /> : <SmallEmpty text="选择母内容后分别维护两个平台版本。" />}</section></div>;
}

function CreatorPublicationEditor({ contentId, platform, existing, busy, run }: { contentId: string; platform: CreatorPlatform; existing?: WorkspaceSnapshot["creatorPublications"][number]; busy: boolean; run: Run }) {
  const [status, setStatus] = useState<"planned" | "published">(existing?.status ?? "planned"); const [title, setTitle] = useState(existing?.title ?? ""); const [copy, setCopy] = useState(existing?.copy ?? ""); const [tags, setTags] = useState(existing?.tags.join(" ") ?? ""); const [plannedDate, setPlannedDate] = useState(existing?.plannedDate ?? ""); const [publishedAt, setPublishedAt] = useState(existing?.publishedAt ? toLocalDateTime(existing.publishedAt) : ""); const [url, setUrl] = useState(existing?.url ?? "");
  function submit(event: FormEvent) { event.preventDefault(); void run((token) => repository.saveCreatorPublication(token, { publicationId: existing?.id ?? null, contentId, platform, status, title, copy, tags: tags.split(/[\s,，#]+/).filter(Boolean), plannedDate: plannedDate || null, publishedAt: status === "published" && publishedAt ? new Date(publishedAt).toISOString() : null, url: status === "published" ? url || null : null }), undefined, `${CREATOR_PLATFORM_LABEL[platform]}版本已保存`); }
  return <form onSubmit={submit}><header><div><span className="eyebrow">PLATFORM VERSION</span><h2>{CREATOR_PLATFORM_LABEL[platform]}版本</h2><p>两个平台独立维护标题、文案、标签和发布时间，不互相覆盖。</p></div><label>状态<select value={status} onChange={(event) => { const next = event.target.value as "planned" | "published"; setStatus(next); if (next === "published" && !publishedAt) setPublishedAt(toLocalDateTime(new Date().toISOString())); }}><option value="planned">待发布</option><option value="published">已发布</option></select></label></header><label>平台标题<input value={title} onChange={(event) => setTitle(event.target.value)} /></label><label>发布文案<textarea value={copy} onChange={(event) => setCopy(event.target.value)} placeholder="填写最终发布版本，不自动从另一平台复制" /></label><label>标签<input value={tags} onChange={(event) => setTags(event.target.value)} placeholder="用空格分隔" /></label><div className="form-row"><label>计划日期<input type="date" value={plannedDate} onChange={(event) => setPlannedDate(event.target.value)} /></label>{status === "published" && <label>实际发布时间<input type="datetime-local" value={publishedAt} onChange={(event) => setPublishedAt(event.target.value)} /></label>}</div>{status === "published" && <label>发布链接<input type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://" /></label>}<button className="primary" disabled={busy || !title.trim() || !copy.trim() || (status === "published" && !publishedAt)}>保存平台版本</button></form>;
}

function CreatorDataWorkspace({ workspace, contents, publications, busy, run }: { workspace: WorkspaceSnapshot; contents: WorkspaceSnapshot["creatorContents"]; publications: WorkspaceSnapshot["creatorPublications"]; busy: boolean; run: Run }) {
  const published = publications.filter((item) => item.status === "published"); const [publicationId, setPublicationId] = useState(published[0]?.id ?? ""); const [capturedDate, setCapturedDate] = useState(localDateKey()); const [values, setValues] = useState<Record<string, string>>({ views: "", likes: "", comments: "", favorites: "", shares: "", followersGained: "" });
  const metrics = workspace.creatorMetrics.filter((item) => publications.some((publication) => publication.id === item.publicationId)).sort((a, b) => b.capturedDate.localeCompare(a.capturedDate));
  useEffect(() => { if (!published.some((item) => item.id === publicationId)) setPublicationId(published[0]?.id ?? ""); }, [published.length]);
  function submit(event: FormEvent) { event.preventDefault(); const number = (key: string) => values[key] === "" ? null : Number(values[key]); void run((token) => repository.saveCreatorMetric(token, { metricId: null, publicationId, capturedDate, views: number("views"), likes: number("likes"), comments: number("comments"), favorites: number("favorites"), shares: number("shares"), followersGained: number("followersGained") }), () => setValues({ views: "", likes: "", comments: "", favorites: "", shares: "", followersGained: "" }), "平台数据已记录"); }
  return <div className="creator-data"><form className="creator-panel creator-form" onSubmit={submit}><span className="eyebrow">MANUAL METRICS</span><h2>记录平台数据</h2><p>首版纯手动录入；每个平台、每个日期各保存一份快照。</p><label>已发布版本<select value={publicationId} onChange={(event) => setPublicationId(event.target.value)}><option value="">选择发布版本</option>{published.map((item) => <option value={item.id} key={item.id}>{CREATOR_PLATFORM_LABEL[item.platform]} · {contents.find((content) => content.id === item.contentId)?.title}</option>)}</select></label><label>数据日期<input type="date" value={capturedDate} onChange={(event) => setCapturedDate(event.target.value)} /></label><div className="creator-metric-inputs">{[["views", "播放/阅读"], ["likes", "点赞"], ["comments", "评论"], ["favorites", "收藏"], ["shares", "分享"], ["followersGained", "新增粉丝"]].map(([key, label]) => <label key={key}>{label}<input type="number" min={key === "followersGained" ? undefined : 0} value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} /></label>)}</div><button className="primary" disabled={busy || !publicationId || Object.values(values).every((item) => item === "")}>保存数据快照</button></form><section className="creator-panel creator-data-history"><header><div><span className="eyebrow">DATA HISTORY</span><h2>数据快照</h2></div><span>{metrics.length} 份</span></header>{metrics.length ? metrics.map((metric) => { const publication = workspace.creatorPublications.find((item) => item.id === metric.publicationId); const content = contents.find((item) => item.id === publication?.contentId); return <article key={metric.id}><header><div><strong>{content?.title ?? "内容缺失"}</strong><small>{publication ? CREATOR_PLATFORM_LABEL[publication.platform] : "平台缺失"} · {metric.capturedDate}</small></div><b>{metric.views ?? "—"}<small> 播放/阅读</small></b></header><div><span>赞 {metric.likes ?? "—"}</span><span>评 {metric.comments ?? "—"}</span><span>藏 {metric.favorites ?? "—"}</span><span>转 {metric.shares ?? "—"}</span><span>涨粉 {metric.followersGained ?? "—"}</span></div></article>; }) : <SmallEmpty text="发布后录入第一份真实数据快照。" />}</section></div>;
}

function CreatorReviewWorkspace({ workspace, projectId, busy, run }: { workspace: WorkspaceSnapshot; projectId: string; busy: boolean; run: Run }) {
  const initialWeek = creatorWeekBounds(localDateKey()); const [weekStart, setWeekStart] = useState(initialWeek.start); const week = creatorWeekBounds(weekStart); const existing = workspace.creatorWeeklyReviews.find((item) => item.projectId === projectId && item.weekStart === week.start); const [answers, setAnswers] = useState(existing?.answers ?? ["", "", "", ""]); const [metricIds, setMetricIds] = useState(existing?.sourceMetricIds ?? []); const [actionIds, setActionIds] = useState(existing?.nextActionIds ?? []); const [quickAction, setQuickAction] = useState("");
  const contentIds = new Set(workspace.creatorContents.filter((item) => item.projectId === projectId).map((item) => item.id)); const publicationIds = new Set(workspace.creatorPublications.filter((item) => contentIds.has(item.contentId)).map((item) => item.id)); const eligibleMetrics = workspace.creatorMetrics.filter((item) => publicationIds.has(item.publicationId) && item.capturedDate >= week.start && item.capturedDate <= week.end); const actions = workspace.actions.filter((item) => item.projectId === projectId && item.status !== "cancelled");
  useEffect(() => { setAnswers(existing?.answers ?? ["", "", "", ""]); setMetricIds(existing?.sourceMetricIds ?? []); setActionIds(existing?.nextActionIds ?? []); }, [projectId, week.start, existing?.updatedAt]);
  const selected = eligibleMetrics.filter((item) => metricIds.includes(item.id)); const total = (key: "views" | "likes" | "comments" | "favorites" | "shares" | "followersGained") => selected.reduce((sum, item) => sum + (item[key] ?? 0), 0);
  function save() { void run((token) => repository.saveCreatorWeeklyReview(token, { reviewId: existing?.id ?? null, projectId, weekStart: week.start, weekEnd: week.end, status: existing?.status ?? "draft", answers, sourceMetricIds: metricIds, nextActionIds: actionIds }), undefined, existing ? "周复盘已更新" : "周复盘已创建"); }
  function createAction() { if (!quickAction.trim()) return; void run((token) => repository.createAction(token, { projectId, goalId: null, title: quickAction, sourceNoteIds: [] }), (next) => { const created = [...next.actions].reverse().find((item) => item.projectId === projectId && item.title === quickAction.trim()); if (created) setActionIds((current) => [...new Set([...current, created.id])]); setQuickAction(""); }, "下周行动已创建并关联"); }
  return <div className="creator-review"><header className="creator-review-head"><div><span className="eyebrow">MANUAL WEEKLY REVIEW</span><h2>周度分析</h2><p>用自然周的数据做证据，复盘结论必须落到已有或新建行动。</p></div><label>所在周<input type="date" value={weekStart} onChange={(event) => setWeekStart(creatorWeekBounds(event.target.value).start)} /></label><span className={`journal-status ${existing?.status ?? "empty"}`}>{existing?.status === "completed" ? "已完成" : existing ? "草稿" : "未创建"}</span></header><section className="creator-review-facts"><Fact label="数据快照" value={`${selected.length} / ${eligibleMetrics.length} 份`} /><Fact label="播放/阅读" value={String(total("views"))} /><Fact label="互动" value={String(total("likes") + total("comments") + total("favorites") + total("shares"))} /><Fact label="新增粉丝" value={String(total("followersGained"))} /></section><div className="creator-review-grid"><section className="creator-panel creator-review-prompts">{CREATOR_REVIEW_PROMPTS.map((prompt, index) => <label key={prompt}><span><b>{String(index + 1).padStart(2, "0")}</b>{prompt}</span><textarea value={answers[index]} onChange={(event) => setAnswers(answers.map((item, position) => position === index ? event.target.value : item))} placeholder="基于本周真实记录手动填写…" /></label>)}<footer><button disabled={busy} onClick={save}>{existing ? "保存修改" : "创建周复盘"}</button><button className="primary" disabled={busy || !existing} onClick={() => void run((token) => repository.saveCreatorWeeklyReview(token, { reviewId: existing!.id, projectId, weekStart: week.start, weekEnd: week.end, status: existing!.status === "completed" ? "draft" : "completed", answers, sourceMetricIds: metricIds, nextActionIds: actionIds }), undefined, existing?.status === "completed" ? "复盘已重新打开" : "复盘已完成")}>{existing?.status === "completed" ? "重新打开" : "标记完成"}</button></footer></section><aside className="creator-review-sources"><section className="creator-panel"><h3>本周数据证据</h3>{eligibleMetrics.map((metric) => { const publication = workspace.creatorPublications.find((item) => item.id === metric.publicationId); const content = workspace.creatorContents.find((item) => item.id === publication?.contentId); return <button className={metricIds.includes(metric.id) ? "selected" : ""} onClick={() => setMetricIds(toggleReviewSource(metricIds, metric.id))} key={metric.id}><strong>{content?.title}</strong><small>{publication && CREATOR_PLATFORM_LABEL[publication.platform]} · {metric.capturedDate} · {metric.views ?? "—"} 播放/阅读</small></button>; })}{!eligibleMetrics.length && <SmallEmpty text="本周暂无平台数据，可先完成发布与录入。" />}</section><section className="creator-panel"><h3>下周行动</h3><div className="creator-quick-action"><input value={quickAction} onChange={(event) => setQuickAction(event.target.value)} placeholder="新建一项可执行行动" /><button disabled={busy || !quickAction.trim()} onClick={createAction}>＋</button></div>{actions.map((action) => <button className={actionIds.includes(action.id) ? "selected" : ""} onClick={() => setActionIds(toggleReviewSource(actionIds, action.id))} key={action.id}><strong>{action.title}</strong><small>{action.status === "completed" ? "已完成" : action.plannedDate || "未排期"}</small></button>)}</section></aside></div></div>;
}

function creatorWeekBounds(dateKey: string) { const date = new Date(`${dateKey}T12:00:00`); const monday = new Date(date); monday.setDate(date.getDate() - ((date.getDay() + 6) % 7)); const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6); const key = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`; return { start: key(monday), end: key(sunday) }; }

const EXAM_MODULES = ["资料分析", "判断推理", "数量关系", "言语理解", "政治理论", "科学推理", "常识判断", "申论"];
const EXAM_REVIEW_PROMPTS = ["本周期完成了哪些有效训练？", "正确率、速度和错题暴露了什么？", "当前阶段最大的阻塞是什么？", "下一周期只推进哪些行动？"];
const EXAM_MODE_LABEL = { standard: "标准模式", busy: "忙碌模式", minimum: "最低模式", launch: "5分钟启动" } as const;

function ExamStudioWorkspace({ workspace, busy, run, onCreateProject }: { workspace: WorkspaceSnapshot; busy: boolean; run: Run; onCreateProject: () => void }) {
  const projects=workspace.projects.filter((item)=>item.status!=="archived"); const [projectId,setProjectId]=useState(workspace.examCampaigns[0]?.projectId??projects[0]?.id??""); const campaign=workspace.examCampaigns.find((item)=>item.projectId===projectId); const [tab,setTab]=useState<"overview"|"phases"|"training"|"modules"|"mistakes"|"mock">("overview");
  if(!projects.length)return <EmptyWorkspace onCreate={onCreateProject}/>;
  return <div className="exam-studio"><header className="exam-header"><div className="exam-mark">⚑</div><div><span className="eyebrow">EXAM BATTLE ROOM</span><h1>上岸作战室</h1><p>只用真实训练推进阶段；任务、实际时间、错题与复盘一次写回。</p></div><label>备考项目<select value={projectId} onChange={(event)=>setProjectId(event.target.value)}>{projects.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label></header>
    {!campaign?<ExamCampaignSetup workspace={workspace} projectId={projectId} busy={busy} run={run}/>:<><nav className="exam-tabs">{([['overview','战况总览'],['phases','阶段计划'],['training','今日训练'],['modules','模块地图'],['mistakes','错题中心'],['mock','模考复盘']] as const).map(([value,label])=><button className={tab===value?"active":""} onClick={()=>setTab(value)} key={value}>{label}</button>)}</nav>{tab==='overview'&&<ExamOverview workspace={workspace} campaign={campaign} onTab={setTab}/>} {tab==='phases'&&<ExamPhaseWorkspace workspace={workspace} campaignId={campaign.id} busy={busy} run={run}/>} {tab==='training'&&<ExamTrainingWorkspace workspace={workspace} campaign={campaign} busy={busy} run={run}/>} {tab==='modules'&&<ExamModuleWorkspace workspace={workspace} campaignId={campaign.id}/>} {tab==='mistakes'&&<ExamMistakeWorkspace workspace={workspace} campaignId={campaign.id} busy={busy} run={run}/>} {tab==='mock'&&<ExamMockReviewWorkspace workspace={workspace} campaign={campaign} busy={busy} run={run}/>}</>}
  </div>;
}

function ExamCampaignSetup({workspace,projectId,busy,run}:{workspace:WorkspaceSnapshot;projectId:string;busy:boolean;run:Run}){const [examName,setExamName]=useState("2027 广东省考");const [examDate,setExamDate]=useState("");const [phase,setPhase]=useState("恢复启动");const [module,setModule]=useState("资料分析");const [goalId,setGoalId]=useState("");const goals=workspace.goals.filter((item)=>item.projectId===projectId&&item.status==='active');return <section className="exam-setup"><span className="eyebrow">START WITH FACTS</span><h2>建立真实备考基线</h2><p>考试日期未知时留空。第一条有效训练会自动成为 D1，不继承历史演示进度。</p><div className="exam-form-grid"><label>目标考试<input value={examName} onChange={(e)=>setExamName(e.target.value)}/></label><label>官方考试日期<input type="date" value={examDate} onChange={(e)=>setExamDate(e.target.value)}/></label><label>关联全局目标<select value={goalId} onChange={(e)=>setGoalId(e.target.value)}><option value="">暂不关联</option>{goals.map((item)=><option value={item.id} key={item.id}>{item.title}</option>)}</select></label><label>当前阶段<input value={phase} onChange={(e)=>setPhase(e.target.value)}/></label><label>当前主攻<select value={module} onChange={(e)=>setModule(e.target.value)}>{EXAM_MODULES.map((item)=><option key={item}>{item}</option>)}</select></label></div><button className="primary" disabled={busy||!examName.trim()||!phase.trim()||!module.trim()} onClick={()=>void run((token)=>repository.saveExamCampaign(token,{campaignId:null,projectId,goalId:goalId||null,examName,examDate:examDate||null,currentPhase:phase,primaryModule:module,status:'active'}),undefined,'上岸作战室已建立')}>建立作战室</button></section>}

function ExamOverview({workspace,campaign,onTab}:{workspace:WorkspaceSnapshot;campaign:WorkspaceSnapshot['examCampaigns'][number];onTab:(tab:'overview'|'phases'|'training'|'modules'|'mistakes'|'mock')=>void}){const trainings=workspace.examTrainings.filter((i)=>i.campaignId===campaign.id);const effective=trainings.filter((i)=>i.mode!=='launch');const minutes=effective.reduce((sum,i)=>sum+i.durationMinutes,0);const questions=effective.reduce((sum,i)=>sum+i.questionCount,0);const correct=effective.reduce((sum,i)=>sum+i.correctCount,0);const days=new Set(effective.map((i)=>i.date)).size;const diagnoses=workspace.examMockExams.filter((i)=>i.campaignId===campaign.id).length;const pending=workspace.examMistakes.filter((i)=>i.campaignId===campaign.id&&i.status!=='mastered').length;return <div className="exam-overview"><section className="exam-kpis"><article><span>目标考试</span><strong>{campaign.examName}</strong><p>{campaign.examDate||'考试日期等待官方公布'}</p></article><article><span>当前阶段</span><strong>{campaign.currentPhase}</strong><p>D1 {campaign.d1Date||'等待第一次有效训练'}</p></article><article><span>当前主攻</span><strong>{campaign.primaryModule}</strong><p>一次只推进一个主模块</p></article><article><span>真实基线</span><strong>{questions?`${Math.round(correct/questions*100)}%`:'待建立'}</strong><p>{questions} 题 · {Math.round(minutes/60*10)/10} 小时</p></article></section><div className="exam-dashboard"><section className="exam-panel"><header><div><span className="eyebrow">PHASE ROUTE</span><h2>备考阶段路线</h2></div><button onClick={()=>onTab('phases')}>查看计划</button></header><div className="exam-route">{workspace.examPhasePlans.filter((i)=>i.campaignId===campaign.id).sort((a,b)=>a.sortOrder-b.sortOrder).map((item)=><article className={item.status} key={item.id}><b>{item.name}</b><span>{item.primaryModule}</span><small>{item.status==='active'?'当前阶段':item.status==='completed'?'已完成':'等待进入'}</small></article>)}</div></section><section className="exam-panel exam-gate"><header><div><span className="eyebrow">RECOVERY GATE</span><h2>恢复阶段门槛</h2></div></header><p><b>{days}</b> / 5 个学习日</p><p><b>{Math.round(minutes/60*10)/10}</b> / 12 小时</p><p><b>{effective.filter((i)=>i.module==='资料分析').reduce((s,i)=>s+i.questionCount,0)}</b> / 60 道资料分析题</p><p><b>{diagnoses}</b> / 2 次诊断</p></section></div><section className="exam-panel exam-next"><header><div><span className="eyebrow">NEXT TRAINING</span><h2>下一次训练</h2></div><button className="primary" onClick={()=>onTab('training')}>记录今日训练</button></header><div><strong>{campaign.primaryModule} · 最低模式也可留下真实记录</strong><span>{pending} 道错题待重做 · {trainings.length} 次训练已写回行动与实际时间</span></div></section></div>}

function ExamPhaseWorkspace({workspace,campaignId,busy,run}:{workspace:WorkspaceSnapshot;campaignId:string;busy:boolean;run:Run}){const phases=workspace.examPhasePlans.filter((i)=>i.campaignId===campaignId).sort((a,b)=>a.sortOrder-b.sortOrder);return <section className="exam-page"><header><span className="eyebrow">RELATIVE PHASE PLAN</span><h2>阶段计划</h2><p>日期从真实 D1 推导；可以修改目标和门槛，但不会覆盖历史训练。</p></header><div className="exam-phase-list">{phases.map((phase)=><ExamPhaseEditor key={phase.id} phase={phase} busy={busy} run={run}/>)}</div></section>}
function ExamPhaseEditor({phase,busy,run}:{phase:WorkspaceSnapshot['examPhasePlans'][number];busy:boolean;run:Run}){const [name,setName]=useState(phase.name),[status,setStatus]=useState(phase.status),[module,setModule]=useState(phase.primaryModule),[goal,setGoal]=useState(phase.goal),[entry,setEntry]=useState(phase.entryCriteria),[completion,setCompletion]=useState(phase.completionCriteria),[start,setStart]=useState(phase.startDate??''),[end,setEnd]=useState(phase.endDate??'');return <article className={`exam-phase-card ${status}`}><header><b>PHASE {phase.sortOrder}</b><select value={status} onChange={(e)=>setStatus(e.target.value as typeof status)}><option value="planned">待开始</option><option value="active">进行中</option><option value="completed">已完成</option></select></header><input value={name} onChange={(e)=>setName(e.target.value)} aria-label="阶段名称"/><label>主攻<input value={module} onChange={(e)=>setModule(e.target.value)}/></label><label>阶段目标<textarea value={goal} onChange={(e)=>setGoal(e.target.value)}/></label><label>进入条件<textarea value={entry} onChange={(e)=>setEntry(e.target.value)}/></label><label>完成条件<textarea value={completion} onChange={(e)=>setCompletion(e.target.value)}/></label><div className="form-row"><label>开始<input type="date" value={start} onChange={(e)=>setStart(e.target.value)}/></label><label>结束<input type="date" value={end} onChange={(e)=>setEnd(e.target.value)}/></label></div><button disabled={busy} onClick={()=>void run((token)=>repository.saveExamPhasePlan(token,{phaseId:phase.id,name,status,primaryModule:module,goal,entryCriteria:entry,completionCriteria:completion,startDate:start||null,endDate:end||null}),undefined,'阶段计划已保存')}>保存阶段</button></article>}

function ExamTrainingWorkspace({workspace,campaign,busy,run}:{workspace:WorkspaceSnapshot;campaign:WorkspaceSnapshot['examCampaigns'][number];busy:boolean;run:Run}){const [date,setDate]=useState(localDateKey()),[module,setModule]=useState(campaign.primaryModule),[submodule,setSubmodule]=useState(''),[mode,setMode]=useState<'standard'|'busy'|'minimum'|'launch'>('minimum'),[duration,setDuration]=useState('30'),[questions,setQuestions]=useState('5'),[correct,setCorrect]=useState(''),[reviewed,setReviewed]=useState('1'),[bottleneck,setBottleneck]=useState(''),[noteId,setNoteId]=useState('');const notes=workspace.notes.filter((i)=>i.projectId===campaign.projectId&&i.kind==='document');function changeMode(next:typeof mode){setMode(next);setDuration(next==='standard'?'180':next==='busy'?'90':next==='minimum'?'30':'5');if(next==='launch')setQuestions('1');}function save(){void run((token)=>repository.recordExamTraining(token,{campaignId:campaign.id,date,module,submodule:submodule||null,mode,durationMinutes:Number(duration),questionCount:Number(questions),correctCount:Number(correct||0),reviewedMistakeCount:Number(reviewed||0),bottleneck:bottleneck||null,noteId:noteId||null}),undefined,'训练已完成，并写回行动和实际时间');}const history=[...workspace.examTrainings.filter((i)=>i.campaignId===campaign.id)].sort((a,b)=>b.date.localeCompare(a.date));return <section className="exam-page"><header><span className="eyebrow">TODAY TRAINING</span><h2>今日训练</h2><p>完成、记录、写回，一次训练形成完整闭环。</p></header><div className="exam-training-grid"><section className="exam-panel"><div className="exam-mode-toggle">{(['standard','busy','minimum','launch'] as const).map((item)=><button className={mode===item?'active':''} onClick={()=>changeMode(item)} key={item}>{EXAM_MODE_LABEL[item]}</button>)}</div><div className="exam-form-grid"><label>日期<input type="date" value={date} onChange={(e)=>setDate(e.target.value)}/></label><label>模块<select value={module} onChange={(e)=>setModule(e.target.value)}>{EXAM_MODULES.map((item)=><option key={item}>{item}</option>)}</select></label><label>子模块<input value={submodule} onChange={(e)=>setSubmodule(e.target.value)} placeholder="可选，如逻辑判断"/></label><label>实际时长（分钟）<input type="number" min="1" max="1440" value={duration} onChange={(e)=>setDuration(e.target.value)}/></label><label>总题量<input type="number" min="0" value={questions} onChange={(e)=>setQuestions(e.target.value)}/></label><label>正确题数<input type="number" min="0" value={correct} onChange={(e)=>setCorrect(e.target.value)}/></label><label>深度复盘错题<input type="number" min="0" value={reviewed} onChange={(e)=>setReviewed(e.target.value)}/></label><label>关联备考笔记<select value={noteId} onChange={(e)=>setNoteId(e.target.value)}><option value="">不关联</option>{notes.map((item)=><option value={item.id} key={item.id}>{item.title}</option>)}</select></label></div><label>最大卡点<textarea value={bottleneck} onChange={(e)=>setBottleneck(e.target.value)} placeholder="写清卡在哪里，不写空泛感受"/></label><button className="primary" disabled={busy||!module||Number(duration)<1||Number(correct)>Number(questions)} onClick={save}>完成训练并保存</button></section><section className="exam-panel exam-writeback"><h3>保存后自动写回</h3><p>✓ 新增一项已完成项目行动</p><p>✓ 新增一段手动实际时间</p><p>✓ 更新模块题量、正确率与学习日</p><p>✓ 第一条有效训练确定 D1</p></section></div><section className="exam-panel"><header><h3>最近训练记录</h3><span>{history.length}</span></header>{history.length?<div className="exam-table"><div><b>日期</b><b>模块</b><b>档位</b><b>时长</b><b>题量</b><b>正确率</b></div>{history.map((i)=><div key={i.id}><span>{i.date}</span><span>{i.module}{i.submodule?` · ${i.submodule}`:''}</span><span>{EXAM_MODE_LABEL[i.mode]}</span><span>{i.durationMinutes} 分钟</span><span>{i.questionCount}</span><span>{i.questionCount?`${Math.round(i.correctCount/i.questionCount*100)}%`:'—'}</span></div>)}</div>:<SmallEmpty text="还没有有效训练记录。"/>}</section></section>}

function ExamModuleWorkspace({workspace,campaignId}:{workspace:WorkspaceSnapshot;campaignId:string}){const trainings=workspace.examTrainings.filter((i)=>i.campaignId===campaignId&&i.mode!=='launch');return <section className="exam-page"><header><span className="eyebrow">MODULE MAP</span><h2>模块地图</h2><p>图形推理归入判断推理；没有计划总量时只展示真实题量和正确率。</p></header><div className="exam-module-grid">{EXAM_MODULES.map((module)=>{const records=trainings.filter((i)=>i.module===module);const q=records.reduce((s,i)=>s+i.questionCount,0),c=records.reduce((s,i)=>s+i.correctCount,0),m=records.reduce((s,i)=>s+i.durationMinutes,0);return <article key={module}><header><strong>{module}</strong><span>{records.length?'有记录':'待规划'}</span></header><b>{q?`${Math.round(c/q*100)}%`:'—'}</b><p>{q} 题 · {m} 分钟 · {records.length} 次训练</p>{module==='判断推理'&&<small>包含逻辑判断、图形推理</small>}</article>})}</div></section>}

function ExamMistakeWorkspace({workspace,campaignId,busy,run}:{workspace:WorkspaceSnapshot;campaignId:string;busy:boolean;run:Run}){const trainings=workspace.examTrainings.filter((i)=>i.campaignId===campaignId);const [trainingId,setTrainingId]=useState(trainings[0]?.id??''),[module,setModule]=useState(trainings[0]?.module??'资料分析'),[ref,setRef]=useState(''),[cause,setCause]=useState(''),[method,setMethod]=useState(''),[redo,setRedo]=useState('');const mistakes=workspace.examMistakes.filter((i)=>i.campaignId===campaignId);function save(){void run((token)=>repository.saveExamMistake(token,{mistakeId:null,campaignId,trainingId,module,questionRef:ref,errorCause:cause,correctMethod:method,status:'pending',redoDate:redo||null,noteId:null}),undefined,'错题已进入重做队列');}return <section className="exam-page"><header><span className="eyebrow">MISTAKE CENTER</span><h2>错题中心</h2><p>错题必须回到真实训练，记录错因、正确方法和重做结果。</p></header><div className="exam-training-grid"><section className="exam-panel exam-mistake-form"><label>来源训练<select value={trainingId} onChange={(e)=>{setTrainingId(e.target.value);setModule(trainings.find((i)=>i.id===e.target.value)?.module??module)}}><option value="">选择训练</option>{trainings.map((i)=><option value={i.id} key={i.id}>{i.date} · {i.module}</option>)}</select></label><label>模块<select value={module} onChange={(e)=>setModule(e.target.value)}>{EXAM_MODULES.map((i)=><option key={i}>{i}</option>)}</select></label><label>题目标识<input value={ref} onChange={(e)=>setRef(e.target.value)} placeholder="题册、页码或简短题干"/></label><label>错误原因<textarea value={cause} onChange={(e)=>setCause(e.target.value)}/></label><label>正确方法<textarea value={method} onChange={(e)=>setMethod(e.target.value)}/></label><label>计划重做日期<input type="date" value={redo} onChange={(e)=>setRedo(e.target.value)}/></label><button className="primary" disabled={busy||!trainingId||!ref.trim()||!cause.trim()||!method.trim()} onClick={save}>保存错题</button></section><section className="exam-panel exam-mistake-list"><header><h3>重做队列</h3><span>{mistakes.filter((i)=>i.status!=='mastered').length}</span></header>{mistakes.map((item)=><article key={item.id}><div><strong>{item.questionRef}</strong><small>{item.module} · {item.redoDate||'未排重做日期'}</small><p>{item.errorCause}</p></div><button disabled={busy} onClick={()=>void run((token)=>repository.saveExamMistake(token,{mistakeId:item.id,campaignId:item.campaignId,trainingId:item.trainingId,module:item.module,questionRef:item.questionRef,errorCause:item.errorCause,correctMethod:item.correctMethod,status:item.status==='mastered'?'redo':'mastered',redoDate:item.redoDate,noteId:item.noteId}),undefined,item.status==='mastered'?'错题已重新进入队列':'错题已标记掌握')}>{item.status==='mastered'?'重新练习':'标记掌握'}</button></article>)}{!mistakes.length&&<SmallEmpty text="完成训练后，把最典型的错误收进这里。"/>}</section></div></section>}

function ExamMockReviewWorkspace({workspace,campaign,busy,run}:{workspace:WorkspaceSnapshot;campaign:WorkspaceSnapshot['examCampaigns'][number];busy:boolean;run:Run}){const week=creatorWeekBounds(localDateKey());const [name,setName]=useState('阶段诊断'),[date,setDate]=useState(localDateKey()),[duration,setDuration]=useState('120'),[questions,setQuestions]=useState('20'),[correct,setCorrect]=useState(''),[score,setScore]=useState(''),[summary,setSummary]=useState('');const existing=workspace.examReviews.find((i)=>i.campaignId===campaign.id&&i.scope==='weekly'&&i.periodStart===week.start);const [answers,setAnswers]=useState(existing?.answers??['','','','']),[trainingIds,setTrainingIds]=useState(existing?.sourceTrainingIds??[]),[mistakeIds,setMistakeIds]=useState(existing?.sourceMistakeIds??[]),[mockIds,setMockIds]=useState(existing?.sourceMockExamIds??[]),[actionIds,setActionIds]=useState(existing?.nextActionIds??[]),[quickAction,setQuickAction]=useState('');const trainings=workspace.examTrainings.filter((i)=>i.campaignId===campaign.id&&i.date>=week.start&&i.date<=week.end),mistakes=workspace.examMistakes.filter((i)=>i.campaignId===campaign.id),mocks=workspace.examMockExams.filter((i)=>i.campaignId===campaign.id),actions=workspace.actions.filter((i)=>i.projectId===campaign.projectId&&!['cancelled'].includes(i.status));function saveMock(){void run((token)=>repository.saveExamMockExam(token,{mockExamId:null,campaignId:campaign.id,name,date,durationMinutes:Number(duration),questionCount:Number(questions),correctCount:Number(correct||0),score:score?Number(score):null,sectionSummary:summary,nextActionIds:[]}),undefined,'模考与分项复盘已保存')}function createAction(){const title=quickAction.trim();if(!title)return;void run((token)=>repository.createAction(token,{projectId:campaign.projectId,goalId:campaign.goalId,title,sourceNoteIds:[]}),(next)=>{const created=[...next.actions].reverse().find((i)=>i.projectId===campaign.projectId&&i.title===title);if(created)setActionIds((ids)=>[...new Set([...ids,created.id])]);setQuickAction('')},'复盘行动已创建')}function saveReview(){void run((token)=>repository.saveExamReview(token,{reviewId:existing?.id??null,campaignId:campaign.id,scope:'weekly',periodStart:week.start,periodEnd:week.end,status:'completed',answers,sourceTrainingIds:trainingIds,sourceMistakeIds:mistakeIds,sourceMockExamIds:mockIds,nextActionIds:actionIds}),undefined,'本周备考复盘已完成')}return <section className="exam-page"><header><span className="eyebrow">MOCK EXAM & REVIEW</span><h2>模考复盘</h2><p>先记录结果，再用训练、错题和模考作为证据调整下一周期。</p></header><div className="exam-training-grid"><section className="exam-panel exam-mock-form"><h3>新增模考</h3><div className="exam-form-grid"><label>名称<input value={name} onChange={(e)=>setName(e.target.value)}/></label><label>日期<input type="date" value={date} onChange={(e)=>setDate(e.target.value)}/></label><label>时长<input type="number" value={duration} onChange={(e)=>setDuration(e.target.value)}/></label><label>题量<input type="number" value={questions} onChange={(e)=>setQuestions(e.target.value)}/></label><label>正确题数<input type="number" value={correct} onChange={(e)=>setCorrect(e.target.value)}/></label><label>分数（可选）<input type="number" value={score} onChange={(e)=>setScore(e.target.value)}/></label></div><label>分项表现与调整<textarea value={summary} onChange={(e)=>setSummary(e.target.value)}/></label><button className="primary" disabled={busy||!name.trim()||!summary.trim()||Number(questions)<1||Number(correct)>Number(questions)} onClick={saveMock}>保存模考</button></section><section className="exam-panel"><h3>历史模考</h3>{mocks.map((i)=><article className="exam-mock-item" key={i.id}><strong>{i.name}</strong><span>{i.date} · {i.correctCount}/{i.questionCount} · {i.durationMinutes} 分钟</span><p>{i.sectionSummary}</p></article>)}{!mocks.length&&<SmallEmpty text="还没有模考记录。"/>}</section></div><section className="exam-panel exam-review"><header><div><span className="eyebrow">WEEKLY REVIEW · {week.start} — {week.end}</span><h3>本周复盘</h3></div><span>{existing?.status==='completed'?'已完成':existing?'草稿':'未创建'}</span></header><div className="exam-review-grid"><div>{EXAM_REVIEW_PROMPTS.map((prompt,index)=><label key={prompt}><span><b>{String(index+1).padStart(2,'0')}</b>{prompt}</span><textarea value={answers[index]} onChange={(e)=>setAnswers(answers.map((v,p)=>p===index?e.target.value:v))}/></label>)}<button className="primary" disabled={busy} onClick={saveReview}>{existing?'保存并完成':'创建并完成复盘'}</button></div><aside><ExamEvidence title={`本周训练 · ${trainings.length}`} items={trainings.map((i)=>({id:i.id,title:`${i.date} · ${i.module}`,meta:`${i.questionCount}题 · ${i.durationMinutes}分钟`}))} selected={trainingIds} onToggle={(id)=>setTrainingIds(toggleReviewSource(trainingIds,id))}/><ExamEvidence title={`错题 · ${mistakes.length}`} items={mistakes.map((i)=>({id:i.id,title:i.questionRef,meta:`${i.module} · ${i.status==='mastered'?'已掌握':'待重做'}`}))} selected={mistakeIds} onToggle={(id)=>setMistakeIds(toggleReviewSource(mistakeIds,id))}/><ExamEvidence title={`模考 · ${mocks.length}`} items={mocks.filter((i)=>i.date>=week.start&&i.date<=week.end).map((i)=>({id:i.id,title:i.name,meta:`${i.correctCount}/${i.questionCount}`}))} selected={mockIds} onToggle={(id)=>setMockIds(toggleReviewSource(mockIds,id))}/><section className="exam-evidence"><h4>下一周期行动</h4><div className="creator-quick-action"><input value={quickAction} onChange={(e)=>setQuickAction(e.target.value)} placeholder="新建行动"/><button disabled={busy||!quickAction.trim()} onClick={createAction}>＋</button></div>{actions.map((i)=><button className={actionIds.includes(i.id)?'selected':''} onClick={()=>setActionIds(toggleReviewSource(actionIds,i.id))} key={i.id}><strong>{i.title}</strong><small>{i.status==='completed'?'已完成':i.plannedDate||'未排期'}</small></button>)}</section></aside></div></section></section>}
function ExamEvidence({title,items,selected,onToggle}:{title:string;items:{id:string;title:string;meta:string}[];selected:string[];onToggle:(id:string)=>void}){return <section className="exam-evidence"><h4>{title}</h4>{items.map((i)=><button className={selected.includes(i.id)?'selected':''} onClick={()=>onToggle(i.id)} key={i.id}><strong>{i.title}</strong><small>{i.meta}</small></button>)}{!items.length&&<small>暂无可选证据</small>}</section>}
function toLocalDateTime(value: string) { const date = new Date(value); const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000); return local.toISOString().slice(0, 16); }

export function searchWorkspace(workspace: WorkspaceSnapshot, rawQuery: string): SearchResult[] {
  const query = rawQuery.trim().toLocaleLowerCase("zh-CN");
  if (!query) return [];
  const activeProjectIds = new Set(workspace.projects.filter((project) => project.status !== "archived").map((project) => project.id));
  const projectName = (projectId: string) => workspace.projects.find((project) => project.id === projectId)?.name ?? "未知项目";
  const matches = (...values: Array<string | null | undefined>) => values.some((value) => value?.toLocaleLowerCase("zh-CN").includes(query));
  const excerpt = (value: string, fallback: string) => {
    const normalized = value.replace(/\s+/g, " ").trim();
    if (!normalized) return fallback;
    const index = normalized.toLocaleLowerCase("zh-CN").indexOf(query);
    const start = Math.max(0, index - 28);
    return `${start > 0 ? "…" : ""}${normalized.slice(start, start + 90)}${start + 90 < normalized.length ? "…" : ""}`;
  };
  const results: SearchResult[] = [];
  workspace.projects.filter((project) => project.status !== "archived" && matches(project.name, project.description)).forEach((project) => results.push({ id: project.id, projectId: project.id, tab: "notes", kind: "项目", title: project.name, excerpt: excerpt(project.description, "项目工作区") }));
  workspace.notes.filter((note) => activeProjectIds.has(note.projectId) && matches(note.title, note.content)).forEach((note) => results.push({ id: note.id, projectId: note.projectId, tab: "notes", noteId: note.id, kind: note.kind === "folder" ? "文件夹" : "笔记", title: note.title, excerpt: excerpt(note.content, projectName(note.projectId)) }));
  workspace.goals.filter((goal) => activeProjectIds.has(goal.projectId) && matches(goal.title, goal.unit)).forEach((goal) => results.push({ id: goal.id, projectId: goal.projectId, tab: "goals", kind: "目标", title: goal.title, excerpt: `${projectName(goal.projectId)} · ${goal.status}` }));
  workspace.actions.filter((action) => activeProjectIds.has(action.projectId) && matches(action.title)).forEach((action) => results.push({ id: action.id, projectId: action.projectId, tab: "actions", kind: "行动", title: action.title, excerpt: `${projectName(action.projectId)} · ${action.status}` }));
  return results.slice(0, 100);
}

function StorageSettingsModal({ desktop, busy, execute, confirmDiscard, onReload, onClose }: { desktop: boolean; busy: boolean; execute: ExecuteStorage; confirmDiscard: () => boolean; onReload: () => Promise<boolean>; onClose: () => void }) {
  const [status, setStatus] = useState<StorageStatus | null>(null);
  const [selectedPath, setSelectedPath] = useState("");
  const [preview, setPreview] = useState<MigrationSummary | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const statusRequestedRef = useRef(false);
  const visibility = storageActionVisibility(status, preview, desktop);
  const cleanupPending = status?.state === "vaultActiveCleanupPending";

  useEffect(() => {
    if (!desktop || statusRequestedRef.current) return;
    statusRequestedRef.current = true;
    execute(storageSettingsApi.status).then((next) => { if (next) setStatus(next); }).catch((reason: unknown) => setError(errorMessage(reason)));
  }, []);

  async function chooseAndPreview() {
    setError(""); setMessage("");
    try {
      const result = await execute(async () => {
        const vaultPath = await storageSettingsApi.chooseDirectory();
        if (!vaultPath) return null;
        return { vaultPath, summary: await storageSettingsApi.preview(vaultPath) };
      });
      if (!result) return;
      setSelectedPath(result.vaultPath); setPreview(result.summary);
      setMessage(result.summary.conflicts.length ? "预检发现冲突，请处理后重新选择并预检。" : "预检完成，可以确认迁移。此时尚未写入 Vault。");
    } catch (reason) { setError(errorMessage(reason)); }
  }

  async function applyMigrationResult(result: StorageMigrationResult) {
    const outcome = migrationResultOutcome(result);
    setStatus(result.status);
    if (outcome.mustRepreview) {
      setSelectedPath("");
      setPreview(null);
    } else {
      setPreview(outcome.cleanupPending ? null : result.summary ?? preview);
    }
    setMessage(outcome.message);
    if (outcome.shouldReload && await onReload()) onClose();
  }

  async function reconcileWriteFailure(reason: unknown) {
    setError(errorMessage(reason));
    try {
      const refreshed = await execute(storageSettingsApi.status);
      if (!refreshed) return;
      const outcome = writeFailureRefreshOutcome(refreshed);
      setStatus(refreshed);
      setMessage(outcome.message);
      if (outcome.mustRepreview) {
        setSelectedPath("");
        setPreview(null);
      } else if (outcome.cleanupPending) {
        setPreview(null);
      }
      if (outcome.shouldReload && await onReload()) onClose();
    } catch {
      // Best effort only: a failed status read must never trigger an automatic write retry.
    }
  }

  async function startMigration() {
    if (!status || !selectedPath || !visibility.startMigration) return;
    if (!confirmDiscard()) return;
    if (!window.confirm(`即将把当前 LifeOS 工作区迁移到：\n${selectedPath}\n\n迁移会写入所列文件。确定开始吗？`)) return;
    setError(""); setMessage("");
    try {
      const result = await execute(() => storageSettingsApi.start(status.connectionGeneration, selectedPath));
      if (!result) return;
      await applyMigrationResult(result);
    } catch (reason) { await reconcileWriteFailure(reason); }
  }

  async function resumeMigration() {
    const transactionId = status?.transactionId;
    if (!transactionId || !visibility.resume || !confirmDiscard()) return;
    if (!window.confirm("继续上次未完成的存储迁移吗？")) return;
    setError(""); setMessage("");
    try {
      const result = await execute(() => storageSettingsApi.resume(transactionId));
      if (!result) return;
      await applyMigrationResult(result);
    } catch (reason) { await reconcileWriteFailure(reason); }
  }

  async function rollbackMigration() {
    const transactionId = status?.transactionId;
    if (!transactionId || !visibility.rollback || !confirmDiscard()) return;
    if (!window.confirm("回滚会撤销上次未完成的迁移并恢复迁移前的存储状态。确定回滚吗？")) return;
    setError(""); setMessage("");
    try {
      const next = await execute(() => storageSettingsApi.rollback(transactionId));
      if (!next) return;
      setStatus(next); setPreview(null); setMessage(next.message);
      if (await onReload()) onClose();
    } catch (reason) { await reconcileWriteFailure(reason); }
  }

  return <div className="dialog-backdrop" role="presentation"><section className="dialog storage-dialog" role="dialog" aria-modal="true" aria-labelledby="storage-settings-title"><button type="button" className="dialog-close" disabled={busy || cleanupPending} title={cleanupPending ? "请先继续迁移，完成旧存储清理" : undefined} onClick={onClose}>×</button><span className="eyebrow">LOCAL STORAGE</span><h2 id="storage-settings-title">存储设置与恢复</h2>{!desktop ? <div className="desktop-only-note"><strong>仅桌面 App 可用</strong><p>浏览器开发模式不会连接、扫描或模拟 Obsidian Vault。请在 LifeOS 桌面 App 中进行存储迁移。</p></div> : <>{!status && !error && <p className="storage-loading">正在读取当前存储状态…</p>}{status && <div className="storage-status-card"><div><span>当前状态</span><strong>{storageStateLabel(status.state)}</strong></div><p>{status.message || "本地存储连接正常。"}</p>{(selectedPath || status.vaultPath) && <div className="storage-path"><span>Vault 路径</span><code>{selectedPath || status.vaultPath}</code></div>}</div>}{preview && <MigrationPreview summary={preview} />}{error && <div className="storage-modal-error" role="alert">{error}</div>}{message && <div className="storage-modal-message" role="status">{message}</div>}<div className="storage-actions">{visibility.chooseDirectory && <button className="text-button storage-secondary" disabled={busy} onClick={chooseAndPreview}>{preview ? "重新选择并预检" : "选择 Vault 并预检"}</button>}{visibility.resume && <button className="primary" disabled={busy} onClick={resumeMigration}>继续迁移</button>}{visibility.rollback && <button className="storage-danger" disabled={busy} onClick={rollbackMigration}>回滚迁移</button>}{visibility.startMigration && <button className="primary" disabled={busy} onClick={startMigration}>确认并开始迁移</button>}</div></>}</section></div>;
}

function MigrationPreview({ summary }: { summary: MigrationSummary }) {
  return <section className="storage-preview"><header><div><span className="eyebrow">MIGRATION PREVIEW</span><h3>迁移预检</h3></div><strong>{summary.expectedFiles} 个文件</strong></header>{summary.mappings.length > 0 && <div className="migration-section"><h4>预计写入</h4><ul className="migration-list">{summary.mappings.map((item, index) => <li key={`${item.objectType}:${item.relativePath}:${index}`}><span>{item.objectType}</span><code>{item.relativePath}</code></li>)}</ul></div>}{summary.conflicts.length > 0 && <div className="migration-section migration-conflicts"><h4>冲突（必须先处理）</h4><ul>{summary.conflicts.map((item, index) => <li key={`${item.relativePath}:${index}`}><code>{item.relativePath}</code><span>{item.reason}</span></li>)}</ul></div>}{summary.warnings.length > 0 && <div className="migration-section migration-warnings"><h4>提醒</h4><ul>{summary.warnings.map((item, index) => <li key={`${item}:${index}`}>{item}</li>)}</ul></div>}{summary.applied && <p className="migration-applied">该迁移预检已经应用，不能重复执行。</p>}</section>;
}

function errorMessage(reason: unknown) {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === "string") return reason;
  if (reason && typeof reason === "object" && "message" in reason && typeof reason.message === "string") return reason.message;
  return "存储操作失败，请稍后重试。";
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  return `${year}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function TodayWorkspace({ workspace, busy, run, onOpenProject, onOpenJournal }: { workspace: WorkspaceSnapshot; busy: boolean; run: Run; onOpenProject: (projectId: string, tab?: Tab) => void; onOpenJournal: () => void }) {
  const now = new Date();
  const today = localDateKey(now);
  const running = workspace.timeSessions.find((session) => session.captureMode === "timer" && session.endAt == null) ?? null;
  const [clock, setClock] = useState(Date.now());
  useEffect(() => { setClock(Date.now()); if (!running) return; const timer = window.setInterval(() => setClock(Date.now()), 30_000); return () => window.clearInterval(timer); }, [running?.id]);
  const liveActions = workspace.actions.filter((action) => action.status !== "cancelled");
  const core = liveActions.filter((action) => action.plannedDate === today && action.coreRank != null).sort((a, b) => (a.coreRank ?? 9) - (b.coreRank ?? 9));
  const todayOther = liveActions.filter((action) => action.plannedDate === today && action.coreRank == null && action.status !== "completed");
  const inbox = liveActions.filter((action) => !action.plannedDate && action.status !== "completed");
  const overdue = liveActions.filter((action) => action.plannedDate != null && action.plannedDate < today && !["completed", "cancelled"].includes(action.status));
  const activeGoals = workspace.goals.filter((goal) => goal.status === "active" && workspace.projects.some((project) => project.id === goal.projectId && project.status !== "archived")).slice(0, 4);
  const todayExactMinutes = unionMinutes(workspace.timeSessions.flatMap((session) => session.precision === "exact" && session.startAt ? [clippedInterval(session.startAt, session.endAt ?? new Date(clock).toISOString(), today)].filter((item): item is readonly [number, number] => item != null) : []));
  const todayRecordedMinutes = todayExactMinutes + workspace.timeSessions.filter((session) => session.precision === "approximate" && session.date === today).reduce((sum, session) => sum + (session.durationMinutes ?? 0), 0);
  const todayHabits = workspace.habits.filter((habit) => habit.active && isHabitScheduled(habit, today) && habitDayState(workspace, habit, today) !== "paused");
  const completedHabits = todayHabits.filter((habit) => habitDayState(workspace, habit, today) === "completed");
  const todayJournal = workspace.journalEntries.find((entry) => entry.date === today);
  const usedRanks = new Set(core.map((action) => action.coreRank));
  const birthday = new Date(1997, 7, 7);
  const livedDays = Math.max(1, Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - birthday.getTime()) / 86_400_000) + 1);
  const yearEnd = new Date(now.getFullYear(), 11, 31);
  const daysLeft = Math.max(0, Math.ceil((yearEnd.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000));
  const projectName = (projectId: string) => workspace.projects.find((project) => project.id === projectId)?.name ?? "未知项目";
  const scheduleToday = (actionId: string) => run((token) => repository.scheduleAction(token, actionId, today, null), undefined, "行动已安排到今天");
  const setCore = (actionId: string, rank: number | null) => run((token) => repository.scheduleAction(token, actionId, today, rank), undefined, rank ? `已设为第 ${rank} 项核心任务` : "已移出核心任务");
  const complete = (actionId: string, completed: boolean) => run((token) => repository.setActionStatus(token, actionId, completed ? "planned" : "completed"), undefined, completed ? "行动已重新打开" : "行动已完成");
  const startAction = (actionId: string) => { const action = workspace.actions.find((item) => item.id === actionId); if (action) void run((token) => repository.startTimer(token, { title: action.title, projectId: action.projectId, actionId: action.id, planId: null, date: today }), undefined, "行动已开始，正在计时"); };
  const pauseAction = () => { if (running) void run((token) => repository.stopTimer(token, running.id), undefined, "行动已暂停，时间已记录"); };
  const finishAction = (actionId: string) => void run((token) => repository.finishActionExecution(token, actionId, running?.actionId === actionId ? running.id : null), undefined, "行动与计时已完成");
  return <div className="today-workspace">
    <header className="today-header"><div><span className="eyebrow">TODAY · {today}</span><h1>{new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "long" }).format(now)}</h1><p>从真实行动中安排今天；开始、暂停与完成会同步到行动状态和时间记录。</p></div>{running ? <div className="running-timer compact"><span>正在执行</span><strong>{running.title}</strong><small>{minutesLabel((clock - new Date(running.startAt!).getTime()) / 60_000)}</small><div><button disabled={busy} onClick={pauseAction}>暂停</button>{running.actionId && <button className="primary" disabled={busy} onClick={() => finishAction(running.actionId!)}>完成</button>}</div></div> : <div className="today-date-stats"><span><b>{livedDays.toLocaleString("zh-CN")}</b> 已生活天数</span><span><b>{daysLeft}</b> 距离今年结束</span></div>}</header>
    <section className="today-summary"><article><span>今日核心</span><strong>{core.length}<small> / 3</small></strong></article><article><span>今日其他行动</span><strong>{todayOther.length}</strong></article><article><span>今日已记录</span><strong>{minutesLabel(todayRecordedMinutes)}</strong></article><article><span>今日习惯</span><strong>{completedHabits.length}<small> / {todayHabits.length}</small></strong></article><article><span>收集箱</span><strong>{inbox.length}</strong></article><article className={overdue.length ? "attention" : ""}><span>昨日遗留</span><strong>{overdue.length}</strong></article></section>
    <div className="today-grid"><section className="today-card core-card"><header><div><span className="eyebrow">TOP THREE</span><h2>三项核心任务</h2></div><span>{core.length} / 3</span></header>{core.length ? core.map((action) => { const isRunning = running?.actionId === action.id; return <article className={action.status === "completed" ? "completed" : isRunning ? "executing" : ""} key={action.id}><button className={action.status === "completed" ? "check done" : "check"} disabled={busy || isRunning} onClick={() => void complete(action.id, action.status === "completed")}>✓</button><div><strong><i>0{action.coreRank}</i>{action.title}</strong><button onClick={() => onOpenProject(action.projectId, "actions")}>{projectName(action.projectId)} · {minutesLabel(actionRecordedMinutes(workspace, action.id, clock))}</button></div><div className="execution-actions">{action.status !== "completed" && (isRunning ? <><button disabled={busy} onClick={pauseAction}>暂停</button><button className="primary" disabled={busy} onClick={() => finishAction(action.id)}>完成</button></> : <button className="primary" disabled={busy || running != null} title={running ? "请先暂停当前计时" : undefined} onClick={() => startAction(action.id)}>开始</button>)}<select aria-label="核心任务序号" value={action.coreRank ?? ""} disabled={busy || action.status === "completed"} onChange={(event) => void setCore(action.id, event.target.value ? Number(event.target.value) : null)}><option value="">非核心</option>{[1, 2, 3].map((rank) => <option key={rank} value={rank} disabled={usedRanks.has(rank) && action.coreRank !== rank}>第 {rank} 项</option>)}</select></div></article>; }) : <SmallEmpty text="还没有核心任务。先从今日行动、收集箱或遗留中选择。" />}</section>
      <section className="today-card goals-card"><header><div><span className="eyebrow">ACTIVE GOALS</span><h2>进行中的目标</h2></div><span>{activeGoals.length} / 4</span></header>{activeGoals.length ? activeGoals.map((goal) => { const progress = goalProgress(goal); return <button className="today-goal" key={goal.id} onClick={() => onOpenProject(goal.projectId, "goals")}><div><strong>{goal.title}</strong><small>{projectName(goal.projectId)}</small></div>{progress == null ? <span>阶段目标</span> : <b>{progress}%</b>}</button>; }) : <SmallEmpty text="还没有进行中的目标。" />}</section>
      <section className="today-card action-pool"><header><div><span className="eyebrow">TODAY PLAN</span><h2>今日行动</h2></div><span>{todayOther.length}</span></header>{todayOther.length ? todayOther.map((action) => { const isRunning = running?.actionId === action.id; return <article className={isRunning ? "executing" : ""} key={action.id}><div><strong>{action.title}</strong><small>{projectName(action.projectId)} · {minutesLabel(actionRecordedMinutes(workspace, action.id, clock))}</small></div><div className="rank-buttons">{isRunning ? <><button disabled={busy} onClick={pauseAction}>暂停</button><button className="pool-primary" disabled={busy} onClick={() => finishAction(action.id)}>完成</button></> : <button className="pool-primary" disabled={busy || running != null} onClick={() => startAction(action.id)}>开始</button>}{[1, 2, 3].map((rank) => <button key={rank} disabled={busy || usedRanks.has(rank)} onClick={() => void setCore(action.id, rank)}>设为 {rank}</button>)}</div></article>; }) : <SmallEmpty text="除核心任务外，今天暂时没有其他行动。" />}</section>
      <section className="today-card action-pool"><header><div><span className="eyebrow">INBOX</span><h2>任务收集箱</h2></div><span>{inbox.length}</span></header>{inbox.length ? inbox.map((action) => <article key={action.id}><div><strong>{action.title}</strong><small>{projectName(action.projectId)}</small></div><button className="pool-primary" disabled={busy} onClick={() => void scheduleToday(action.id)}>安排今天</button></article>) : <SmallEmpty text="收集箱已清空。" />}</section>
      <section className="today-card action-pool overdue-pool"><header><div><span className="eyebrow">OVERDUE</span><h2>昨日遗留</h2></div><span>{overdue.length}</span></header>{overdue.length ? overdue.map((action) => <article key={action.id}><div><strong>{action.title}</strong><small>{action.plannedDate} · {projectName(action.projectId)}</small></div><div><button className="pool-primary" disabled={busy} onClick={() => void scheduleToday(action.id)}>安排今天</button><button disabled={busy} onClick={() => void complete(action.id, false)}>完成</button></div></article>) : <SmallEmpty text="没有跨日未完成行动。" />}</section>
      <section className="today-card today-habits"><header><div><span className="eyebrow">HABITS</span><h2>今日习惯</h2></div><span>{completedHabits.length} / {todayHabits.length}</span></header>{todayHabits.length ? todayHabits.map((habit) => { const state = habitDayState(workspace, habit, today); return <article key={habit.id}><button className={`habit-check ${state}`} disabled={busy} onClick={() => state === "completed" ? void run((token) => repository.clearHabitLog(token, habit.id, today), undefined, "今日打卡已撤销") : void run((token) => repository.recordHabitLog(token, { habitId: habit.id, date: today, status: "completed", note: null }), undefined, "今日习惯已记录")}>{state === "completed" ? "✓" : state === "missed" ? "×" : ""}</button><div><strong>{habit.name}</strong><small>{habit.ruleText || habitFrequencyLabel(habit)}</small></div><b>{habitCumulativeDays(workspace, habit.id)} 天</b></article>; }) : <SmallEmpty text="今天没有待执行的习惯。" />}</section>
      <section className="today-card today-journal"><header><div><span className="eyebrow">DAILY JOURNAL</span><h2>今日日记</h2></div><span>{todayJournal?.status === "completed" ? "已完成" : todayJournal ? "草稿" : "未开始"}</span></header><p>{todayJournal ? `已填写 ${todayJournal.answers.filter((answer) => answer.trim()).length} / 7 段${todayJournal.mood ? ` · 心情 ${todayJournal.mood}/5` : ""}` : "用七个固定问题收束今天，记录事实、感受和明日调整。"}</p><button className="primary" onClick={onOpenJournal}>{todayJournal ? "继续书写" : "开始记录"}</button></section>
    </div>
  </div>;
}

function GlobalGoalsWorkspace({ workspace, onOpenProject }: { workspace: WorkspaceSnapshot; onOpenProject: (projectId: string) => void }) {
  const projects = new Map(workspace.projects.filter((project) => project.status !== "archived").map((project) => [project.id, project]));
  const goals = workspace.goals.filter((goal) => projects.has(goal.projectId));
  return <div className="global-goals"><header className="today-header"><div><span className="eyebrow">GOAL BOARD</span><h1>目标管理</h1><p>业务结果进度与行动执行进度分开呈现；完成行动不会伪造数值目标。</p></div><div className="today-date-stats"><span><b>{goals.filter((goal) => goal.status === "active").length}</b> 进行中</span><span><b>{goals.filter((goal) => goal.status === "completed").length}</b> 已完成</span></div></header>{goals.length ? <div className="global-goal-grid">{goals.map((goal) => { const progress = goalProgress(goal); const actions = workspace.actions.filter((action) => action.goalId === goal.id && action.status !== "cancelled"); const completed = actions.filter((action) => action.status === "completed").length; const executing = actions.filter((action) => action.status === "in_progress").length; const invested = actions.reduce((sum, action) => sum + actionRecordedMinutes(workspace, action.id), 0); return <button key={goal.id} onClick={() => onOpenProject(goal.projectId)}><header><span className={`goal-state ${goal.status}`}>{goal.status === "active" ? "进行中" : goal.status === "paused" ? "已暂停" : goal.status === "completed" ? "已完成" : "已放弃"}</span><small>{projects.get(goal.projectId)?.name}</small></header><h2>{goal.title}</h2>{progress == null ? <p>阶段目标 · 只展示真实阶段，不生成伪百分比</p> : <><div className="goal-metric"><strong>{goal.currentValue ?? 0}</strong><span>/ {goal.targetValue} {goal.unit ?? ""}</span><b>{progress}%</b></div><div className="progress"><i style={{ width: `${progress}%` }} /></div></>}<div className="goal-execution"><span>行动 {completed}/{actions.length}</span><span>{executing ? `${executing} 项执行中` : "当前无计时"}</span><span>投入 {minutesLabel(invested)}</span></div><footer>{goal.deadline ? `截止 ${goal.deadline}` : "未设置截止日期"}</footer></button>; })}</div> : <section className="today-card global-empty"><SmallEmpty text="还没有目标。进入项目的目标页建立第一项目标。" /></section>}</div>;
}

const HABIT_STATE_LABEL: Record<HabitDayState, string> = { completed: "完成", missed: "未完成", unrecorded: "未记录", paused: "暂停", not_scheduled: "非计划" };
function dateSequence(days: number, end = new Date()) { return Array.from({ length: days }, (_, index) => { const value = new Date(end); value.setDate(value.getDate() - (days - index - 1)); return localDateKey(value); }); }
function habitFrequencyLabel(habit: Habit) { return habit.frequencyType === "daily" ? "每天" : habit.frequencyType === "weekdays" ? `每周 ${habit.weekdays.map((day) => "一二三四五六日"[day - 1]).join("、")}` : `每周 ${habit.weeklyTarget} 次`; }
function weekDates(date = new Date()) { const monday = new Date(date); monday.setDate(date.getDate() - ((date.getDay() + 6) % 7)); return Array.from({ length: 7 }, (_, index) => { const item = new Date(monday); item.setDate(monday.getDate() + index); return localDateKey(item); }); }

function HabitWorkspace({ workspace, busy, run }: { workspace: WorkspaceSnapshot; busy: boolean; run: Run }) {
  const today = localDateKey(); const days = dateSequence(30); const week = weekDates();
  const habits = workspace.habits.filter((item) => item.active); const [selectedId, setSelectedId] = useState(habits[0]?.id ?? "");
  const selected = habits.find((item) => item.id === selectedId) ?? habits[0] ?? null;
  useEffect(() => { if (!selectedId && habits[0]) setSelectedId(habits[0].id); }, [habits.map((item) => item.id).join("|")]);
  const dueToday = habits.filter((habit) => isHabitScheduled(habit, today) && habitDayState(workspace, habit, today) !== "paused");
  const completedToday = dueToday.filter((habit) => habitDayState(workspace, habit, today) === "completed");
  const monthLogs = workspace.habitLogs.filter((item) => item.status === "completed" && days.includes(item.date));
  const longest = [...habits].sort((a, b) => habitCumulativeDays(workspace, b.id) - habitCumulativeDays(workspace, a.id))[0] ?? null;
  const [editingId, setEditingId] = useState<string | null>(null); const [name, setName] = useState(""); const [group, setGroup] = useState("health"); const [ruleText, setRuleText] = useState(""); const [frequency, setFrequency] = useState<HabitFrequency>("daily"); const [weekdays, setWeekdays] = useState<number[]>([]); const [weeklyTarget, setWeeklyTarget] = useState("3"); const [startDate, setStartDate] = useState(today);
  const [backfillHabit, setBackfillHabit] = useState(habits[0]?.id ?? ""); const [backfillDate, setBackfillDate] = useState(today); const [backfillStatus, setBackfillStatus] = useState<"completed" | "missed">("completed"); const [backfillNote, setBackfillNote] = useState("");
  useEffect(() => { if (!backfillHabit && habits[0]) setBackfillHabit(habits[0].id); }, [habits.map((item) => item.id).join("|")]);
  function edit(habit: Habit) { setEditingId(habit.id); setName(habit.name); setGroup(habit.group); setRuleText(habit.ruleText ?? ""); setFrequency(habit.frequencyType); setWeekdays(habit.weekdays); setWeeklyTarget(String(habit.weeklyTarget ?? 3)); setStartDate(habit.startDate); }
  function resetEditor() { setEditingId(null); setName(""); setGroup("health"); setRuleText(""); setFrequency("daily"); setWeekdays([]); setWeeklyTarget("3"); setStartDate(today); }
  function save(event: FormEvent) { event.preventDefault(); void run((token) => repository.saveHabit(token, { habitId: editingId, name, group, ruleText: ruleText || null, frequencyType: frequency, weekdays: frequency === "weekdays" ? weekdays : [], weeklyTarget: frequency === "weekly_target" ? Number(weeklyTarget) : null, startDate, active: true }), (next) => { const current = editingId ? next.habits.find((item) => item.id === editingId) : next.habits.at(-1); if (current) setSelectedId(current.id); resetEditor(); }, editingId ? "习惯配置已更新" : "习惯已新增"); }
  function record(habitId: string, date: string, status: "completed" | "missed", note: string | null = null) { void run((token) => repository.recordHabitLog(token, { habitId, date, status, note }), undefined, date === today ? "今日习惯已记录" : "习惯补录已保存"); }
  function submitBackfill(event: FormEvent) { event.preventDefault(); void run((token) => repository.recordHabitLog(token, { habitId: backfillHabit, date: backfillDate, status: backfillStatus, note: backfillNote || null }), () => setBackfillNote(""), "习惯补录已保存"); }
  if (!workspace.habits.length) return <div className="habit-workspace"><header className="today-header"><div><span className="eyebrow">HABIT TRACKER</span><h1>习惯追踪</h1><p>初始化九项已确认习惯，再开始今日打卡。</p></div></header><section className="finance-empty"><h2>习惯配置尚未初始化</h2><p>会建立健康与成长两组九项习惯，之后仍可逐项编辑。</p><button className="primary" disabled={busy} onClick={() => void run((token) => repository.initializeHabitDefaults(token), undefined, "九项习惯已初始化")}>初始化习惯</button></section></div>;
  return <div className="habit-workspace">
    <header className="today-header"><div><span className="eyebrow">HABIT TRACKER · {today}</span><h1>习惯追踪</h1><p>打卡按归属日期统计，补录保留真实操作时间；中断不会清零累计天数。</p></div><button className="primary" onClick={resetEditor}>＋ 新增习惯</button></header>
    <section className="habit-summary"><article><span>今日打卡</span><strong>{completedToday.length} / {dueToday.length}<small> 项</small></strong></article><article><span>近 30 天累计记录</span><strong>{monthLogs.length}<small> 次</small></strong></article><article><span>坚持最久的习惯</span><strong>{longest ? habitCumulativeDays(workspace, longest.id) : 0}<small> 天 · {longest?.name ?? "—"}</small></strong></article></section>
    <div className="habit-focus-grid"><section className="habit-card"><header><div><span className="eyebrow">TODAY</span><h2>今日打卡</h2></div><span>{Math.max(0, dueToday.length - completedToday.length) ? `还差 ${Math.max(0, dueToday.length - completedToday.length)} 项` : "今日已完成"}</span></header>{["health", "growth", ...new Set(habits.map((item) => item.group).filter((value) => !["health", "growth"].includes(value)))].map((habitGroup) => { const grouped = habits.filter((item) => item.group === habitGroup); if (!grouped.length) return null; return <div className="habit-check-group" key={habitGroup}><h3>{habitGroup === "health" ? "身体与健康" : habitGroup === "growth" ? "成长与行动" : habitGroup}</h3>{grouped.map((habit) => { const state = habitDayState(workspace, habit, today); const actionable = state !== "paused" && state !== "not_scheduled"; return <article className={`habit-check-row ${state}`} key={habit.id}><button className="habit-check" aria-label={`${habit.name}：${HABIT_STATE_LABEL[state]}`} disabled={busy || !actionable} onClick={() => state === "completed" ? void run((token) => repository.clearHabitLog(token, habit.id, today), undefined, "今日打卡已撤销") : record(habit.id, today, "completed")}>{state === "completed" ? "✓" : state === "missed" ? "×" : state === "paused" ? "Ⅱ" : state === "not_scheduled" ? "·" : ""}</button><button className="habit-name-button" onClick={() => setSelectedId(habit.id)}><strong>{habit.name}</strong>{habit.ruleText && <small>{habit.ruleText}</small>}</button><span>{habitCumulativeDays(workspace, habit.id)} 天</span><button className="habit-miss" disabled={busy || !actionable} onClick={() => record(habit.id, today, "missed")}>未完成</button></article>; })}</div>; })}</section>
      {selected && <section className="habit-card habit-detail"><header><div><span className="eyebrow">DETAIL</span><h2>{selected.name}</h2><small>{selected.group === "health" ? "身体与健康" : selected.group === "growth" ? "成长与行动" : selected.group} · {habitFrequencyLabel(selected)}</small></div><button onClick={() => edit(selected)}>编辑</button></header><div className="habit-detail-stats"><span>历史累计<strong>{habitCumulativeDays(workspace, selected.id)} 天</strong></span><span>近 30 天<strong>{workspace.habitLogs.filter((item) => item.habitId === selected.id && item.status === "completed" && days.includes(item.date)).length} 天</strong></span><span>本周达成<strong>{workspace.habitLogs.filter((item) => item.habitId === selected.id && item.status === "completed" && week.includes(item.date)).length} / {selected.frequencyType === "weekly_target" ? selected.weeklyTarget : week.filter((date) => isHabitScheduled(selected, date)).length}</strong></span></div><div className="habit-month-grid">{days.map((date) => { const state = habitDayState(workspace, selected, date); return <span className={state} title={`${date} · ${HABIT_STATE_LABEL[state]}`} key={date}>{Number(date.slice(-2))}</span>; })}</div><footer><div><span>达标条件</span><strong>{selected.ruleText || "完成当日计划"}</strong></div><div><span>记录方式</span><strong>同日最多计 1 天</strong></div></footer></section>}
    </div>
    <section className="habit-card habit-history"><header><div><span className="eyebrow">LAST 30 DAYS</span><h2>全部习惯 · 最近 30 天</h2></div><div className="habit-legend">{Object.entries(HABIT_STATE_LABEL).map(([state, label]) => <span key={state}><i className={state}></i>{label}</span>)}</div></header><div className="habit-grid-head"><span></span>{days.map((date) => <small key={date}>{date.slice(-2)}</small>)}<span>累计</span></div>{habits.map((habit) => <button className="habit-grid-row" key={habit.id} onClick={() => setSelectedId(habit.id)}><strong>{habit.name}</strong>{days.map((date) => { const state = habitDayState(workspace, habit, date); return <i className={state} title={`${date} · ${HABIT_STATE_LABEL[state]}`} key={date}></i>; })}<b>{habitCumulativeDays(workspace, habit.id)}天</b></button>)}</section>
    <div className="habit-management"><form className="habit-card habit-form" onSubmit={save}><header><div><span className="eyebrow">CONFIG</span><h2>{editingId ? "编辑习惯" : "新增习惯"}</h2></div>{editingId && <button type="button" onClick={resetEditor}>取消编辑</button>}</header><label>名称<input value={name} onChange={(event) => setName(event.target.value)} placeholder="习惯名称" /></label><label>分组<input value={group} onChange={(event) => setGroup(event.target.value)} placeholder="health / growth / 自定义" /></label><label>达标条件<input value={ruleText} onChange={(event) => setRuleText(event.target.value)} placeholder="可选" /></label><label>开始日期<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label>频率<select value={frequency} onChange={(event) => setFrequency(event.target.value as HabitFrequency)}><option value="daily">每天</option><option value="weekdays">指定星期</option><option value="weekly_target">每周目标次数</option></select></label>{frequency === "weekdays" && <div className="weekday-picker">{[1,2,3,4,5,6,7].map((day) => <button type="button" className={weekdays.includes(day) ? "active" : ""} onClick={() => setWeekdays((current) => current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort())} key={day}>{"一二三四五六日"[day - 1]}</button>)}</div>}{frequency === "weekly_target" && <label>每周次数<input type="number" min="1" max="7" value={weeklyTarget} onChange={(event) => setWeeklyTarget(event.target.value)} /></label>}<button className="primary" disabled={busy || !name.trim() || (frequency === "weekdays" && !weekdays.length)}>保存配置</button></form>
      <form className="habit-card habit-form" onSubmit={submitBackfill}><header><div><span className="eyebrow">BACKFILL</span><h2>补记结果</h2></div><span>实际录入时间自动保存</span></header><label>习惯<select value={backfillHabit} onChange={(event) => setBackfillHabit(event.target.value)}>{habits.map((habit) => <option value={habit.id} key={habit.id}>{habit.name}</option>)}</select></label><label>归属日期<input type="date" max={today} value={backfillDate} onChange={(event) => setBackfillDate(event.target.value)} /></label><label>结果<select value={backfillStatus} onChange={(event) => setBackfillStatus(event.target.value as "completed" | "missed")}><option value="completed">完成</option><option value="missed">未完成</option></select></label><label>备注<textarea value={backfillNote} onChange={(event) => setBackfillNote(event.target.value)} placeholder="可选说明" /></label><button className="primary" disabled={busy || !backfillHabit}>保存补记</button></form>
      {selected && <section className="habit-card habit-pause"><header><div><span className="eyebrow">PAUSE</span><h2>暂停与恢复</h2></div></header>{workspace.habitPauses.some((item) => item.habitId === selected.id && item.endDate == null) ? <><strong>{selected.name} 当前已暂停</strong><p>暂停日期显示为独立状态，不纳入计划与完成统计。</p><button className="primary" disabled={busy} onClick={() => void run((token) => repository.setHabitPaused(token, selected.id, false, today), undefined, "习惯已恢复")}>从今天恢复</button></> : <><strong>{selected.name} 正在执行</strong><p>从今天起暂停；恢复时会封存这段历史区间。</p><button disabled={busy} onClick={() => void run((token) => repository.setHabitPaused(token, selected.id, true, today), undefined, "习惯已暂停")}>从今天暂停</button></>}</section>}
    </div>
  </div>;
}

const JOURNAL_PROMPTS = [
  "今天发生了什么？",
  "今天的情绪、能量和身体感受如何？",
  "今天最值得肯定的一件事是什么？",
  "什么事情让我卡住或被触发？我真正需要的是什么？",
  "今天有什么反思、收获，或者想分享的观点？",
  "明天最重要的调整是什么？",
  "自由书写。",
];

function JournalWorkspace({ workspace, busy, run, onDirtyChange }: { workspace: WorkspaceSnapshot; busy: boolean; run: Run; onDirtyChange: (dirty: boolean) => void }) {
  const today = localDateKey();
  const [date, setDate] = useState(today);
  const entry = workspace.journalEntries.find((item) => item.date === date) ?? null;
  const [answers, setAnswers] = useState<string[]>(() => entry?.answers ?? Array(7).fill(""));
  const [mood, setMood] = useState<number | null>(entry?.mood ?? null);
  const [energy, setEnergy] = useState<number | null>(entry?.energy ?? null);
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(entry?.updatedAt ?? null);
  const [candidateSource, setCandidateSource] = useState<{ promptIndex: number; excerpt: string } | null>(null);
  const week = weekDates(); const weekStart = week[0]; const weekEnd = week[6];
  const weekEntries = workspace.journalEntries.filter((item) => item.date >= weekStart && item.date <= weekEnd);
  const plannedActions = workspace.actions.filter((item) => item.plannedDate != null && item.plannedDate >= weekStart && item.plannedDate <= weekEnd && item.status !== "cancelled");
  const completedActions = plannedActions.filter((item) => item.status === "completed");
  const weekMinutes = workspace.timeSessions.filter((item) => item.date >= weekStart && item.date <= weekEnd).reduce((sum, item) => sum + (item.precision === "approximate" ? item.durationMinutes ?? 0 : item.startAt && item.endAt ? Math.max(0, (new Date(item.endAt).getTime() - new Date(item.startAt).getTime()) / 60_000) : 0), 0);
  const weekTransactions = workspace.financeTransactions.filter((item) => item.status === "posted" && item.occurredAt.slice(0, 10) >= weekStart && item.occurredAt.slice(0, 10) <= weekEnd);
  const weekExpense = weekTransactions.filter((item) => item.type === "expense").reduce((sum, item) => sum + item.amountMinor, 0) - weekTransactions.filter((item) => item.type === "refund").reduce((sum, item) => sum + item.amountMinor, 0);
  const weekIncome = weekTransactions.filter((item) => item.type === "income").reduce((sum, item) => sum + item.amountMinor, 0);
  const scheduledHabitDays = workspace.habits.filter((item) => item.active).reduce((sum, habit) => sum + week.filter((day) => isHabitScheduled(habit, day) && habitDayState(workspace, habit, day) !== "paused").length, 0);
  const completedHabitDays = workspace.habitLogs.filter((item) => item.status === "completed" && item.date >= weekStart && item.date <= weekEnd).length;

  useEffect(() => {
    if (dirty) return;
    setAnswers(entry?.answers ?? Array(7).fill("")); setMood(entry?.mood ?? null); setEnergy(entry?.energy ?? null); setSavedAt(entry?.updatedAt ?? null);
  }, [date, entry?.id, entry?.updatedAt, dirty]);
  useEffect(() => { onDirtyChange(dirty); return () => onDirtyChange(false); }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty || busy) return;
    const timer = window.setTimeout(() => {
      void run((token) => repository.saveJournalEntry(token, { date, mood, energy, answers }), (next) => { setDirty(false); setSavedAt(next.journalEntries.find((item) => item.date === date)?.updatedAt ?? null); });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [dirty, busy, date, mood, energy, answers, run]);

  function changeDate(next: string) { if (dirty && !window.confirm("当前日记仍在等待自动保存。放弃本次修改并切换日期吗？")) return; setDirty(false); setDate(next); }
  function updateAnswer(index: number, value: string) { setAnswers((current) => current.map((answer, currentIndex) => currentIndex === index ? value : answer)); setDirty(true); }
  function setRating(kind: "mood" | "energy", value: number) { if (kind === "mood") setMood((current) => current === value ? null : value); else setEnergy((current) => current === value ? null : value); setDirty(true); }
  function save(success = "日记已保存") { void run((token) => repository.saveJournalEntry(token, { date, mood, energy, answers }), (next) => { setDirty(false); setSavedAt(next.journalEntries.find((item) => item.date === date)?.updatedAt ?? null); }, success); }
  function setStatus(status: "draft" | "completed") { if (dirty) return; if (!entry) { save("日记草稿已创建，请确认保存后再标记完成"); return; } void run((token) => repository.setJournalStatus(token, date, status), undefined, status === "completed" ? "日记已完成，仍可继续编辑" : "日记已重新打开"); }

  return <div className="journal-workspace">
    <header className="today-header"><div><span className="eyebrow">DAILY JOURNAL · {date}</span><h1>日记与复盘</h1><p>每天一篇本地 Markdown；七段回答均可留空，完成后仍可编辑。</p></div><div className="journal-date-control"><input type="date" max={today} value={date} onChange={(event) => changeDate(event.target.value)} /><span className={`journal-status ${entry?.status ?? "empty"}`}>{entry?.status === "completed" ? "已完成" : entry ? "草稿" : "未创建"}</span></div></header>
    <div className="journal-layout"><section className="journal-editor-card"><header><div><span className="eyebrow">SEVEN PROMPTS</span><h2>{date === today ? "记录今天" : `${date} 的日记`}</h2></div><div className="journal-save-state"><span>{dirty ? "等待自动保存…" : savedAt ? `已保存 ${new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(savedAt))}` : "尚未保存"}</span><button disabled={busy || !dirty} onClick={() => save()}>立即保存</button><button className="primary" disabled={busy || dirty} onClick={() => setStatus(entry?.status === "completed" ? "draft" : "completed")}>{entry?.status === "completed" ? "重新打开" : "标记完成"}</button></div></header><div className="journal-ratings"><Rating label="心情" value={mood} disabled={busy} onChange={(value) => setRating("mood", value)} /><Rating label="能量" value={energy} disabled={busy} onChange={(value) => setRating("energy", value)} /></div><div className="journal-prompts">{JOURNAL_PROMPTS.map((prompt, index) => <label key={prompt}><span><b>{String(index + 1).padStart(2, "0")}</b>{prompt}<button type="button" disabled={busy || dirty || !entry || !answers[index]?.trim()} title={dirty ? "等待日记保存后再提取" : undefined} onClick={() => setCandidateSource({ promptIndex: index, excerpt: answers[index] })}>制成候选</button></span><textarea value={answers[index] ?? ""} disabled={busy} onChange={(event) => updateAnswer(index, event.target.value)} placeholder={index === 6 ? "写下任何此刻想保留的内容…" : "可选回答…"} /></label>)}</div></section>
      <aside className="journal-side"><section><span className="eyebrow">THIS DAY</span><h2>当日事实</h2><Fact label="行动" value={`${workspace.actions.filter((item) => item.plannedDate === date && item.status === "completed").length} 项完成`} /><Fact label="时间" value={minutesLabel(workspace.timeSessions.filter((item) => item.date === date).reduce((sum, item) => sum + (item.durationMinutes ?? (item.startAt && item.endAt ? (new Date(item.endAt).getTime() - new Date(item.startAt).getTime()) / 60_000 : 0)), 0))} /><Fact label="习惯" value={`${workspace.habitLogs.filter((item) => item.date === date && item.status === "completed").length} 次完成`} /><Fact label="支出" value={`¥${(workspace.financeTransactions.filter((item) => item.status === "posted" && item.occurredAt.slice(0, 10) === date && item.type === "expense").reduce((sum, item) => sum + item.amountMinor, 0) / 100).toFixed(2)}`} /><p>这些事实只在侧栏展示，不会写入日记正文。</p></section><section className="journal-history"><span className="eyebrow">HISTORY</span><h2>最近记录</h2>{[...workspace.journalEntries].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8).map((item) => <button className={item.date === date ? "active" : ""} key={item.id} onClick={() => changeDate(item.date)}><span>{item.date}</span><small>{item.status === "completed" ? "已完成" : "草稿"} · {item.answers.filter((answer) => answer.trim()).length}/7</small></button>)}{!workspace.journalEntries.length && <p>还没有历史日记。</p>}</section></aside></div>
    <section className="weekly-review"><header><div><span className="eyebrow">WEEKLY REVIEW · {weekStart} — {weekEnd}</span><h2>本周确定性摘要</h2></div><span>生成于 {new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" }).format(new Date())}</span></header><div><Fact label="行动" value={`${completedActions.length} / ${plannedActions.length} 完成`} /><Fact label="记录时间" value={minutesLabel(weekMinutes)} /><Fact label="收支" value={`收入 ¥${(weekIncome / 100).toFixed(2)} · 支出 ¥${(weekExpense / 100).toFixed(2)}`} /><Fact label="习惯" value={`${completedHabitDays} / ${scheduledHabitDays} 完成`} /><Fact label="日记" value={`${weekEntries.filter((item) => item.status === "completed").length} / ${weekEntries.length} 完成`} /></div><footer>来源：行动计划与状态、实际时间记录、有效财务流水、习惯日结果、日记状态。摘要不单独保存。</footer></section>
    {candidateSource && entry && <CandidateCreateDialog source={candidateSource} busy={busy} onClose={() => setCandidateSource(null)} onSubmit={(input) => run((token) => repository.createCardCandidate(token, { sourceJournalId: entry.id, sourcePromptIndex: candidateSource.promptIndex, sourceExcerpt: input.excerpt, cardType: input.type, title: input.title, content: input.content }), () => setCandidateSource(null), "候选卡片已创建，等待人工审核")} />}
  </div>;
}

function Rating({ label, value, disabled, onChange }: { label: string; value: number | null; disabled: boolean; onChange: (value: number) => void }) { return <div><span>{label}</span>{[1,2,3,4,5].map((item) => <button type="button" className={value === item ? "active" : ""} disabled={disabled} onClick={() => onChange(item)} key={item}>{item}</button>)}</div>; }
function Fact({ label, value }: { label: string; value: string }) { return <div className="journal-fact"><span>{label}</span><strong>{value}</strong></div>; }

const CARD_TYPE_LABEL: Record<CardType, string> = { viewpoint: "观点", concept: "概念", method: "方法" };
function CandidateCreateDialog({ source, busy, onClose, onSubmit }: { source: { promptIndex: number; excerpt: string }; busy: boolean; onClose: () => void; onSubmit: (input: { excerpt: string; type: CardType; title: string; content: string }) => void }) {
  const [excerpt, setExcerpt] = useState(source.excerpt.trim()); const [type, setType] = useState<CardType>("viewpoint"); const [title, setTitle] = useState(source.excerpt.trim().slice(0, 28)); const [content, setContent] = useState(source.excerpt.trim());
  function submit(event: FormEvent) { event.preventDefault(); onSubmit({ excerpt, type, title, content }); }
  return <div className="dialog-backdrop"><form className="dialog candidate-dialog" onSubmit={submit}><button type="button" className="dialog-close" onClick={onClose}>×</button><span className="eyebrow">MANUAL EXTRACTION · QUESTION {source.promptIndex + 1}</span><h2>建立候选卡片</h2><p>请保留准确的来源摘录，再编辑候选标题和正文。原日记不会改变。</p><label>来源摘录<textarea value={excerpt} onChange={(event) => setExcerpt(event.target.value)} /></label><label>卡片类型<select value={type} onChange={(event) => setType(event.target.value as CardType)}><option value="viewpoint">观点卡片</option><option value="concept">概念卡片</option><option value="method">方法卡片</option></select></label><label>候选标题<input value={title} onChange={(event) => setTitle(event.target.value)} /></label><label>候选正文<textarea value={content} onChange={(event) => setContent(event.target.value)} /></label><button className="primary" disabled={busy || !excerpt.trim() || !source.excerpt.includes(excerpt) || !title.trim() || !content.trim()}>进入待确认区</button></form></div>;
}

function RejectCandidateDialog({ title, busy, onClose, onConfirm }: { title: string; busy: boolean; onClose: () => void; onConfirm: (reason: string | null) => void }) {
  const [reason, setReason] = useState("");
  return <div className="dialog-backdrop" role="presentation"><form className="dialog candidate-dialog" role="dialog" aria-modal="true" aria-labelledby="reject-candidate-title" onSubmit={(event) => { event.preventDefault(); onConfirm(reason.trim() || null); }}><button type="button" className="dialog-close" disabled={busy} onClick={onClose}>×</button><span className="eyebrow">REJECT CANDIDATE</span><h2 id="reject-candidate-title">拒绝候选卡片</h2><p>“{title}”将退出待确认区，但来源、审核时间和拒绝原因仍会保留。</p><label>拒绝原因（可选）<textarea autoFocus value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} placeholder="例如：与已有卡片重复，暂不形成正式结论。" /></label><footer className="storage-actions"><button type="button" className="text-button storage-secondary" disabled={busy} onClick={onClose}>取消</button><button className="primary" disabled={busy}>{busy ? "正在拒绝…" : "确认拒绝"}</button></footer></form></div>;
}

function GrowthArchiveWorkspace({ workspace, busy, run }: { workspace: WorkspaceSnapshot; busy: boolean; run: Run }) {
  const pending = workspace.cardCandidates.filter((item) => item.status === "pending"); const rejected = workspace.cardCandidates.filter((item) => item.status === "rejected"); const accepted = workspace.cardCandidates.filter((item) => item.status === "accepted");
  const activeCards = workspace.knowledgeCards.filter((item) => item.status === "active"); const [candidateId, setCandidateId] = useState(pending[0]?.id ?? ""); const candidate = pending.find((item) => item.id === candidateId) ?? pending[0] ?? null;
  const [candidateType, setCandidateType] = useState<CardType>(candidate?.type ?? "viewpoint"); const [candidateTitle, setCandidateTitle] = useState(candidate?.title ?? ""); const [candidateContent, setCandidateContent] = useState(candidate?.content ?? "");
  const [rejectTarget, setRejectTarget] = useState<{ id: string; title: string } | null>(null);
  const [cardTypeFilter, setCardTypeFilter] = useState<CardType | "all">("all"); const cards = workspace.knowledgeCards.filter((item) => cardTypeFilter === "all" || item.type === cardTypeFilter); const [cardId, setCardId] = useState(cards[0]?.id ?? ""); const card = cards.find((item) => item.id === cardId) ?? cards[0] ?? null;
  useEffect(() => { if (!candidate) return; setCandidateId(candidate.id); setCandidateType(candidate.type); setCandidateTitle(candidate.title); setCandidateContent(candidate.content); }, [candidate?.id, candidate?.updatedAt]);
  useEffect(() => { if (cards.length && !cards.some((item) => item.id === cardId)) setCardId(cards[0].id); }, [cardTypeFilter, cards.map((item) => item.id).join("|")]);
  const journalDate = (journalId: string) => workspace.journalEntries.find((item) => item.id === journalId)?.date ?? "来源日记缺失";
  function saveCandidate() { if (!candidate) return; void run((token) => repository.updateCardCandidate(token, { candidateId: candidate.id, cardType: candidateType, title: candidateTitle, content: candidateContent }), undefined, "候选卡片已更新"); }
  function acceptCandidate() { if (!candidate) return; void run((token) => repository.reviewCardCandidate(token, candidate.id, "accept", null), (next) => { setCandidateId(next.cardCandidates.find((item) => item.status === "pending")?.id ?? ""); const created = next.knowledgeCards.find((item) => item.sourceCandidateId === candidate.id); if (created) setCardId(created.id); }, "候选已接受并进入正式卡片盒"); }
  function rejectCandidate(reason: string | null) { if (!rejectTarget) return; void run((token) => repository.reviewCardCandidate(token, rejectTarget.id, "reject", reason), (next) => { setRejectTarget(null); setCandidateId(next.cardCandidates.find((item) => item.status === "pending")?.id ?? ""); }, "候选已拒绝，来源记录已保留"); }
  return <div className="growth-archive"><header className="today-header"><div><span className="eyebrow">GROWTH ARCHIVE</span><h1>成长档案馆</h1><p>纯手动首版：从真实日记提取、逐项审核，再进入观点、概念和方法卡片盒。</p></div><div className="today-date-stats"><span><b>{pending.length}</b> 待确认</span><span><b>{activeCards.length}</b> 正式卡片</span></div></header><section className="archive-summary"><article><span>日记来源</span><strong>{new Set(workspace.cardCandidates.map((item) => item.sourceJournalId)).size}<small> 篇</small></strong></article><article><span>已接受</span><strong>{accepted.length}</strong></article><article><span>已拒绝</span><strong>{rejected.length}</strong></article><article><span>观点 / 概念 / 方法</span><strong>{activeCards.filter((item) => item.type === "viewpoint").length} / {activeCards.filter((item) => item.type === "concept").length} / {activeCards.filter((item) => item.type === "method").length}</strong></article></section>
    <ReviewArchive workspace={workspace} busy={busy} run={run} />
    <div className="candidate-review-layout"><aside className="candidate-queue"><header><span className="eyebrow">REVIEW QUEUE</span><h2>待确认洞察</h2></header>{pending.map((item) => <button className={candidate?.id === item.id ? "active" : ""} key={item.id} onClick={() => setCandidateId(item.id)}><span>{CARD_TYPE_LABEL[item.type]}</span><strong>{item.title}</strong><small>{journalDate(item.sourceJournalId)} · 问题 {item.sourcePromptIndex + 1}</small></button>)}{!pending.length && <SmallEmpty text="暂无待确认候选。请从日记回答中手动提取。" />}</aside>{candidate ? <section className="candidate-review"><header><div><span className="eyebrow">SOURCE · {journalDate(candidate.sourceJournalId)} · QUESTION {candidate.sourcePromptIndex + 1}</span><h2>审核候选</h2></div><span>人工提取</span></header><blockquote>{candidate.sourceExcerpt}</blockquote><div className="candidate-fields"><label>类型<select value={candidateType} onChange={(event) => setCandidateType(event.target.value as CardType)}><option value="viewpoint">观点</option><option value="concept">概念</option><option value="method">方法</option></select></label><label>标题<input value={candidateTitle} onChange={(event) => setCandidateTitle(event.target.value)} /></label><label>正文<textarea value={candidateContent} onChange={(event) => setCandidateContent(event.target.value)} /></label></div><footer><button disabled={busy} onClick={() => setRejectTarget({ id: candidate.id, title: candidate.title })}>拒绝</button><button disabled={busy || !candidateTitle.trim() || !candidateContent.trim()} onClick={saveCandidate}>保存修改</button><button className="primary" disabled={busy || !candidateTitle.trim() || !candidateContent.trim()} onClick={acceptCandidate}>接受并入库</button></footer></section> : <section className="candidate-review"><SmallEmpty text="待确认区已清空。" /></section>}</div>
    <section className="card-library"><header><div><span className="eyebrow">CARD LIBRARY</span><h2>正式卡片盒</h2></div><nav><button className={cardTypeFilter === "all" ? "active" : ""} onClick={() => setCardTypeFilter("all")}>全部</button>{(["viewpoint", "concept", "method"] as CardType[]).map((type) => <button className={cardTypeFilter === type ? "active" : ""} onClick={() => setCardTypeFilter(type)} key={type}>{CARD_TYPE_LABEL[type]}</button>)}</nav></header><div className="card-library-grid"><div className="card-list">{cards.map((item) => <button className={card?.id === item.id ? "active" : ""} key={item.id} onClick={() => setCardId(item.id)}><span>{CARD_TYPE_LABEL[item.type]} · {item.status === "active" ? "使用中" : "已归档"}</span><strong>{item.title}</strong><small>{journalDate(item.sourceJournalId)}</small></button>)}{!cards.length && <SmallEmpty text="接受候选后，正式卡片会出现在这里。" />}</div>{card ? <KnowledgeCardEditor key={card.id} card={card} sourceDate={journalDate(card.sourceJournalId)} busy={busy} run={run} /> : <div className="card-detail-empty">选择一张正式卡片查看详情。</div>}</div></section>
    {rejected.length > 0 && <details className="rejected-candidates"><summary>已拒绝候选 · {rejected.length}</summary>{rejected.map((item) => <article key={item.id}><div><strong>{item.title}</strong><small>{journalDate(item.sourceJournalId)} · {CARD_TYPE_LABEL[item.type]}</small></div><p>{item.rejectionReason || "未填写拒绝原因"}</p></article>)}</details>}
    {rejectTarget && <RejectCandidateDialog title={rejectTarget.title} busy={busy} onClose={() => setRejectTarget(null)} onConfirm={rejectCandidate} />}
  </div>;
}

const REVIEW_PROMPTS = ["这个周期最重要的进展是什么？", "哪些结果没有达到预期，原因是什么？", "哪些做法值得保留，哪些需要停止？", "下一个周期最重要的调整是什么？"];

function reviewPeriod(month: string) { const [year, value] = month.split("-").map(Number); const end = new Date(year, value, 0).getDate(); return { start: `${month}-01`, end: `${month}-${String(end).padStart(2, "0")}` }; }
function toggleReviewSource(values: string[], id: string) { return values.includes(id) ? values.filter((item) => item !== id) : [...values, id]; }

function ReviewArchive({ workspace, busy, run }: { workspace: WorkspaceSnapshot; busy: boolean; run: Run }) {
  const currentMonth = localDateKey().slice(0, 7); const [scope, setScope] = useState<"monthly" | "project">("monthly"); const [month, setMonth] = useState(currentMonth); const [projectId, setProjectId] = useState(workspace.projects.find((item) => item.status !== "archived")?.id ?? ""); const period = reviewPeriod(month);
  const existing = workspace.reviewEntries.find((item) => item.scope === scope && item.periodStart === period.start && item.projectId === (scope === "project" ? projectId : null)) ?? null;
  const [answers, setAnswers] = useState<string[]>(Array(4).fill("")); const [journalIds, setJournalIds] = useState<string[]>([]); const [noteIds, setNoteIds] = useState<string[]>([]); const [cardIds, setCardIds] = useState<string[]>([]);
  useEffect(() => { setAnswers(existing?.answers ?? Array(4).fill("")); setJournalIds(existing?.sourceJournalIds ?? []); setNoteIds(existing?.sourceNoteIds ?? []); setCardIds(existing?.sourceCardIds ?? []); }, [existing?.id, existing?.updatedAt, scope, month, projectId]);
  const journals = workspace.journalEntries.filter((item) => item.date >= period.start && item.date <= period.end); const notes = workspace.notes.filter((item) => item.kind === "document" && (scope === "monthly" || item.projectId === projectId)); const cards = workspace.knowledgeCards.filter((item) => item.status === "active");
  const projectActions = workspace.actions.filter((item) => scope === "monthly" || item.projectId === projectId); const planned = projectActions.filter((item) => item.plannedDate && item.plannedDate >= period.start && item.plannedDate <= period.end); const completed = planned.filter((item) => item.status === "completed"); const minutes = workspace.timeSessions.filter((item) => item.date >= period.start && item.date <= period.end && (scope === "monthly" || item.projectId === projectId)).reduce((sum, item) => sum + (item.durationMinutes ?? (item.startAt && item.endAt ? Math.max(0, (new Date(item.endAt).getTime() - new Date(item.startAt).getTime()) / 60_000) : 0)), 0); const expense = workspace.financeTransactions.filter((item) => item.status === "posted" && item.type === "expense" && item.occurredAt.slice(0, 10) >= period.start && item.occurredAt.slice(0, 10) <= period.end && (scope === "monthly" || item.projectId === projectId)).reduce((sum, item) => sum + item.amountMinor, 0);
  function save() { if (scope === "project" && !projectId) return; void run((token) => repository.saveReviewEntry(token, { reviewId: existing?.id ?? null, scope, periodStart: period.start, periodEnd: period.end, projectId: scope === "project" ? projectId : null, answers, sourceJournalIds: journalIds, sourceNoteIds: noteIds, sourceCardIds: cardIds }), undefined, "复盘已保存到本地工作区"); }
  function setStatus() { if (!existing) return; void run((token) => repository.setReviewStatus(token, existing.id, existing.status === "completed" ? "draft" : "completed"), undefined, existing.status === "completed" ? "复盘已重新打开" : "复盘已完成"); }
  const history = [...workspace.reviewEntries].sort((a, b) => b.periodStart.localeCompare(a.periodStart));
  return <section className="period-review"><header><div><span className="eyebrow">MANUAL PERIOD REVIEW</span><h2>月度与项目复盘</h2><p>回答保存在独立 Markdown 中；日记、项目笔记与正式卡片仅作为可追溯证据关联。</p></div><span className={`journal-status ${existing?.status ?? "empty"}`}>{existing?.status === "completed" ? "已完成" : existing ? "草稿" : "未创建"}</span></header><div className="review-controls"><nav><button className={scope === "monthly" ? "active" : ""} onClick={() => setScope("monthly")}>月度复盘</button><button className={scope === "project" ? "active" : ""} onClick={() => setScope("project")}>项目复盘</button></nav><label>月份<input type="month" value={month} max={currentMonth} onChange={(event) => setMonth(event.target.value)} /></label>{scope === "project" && <label>项目<select value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">选择项目</option>{workspace.projects.filter((item) => item.status !== "archived").map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>}</div><div className="review-facts"><Fact label="计划行动" value={`${completed.length} / ${planned.length} 完成`} /><Fact label="实际时间" value={minutesLabel(minutes)} /><Fact label="实际支出" value={`¥${(expense / 100).toFixed(2)}`} /><Fact label="周期日记" value={`${journals.filter((item) => item.status === "completed").length} / ${journals.length} 完成`} /></div><div className="review-layout"><div className="review-prompts">{REVIEW_PROMPTS.map((prompt, index) => <label key={prompt}><span><b>{String(index + 1).padStart(2, "0")}</b>{prompt}</span><textarea value={answers[index] ?? ""} disabled={busy} onChange={(event) => setAnswers(answers.map((item, position) => position === index ? event.target.value : item))} placeholder="手动填写，可暂时留空…" /></label>)}<footer><button disabled={busy || (scope === "project" && !projectId)} onClick={save}>{existing ? "保存修改" : "创建复盘"}</button><button className="primary" disabled={busy || !existing} onClick={setStatus}>{existing?.status === "completed" ? "重新打开" : "标记完成"}</button></footer></div><aside className="review-sources"><h3>证据来源</h3><ReviewSourceGroup title={`周期日记 · ${journals.length}`} empty="该周期暂无日记" items={journals.map((item) => ({ id: item.id, title: item.date, meta: `${item.status === "completed" ? "已完成" : "草稿"} · ${item.answers.filter(Boolean).length}/7` }))} selected={journalIds} onToggle={(id) => setJournalIds(toggleReviewSource(journalIds, id))} /><ReviewSourceGroup title={`项目笔记 · ${notes.length}`} empty="暂无可关联文档" items={notes.map((item) => ({ id: item.id, title: item.title, meta: workspace.projects.find((project) => project.id === item.projectId)?.name ?? "项目缺失" }))} selected={noteIds} onToggle={(id) => setNoteIds(toggleReviewSource(noteIds, id))} /><ReviewSourceGroup title={`正式卡片 · ${cards.length}`} empty="暂无正式卡片" items={cards.map((item) => ({ id: item.id, title: item.title, meta: CARD_TYPE_LABEL[item.type] }))} selected={cardIds} onToggle={(id) => setCardIds(toggleReviewSource(cardIds, id))} /></aside></div>{history.length > 0 && <details className="review-history"><summary>历史复盘 · {history.length}</summary>{history.map((item) => <button key={item.id} onClick={() => { setScope(item.scope); setMonth(item.periodStart.slice(0, 7)); if (item.projectId) setProjectId(item.projectId); }}><strong>{item.periodStart.slice(0, 7)} · {item.scope === "monthly" ? "月度复盘" : workspace.projects.find((project) => project.id === item.projectId)?.name ?? "项目复盘"}</strong><small>{item.status === "completed" ? "已完成" : "草稿"} · {item.sourceJournalIds.length + item.sourceNoteIds.length + item.sourceCardIds.length} 条证据</small></button>)}</details>}</section>;
}

function ReviewSourceGroup({ title, empty, items, selected, onToggle }: { title: string; empty: string; items: { id: string; title: string; meta: string }[]; selected: string[]; onToggle: (id: string) => void }) { return <details open><summary>{title}</summary>{items.length ? items.map((item) => <label key={item.id}><input type="checkbox" checked={selected.includes(item.id)} onChange={() => onToggle(item.id)} /><span><strong>{item.title}</strong><small>{item.meta}</small></span></label>) : <p>{empty}</p>}</details>; }

function KnowledgeCardEditor({ card, sourceDate, busy, run }: { card: KnowledgeCard; sourceDate: string; busy: boolean; run: Run }) {
  const type = card.type; const [title, setTitle] = useState(card.title); const [summary, setSummary] = useState(card.summary ?? ""); const [content, setContent] = useState(card.content); const [evidence, setEvidence] = useState(card.evidence ?? ""); const [scenario, setScenario] = useState(card.applicableScenario ?? ""); const [boundary, setBoundary] = useState(card.boundary ?? "");
  function save(status = card.status) { void run((token) => repository.updateKnowledgeCard(token, { cardId: card.id, cardType: type, title, summary: summary || null, content, evidence: evidence || null, applicableScenario: scenario || null, boundary: boundary || null, status }), undefined, status === "archived" ? "正式卡片已归档" : "正式卡片已保存"); }
  return <form className="knowledge-card-editor" onSubmit={(event) => { event.preventDefault(); save(); }}><header><span className="eyebrow">SOURCE · {sourceDate}</span><button type="button" disabled={busy} onClick={() => save(card.status === "active" ? "archived" : "active")}>{card.status === "active" ? "归档" : "恢复"}</button></header><label>类型<select value={type} disabled title="正式入库后类型固定；可在候选审核阶段修改"><option value="viewpoint">观点卡片</option><option value="concept">概念卡片</option><option value="method">方法卡片</option></select></label><label>标题<input value={title} onChange={(event) => setTitle(event.target.value)} /></label><label>一句话摘要<input value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="可选" /></label><label>正文<textarea value={content} onChange={(event) => setContent(event.target.value)} /></label><label>证据或例子<textarea value={evidence} onChange={(event) => setEvidence(event.target.value)} placeholder="可选" /></label><div className="form-row"><label>适用场景<textarea value={scenario} onChange={(event) => setScenario(event.target.value)} placeholder="可选" /></label><label>边界或反例<textarea value={boundary} onChange={(event) => setBoundary(event.target.value)} placeholder="可选" /></label></div><blockquote>{card.sourceExcerpt}</blockquote><button className="primary" disabled={busy || !title.trim() || !content.trim()}>保存正式卡片</button></form>;
}

function minutesLabel(minutes: number) { const safe = Math.max(0, Math.round(minutes)); return safe >= 60 ? `${Math.floor(safe / 60)} 小时 ${safe % 60} 分` : `${safe} 分钟`; }
export function actionRecordedMinutes(workspace: WorkspaceSnapshot, actionId: string, clock = Date.now()) { const sessions = workspace.timeSessions.filter((session) => session.actionId === actionId); const exact = sessions.flatMap((session) => { if (session.precision !== "exact" || !session.startAt) return []; const start = new Date(session.startAt).getTime(); const end = new Date(session.endAt ?? clock).getTime(); return end > start ? [[start, end] as const] : []; }); const approximate = sessions.filter((session) => session.precision === "approximate").reduce((sum, session) => sum + (session.durationMinutes ?? 0), 0); return unionMinutes(exact) + approximate; }
function dayBounds(date: string) { const start = new Date(`${date}T00:00:00`); const end = new Date(start); end.setDate(end.getDate() + 1); return [start.getTime(), end.getTime()] as const; }
function clippedInterval(startAt: string, endAt: string, date: string) { const [dayStart, dayEnd] = dayBounds(date); const start = Math.max(new Date(startAt).getTime(), dayStart); const end = Math.min(new Date(endAt).getTime(), dayEnd); return end > start ? [start, end] as const : null; }
export function unionMinutes(intervals: ReadonlyArray<readonly [number, number]>) { const sorted = [...intervals].sort((a, b) => a[0] - b[0]); let total = 0; let current: [number, number] | null = null; for (const [start, end] of sorted) { if (!current) current = [start, end]; else if (start <= current[1]) current[1] = Math.max(current[1], end); else { total += current[1] - current[0]; current = [start, end]; } } if (current) total += current[1] - current[0]; return total / 60_000; }
export function overlappingIntervalCount(intervals: ReadonlyArray<readonly [number, number]>) { const sorted = [...intervals].sort((a, b) => a[0] - b[0]); let count = 0; let maxEnd = Number.NEGATIVE_INFINITY; for (const [start, end] of sorted) { if (start < maxEnd) count += 1; maxEnd = Math.max(maxEnd, end); } return count; }
function timeText(value: string | null) { return value ? new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value)) : "进行中"; }

function TimeWorkspace({ workspace, busy, run }: { workspace: WorkspaceSnapshot; busy: boolean; run: Run }) {
  const today = localDateKey();
  const activeProjects = workspace.projects.filter((project) => project.status !== "archived");
  const running = workspace.timeSessions.find((session) => session.precision === "exact" && session.endAt == null) ?? null;
  const [clock, setClock] = useState(Date.now());
  useEffect(() => { setClock(Date.now()); if (!running) return; const timer = window.setInterval(() => setClock(Date.now()), 30_000); return () => window.clearInterval(timer); }, [running?.id]);
  const [planTitle, setPlanTitle] = useState(""); const [planProject, setPlanProject] = useState(""); const [planAction, setPlanAction] = useState(""); const [planStart, setPlanStart] = useState("09:00"); const [planEnd, setPlanEnd] = useState("10:00");
  const [timerTitle, setTimerTitle] = useState(""); const [timerProject, setTimerProject] = useState(""); const [timerAction, setTimerAction] = useState(""); const [timerPlan, setTimerPlan] = useState("");
  const [backfillTitle, setBackfillTitle] = useState(""); const [backfillProject, setBackfillProject] = useState(""); const [backfillAction, setBackfillAction] = useState(""); const [backfillPlan, setBackfillPlan] = useState(""); const [precision, setPrecision] = useState<"exact" | "approximate">("approximate"); const [actualStart, setActualStart] = useState("09:00"); const [actualEnd, setActualEnd] = useState("10:00"); const [minutes, setMinutes] = useState("30");
  const exactIntervals = workspace.timeSessions.flatMap((session) => session.precision === "exact" && session.startAt ? [clippedInterval(session.startAt, session.endAt ?? new Date(clock).toISOString(), today)].filter((item): item is readonly [number, number] => item != null) : []);
  const approximateMinutes = workspace.timeSessions.filter((session) => session.precision === "approximate" && session.date === today).reduce((sum, session) => sum + (session.durationMinutes ?? 0), 0);
  const actualMinutes = unionMinutes(exactIntervals) + approximateMinutes;
  const todayPlans = workspace.timePlans.filter((plan) => plan.status !== "cancelled" && clippedInterval(plan.startAt, plan.endAt, today));
  const planIntervals = todayPlans.flatMap((plan) => { const interval = clippedInterval(plan.startAt, plan.endAt, today); return interval ? [interval] : []; });
  const plannedMinutes = planIntervals.reduce((sum, interval) => sum + (interval[1] - interval[0]) / 60_000, 0);
  const planOverlapCount = overlappingIntervalCount(planIntervals);
  const completedExact = workspace.timeSessions.filter((session) => session.startAt && session.endAt).map((session) => [new Date(session.startAt!).getTime(), new Date(session.endAt!).getTime()] as const).sort((a, b) => a[0] - b[0]);
  const overlapCount = overlappingIntervalCount(completedExact);
  const overlongCount = completedExact.filter(([start, end]) => end - start > 12 * 3_600_000).length + (running?.startAt && clock - new Date(running.startAt).getTime() > 12 * 3_600_000 ? 1 : 0);
  const unconfirmed = todayPlans.filter((plan) => !workspace.timeSessions.some((session) => session.planId === plan.id));
  const todaySessions = workspace.timeSessions.filter((session) => session.date === today || (session.startAt && session.endAt && clippedInterval(session.startAt, session.endAt, today)));
  const actionsFor = (projectId: string) => workspace.actions.filter((action) => !projectId || action.projectId === projectId).filter((action) => !["cancelled", "completed"].includes(action.status));
  const rangeIso = (start: string, end: string) => { const startAt = new Date(`${today}T${start}:00`); const endAt = new Date(`${today}T${end}:00`); if (endAt <= startAt) endAt.setDate(endAt.getDate() + 1); return [startAt.toISOString(), endAt.toISOString()] as const; };
  const projectName = (projectId: string | null) => workspace.projects.find((project) => project.id === projectId)?.name ?? "待分类";
  function submitPlan(event: FormEvent) { event.preventDefault(); const [startAt, endAt] = rangeIso(planStart, planEnd); void run((token) => repository.createTimePlan(token, { title: planTitle, projectId: planProject || null, actionId: planAction || null, startAt, endAt }), () => setPlanTitle(""), "计划时间已添加"); }
  function start() { void run((token) => repository.startTimer(token, { title: timerTitle, projectId: timerProject || null, actionId: timerAction || null, planId: timerPlan || null, date: today }), undefined, timerAction ? "行动已进入进行中" : "计时已开始"); }
  function record(event: FormEvent) { event.preventDefault(); const [startAt, endAt] = rangeIso(actualStart, actualEnd); void run((token) => repository.recordTimeSession(token, { title: backfillTitle, projectId: backfillProject || null, actionId: backfillAction || null, planId: backfillPlan || null, date: today, startAt: precision === "exact" ? startAt : null, endAt: precision === "exact" ? endAt : null, durationMinutes: precision === "approximate" ? Number(minutes) : null, precision, captureMode: "backfill", note: null }), () => setBackfillTitle(""), "实际时间已补录"); }
  return <div className="time-workspace"><header className="today-header"><div><span className="eyebrow">TIME BOARD · {today}</span><h1>时间管理</h1><p>开始计时同步行动为进行中；暂停保留行动状态，完成会原子停止计时并关闭关联计划。</p></div>{running ? <div className="running-timer"><span>正在计时</span><strong>{running.title}</strong><small>{timeText(running.startAt)} 开始 · {minutesLabel((clock - new Date(running.startAt!).getTime()) / 60_000)}</small><div><button disabled={busy} onClick={() => void run((token) => repository.stopTimer(token, running.id), undefined, running.actionId ? "行动已暂停，时间已记录" : "计时已停止")}>{running.actionId ? "暂停" : "停止计时"}</button>{running.actionId && <button className="primary" disabled={busy} onClick={() => void run((token) => repository.finishActionExecution(token, running.actionId!, running.id), undefined, "行动与计时已完成")}>停止并完成</button>}</div></div> : <div className="timer-starter"><input value={timerTitle} onChange={(event) => setTimerTitle(event.target.value)} placeholder="现在要做什么？" /><select value={timerProject} onChange={(event) => { setTimerProject(event.target.value); setTimerAction(""); setTimerPlan(""); }}><option value="">待分类</option>{activeProjects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}</select><select value={timerAction} onChange={(event) => { const action = workspace.actions.find((item) => item.id === event.target.value); setTimerAction(event.target.value); setTimerPlan(""); if (action) { setTimerProject(action.projectId); setTimerTitle(action.title); } }}><option value="">不关联行动</option>{actionsFor(timerProject).map((action) => <option value={action.id} key={action.id}>{action.title}</option>)}</select><select value={timerPlan} onChange={(event) => { const plan = workspace.timePlans.find((item) => item.id === event.target.value); setTimerPlan(event.target.value); if (plan) { setTimerProject(plan.projectId ?? ""); setTimerAction(plan.actionId ?? ""); setTimerTitle(plan.title); } }}><option value="">不关联计划块</option>{todayPlans.map((plan) => <option value={plan.id} key={plan.id}>{plan.title}</option>)}</select><button className="primary" disabled={busy || !timerTitle.trim()} onClick={start}>◉ {timerAction ? "开始行动" : "开始计时"}</button></div>}</header>
    <section className="time-summary"><article><span>今日计划</span><strong>{minutesLabel(plannedMinutes)}</strong></article><article><span>今日实际</span><strong>{minutesLabel(actualMinutes)}</strong></article><article><span>估时偏差</span><strong>{actualMinutes - plannedMinutes > 0 ? "+" : actualMinutes - plannedMinutes < 0 ? "−" : ""}{minutesLabel(Math.abs(actualMinutes - plannedMinutes))}</strong></article><article className={unconfirmed.length ? "attention" : ""}><span>待确认计划</span><strong>{unconfirmed.length}<small> 段</small></strong></article></section>
    {(planOverlapCount > 0 || overlapCount > 0 || overlongCount > 0) && <div className="time-anomaly" role="alert"><strong>时间记录需要检查</strong><span>{planOverlapCount ? `${planOverlapCount} 组计划冲突；` : ""}{overlapCount ? `${overlapCount} 组实际时间重叠；` : ""}{overlongCount ? `${overlongCount} 段超过 12 小时。` : ""}实际统计已对重叠分钟去重，异常记录请核实后再用于复盘。</span></div>}
    <div className="time-layout"><section className="time-timeline"><header><div><span className="eyebrow">05:00—24:00</span><h2>今日计划与实际</h2></div></header><div className="time-columns"><section><h3>计划</h3>{todayPlans.length ? todayPlans.map((plan) => <article key={plan.id}><div><strong>{plan.title}</strong><small>{timeText(plan.startAt)}—{timeText(plan.endAt)} · {projectName(plan.projectId)}</small></div><select value={plan.status} disabled={busy} onChange={(event) => void run((token) => repository.setTimePlanStatus(token, plan.id, event.target.value as "planned" | "completed" | "cancelled"), undefined, "计划状态已更新")}><option value="planned">计划中</option><option value="completed">已完成</option><option value="cancelled">已取消</option></select></article>) : <SmallEmpty text="今天还没有计划时间块。" />}</section><section><h3>实际</h3>{todaySessions.length ? todaySessions.map((session) => <article className={session.endAt == null ? "live" : ""} key={session.id}><div><strong>{session.title}</strong><small>{session.precision === "approximate" ? `约 ${session.durationMinutes} 分钟` : `${timeText(session.startAt)}—${timeText(session.endAt)}`} · {projectName(session.projectId)}</small></div><span>{session.captureMode === "timer" ? "计时" : session.precision === "exact" ? "精确补录" : "估算补录"}</span></article>) : <SmallEmpty text="今天还没有实际时间记录。" />}</section></div></section>
      <aside className="time-forms"><form className="time-form" onSubmit={submitPlan}><header><span className="eyebrow">PLAN</span><h2>新增计划块</h2></header><input value={planTitle} onChange={(event) => setPlanTitle(event.target.value)} placeholder="计划做什么？" /><select value={planProject} onChange={(event) => { setPlanProject(event.target.value); setPlanAction(""); }}><option value="">待分类</option>{activeProjects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}</select><select value={planAction} onChange={(event) => setPlanAction(event.target.value)}><option value="">不关联行动</option>{actionsFor(planProject).map((action) => <option value={action.id} key={action.id}>{action.title}</option>)}</select><div><input type="time" value={planStart} onChange={(event) => setPlanStart(event.target.value)} /><input type="time" value={planEnd} onChange={(event) => setPlanEnd(event.target.value)} /></div><button className="primary" disabled={busy || !planTitle.trim()}>加入计划</button></form>
        <form className="time-form" onSubmit={record}><header><span className="eyebrow">BACKFILL</span><h2>补录实际时间</h2></header><input value={backfillTitle} onChange={(event) => setBackfillTitle(event.target.value)} placeholder="实际做了什么？" /><select value={backfillProject} onChange={(event) => { setBackfillProject(event.target.value); setBackfillAction(""); setBackfillPlan(""); }}><option value="">待分类</option>{activeProjects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}</select><select value={backfillAction} onChange={(event) => { setBackfillAction(event.target.value); setBackfillPlan(""); }}><option value="">不关联行动</option>{actionsFor(backfillProject).map((action) => <option value={action.id} key={action.id}>{action.title}</option>)}</select><select value={backfillPlan} onChange={(event) => { const plan = workspace.timePlans.find((item) => item.id === event.target.value); setBackfillPlan(event.target.value); if (plan) { setBackfillProject(plan.projectId ?? ""); setBackfillAction(plan.actionId ?? ""); } }}><option value="">不关联计划块</option>{todayPlans.map((plan) => <option value={plan.id} key={plan.id}>{plan.title}</option>)}</select><div className="precision-toggle"><button type="button" className={precision === "exact" ? "active" : ""} onClick={() => setPrecision("exact")}>精确起止</button><button type="button" className={precision === "approximate" ? "active" : ""} onClick={() => setPrecision("approximate")}>仅估算时长</button></div>{precision === "exact" ? <div><input type="time" value={actualStart} onChange={(event) => setActualStart(event.target.value)} /><input type="time" value={actualEnd} onChange={(event) => setActualEnd(event.target.value)} /></div> : <input type="number" min="1" max="1440" value={minutes} onChange={(event) => setMinutes(event.target.value)} placeholder="分钟" />}<button className="primary" disabled={busy || !backfillTitle.trim() || (precision === "approximate" && Number(minutes) <= 0)}>保存补录</button></form></aside></div>
  </div>;
}

function money(value: number) { return new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" }).format(value / 100); }
function localMonthKey(value: string) { const date = new Date(value); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`; }
function localDateTimeValue(date = new Date()) { const offset = date.getTimezoneOffset() * 60_000; return new Date(date.getTime() - offset).toISOString().slice(0, 16); }
export function financeMonthSummary(workspace: WorkspaceSnapshot, month: string) {
  const posted = workspace.financeTransactions.filter((item) => item.status === "posted" && localMonthKey(item.occurredAt) === month);
  const income = posted.filter((item) => item.type === "income").reduce((sum, item) => sum + item.amountMinor, 0);
  const expenses = posted.filter((item) => item.type === "expense").reduce((sum, item) => sum + item.amountMinor, 0);
  const refunds = posted.filter((item) => item.type === "refund").reduce((sum, item) => sum + item.amountMinor, 0);
  return { income, expense: expenses - refunds, balance: income - expenses + refunds, recorded: posted.length > 0 };
}
export function projectBudgetActualMinor(workspace: WorkspaceSnapshot, budgetId: string) {
  return workspace.financeTransactions.filter((item) => item.status === "posted" && item.projectBudgetId === budgetId).reduce((sum, item) => sum + (item.type === "expense" ? item.amountMinor : item.type === "refund" ? -item.amountMinor : 0), 0);
}
export function financeAccountBalances(workspace: WorkspaceSnapshot) {
  if (workspace.financeAccounts.some((item) => item.openingBalanceMinor == null)) return null;
  const balances = new Map(workspace.financeAccounts.map((item) => [item.id, item.openingBalanceMinor ?? 0]));
  for (const item of workspace.financeTransactions.filter((transaction) => transaction.status === "posted")) {
    const source = balances.get(item.accountId);
    if (source == null) continue;
    if (item.type === "income" || item.type === "refund") balances.set(item.accountId, source + item.amountMinor);
    if (item.type === "expense" || item.type === "transfer") balances.set(item.accountId, source - item.amountMinor);
    if (item.type === "transfer" && item.targetAccountId && balances.has(item.targetAccountId)) balances.set(item.targetAccountId, balances.get(item.targetAccountId)! + item.amountMinor);
  }
  return balances;
}
function creditCycle(date: Date) { const year = date.getFullYear(); const month = date.getMonth(); const end = date.getDate() <= 10 ? new Date(year, month, 10, 23, 59, 59, 999) : new Date(year, month + 1, 10, 23, 59, 59, 999); const start = new Date(end.getFullYear(), end.getMonth() - 1, 11); const due = new Date(end.getFullYear(), end.getMonth(), 29); return { start, end, due }; }

function FinanceWorkspace({ workspace, busy, run }: { workspace: WorkspaceSnapshot; busy: boolean; run: Run }) {
  const today = new Date(); const month = localMonthKey(today.toISOString()); const summary = financeMonthSummary(workspace, month);
  const accountBalances = financeAccountBalances(workspace); const netAssets = accountBalances ? [...accountBalances.values()].reduce((sum, value) => sum + value, 0) : null;
  const activeAccounts = workspace.financeAccounts.filter((item) => item.active); const [type, setType] = useState<FinanceTransactionDraft["transactionType"]>("expense");
  const [amount, setAmount] = useState(""); const [occurredAt, setOccurredAt] = useState(localDateTimeValue()); const [accountId, setAccountId] = useState(activeAccounts[0]?.id ?? ""); const [targetAccountId, setTargetAccountId] = useState(""); const [categoryId, setCategoryId] = useState(""); const [channel, setChannel] = useState<FinanceTransactionDraft["channel"]>(null); const [projectId, setProjectId] = useState(""); const [budgetId, setBudgetId] = useState(""); const [linkedId, setLinkedId] = useState(""); const [merchant, setMerchant] = useState(""); const [note, setNote] = useState("");
  useEffect(() => { if (!accountId && activeAccounts[0]) setAccountId(activeAccounts[0].id); }, [activeAccounts.map((item) => item.id).join("|")]);
  const categories = workspace.financeCategories.filter((item) => item.active && item.kind === type);
  const budgets = workspace.projectBudgets.filter((item) => item.status === "active" && (!projectId || item.projectId === projectId));
  const refundable = workspace.financeTransactions.filter((item) => item.type === "expense" && item.status === "posted" && workspace.financeTransactions.filter((candidate) => candidate.type === "refund" && candidate.status === "posted" && candidate.linkedTransactionId === item.id).reduce((sum, refund) => sum + refund.amountMinor, 0) < item.amountMinor);
  const cycle = creditCycle(today); const creditAccounts = new Set(workspace.financeAccounts.filter((item) => item.type === "credit").map((item) => item.id)); const cycleExpense = workspace.financeTransactions.filter((item) => item.status === "posted" && creditAccounts.has(item.accountId) && new Date(item.occurredAt) >= cycle.start && new Date(item.occurredAt) <= cycle.end).reduce((sum, item) => sum + (item.type === "expense" ? item.amountMinor : item.type === "refund" ? -item.amountMinor : 0), 0);
  function changeType(next: FinanceTransactionDraft["transactionType"]) { setType(next); setCategoryId(""); setTargetAccountId(""); setLinkedId(""); setBudgetId(""); }
  function submit(event: FormEvent) { event.preventDefault(); const original = workspace.financeTransactions.find((item) => item.id === linkedId); void run((token) => repository.recordFinanceTransaction(token, { transactionType: type, occurredAt: new Date(occurredAt).toISOString(), amountMinor: Math.round(Number(amount) * 100), accountId: type === "refund" ? original?.accountId ?? accountId : accountId, targetAccountId: type === "transfer" ? targetAccountId || null : null, channel, categoryId: type === "expense" || type === "income" ? categoryId || null : null, projectId: type === "expense" || type === "income" ? projectId || null : null, projectBudgetId: type === "expense" ? budgetId || null : null, merchant: merchant || null, note: note || null, linkedTransactionId: type === "refund" ? linkedId || null : null }), () => { setAmount(""); setMerchant(""); setNote(""); }, "流水已记录"); }
  if (!workspace.financeAccounts.length || !workspace.financeCategories.length) return <div className="finance-workspace"><header className="today-header"><div><span className="eyebrow">MONEY</span><h1>金钱管理</h1><p>全局流水统一记录，项目只保存预算和归属关系。</p></div></header><section className="finance-empty"><h2>初始化财务工作区</h2><p>创建现金、银行卡、信用卡，以及基础收入和支出分类。期初余额保持“未填写”，不会生成虚假净资产。</p><button className="primary" disabled={busy} onClick={() => void run((token) => repository.initializeFinanceDefaults(token), undefined, "财务基础配置已创建")}>创建默认账户与分类</button></section></div>;
  return <div className="finance-workspace"><header className="today-header"><div><span className="eyebrow">MONEY · {month}</span><h1>金钱管理</h1><p>支出、收入、转账和退款保留独立事实；转账不重复计算收支。</p></div><div className="finance-cycle"><span>信用卡当前账期</span><strong>{money(cycleExpense)}</strong><small>{cycle.start.toLocaleDateString("zh-CN")}—{cycle.end.toLocaleDateString("zh-CN")} · {cycle.due.toLocaleDateString("zh-CN")} 还款</small></div></header>
    <section className="finance-summary"><article><span>本月收入</span><strong>{summary.recorded ? money(summary.income) : "未记账"}</strong></article><article><span>本月支出</span><strong>{summary.recorded ? money(summary.expense) : "未记账"}</strong></article><article><span>本月结余</span><strong>{summary.recorded ? money(summary.balance) : "未记账"}</strong></article><article><span>净资产</span><strong>{netAssets == null ? "期初余额未完整" : money(netAssets)}</strong></article></section>
    <div className="finance-layout"><section className="finance-ledger"><header><div><span className="eyebrow">LEDGER</span><h2>最近流水</h2></div><span>{workspace.financeTransactions.length} 条</span></header>{workspace.financeTransactions.length ? [...workspace.financeTransactions].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).map((item) => <article className={item.status === "voided" ? "voided" : ""} key={item.id}><span className={`money-kind ${item.type}`}>{({ expense: "支", income: "收", transfer: "转", refund: "退" } as const)[item.type]}</span><div><strong>{item.merchant || ({ expense: "支出", income: "收入", transfer: "账户转账", refund: "消费退款" } as const)[item.type]}</strong><small>{new Date(item.occurredAt).toLocaleString("zh-CN")} · {workspace.financeAccounts.find((account) => account.id === item.accountId)?.name}</small><em>{item.projectId ? workspace.projects.find((project) => project.id === item.projectId)?.name : "未关联项目"}</em></div><b>{item.type === "expense" ? "−" : item.type === "income" || item.type === "refund" ? "+" : ""}{money(item.amountMinor)}</b>{item.status === "posted" ? <button disabled={busy} onClick={() => void run((token) => repository.setFinanceTransactionStatus(token, item.id, "voided"), undefined, "流水已作废")}>作废</button> : <span>已作废</span>}</article>) : <SmallEmpty text="还没有流水。右侧记录第一笔真实交易。" />}</section>
      <aside className="finance-side"><form className="finance-form" onSubmit={submit}><header><span className="eyebrow">NEW RECORD</span><h2>记录流水</h2></header><div className="transaction-toggle">{(["expense", "income", "transfer", "refund"] as const).map((item) => <button type="button" className={type === item ? "active" : ""} onClick={() => changeType(item)} key={item}>{({ expense: "支出", income: "收入", transfer: "转账", refund: "退款" } as const)[item]}</button>)}</div><label>金额（元）<input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></label><label>发生时间<input type="datetime-local" value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} /></label>{type === "refund" ? <label>原消费<select value={linkedId} onChange={(event) => setLinkedId(event.target.value)}><option value="">请选择</option>{refundable.map((item) => <option value={item.id} key={item.id}>{item.merchant || "支出"} · {money(item.amountMinor)}</option>)}</select></label> : <label>{type === "transfer" ? "转出账户" : type === "expense" ? "付款账户" : "收款账户"}<select value={accountId} onChange={(event) => setAccountId(event.target.value)}>{activeAccounts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>}{type === "transfer" && <label>转入账户<select value={targetAccountId} onChange={(event) => setTargetAccountId(event.target.value)}><option value="">请选择</option>{activeAccounts.filter((item) => item.id !== accountId).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>}{(type === "expense" || type === "income") && <label>分类<select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">请选择</option>{categories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>}{type !== "refund" && <label>支付渠道<select value={channel ?? ""} onChange={(event) => setChannel((event.target.value || null) as FinanceTransactionDraft["channel"])}><option value="">不记录</option><option value="wechat">微信</option><option value="alipay">支付宝</option><option value="card">刷卡</option><option value="cash">现金</option><option value="other">其他</option></select></label>}{(type === "expense" || type === "income") && <><label>关联项目<select value={projectId} onChange={(event) => { setProjectId(event.target.value); setBudgetId(""); }}><option value="">不关联项目</option>{workspace.projects.filter((item) => item.status !== "archived").map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>{type === "expense" && projectId && <label>项目预算<select value={budgetId} onChange={(event) => setBudgetId(event.target.value)}><option value="">不占用预算</option>{budgets.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>}</>}<label>商户或来源<input value={merchant} onChange={(event) => setMerchant(event.target.value)} /></label><label>备注<textarea value={note} onChange={(event) => setNote(event.target.value)} /></label><button className="primary" disabled={busy || Number(amount) <= 0 || (type !== "refund" && !accountId) || ((type === "expense" || type === "income") && !categoryId) || (type === "transfer" && !targetAccountId) || (type === "refund" && !linkedId)}>保存流水</button></form><section className="account-list"><header><h2>账户</h2><span>{workspace.financeAccounts.length}</span></header>{workspace.financeAccounts.map((account) => <AccountEditor key={account.id} account={account} balance={accountBalances?.get(account.id) ?? null} busy={busy} run={run} />)}</section></aside></div>
  </div>;
}

function AccountEditor({ account, balance, busy, run }: { account: WorkspaceSnapshot["financeAccounts"][number]; balance: number | null; busy: boolean; run: Run }) { const [name, setName] = useState(account.name); const [opening, setOpening] = useState(account.openingBalanceMinor == null ? "" : String(account.openingBalanceMinor / 100)); return <form className="account-row" onSubmit={(event) => { event.preventDefault(); void run((token) => repository.saveFinanceAccount(token, { accountId: account.id, name, accountType: account.type, openingBalanceMinor: opening === "" ? null : Math.round(Number(opening) * 100), active: account.active }), undefined, "账户已更新"); }}><span title={account.type === "credit" ? "信用卡欠款请以负数填写" : "账户余额"}>{account.type === "credit" ? "信用卡" : account.type === "bank" ? "银行卡" : "现金"}{balance != null ? ` · ${money(balance)}` : ""}</span><input value={name} onChange={(event) => setName(event.target.value)} /><input type="number" step="0.01" value={opening} onChange={(event) => setOpening(event.target.value)} placeholder={account.type === "credit" ? "欠款填负数" : "期初余额未填"} /><button disabled={busy || !name.trim()}>保存</button></form>; }

function ProjectBudgetWorkspace({ workspace, projectId, busy, run }: { workspace: WorkspaceSnapshot; projectId: string; busy: boolean; run: Run }) { const budgets = workspace.projectBudgets.filter((item) => item.projectId === projectId); const [name, setName] = useState(""); const [amount, setAmount] = useState(""); const [categoryId, setCategoryId] = useState(""); const [startDate, setStartDate] = useState(localDateKey()); const [endDate, setEndDate] = useState(""); function submit(event: FormEvent) { event.preventDefault(); void run((token) => repository.saveProjectBudget(token, { budgetId: null, projectId, name, amountMinor: Math.round(Number(amount) * 100), categoryId: categoryId || null, startDate, endDate: endDate || null, status: "active" }), () => { setName(""); setAmount(""); }, "项目预算已创建"); } return <div className="budget-workspace"><form className="form-card" onSubmit={submit}><span className="eyebrow">PROJECT BUDGET</span><h2>设置项目预算</h2><p>预算是项目属性；实际金额只由关联的全局流水计算。</p><label>预算名称<input value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：首期内容制作" /></label><label>预算金额（元）<input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></label><label>限定分类<select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">全部支出</option>{workspace.financeCategories.filter((item) => item.kind === "expense" && item.active).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><div className="form-row"><label>开始日期<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label>结束日期<input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label></div><button className="primary" disabled={busy || !name.trim() || Number(amount) <= 0}>创建预算</button></form><section className="collection"><header><div><span className="eyebrow">BUDGET STATUS</span><h2>预算与实际</h2></div><span>{budgets.length} 项</span></header>{budgets.length ? budgets.map((budget) => { const actual = projectBudgetActualMinor(workspace, budget.id); const progress = Math.max(0, Math.round(actual / budget.amountMinor * 100)); return <article className="budget-card" key={budget.id}><header><span>{budget.status === "active" ? "执行中" : "已关闭"}</span><small>{budget.startDate}{budget.endDate ? ` — ${budget.endDate}` : " 起"}</small></header><h3>{budget.name}</h3><div><strong>{money(actual)}</strong><span>/ {money(budget.amountMinor)}</span><b className={progress > 100 ? "over" : ""}>{progress}%</b></div><div className="progress"><i style={{ width: `${Math.min(progress, 100)}%` }} /></div><footer>{actual > budget.amountMinor ? `已超支 ${money(actual - budget.amountMinor)}` : `剩余 ${money(budget.amountMinor - actual)}`} · {workspace.financeTransactions.filter((item) => item.status === "posted" && item.projectBudgetId === budget.id).length} 条流水</footer>{budget.status === "active" && <button disabled={busy} onClick={() => void run((token) => repository.saveProjectBudget(token, { budgetId: budget.id, projectId, name: budget.name, amountMinor: budget.amountMinor, categoryId: budget.categoryId, startDate: budget.startDate, endDate: budget.endDate, status: "closed" }), undefined, "预算已关闭")}>关闭预算</button>}</article>; }) : <SmallEmpty text="还没有项目预算。预算创建后，可在全局金钱管理中把支出关联到这里。" />}</section></div>; }

function WorkflowWorkspace({ workspace, busy, run, onOpenProject }: { workspace: WorkspaceSnapshot; busy: boolean; run: Run; onOpenProject: (projectId: string) => void }) {
  const [selectedId, setSelectedId] = useState(workspace.workflows[0]?.id ?? "");
  const [creating, setCreating] = useState(false);
  const selected = workspace.workflows.find((workflow) => workflow.id === selectedId) ?? null;
  const [name, setName] = useState(selected?.name ?? "");
  const [stages, setStages] = useState<WorkflowStageDraft[]>(selected?.stages.map((stage) => ({ id: stage.id, name: stage.name, tone: stage.tone })) ?? []);
  useEffect(() => {
    if (creating) return;
    const workflow = workspace.workflows.find((item) => item.id === selectedId) ?? workspace.workflows[0] ?? null;
    if (workflow && workflow.id !== selectedId) setSelectedId(workflow.id);
    setName(workflow?.name ?? "");
    setStages(workflow?.stages.map((stage) => ({ id: stage.id, name: stage.name, tone: stage.tone })) ?? []);
  }, [selectedId, selected?.updatedAt, creating]);
  function startCreate() { setCreating(true); setSelectedId(""); setName(""); setStages([{ id: null, name: "", tone: "neutral" }]); }
  function save() {
    void run((token) => repository.saveWorkflow(token, creating ? null : selected?.id ?? null, name, stages), (next) => {
      const workflow = creating ? next.workflows.at(-1) : next.workflows.find((item) => item.id === selected?.id);
      setSelectedId(workflow?.id ?? ""); setCreating(false);
    }, creating ? "工作流已创建" : "工作流已保存");
  }
  function updateStage(index: number, changes: Partial<WorkflowStageDraft>) { setStages((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, ...changes } : item)); }
  function moveStage(index: number, direction: -1 | 1) { setStages((items) => { const next = [...items]; const target = index + direction; if (target < 0 || target >= next.length) return items; [next[index], next[target]] = [next[target], next[index]]; return next; }); }
  const editorOpen = creating || selected;
  const boardWorkflow = selected;
  return <div className="workflow-workspace"><header className="today-header"><div><span className="eyebrow">PROJECT WORKFLOW</span><h1>项目工作流</h1><p>工作流直接应用于整个项目；当前阶段只是项目属性，不改变笔记、目标或行动的身份。</p></div><button className="primary" disabled={busy} onClick={startCreate}>＋ 新建工作流</button></header>
    <div className="workflow-layout"><aside className="workflow-list"><span className="eyebrow">WORKFLOWS</span>{workspace.workflows.map((workflow) => <button className={!creating && workflow.id === selectedId ? "active" : ""} key={workflow.id} onClick={() => { setCreating(false); setSelectedId(workflow.id); }}><strong>{workflow.name}</strong><small>{workspace.projects.filter((project) => project.workflowId === workflow.id).length} 个项目 · {workflow.stages.length} 个阶段</small></button>)}{!workspace.workflows.length && !creating && <SmallEmpty text="还没有工作流。新建后再应用到项目。" />}</aside>
      <section className="workflow-editor">{editorOpen ? <><div className="workflow-editor-head"><div><span>应用对象：整个项目</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder="工作流名称" aria-label="工作流名称" /></div><div><button className="text-button" disabled={busy || stages.length >= 12} onClick={() => setStages((items) => [...items, { id: null, name: "", tone: "neutral" }])}>＋ 添加阶段</button><button className="primary" disabled={busy || !name.trim() || !stages.length || stages.some((stage) => !stage.name.trim())} onClick={save}>保存工作流</button></div></div><div className="workflow-stage-editor">{stages.map((stage, index) => <article className={`tone-${stage.tone}`} key={`${stage.id ?? "new"}:${index}`}><header><b>{String(index + 1).padStart(2, "0")}</b><span>项目阶段</span></header><input value={stage.name} onChange={(event) => updateStage(index, { name: event.target.value })} placeholder="阶段名称" aria-label={`第 ${index + 1} 阶段名称`} /><select value={stage.tone} onChange={(event) => updateStage(index, { tone: event.target.value as WorkflowTone })}><option value="neutral">中性</option><option value="blue">蓝色</option><option value="peach">橙色</option><option value="sage">绿色</option><option value="rose">红色</option></select><footer><button disabled={index === 0} onClick={() => moveStage(index, -1)}>←</button><button disabled={index === stages.length - 1} onClick={() => moveStage(index, 1)}>→</button><button disabled={stages.length === 1} onClick={() => setStages((items) => items.filter((_, itemIndex) => itemIndex !== index))}>删除</button></footer></article>)}</div>{boardWorkflow && <><section className="workflow-apply"><header><div><span className="eyebrow">APPLY TO PROJECT</span><h2>应用与调整阶段</h2></div><span>{workspace.projects.filter((project) => project.status !== "archived").length} 个活动项目</span></header>{workspace.projects.filter((project) => project.status !== "archived").map((project) => <article key={project.id}><button onClick={() => onOpenProject(project.id)}><strong>{project.name}</strong><small>{project.workflowId === boardWorkflow.id ? "已应用当前流程" : project.workflowId ? "当前使用其他流程" : "尚未应用工作流"}</small></button><select value={project.workflowId === boardWorkflow.id ? project.currentStageId ?? "" : ""} disabled={busy} onChange={(event) => void run((token) => repository.applyWorkflow(token, project.id, boardWorkflow.id, event.target.value), undefined, "项目阶段已更新")}><option value="" disabled>选择阶段并应用</option>{boardWorkflow.stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</select></article>)}</section><section className="workflow-board"><header><div><span className="eyebrow">PROJECT BOARD</span><h2>{boardWorkflow.name} · 项目看板</h2></div></header><div>{boardWorkflow.stages.map((stage) => <section className={`tone-${stage.tone}`} key={stage.id}><header><strong>{stage.name}</strong><span>{workspace.projects.filter((project) => project.workflowId === boardWorkflow.id && project.currentStageId === stage.id && project.status !== "archived").length}</span></header>{workspace.projects.filter((project) => project.workflowId === boardWorkflow.id && project.currentStageId === stage.id && project.status !== "archived").map((project) => <button key={project.id} onClick={() => onOpenProject(project.id)}><strong>{project.name}</strong><small>{project.description || "未填写项目说明"}</small></button>)}</section>)}</div></section></>}<p className="workflow-rule">删除仍被项目使用的阶段会被拒绝。请先把项目移到保留阶段，再修改流程定义。</p></> : <SmallEmpty text="选择或新建一个工作流开始编辑。" />}</section>
    </div>
  </div>;
}

function EmptyWorkspace({ onCreate }: { onCreate: () => void }) {
  return <section className="empty-workspace"><span>◇</span><span className="eyebrow">START HERE</span><h1>先建立第一个项目</h1><p>项目是 LifeOS 的工作上下文。笔记承载主要内容，目标说明方向，行动负责推动结果。</p><button className="primary" onClick={onCreate}>＋ 新建项目</button></section>;
}

function ProjectDialog({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (name: string, description: string) => void }) {
  const [name, setName] = useState(""); const [description, setDescription] = useState("");
  return <div className="dialog-backdrop"><form className="dialog" onSubmit={(event) => { event.preventDefault(); onSubmit(name, description); }}><button type="button" className="dialog-close" onClick={onClose}>×</button><span className="eyebrow">NEW PROJECT</span><h2>创建项目</h2><label>项目名称<input autoFocus maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：内容创作计划" /></label><label>项目说明<textarea maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="这个项目想完成什么？" /></label><button className="primary" disabled={busy || !name.trim()}>{busy ? "正在创建…" : "创建并进入"}</button></form></div>;
}

type Run = (operation: (token: StoreToken) => Promise<WorkspaceResult>, after?: (next: WorkspaceSnapshot) => void, success?: string) => Promise<void>;

function NotesWorkspace({ workspace, projectId, requestedNoteId, desktop, busy, run, onError, onDirtyChange, onCreateFromNote }: { workspace: WorkspaceSnapshot; projectId: string; requestedNoteId: string | null; desktop: boolean; busy: boolean; run: Run; onError: (reason: unknown) => void; onDirtyChange: (dirty: boolean) => void; onCreateFromNote: (target: "goals" | "actions", noteId: string) => void }) {
  const tree = useMemo(() => buildNoteTree(workspace.notes, projectId), [workspace.notes, projectId]);
  const projectNotes = workspace.notes.filter((item) => item.projectId === projectId);
  const [noteId, setNoteId] = useState<string | null>(projectNotes.find((item) => item.kind === "document")?.id ?? null);
  const selected = projectNotes.find((item) => item.id === noteId) ?? null;
  const [title, setTitle] = useState(selected?.title ?? ""); const [content, setContent] = useState(selected?.content ?? "");
  const [newTitle, setNewTitle] = useState(""); const [kind, setKind] = useState<NoteKind>("document"); const [parentId, setParentId] = useState<string | null>(null);
  const dirty = Boolean(selected?.kind === "document" && (title !== selected.title || content !== selected.content));
  const attachments = selected ? workspace.attachments.filter((item) => item.noteId === selected.id) : [];

  useEffect(() => { setTitle(selected?.title ?? ""); setContent(selected?.content ?? ""); }, [selected?.id, selected?.title, selected?.content]);
  useEffect(() => { const first = workspace.notes.find((item) => item.projectId === projectId && item.kind === "document"); setNoteId(first?.id ?? null); setParentId(null); setNewTitle(""); onDirtyChange(false); }, [projectId]);
  useEffect(() => { if (requestedNoteId && workspace.notes.some((item) => item.id === requestedNoteId && item.projectId === projectId)) setNoteId(requestedNoteId); }, [requestedNoteId, projectId, workspace.notes]);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);

  function selectNote(id: string) { if (dirty && !window.confirm("当前笔记有未保存的修改。放弃修改并切换吗？")) return; setNoteId(id); }
  async function importAttachment() {
    if (!desktop || !selected || dirty) return;
    const sourcePath = await openDialog({ directory: false, multiple: false, title: `为“${selected.title}”选择附件` });
    if (typeof sourcePath !== "string") return;
    await run((token) => repository.importAttachment(token, selected.id, sourcePath), undefined, "附件已安全导入");
  }
  function create(event: FormEvent) { event.preventDefault(); run((token) => repository.createNote(token, { projectId, parentId, kind, title: newTitle }), (next) => { const created = next.notes.at(-1); setNewTitle(""); if (created?.kind === "document") setNoteId(created.id); }, "笔记已创建"); }

  return <div className="notes-layout"><aside className="note-panel"><header><div><span className="eyebrow">NOTE TREE</span><h2>项目笔记</h2></div><span>{projectNotes.length}</span></header><form className="quick-create" onSubmit={create}><input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="新笔记或文件夹名称" /><div><select value={kind} onChange={(event) => setKind(event.target.value as NoteKind)}><option value="document">文档</option><option value="folder">文件夹</option></select><select value={parentId ?? ""} onChange={(event) => setParentId(event.target.value || null)}><option value="">项目根级</option>{projectNotes.filter((item) => item.kind === "folder").map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select><button disabled={busy || !newTitle.trim()}>＋</button></div></form><div className="note-tree">{tree.length ? tree.map((node) => <NoteTreeItem node={node} selectedId={noteId} onSelect={selectNote} key={node.id} />) : <SmallEmpty text="还没有笔记，从上方创建第一篇。" />}</div></aside><section className="editor-wrap">{selected?.kind === "document" ? <><header className="editor-head"><div><span className="eyebrow">DOCUMENT</span><small>{dirty ? "有未保存修改" : `已保存 · 更新于 ${formatTime(selected.updatedAt)}`}</small></div><div className="editor-actions"><button className="text-button" disabled={busy || dirty || !desktop} title={!desktop ? "请在桌面 App 中导入附件" : dirty ? "请先保存笔记" : "导入到 LifeOS 附件库"} onClick={() => void importAttachment()}>添加附件</button><button className="text-button" disabled={busy || dirty} title={dirty ? "请先保存笔记" : "以当前笔记作为目标来源"} onClick={() => onCreateFromNote("goals", selected.id)}>提炼目标</button><button className="text-button" disabled={busy || dirty} title={dirty ? "请先保存笔记" : "以当前笔记作为行动来源"} onClick={() => onCreateFromNote("actions", selected.id)}>创建行动</button><button className="primary" disabled={busy || !title.trim() || !dirty} onClick={() => run((token) => repository.updateNote(token, { noteId: selected.id, title, content }), () => onDirtyChange(false), "笔记已保存")}>{busy ? "保存中…" : dirty ? "保存笔记" : "已保存"}</button></div></header><input className="title-input" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} /><textarea className="document-editor" value={content} onChange={(event) => setContent(event.target.value)} placeholder="从这里开始记录。支持 Markdown 文本。" />{attachments.length > 0 && <section className="attachment-shelf"><header><strong>附件</strong><span>{attachments.length}</span></header>{attachments.map((attachment) => <article key={attachment.id}><span>{attachment.mediaType?.startsWith("image/") ? "▧" : "▤"}</span><div><strong>{attachment.fileName}</strong><small>{formatBytes(attachment.byteSize)} · {attachment.sha256.slice(0, 10)}…</small></div><button className="text-button" onClick={() => void repository.revealAttachment(attachment.id).catch(onError)}>在 Finder 中显示</button></article>)}</section>}</> : <section className="editor-empty"><span>□</span><h2>{selected?.title ?? "选择一篇笔记"}</h2><p>{selected ? "这是一个文件夹。可在左侧将新文档放入其中。" : "笔记是项目的主要内容，目标和行动围绕内容展开。"}</p></section>}</section></div>;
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
  return <div className="content-grid"><section className="form-card"><span className="eyebrow">NEW GOAL</span><h2>定义一个清晰结果</h2><p>本阶段创建数值目标；已有阶段目标继续保留并只读展示。</p><form onSubmit={create}><label>目标名称<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：完成 100 期内容" /></label><label>目标类型<input value="数值目标" disabled /></label><div className="form-row"><label>当前值<input type="number" step="any" value={current} onChange={(event) => setCurrent(event.target.value)} /></label><label>目标值<input type="number" min="0.01" step="any" value={target} onChange={(event) => setTarget(event.target.value)} /></label></div><div className="form-row"><label>单位<input value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="期、人、kg" /></label><label>截止日期<input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} /></label></div><SourceNotePicker notes={documents} selected={sources} onChange={setSources} /><button className="primary" disabled={busy || !title.trim() || Number(target) <= Number(current)}>创建目标</button></form></section><section className="collection"><header><div><span className="eyebrow">PROJECT GOALS</span><h2>项目目标</h2></div><span>{goals.length} 个</span></header>{goals.length ? goals.map((goal) => { const progress = goalProgress(goal); const count = workspace.actions.filter((item) => item.goalId === goal.id && !["completed", "cancelled"].includes(item.status)).length; return <article className="goal-card" key={goal.id}><div className="goal-card-head"><span className="status">{goalStatusLabel(goal.status)}</span><div>{goal.type === "numeric" && <button onClick={() => setEditingId(goal.id)}>编辑</button>}<button onClick={() => onShowActions(goal.id)}>{count} 项行动 →</button></div></div><h3>{goal.title}</h3>{progress == null ? <p>阶段目标 · 本阶段只读保留</p> : <><div className="goal-value"><strong>{goal.currentValue ?? 0}</strong><span>/ {goal.targetValue} {goal.unit}</span><b>{progress}%</b></div><div className="progress"><i style={{ width: `${progress}%` }} /></div></>}<footer>{goal.deadline ? `截止 ${goal.deadline}` : "未设置截止日期"} · {goal.sourceNoteIds.length ? `${goal.sourceNoteIds.length} 篇来源笔记` : "未关联来源笔记"}</footer>{editingId === goal.id && goal.type === "numeric" && <GoalEditor goal={goal} notes={documents} busy={busy} onCancel={() => setEditingId(null)} onSubmit={(input) => run((token) => repository.updateGoal(token, input), () => setEditingId(null), "目标已更新")} />}</article>; }) : <SmallEmpty text="还没有目标。先定义一个可判断是否完成的结果。" />}</section></div>;
}

function GoalEditor({ goal, notes, busy, onCancel, onSubmit }: { goal: WorkspaceSnapshot["goals"][number]; notes: WorkspaceSnapshot["notes"]; busy: boolean; onCancel: () => void; onSubmit: (input: GoalUpdate) => void }) {
  const [title, setTitle] = useState(goal.title); const [current, setCurrent] = useState(String(goal.currentValue ?? 0)); const [target, setTarget] = useState(String(goal.targetValue ?? 1)); const [unit, setUnit] = useState(goal.unit ?? ""); const [deadline, setDeadline] = useState(goal.deadline ?? ""); const [status, setStatus] = useState<GoalStatus>(goal.status); const [sources, setSources] = useState(goal.sourceNoteIds);
  return <form className="goal-edit" onSubmit={(event) => { event.preventDefault(); onSubmit({ goalId: goal.id, title, currentValue: Number(current), targetValue: Number(target), unit: unit.trim() || null, deadline: deadline || null, status, sourceNoteIds: sources }); }}><label>名称<input value={title} onChange={(event) => setTitle(event.target.value)} /></label><div className="form-row"><label>当前值<input type="number" step="any" value={current} onChange={(event) => setCurrent(event.target.value)} /></label><label>目标值<input type="number" step="any" value={target} onChange={(event) => setTarget(event.target.value)} /></label></div><div className="form-row"><label>单位<input value={unit} onChange={(event) => setUnit(event.target.value)} /></label><label>截止日期<input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} /></label></div><label>状态<select value={status} onChange={(event) => setStatus(event.target.value as GoalStatus)}><option value="active">进行中</option><option value="paused">已暂停</option><option value="completed">已完成</option><option value="abandoned">已放弃</option></select></label><SourceNotePicker notes={notes} selected={sources} onChange={setSources} /><div className="form-actions"><button type="button" className="text-button" onClick={onCancel}>取消</button><button className="primary" disabled={busy || !title.trim() || Number(target) <= Number(current)}>保存目标</button></div></form>;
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
              <div><strong>{action.title}</strong><small>{goal?.title ?? "项目行动"}{action.plannedDate ? ` · ${action.plannedDate}` : " · 未排期"} · 已投入 {minutesLabel(actionRecordedMinutes(workspace, action.id))}{action.sourceNoteIds.length ? ` · ${action.sourceNoteIds.length} 篇来源` : ""}</small></div>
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
function formatBytes(value: number) { if (value < 1024) return `${value} B`; if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`; return `${(value / 1024 ** 2).toFixed(1)} MB`; }
