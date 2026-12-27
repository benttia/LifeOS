import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Database,
  FolderOpen,
  HardDrive,
  Leaf,
  LayoutDashboard,
  Settings2,
  ShieldCheck,
  Square,
  Timer,
  Wallet,
  X,
  CalendarCheck2,
} from 'lucide-react'
import './styles.css'
import {
  active,
  addDays,
  defaults,
  hm,
  md,
  minutes,
  moveMonth,
  now,
  period,
  today,
  type Session,
  type Settings,
  type Save,
  type Transaction,
} from './model'
import { agenda, days, isRunning, timeReport } from './time'
import { useCalendar } from './calendar'
import { command, desktop, useLibrary, type Library, type Mode } from './library'
import { MoneyEditor, MoneyPage } from './money'
import { EditorDialog, type Editor } from './editors'
import { DateNav, Modal } from './ui'
import { ConflictDialog, SettingsPage } from './Settings'
import { CalendarStatus, Home } from './Home'
import { Life, type Page, type MoneyEdit } from './life'
import { GoalsPage, ProjectsPage, HabitsPage, JournalPage, TasksPage } from './daily'
import { expandRepeat, reviewableAgenda } from './daily/rules'
import { FamilyPage } from './money'
import { SpacesPage, SpacePage, TimerTools, sortedSpaces, spaceIcons } from './spaces'
import { ReportsPage, type ReportVisit, type ReviewPlan } from './system/Reports'
import { units } from './system/insights'
import { AppGate, useAccess } from './system/Access'
import { Assistant, AssistantProvider } from './system/Assistant'
import { FeedbackForm, emptyFeedback } from './system/Feedback'
import { SystemPage, SearchPage, Tools, OverviewTools, type SearchTrail } from './system/Tools'
import {
  Target,
  ListChecks,
  FolderKanban,
  Flower2,
  NotebookPen,
  Landmark,
  ChartNoAxesCombined,
  PanelsTopLeft,
  Search,
  Sparkles,
  HelpCircle,
  LockKeyhole,
  ArrowLeft,
  MessageSquarePlus,
} from 'lucide-react'
import './system/system.css'
import { DesktopHost, DesktopWindow, isDesktopCard } from './desktop'
import { NativeWidgetBridge } from './NativeWidget'
import { TimePage } from './TimePage'

const pages = {
  home: { label: '今日工作台', icon: LayoutDashboard },
  tasks: { label: '任务管理', icon: ListChecks },
  goals: { label: '目标管理', icon: Target },
  projects: { label: '全部项目', icon: FolderKanban },
  time: { label: '时间管理', icon: Clock3 },
  money: { label: '金钱管理', icon: Wallet },
  family: { label: '家庭资产', icon: Landmark },
  habits: { label: '习惯追踪', icon: Flower2 },
  journal: { label: '日记与复盘', icon: NotebookPen },
  reports: { label: '综合报告', icon: ChartNoAxesCombined },
  spaces: { label: '工作区管理', icon: PanelsTopLeft },
  space: { label: '我的工作区', icon: PanelsTopLeft },
  search: { label: '全局搜索', icon: Search },
  assistant: { label: 'AI 账户与助手', icon: Sparkles },
  system: { label: '帮助与反馈', icon: HelpCircle },
  settings: { label: '设置与数据', icon: Settings2 },
}
function Brand() {
  return (
    <div className="brand">
      <span>
        <Leaf />
      </span>
      LifeOS
    </div>
  )
}

function Welcome({ lib }: { lib: Library }) {
  const [recover, setRecover] = useState('')
  const [restoring, setRestore] = useState(false)
  async function recoverCopy() {
    setRestore(true)
    try {
      const path = await command<string | null>('recover_copy')
      setRecover(path ? '已恢复到 ' + path + '。请选择这个文件夹打开。' : '')
    } catch (e) {
      setRecover(String(e))
    } finally {
      setRestore(false)
    }
  }
  return (
    <main className="welcome">
      <section className="book">
        <div className="book-cover">
          <Brand />
          <div className="cover-art" aria-hidden="true">
            <div className="sun" />
            <div className="hill back" />
            <div className="hill mid" />
            <div className="hill near" />
            <svg viewBox="0 0 280 240" fill="none">
              <path
                stroke="#52674b"
                strokeWidth="2"
                d="M65 225Q85 129 159 43M99 142Q109 131 161 117M83 176Q77 129 66 116M121 109Q132 88 183 80"
              />
              <g fill="#556f50">
                <path d="M153 52Q155 25 181 16Q180 42 153 52M129 86Q111 70 127 39Q140 62 129 86M102 133Q85 115 95 82Q113 103 102 133M144 123Q168 101 193 123Q167 136 144 123M77 152Q53 150 47 117Q78 127 77 152" />
                <path
                  opacity=".82"
                  d="M79 185Q90 160 125 169Q103 193 79 185M163 84Q186 65 208 78Q189 96 163 84M71 205Q45 200 32 167Q61 174 71 205"
                />
              </g>
              <g fill="#c48669">
                <circle cx="64" cy="112" r="5" />
                <circle cx="184" cy="60" r="5" />
                <circle cx="56" cy="100" r="4" />
                <circle cx="196" cy="53" r="3" />
              </g>
            </svg>
          </div>
          <div className="cover-caption">我的生活手帐</div>
        </div>
        <div className="start">
          <h1>打开你的手帐</h1>
          <p>
            {desktop
              ? '第一次用，选本地资料库就能开始，不需要账号。'
              : '从今天的安排、想达成的目标和每一笔收支开始。'}
          </p>
          {desktop ? (
            <div className="start-actions">
              <button className="btn primary" onClick={() => lib.open('local')} disabled={lib.opening}>
                <HardDrive />
                使用本地资料库
              </button>
              <button className="btn" onClick={() => lib.open('select')} disabled={lib.opening}>
                <FolderOpen />
                选择 Obsidian 资料库
              </button>
              <button className="link" onClick={() => lib.open('demo')} disabled={lib.opening}>
                先体验独立示例库
              </button>
            </div>
          ) : (
            <div className="start-actions">
              <button className="btn primary" onClick={() => lib.open('local')}>
                进入临时预览
              </button>
              <small>浏览器仅供预览，刷新页面会清空数据。请使用桌面应用保存记录。</small>
            </div>
          )}
          {lib.error && (
            <div className="warning" role="alert">
              {lib.error}
              {desktop && (
                <div className="stack">
                  <button className="link" disabled={restoring} onClick={recoverCopy}>
                    从本地快照恢复到空文件夹
                  </button>
                  {recover && <p>{recover}</p>}
                </div>
              )}
            </div>
          )}
          {desktop && (
            <small>
              <ShieldCheck />
              记录保存在所选文件夹。示例库供练习，试用记录不会带入你的资料库。
            </small>
          )}
        </div>
      </section>
    </main>
  )
}
function MiniMonth({ date, select }: { date: string; select: (d: string) => void }) {
  const [anchor, setAnchor] = useState(date)
  useEffect(() => setAnchor(date), [date])
  const range = period(anchor, 'month')
  const begin = period(range.start, 'week').start
  return (
    <section className="mini-month">
      <div className="between">
        <button className="icon-btn" aria-label="日历上个月" onClick={() => setAnchor(moveMonth(anchor, -1))}>
          <ChevronLeft />
        </button>
        <button
          className="month-name"
          title="回到今天"
          onClick={() => {
            setAnchor(today())
            select(today())
          }}
        >
          {anchor.slice(0, 4)} 年 {Number(anchor.slice(5, 7))} 月
        </button>
        <button className="icon-btn" aria-label="日历下个月" onClick={() => setAnchor(moveMonth(anchor, 1))}>
          <ChevronRight />
        </button>
      </div>
      <div className="mini-grid">
        {[...'一二三四五六日'].map((n) => (
          <span key={n}>{n}</span>
        ))}
        {days({ start: begin, end: period(addDays(range.end, -1), 'week').end }).map((d) => (
          <button
            key={d}
            className={(d < range.start || d >= range.end ? 'outside ' : '') + (d === today() ? 'today' : '')}
            aria-label={d}
            aria-pressed={d === date}
            onClick={() => select(d)}
          >
            {+d.slice(8)}
          </button>
        ))}
      </div>
    </section>
  )
}

type Destination = [Page, string?, string?, string?]
const stopEditor = (session: Session): Editor => ({ mode: 'time', type: 'exact', session })
function Workspace({ lib }: { lib: Library }) {
  const snapshot = lib.snapshot!
  const [page, setPage] = useState<Page>('home')
  const [clock, setClock] = useState(now)
  const [workingDay, changeDay] = useState(today)
  const followedDay = useRef(workingDay)
  const [trail, setTrail] = useState<SearchTrail>()
  const [detailDay, showDetailDay] = useState('')
  const [review, setReview] = useState<ReportVisit>()
  const [reviewPlans, setReviewPlans] = useState<Record<string, ReviewPlan>>({})
  const hasPlans = Object.values(reviewPlans).some((p) => p.text.trim() || p.reflection?.trim())
  const [editingTasks, holdTaskDate] = useState(false)
  const date = detailDay || workingDay
  const [quickFeedback, showFeedback] = useState(false)
  const [feedback, setFeedback] = useState(emptyFeedback)
  const [taskDrafts, setTaskDrafts] = useState<Record<string, string>>({})
  const [pendingSwitch, requestSwitch] = useState<Mode>()
  const hasFeedback = !!(feedback.title.trim() || feedback.notes.trim())
  const hasTasks = Object.values(taskDrafts).some((value) => value.trim())
  const [spaceId, setSpace] = useState('')
  const [focusId, setFocus] = useState('')
  const spaces = sortedSpaces(snapshot.records)
  const space = spaces.find((s) => s.id === spaceId)
  const access = useAccess()
  const canLeave = (resume?: () => void) =>
    window.dispatchEvent(new CustomEvent('lifeos:leave', { cancelable: true, detail: resume }))
  const setDate = (d: string) => {
    if (d !== date && canLeave(() => setDate(d))) {
      access.hide()
      if (detailDay || page === 'money' || page === 'journal') showDetailDay(d)
      else changeDay(d)
    }
  }
  async function switchLibrary(mode: Mode) {
    if (!canLeave(() => void switchLibrary(mode))) return
    if (hasFeedback || hasTasks || hasPlans || running) {
      requestSwitch(mode)
      return
    }
    await lib.open(mode)
  }
  const guardedLibrary = { ...lib, open: switchLibrary }
  const save: Save = (...edits) => {
    const prior = new Set(snapshot.records.map((r) => r.id))
    const scoped = spaceId
      ? edits.map((r) =>
          ['plan', 'session', 'transaction', 'task', 'project', 'goal', 'habit'].includes(r.kind) &&
          !prior.has(r.id) &&
          !('space_id' in r)
            ? { ...r, space_id: spaceId }
            : r,
        )
      : edits
    return lib.save(...expandRepeat(snapshot.records, scoped))
  }
  const scopedProjects = active(snapshot.records, 'project')
    .filter((p) => p.space_id === spaceId)
    .map((p) => p.title)
  const inScope = (r: { space_id?: string | null; project_id?: string | null }) =>
    !spaceId ||
    r.space_id === spaceId ||
    (!r.space_id && !!r.project_id && scopedProjects.includes(r.project_id))
  const [fallback] = useState(defaults)
  const [draft, setDraft] = useState<Settings>()
  const [notice, setNotice] = useState('')
  const [pendingNav, setPendingNav] = useState<Destination>()
  const timeout = useRef<number>(0)
  const settings = active(snapshot.records, 'settings')[0] || fallback
  const calendar = useCalendar(settings.calendarIds, date, page === 'settings')
  const items = useMemo(
    () => agenda(snapshot.records, calendar.events, settings),
    [snapshot.records, calendar.events, settings],
  )
  const tasks = active(snapshot.records, 'task')
  const sessions = active(snapshot.records, 'session')
  const links = active(snapshot.records, 'link')
  const transactions = active(snapshot.records, 'transaction')
  const running = sessions.find(isRunning)
  const [edit, setEdit] = useState<Editor | MoneyEdit | undefined>(() =>
    running ? stopEditor(running) : undefined,
  )
  const [serial, setSerial] = useState(0)
  const day = clock.slice(0, 10)
  const missing =
    page !== 'settings' &&
    settings.reminder &&
    hm(clock) >= settings.reminder &&
    settings.dismissedDay !== day &&
    date === day
      ? timeReport(sessions, items, period(day, 'day')).missing.filter((a) =>
          reviewableAgenda(a, snapshot.records, clock),
        )
      : []
  const savedSettings = JSON.stringify(settings)
  const unsaved = !!draft && JSON.stringify(draft) !== savedSettings
  const Icon = pages[page].icon
  function navigate(...dest: Destination) {
    const [p] = dest
    if (!canLeave(() => navigate(...dest))) return
    if (page === 'settings' && p === page) return
    if (page === 'settings' && p !== page && unsaved) {
      setPendingNav(dest)
      return
    }
    go(...dest)
  }
  function selectDay(d: string) {
    if (!canLeave(() => selectDay(d))) return
    access.hide()
    if (page === 'time' && detailDay) showDetailDay(d)
    else {
      changeDay(d)
      if (page !== 'time') navigate('home')
    }
  }
  const [desktopVisit, markVisit] = useState(0)
  function go(p: Page, id = '', focus = '', desktopDay?: string) {
    if (desktopDay) {
      changeDay(desktopDay)
      markVisit((n) => n + 1)
    }
    if (p !== 'reports' || !detailDay || trail) setReview(undefined)
    // A workspace link can target an old journal without changing today's workbench.
    if (p === 'journal' && focus) {
      showDetailDay(active(snapshot.records, 'journal').find((j) => j.id === focus)?.date ?? '')
    } else if (!(page === 'journal' && p === 'journal' && spaceId && !id)) {
      showDetailDay('')
    }
    if (p !== 'search') setTrail(undefined)
    if (page !== p || spaceId !== id) access.hide()
    setSpace(id)
    setFocus(focus)
    setPendingNav(undefined)
    setDraft(undefined)
    setPage(p)
    window.scrollTo(0, 0)
  }
  function open(e: Editor | MoneyEdit) {
    setSerial((s) => s + 1)
    setEdit(e)
  }
  function close() {
    if (!lib.busy) setEdit(undefined)
  }
  function notify(text: string) {
    clearTimeout(timeout.current)
    setNotice(text)
    timeout.current = window.setTimeout(() => setNotice(''), 3000)
  }
  useEffect(() => {
    const tick = () => setClock(now())
    const interval = setInterval(tick, 15000)
    window.addEventListener('focus', tick)
    return () => {
      clearInterval(interval)
      clearTimeout(timeout.current)
      window.removeEventListener('focus', tick)
    }
  }, [])
  // A wall-clock change must not retarget an open editor. Keep the previous
  // day pending until the last dialog closes, even after several nights away.
  useEffect(() => {
    if (day === followedDay.current) return
    if (workingDay !== followedDay.current) {
      followedDay.current = day
      return
    }
    if (page === 'journal' || editingTasks || (page === 'home' && taskDrafts[workingDay]?.trim())) return
    const resume = () => {
      if (document.querySelector('dialog[open]')) return
      followedDay.current = day
      access.hide()
      changeDay(day)
    }
    const dialogs = document.querySelectorAll('dialog[open]')
    if (!dialogs.length) return resume()
    dialogs.forEach((node) => node.addEventListener('close', resume))
    return () => dialogs.forEach((node) => node.removeEventListener('close', resume))
  })
  useEffect(() => {
    setDraft(undefined)
  }, [savedSettings])
  const money = {
    records: transactions.filter(inScope),
    date,
    onDate: setDate,
    onEdit: (record?: Transaction, refund?: boolean) => open({ mode: 'money', record, refund }),
    onMore: () => navigate('money'),
    settings,
  }
  const common = { items, tasks, sessions, date, links, save, open, running, clock }
  const elapsed = running ? Math.max(0, minutes(running.start_at!, clock)) : 0
  const reminders = useRef('')
  useEffect(() => {
    if (desktop && missing.length && settings.profile?.reminderPush && reminders.current !== day) {
      reminders.current = day
      command('remind').catch((e) => notify(String(e)))
    }
  }, [day, missing.length, settings.profile?.reminderPush])
  useEffect(() => {
    function shortcuts(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || document.querySelector('.gate-form')) return
      const key = e.key.toLowerCase()
      if (key === 'l' && access.state.enabled) {
        e.preventDefault()
        access.lock()
        return
      }
      if (lib.opening) return
      if (document.querySelector('dialog[open]') || settings.profile?.shortcuts === false) return
      if (key === 'k') {
        e.preventDefault()
        if (page === 'search') {
          const input = document.querySelector<HTMLInputElement>('.sys-page .find input')
          input?.focus()
          input?.select()
        } else navigate('search')
      }
      if (key === 'j') {
        e.preventDefault()
        navigate('journal')
      }
      if (key === 'b' && !unsaved) {
        e.preventDefault()
        open({ mode: 'money' })
      }
    }
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  })
  useEffect(() => {
    if (!desktop || !settings.backupDays) return
    const auto = () =>
      void command('history', { action: 'auto', id: '', expected: snapshot.revision }).catch((e) =>
        notify('自动备份未完成 · ' + String(e)),
      )
    const timer = setTimeout(auto, 2000)
    const hour = setInterval(auto, 3600000)
    return () => {
      clearTimeout(timer)
      clearInterval(hour)
    }
  }, [snapshot.revision, settings.backupDays])
  const data = {
    ...common,
    calendarNames: Object.fromEntries(calendar.calendars.map((c) => [c.id, c.title])),
    records: snapshot.records,
    settings,
    setDate,
    notify,
    navigate,
    spaceId,
    focusId,
    busy: lib.busy,
    ...access,
  }
  const navButton = (p: Page) => {
    const { icon: Glyph, label } = pages[p]
    return (
      <button key={p} onClick={() => navigate(p)} aria-current={page === p && !spaceId ? 'page' : undefined}>
        <Glyph />
        {label}
      </button>
    )
  }
  return (
    <Life.Provider value={data}>
      <DesktopHost lib={lib} jump={(p, id, focus, d) => navigate(p, id, focus, d)}>
        <NativeWidgetBridge
          root={snapshot.root}
          blocked={lib.opening || !!lib.conflict || lib.changed}
          jump={(p, id, focus) => {
            if (document.querySelector('dialog[open]')) return notify('请先完成当前编辑，再打开系统卡片。')
            navigate(p, id, focus, today())
          }}
        />
        <AssistantProvider>
          {lib.opening && (
            <div className="loading" role="status">
              正在打开资料库…
            </div>
          )}
          {/* Keep the old workspace for a cancelled folder picker, without accepting input during a switch. */}
          <div
            className="shell"
            hidden={lib.opening}
            inert={lib.opening}
            data-theme={settings.profile?.theme}
          >
            <aside className="sidebar">
              <div className="rail-top between">
                <Brand />
                {access.state.enabled && (
                  <button
                    className="icon-btn"
                    title="锁定 LifeOS · ⌘L"
                    aria-label="锁定 LifeOS"
                    onClick={access.lock}
                  >
                    <LockKeyhole />
                  </button>
                )}
              </div>
              <nav aria-label="主导航">
                {navButton('home')}
                {navButton('search')}
                <button
                  aria-label="快速反馈"
                  onClick={() => {
                    if (page === 'system') {
                      document.querySelector<HTMLInputElement>('.fb-form input[data-focus]')?.focus()
                      return
                    }
                    if (!hasFeedback) setFeedback(emptyFeedback(pages[page].label))
                    showFeedback(true)
                  }}
                >
                  <MessageSquarePlus />
                  快速反馈{hasFeedback && <small className="muted">草稿</small>}
                </button>
                <small className="rail-title">日常管理</small>
                {(
                  [
                    'tasks',
                    'goals',
                    'projects',
                    'time',
                    'money',
                    'family',
                    'habits',
                    'journal',
                    'reports',
                  ] as Page[]
                ).map(navButton)}
                <small className="rail-title">我的工作区</small>
                {spaces.map((s) => {
                  const Glyph = spaceIcons[s.icon || s.variant || 'custom'] || PanelsTopLeft
                  return (
                    <button
                      key={s.id}
                      title={s.title}
                      aria-current={spaceId === s.id ? 'page' : undefined}
                      onClick={() => navigate('space', s.id)}
                    >
                      <Glyph />
                      <span className="ellipsis">{s.title}</span>
                    </button>
                  )
                })}
                {navButton('spaces')}
                <small className="rail-title">系统</small>
                {navButton('assistant')}
                {navButton('settings')}
                {navButton('system')}
              </nav>
              <details className="rail-month">
                <summary>日历速览</summary>
                <MiniMonth date={date} select={selectDay} />
              </details>
              <div className="side-foot">
                <Database />
                <div>
                  <b className="ellipsis" title={snapshot.root}>
                    {snapshot.root.split('/').pop()}
                  </b>
                  <small>
                    <i />
                    {lib.busy ? '正在保存' : lib.changed ? '外部有更新' : desktop ? '本地资料库' : '临时预览'}
                  </small>
                </div>
              </div>
            </aside>
            <main className="workspace">
              <header className="page-head">
                <div className="row">
                  {page === 'home' ? (
                    <div className="date-block">
                      <span>
                        {
                          [
                            'JAN',
                            'FEB',
                            'MAR',
                            'APR',
                            'MAY',
                            'JUN',
                            'JUL',
                            'AUG',
                            'SEP',
                            'OCT',
                            'NOV',
                            'DEC',
                          ][+date.slice(5, 7) - 1]
                        }
                      </span>
                      {date.slice(8)}
                    </div>
                  ) : (
                    <div className="title-icon">
                      <Icon />
                    </div>
                  )}
                  <div>
                    <h1>{page === 'space' && space ? space.title : pages[page].label}</h1>
                    {page === 'home' || page === 'time' ? (
                      <DateNav date={date} setDate={setDate} />
                    ) : (
                      <small className="muted">
                        {page === 'money'
                          ? '收支记录与信用卡账期'
                          : page === 'settings'
                            ? '资料库、苹果日历与记录偏好'
                            : page === 'space'
                              ? '我的工作区'
                              : settings.profile?.name || '我的生活手帐'}
                      </small>
                    )}
                  </div>
                </div>
                {(page === 'home' || page === 'time') && (
                  <div className="row wrap actions">
                    {page === 'home' && (
                      <button
                        className="btn"
                        title={settings.profile?.shortcuts === false ? '快速记账' : '快速记账 · ⌘B'}
                        onClick={() => open({ mode: 'money' })}
                      >
                        <Wallet />
                        快速记账
                      </button>
                    )}
                    {page === 'time' && (
                      <button className="btn" onClick={() => open({ mode: 'time', type: 'plan' })}>
                        <CalendarPlus />
                        添加计划
                      </button>
                    )}
                    <button className="btn" onClick={() => open({ mode: 'time', type: 'exact' })}>
                      <Clock3 />
                      补记时间
                    </button>
                    <button
                      className="btn primary"
                      onClick={() => open(running ? stopEditor(running) : { mode: 'time', type: 'timer' })}
                    >
                      {running ? <Square /> : <Timer />}
                      {running ? '结束计时' : '开始计时'}
                    </button>
                  </div>
                )}
                {page === 'home' && <OverviewTools />}
                {page === 'settings' && unsaved && <span className="badge">设置待保存</span>}
              </header>
              {trail && page !== 'search' && (
                <div className="bar">
                  <button className="link" onClick={() => navigate('search')}>
                    <ArrowLeft />
                    返回搜索结果
                  </button>
                </div>
              )}
              {!trail && detailDay && review && (
                <div className="bar">
                  <button className="link" onClick={() => navigate('reports')}>
                    <ArrowLeft />
                    {review.origin.comparison ? '返回年度对比' : '返回' + units[review.origin.unit] + '报'}
                  </button>
                </div>
              )}
              {space && page !== 'space' && (
                <div className="hint bar between">
                  <button className="link" onClick={() => navigate('space', space.id)}>
                    <ArrowLeft />
                    {space.title}
                  </button>
                  <button className="link" onClick={() => navigate(page)}>
                    查看全部
                  </button>
                </div>
              )}
              {lib.demo && (
                <div className="hint bar between wrap demo-banner">
                  <span>
                    <strong>独立示例库</strong> · 练习记录与个人资料分开保存
                  </span>
                  <div className="row wrap">
                    <button className="link" onClick={() => navigate('settings')}>
                      前往设置切换资料库
                    </button>
                    <button
                      className="btn"
                      disabled={unsaved || lib.busy || lib.opening}
                      onClick={() => switchLibrary(lib.demo?.canReturn ? 'return' : 'local')}
                    >
                      <ArrowLeft />
                      {lib.demo.canReturn ? '返回我的资料库' : '开始使用本地库'}
                    </button>
                  </div>
                </div>
              )}
              {!desktop && <div className="warning bar">临时预览，刷新后清空。桌面应用支持离线保存。</div>}
              {lib.error && (
                <div className="warning bar" role="alert">
                  {lib.error}
                </div>
              )}
              {snapshot.warning && <div className="warning bar">{snapshot.warning}</div>}
              {lib.changed && (
                <div className="warning bar between">
                  资料库已在外部修改，当前统计可能过期。
                  <button
                    className="btn"
                    disabled={unsaved}
                    onClick={() => void lib.reload().catch(() => {})}
                  >
                    重新读取
                  </button>
                </div>
              )}
              {running && (
                <button
                  className={'bar between ' + (elapsed > 720 ? 'warning' : 'hint')}
                  onClick={() => open(stopEditor(running))}
                >
                  <span className="ellipsis">
                    <Timer /> {running.title} · 从 {md(running.date)} {hm(running.start_at!)} 开始
                  </span>
                  <b>{elapsed > 720 ? '计时超过 12 小时，请核实' : elapsed + ' 分钟 · 确认结束'}</b>
                </button>
              )}
              {!unsaved && <TimerTools />}
              {missing.length > 0 && (
                <div className="hint bar between">
                  <span className="ellipsis">
                    <CalendarCheck2 /> {missing.length} 项已结束的安排还没有实际记录
                  </span>
                  <div className="row">
                    <button
                      className="link"
                      onClick={() => open({ mode: 'time', type: 'exact', item: missing[0] })}
                    >
                      去补记
                    </button>
                    <button
                      className="icon-btn"
                      aria-label="今天不再提醒"
                      disabled={unsaved || lib.busy}
                      onClick={() =>
                        void lib
                          .save({ ...settings, dismissedDay: day, updated_at: now() })
                          .catch((e) => notify(String(e)))
                      }
                    >
                      <X />
                    </button>
                  </div>
                </div>
              )}
              <div key={page + spaceId + focusId} className="page-content">
                {page === 'family' && <FamilyPage />}
                {page === 'tasks' && <TasksPage key={desktopVisit} holdDate={holdTaskDate} />}
                {page === 'goals' && <GoalsPage />}
                {page === 'projects' && <ProjectsPage />}
                {page === 'habits' && <HabitsPage />}
                {page === 'journal' && <JournalPage />}
                {page === 'reports' && (
                  <ReportsPage
                    initial={review?.origin}
                    visitDetail={(destination, day, visit, focus) => {
                      go(destination, '', focus)
                      setReview(visit)
                      showDetailDay(day)
                    }}
                    plans={reviewPlans}
                    onPlanChange={(month, plan) =>
                      setReviewPlans((prior) => {
                        const next = { ...prior }
                        if (plan) next[month] = plan
                        else delete next[month]
                        return next
                      })
                    }
                  />
                )}
                {page === 'spaces' && <SpacesPage />}
                {page === 'space' && <SpacePage key={spaceId + desktopVisit} />}
                {page === 'assistant' && <Assistant />}
                {page === 'system' && (
                  <SystemPage lib={guardedLibrary} draft={feedback} change={setFeedback} />
                )}
                {page === 'search' && (
                  <SearchPage
                    initial={trail}
                    remember={(state, day) => {
                      setTrail(state)
                      showDetailDay(day || '')
                    }}
                  />
                )}
                {page === 'home' && (
                  <Home
                    {...common}
                    calendar={calendar}
                    navigate={navigate}
                    money={money}
                    input={taskDrafts[date] || ''}
                    setInput={(text) =>
                      setTaskDrafts((prev) => {
                        const next = { ...prev }
                        if (text) next[date] = text
                        else delete next[date]
                        return next
                      })
                    }
                  />
                )}
                {page === 'time' && (
                  <>
                    <div className="time-status">
                      <CalendarStatus
                        calendar={calendar}
                        enabled={!!settings.calendarIds.length}
                        connect={() => navigate('settings')}
                      />
                    </div>
                    <TimePage
                      {...common}
                      initialMode={
                        review?.source === 'year'
                          ? 'month'
                          : review?.source === 'week' || review?.source === 'month'
                            ? review.source
                            : 'day'
                      }
                      items={spaceId ? items.filter((a) => a.kind === 'plan' && inScope(a)) : items}
                      sessions={sessions.filter(inScope)}
                      tasks={tasks.filter(inScope)}
                      setDate={setDate}
                    />
                  </>
                )}
                {page === 'money' && (
                  <MoneyPage
                    {...money}
                    initialPeriod={review?.source === 'week' ? 'week' : 'month'}
                    initialAudit={!!review && review.source !== 'week'}
                    initialAuditRange={review?.auditRange}
                  />
                )}
                {page === 'settings' && <Tools lib={lib} unsaved={unsaved} />}
                {page === 'settings' && (
                  <SettingsPage
                    unsaved={unsaved}
                    settings={draft || settings}
                    lib={guardedLibrary}
                    calendar={calendar}
                    change={setDraft}
                    notify={notify}
                  />
                )}
              </div>
            </main>
            {edit?.mode === 'money' ? (
              <MoneyEditor
                key={serial}
                {...money}
                record={edit.record}
                refund={edit.refund}
                initialDay={page === 'home' || (page === 'money' && !edit.refund) ? date : undefined}
                onClose={close}
                onSave={save}
              />
            ) : (
              edit && <EditorDialog key={serial} {...common} edit={edit} close={close} settings={settings} />
            )}
            {quickFeedback && (
              <Modal title="快速反馈" onClose={() => showFeedback(false)}>
                <div className="sys-page">
                  <FeedbackForm draft={feedback} change={setFeedback} done={() => showFeedback(false)} />
                </div>
              </Modal>
            )}
            {pendingSwitch && (
              <Modal title="切换资料库前请确认" onClose={() => requestSwitch(undefined)}>
                <div className="stack">
                  {hasTasks && <p>工作台还有未提交的事项，切换后会丢失输入的标题。</p>}
                  {hasPlans && <p>报告里还有未保存的小结或计划，切换后会丢失。</p>}
                  {hasFeedback && <p>有未保存的反馈草稿，切换后会丢失。可先在“帮助与反馈”保存。</p>}
                  {running && <p>当前计时仍在进行。切换后计时不会结束，需返回本库确认。</p>}
                  <div className="between wrap">
                    <button className="btn" onClick={() => requestSwitch(undefined)}>
                      留在当前库
                    </button>
                    <button
                      className="btn primary"
                      onClick={() => {
                        requestSwitch(undefined)
                        void lib.open(pendingSwitch)
                      }}
                    >
                      {hasFeedback || hasTasks || hasPlans ? '放弃草稿并切换' : '继续切换'}
                    </button>
                  </div>
                </div>
              </Modal>
            )}
            {pendingNav && (
              <Modal title="还有未保存的设置" onClose={() => setPendingNav(undefined)}>
                <div className="between">
                  <button className="btn" onClick={() => setPendingNav(undefined)}>
                    继续编辑
                  </button>
                  <button className="btn primary" onClick={() => go(...pendingNav)}>
                    放弃更改并离开
                  </button>
                </div>
              </Modal>
            )}
            {notice && (
              <div className="toast" role="status">
                {notice}
              </div>
            )}
            {lib.conflict && <ConflictDialog conflict={lib.conflict} />}
          </div>
        </AssistantProvider>
      </DesktopHost>
    </Life.Provider>
  )
}
function App() {
  const lib = useLibrary()
  if (!lib.snapshot)
    return lib.opening ? (
      <div className="loading">
        <Brand />
      </div>
    ) : (
      <Welcome lib={lib} />
    )
  return <Workspace key={lib.snapshot.root} lib={lib} />
}
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed)
      return (
        <div className="loading">
          <h2>无法显示手帐</h2>
          <p>请核对最近编辑的资料库文件，再重新打开。</p>
          <button className="btn" onClick={() => location.reload()}>
            重新打开
          </button>
        </div>
      )
    return this.props.children
  }
}
createRoot(document.getElementById('root')!).render(
  <Boundary>
    {isDesktopCard ? (
      <DesktopWindow />
    ) : (
      <AppGate>
        <App />
      </AppGate>
    )}
  </Boundary>,
)
