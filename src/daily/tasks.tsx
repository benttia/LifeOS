import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Check,
  Clock3,
  CornerDownLeft,
  Inbox,
  ListPlus,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react'
import { isStudio, workEntries } from '../spaces/studio'
import { useLife } from '../life'
import { PageToolbar } from '../PageLayout'
import { active, duration, md, newTask, now, revise, today, toggle, type Entry, type Task } from '../model'
import { taskFor, timeReport, type Agenda } from '../time'
import { DateNav, useAction } from '../ui'
import {
  moveTask,
  priorities,
  priorityRank,
  repeatNames,
  scopeToSpace,
  spaceVisible,
  taskRank,
} from './rules'
import { Checklist, DailyEmpty, Deadline, GoalField, SearchBox, useLocate, useRevealCreated } from './shared'
import type { TaskFields } from './types'
import {
  completedOrder,
  taskGroups,
  taskPageSize as pageSize,
  homeTaskOrder,
  taskViews,
  taskViewFromFocus,
  taskSchedule,
} from './taskViews'

export function TaskDetails({
  fields,
  update,
  day,
}: {
  fields: TaskFields
  update: (f: TaskFields) => void
  day: string
}) {
  const change = (v: TaskFields) => update({ ...fields, ...v })
  return (
    <div className="dy-task-fields fields">
      <div className="form-grid">
        <label>
          优先级
          <select
            value={fields.priority || 'normal'}
            onChange={(e) => change({ priority: e.target.value as TaskFields['priority'] })}
          >
            {Object.entries(priorities).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          截止日期
          <input
            type="date"
            value={fields.due_date || ''}
            onChange={(e) => change({ due_date: e.target.value || null })}
          />
        </label>
        <GoalField value={fields.goal_id} onChange={(goal_id) => change({ goal_id })} />
        <label>
          重复规则
          <select
            value={fields.repeat || 'none'}
            onChange={(e) => change({ repeat: e.target.value as TaskFields['repeat'] })}
          >
            {Object.entries(repeatNames).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {fields.repeat && fields.repeat !== 'none' && (
        <small className="muted">完成后按原计划生成下一项，截止日期一并顺延。重新打开不会再生成一项。</small>
      )}
      <label className="dy-checkbox">
        <input
          type="checkbox"
          checked={!!day && !!fields.core_rank}
          disabled={!day}
          onChange={(e) => change({ core_rank: e.target.checked ? 1 : null })}
        />
        设为当日核心任务（最多 3 件）
      </label>
      <Checklist name="子任务" rows={fields.subtasks || []} onChange={(subtasks) => change({ subtasks })} />
    </div>
  )
}
export function taskExtras(t?: Task): TaskFields {
  return {
    priority: t?.priority,
    due_date: t?.due_date,
    repeat: t?.repeat,
    core_rank: t?.core_rank,
    subtasks: t?.subtasks,
    goal_id: t?.goal_id,
  }
}
export function validatedExtras(t: Task, fields: TaskFields, day: string, records: Entry[], space: string) {
  if (fields.subtasks?.some((s) => !s.title.trim())) throw Error('请填写子任务名称。')
  const keepPin = t.core_rank && day === t.planned_date && space === (t.space_id || '')
  if (!keepPin && day && fields.core_rank && !spaceVisible(records, space, 'tasks'))
    throw Error('请先启用所属工作区的任务功能。')
  const core_rank =
    day && fields.core_rank ? (keepPin ? t.core_rank : taskRank(records, t.id, day, fields.core_rank)) : null
  if (day && fields.core_rank && !core_rank) throw Error('这一天已有 3 件核心任务，请先取消一件的置顶。')
  return { ...fields, core_rank, monthly_day: t.planned_date === day ? t.monthly_day : undefined }
}
export function accumulated(records: Entry[], items: Agenda[]) {
  const sessions = active(records, 'session')
  const links = active(records, 'link')
  const rows = timeReport(sessions, items, { start: '0001-01-01', end: '9999-12-31' }).rows
  const byTask = new Map<string, number>()
  const segments: { taskId?: string | null; project?: string | null; minutes: number }[] = []
  const taskProjects = new Map(active(records, 'task').map((t) => [t.id, t.project_id]))
  const byProject = new Map<string, number>()
  const plans = new Map(items.map((p) => [p.id, p.project_id]))
  // Group sessions using the same resolved project as the accumulated minutes.
  const projectSessions = new Map<string, typeof sessions>()
  const attach = (title: string, session: (typeof sessions)[number]) => {
    const group = projectSessions.get(title)
    if (group) group.push(session)
    else projectSessions.set(title, [session])
  }
  for (const s of sessions) if (s.project_id) attach(s.project_id, s)
  for (const row of rows) {
    const taskId = taskFor(row.record, items, links)
    if (taskId) byTask.set(taskId, (byTask.get(taskId) || 0) + row.minutes)
    const project =
      row.record.project_id ||
      (taskId && taskProjects.get(taskId)) ||
      (row.record.plan_id && plans.get(row.record.plan_id))
    segments.push({ taskId, project, minutes: row.minutes })
    if (project) {
      byProject.set(project, (byProject.get(project) || 0) + row.minutes)
      if (!row.record.project_id) attach(project, row.record)
    }
  }
  return { byTask, byProject, segments, projectSessions }
}

// Finished tasks show their completion date, not a superseded deadline.
function visibleDeadline(task: Task) {
  return task.status === 'completed' || task.deleted_at ? null : task.due_date
}

function TaskLine({
  task: t,
  goalTitle,
  spent,
  selected,
  onSelect,
}: {
  task: Task
  goalTitle?: string
  spent: number
  selected: boolean
  onSelect: () => void
}) {
  const { records, save, open, notify, busy, spaceId, navigate } = useLife()
  const owner = t.space_id ? active(records, 'space').find((s) => s.id === t.space_id) : undefined
  const linked = owner?.enabled && isStudio(owner) ? owner : undefined
  const related = linked?.entries?.filter((n) => !n.deleted_at && workEntries(n).includes(t.id))
  const showTime = spaceVisible(records, spaceId, 'time')
  const locate = useLocate(t.id)
  const { run, error } = useAction()
  const done = t.status === 'completed'
  const mark = (v: Partial<Task>) => run(() => save(revise(t, v)))
  const children = t.subtasks || []
  const pin = () => {
    if (!t.planned_date) return notify('请先安排日期。')
    if (!t.core_rank && !spaceVisible(records, t.space_id, 'tasks'))
      return notify('请先启用所属工作区的任务功能。')
    const rank = taskRank(records, t.id, t.planned_date)
    if (!t.core_rank && !rank) return notify('当日的 3 个核心任务位置都已占用。')
    void mark({ core_rank: t.core_rank ? null : rank })
  }
  const detail = [
    owner && !owner.enabled ? owner.title + '（已停用）' : null,
    t.status === 'in_progress' ? '进行中' : null,
    t.area_id,
    t.project_id,
    goalTitle,
    t.repeat && t.repeat !== 'none' ? repeatNames[t.repeat] : null,
    showTime && spent ? '累计 ' + duration(spent) : null,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div {...locate} className={'dy-task' + (done ? ' completed' : '')} data-selected={selected || undefined}>
      <div className="row">
        {!t.deleted_at && (
          <button
            className="check"
            role="checkbox"
            aria-label={'完成 · ' + t.title}
            aria-checked={done}
            disabled={busy}
            onClick={() => run(() => save(toggle(t)))}
          >
            {done && <Check />}
          </button>
        )}
        <button
          className="dy-task-link"
          disabled={busy || !!t.deleted_at}
          onClick={() => open({ mode: 'task', task: t })}
        >
          <span className="dy-task-title">
            <span className="row wrap">
              <b>{t.title}</b>
              {!t.deleted_at && !done && t.priority && t.priority !== 'normal' && (
                <span className={'badge ' + (t.priority === 'high' ? 'danger' : '')}>
                  {priorities[t.priority]}优先级
                </span>
              )}
            </span>
            {detail && <small>{detail}</small>}
          </span>
          <span className="dy-task-dates">
            <small>{t.planned_date || '收件箱'}</small>
            {done && t.completed_at && t.completed_at.slice(0, 10) !== t.planned_date && (
              <small>{t.completed_at.slice(0, 10)} 完成</small>
            )}
            <Deadline value={visibleDeadline(t)} />
          </span>
        </button>
        {!t.deleted_at ? (
          <div className="row dy-task-actions">
            <button
              className={'icon-btn ' + (t.core_rank ? 'dy-star' : '')}
              aria-label={(t.core_rank ? '取消置顶 · ' : '置顶 · ') + t.title}
              title="核心任务"
              disabled={busy}
              onClick={pin}
            >
              <Star fill={t.core_rank ? 'currentColor' : 'none'} />
            </button>
            {showTime && (
              <button
                className="icon-btn"
                title="补记耗时"
                aria-label={'补记耗时 · ' + t.title}
                onClick={() => open({ mode: 'time', type: 'approximate', task: t })}
              >
                <Clock3 />
              </button>
            )}
            <button
              className="icon-btn"
              title="移动到回收站"
              aria-label={'移至回收站 · ' + t.title}
              disabled={busy}
              onClick={() => mark({ deleted_at: now() })}
            >
              <Trash2 />
            </button>
          </div>
        ) : (
          <button
            className="link"
            disabled={busy}
            onClick={() => mark({ deleted_at: null, core_rank: null })}
          >
            <RotateCcw />
            恢复
          </button>
        )}
        {!t.deleted_at && (
          <input
            type="checkbox"
            aria-label={'批量选择 · ' + t.title}
            title="批量选择"
            checked={selected}
            onChange={onSelect}
          />
        )}
      </div>
      {!t.deleted_at && (
        <div className="dy-task-meta">
          {linked &&
            related?.map((n) => (
              <button
                key={n.id}
                type="button"
                className="link"
                onClick={() => navigate('space', linked.id, n.id)}
              >
                回到{n.type} · {n.title}
              </button>
            ))}
          {children.length > 0 && (
            <details>
              <summary>
                子任务 {children.filter((c) => c.done).length}/{children.length}
              </summary>
              {children.map((c, i) => (
                <label key={i} className="dy-checkbox">
                  <input
                    type="checkbox"
                    checked={c.done}
                    disabled={busy}
                    onChange={() =>
                      mark({ subtasks: children.map((r, j) => (j === i ? { ...c, done: !c.done } : r)) })
                    }
                  />
                  {c.title}
                </label>
              ))}
            </details>
          )}
        </div>
      )}
      {error}
    </div>
  )
}

const taskTabs = ['全部', '当日', '收件箱', '待办', '已完成', '回收站']
const emptyTaskViews: Record<string, string> = {
  当日: '这一天还没有安排任务',
  收件箱: '收件箱已清空，未安排日期的任务会出现在这里。',
  待办: '没有待办任务',
  已完成: '还没有完成的任务，勾选完成后会显示在这里。',
  回收站: '暂无移除的任务',
  [taskViews.prior]: '没有遗留事项',
  [taskViews.due]: '没有今天截止的待办。',
  [taskViews.late]: '没有已过截止日期的待办。',
}
export function TasksPage({
  holdDate,
  drafts,
  updateDraft,
}: {
  holdDate: (active: boolean) => void
  drafts: Record<string, string>
  updateDraft: (key: string, text: string) => void
}) {
  const { date, setDate, spaceId, records, items, open, save, notify, focusId, busy } = useLife()
  const trackCreated = useRevealCreated('tasks')
  const [view, setView] = useState<string>(() => {
    const record = records.find((r) => r.id === focusId)
    if (focusId === '@tasks:today') return '当日'
    const shortcut = !record && taskViewFromFocus(focusId)
    return shortcut ? taskViews[shortcut] : record?.deleted_at ? '回收站' : '全部'
  })
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [jump, setJump] = useState(focusId)
  const bucket = view === '收件箱' ? 'inbox' : date
  const draftKey = spaceId ? JSON.stringify([spaceId, bucket]) : bucket
  const text = view === '回收站' ? '' : drafts[draftKey] || ''
  const setText = (value: string) => updateDraft(draftKey, value)
  const [bulk, setBulk] = useState<string[]>([])
  const [reschedule, setReschedule] = useState(date)
  const [perDay, setPerDay] = useState(0)
  const { run, error } = useAction()
  const { byTask } = useMemo(() => accumulated(records, items), [records, items])
  const all = useMemo(() => {
    const inScope = scopeToSpace(records, spaceId)
    return records.filter((e): e is Task => e.kind === 'task' && inScope(e))
  }, [records, spaceId])
  const goalTitles = useMemo(
    () =>
      new Map(
        spaceVisible(records, spaceId, 'goals') ? active(records, 'goal').map((g) => [g.id, g.title]) : [],
      ),
    [records, spaceId],
  )
  const words = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const group = Object.entries(taskViews).find(([, label]) => label === view)
  const current = today()
  const groups = useMemo(() => taskGroups(records, all, date, current), [records, all, date, current])
  const subset = group ? groups[group[0] as keyof typeof taskViews] : all
  const shortcuts = (Object.keys(taskViews) as (keyof typeof taskViews)[]).filter(
    (key) => groups[key].length || taskViews[key] === view,
  )
  function switchView(next: string) {
    setBulk([])
    setPage(0)
    setView(next)
  }
  const matching = subset
    .filter((t) => {
      if (!!t.deleted_at !== (view === '回收站')) return false
      if (!t.deleted_at && t.status === 'cancelled') return false
      if (view === '当日' && (t.planned_date !== date || !spaceVisible(records, t.space_id, 'tasks')))
        return false
      if (view === '收件箱' && (t.planned_date || t.status === 'completed')) return false
      if (view === '待办' && t.status === 'completed') return false
      if (view === '已完成' && t.status !== 'completed') return false
      if (!words.length) return true
      const deadline = visibleDeadline(t)
      const haystack = [
        t.title,
        t.planned_date,
        deadline,
        deadline && deadline.slice(0, 4) === current.slice(0, 4) ? md(deadline) : '',
        t.completed_at?.slice(0, 10),
        t.note,
        t.area_id,
        t.project_id,
        goalTitles.get(t.goal_id || ''),
        ...(t.subtasks || []).map((v) => v.title),
      ]
        .join(' ')
        .toLocaleLowerCase()
      return words.every((word) => haystack.includes(word))
    })
    .sort(
      group
        ? homeTaskOrder
        : (a, b) =>
            Number(a.status === 'completed') - Number(b.status === 'completed') ||
            (a.status === 'completed' && b.status === 'completed' ? completedOrder(a, b) : 0) ||
            priorityRank[a.priority || 'normal'] - priorityRank[b.priority || 'normal'] ||
            (a.due_date || a.planned_date || '9999').localeCompare(b.due_date || b.planned_date || '9999') ||
            (b.created_at || b.id).localeCompare(a.created_at || a.id),
    )
  const pages = Math.max(1, Math.ceil(matching.length / pageSize))
  const targetIndex = jump ? matching.findIndex((t) => t.id === jump) : -1
  const index = targetIndex >= 0 ? Math.floor(targetIndex / pageSize) : Math.min(page, pages - 1)
  const start = index * pageSize
  const rows = matching.slice(start, start + pageSize)
  useEffect(() => {
    if (page !== index) setPage(index)
    if (jump) setJump('')
  }, [page, index, jump])
  function showPage(value: number) {
    setPage(value)
    setBulk([])
    window.scrollTo(0, 0)
  }
  const paging = (bottom = false) =>
    pages > 1 && (
      <div className="row wrap">
        <small className="muted">共 {matching.length} 件</small>
        <button
          className="icon-btn"
          aria-label={(bottom ? '底部 · ' : '') + '上一页任务'}
          title="上一页"
          disabled={index === 0}
          onClick={() => showPage(index - 1)}
        >
          <ChevronLeft />
        </button>
        <small>
          {index + 1} / {pages} 页
        </small>
        <button
          className="icon-btn"
          aria-label={(bottom ? '底部 · ' : '') + '下一页任务'}
          title="下一页"
          disabled={index === pages - 1}
          onClick={() => showPage(index + 1)}
        >
          <ChevronRight />
        </button>
      </div>
    )
  function prepare() {
    const task = { ...newTask(text, date), space_id: spaceId || null }
    return view === '收件箱' ? moveTask(task, null) : task
  }
  const selectedIds = new Set(bulk)
  const selected = rows.filter((t) => selectedIds.has(t.id) && !t.deleted_at)
  const editing = !!text.trim() || selected.length > 0
  useEffect(() => {
    if (!editing) return
    holdDate(true)
    return () => holdDate(false)
  }, [editing, holdDate])
  useEffect(() => {
    // Keep the bulk action tied to what is still visible after a filter, date or status change.
    if (bulk.length !== selected.length) setBulk(selected.map((t) => t.id))
  }, [bulk, selected])
  useEffect(() => setReschedule(date), [date, view, selected.length === 0])
  useEffect(() => {
    if (!selected.length) setPerDay(0)
  }, [selected.length])
  const schedule = taskSchedule(selected, records, reschedule, perDay)
  const toMove = schedule.changes
  const toInbox = selected.filter((t) => t.planned_date && t.status !== 'completed')
  function changeDates(d: string | null) {
    if (d === '') return notify('请先选择改期日期。')
    const changed =
      d === null ? toInbox.map((t) => moveTask(t, null)) : toMove.map(({ task, day }) => moveTask(task, day))
    if (!changed.length) return
    void run(async () => {
      await save(...changed)
      notify(
        d
          ? '已将 ' + changed.length + ' 件任务改到 ' + d + (schedule.end !== d ? ' 至 ' + schedule.end : '')
          : '已将 ' + changed.length + ' 件待办移入收件箱',
      )
      setBulk([])
    })
  }
  return (
    <div className="dy stack dy-page-layout">
      <PageToolbar
        start={
          <>
            <DateNav date={date} setDate={setDate} />
            <div className="seg wrap">
              {taskTabs.map((v) => (
                <button key={v} aria-pressed={view === v} onClick={() => switchView(v)}>
                  {v}
                </button>
              ))}
            </div>
          </>
        }
        end={
          <>
            <SearchBox
              value={search}
              change={(value) => {
                setPage(0)
                setSearch(value)
              }}
              hint="搜索任务、项目或备注，也可输入目标或日期"
              placeholder="搜任务、日期、项目或目标"
            />
            <button
              className="btn primary"
              onClick={() => open({ mode: 'task', task: trackCreated({ ...prepare(), title: '' }) })}
            >
              <ListPlus />
              新建任务
            </button>
          </>
        }
      />
      <section className="card stack dy-task-panel">
        <div className="between wrap dy-task-filter">
          {view !== '回收站' && (
            <form
              className="quick-add"
              onSubmit={(e) => {
                e.preventDefault()
                if (!text.trim() || busy) return
                void run(async () => {
                  const task = prepare()
                  await save(task)
                  setBulk([])
                  setText('')
                  setSearch('')
                  if (view === '已完成' || group) setView('全部')
                  setJump(task.id)
                })
              }}
            >
              {view === '收件箱' ? <Inbox /> : <CalendarDays />}
              <input
                aria-label="快速添加任务"
                readOnly={busy}
                maxLength={120}
                value={text}
                placeholder={view === '收件箱' ? '记入收件箱，稍后安排' : '记入 ' + md(date) + '，按回车保存'}
                onChange={(e) => setText(e.target.value)}
              />
              <button aria-label="保存任务" className="icon-btn" disabled={busy || !text.trim()}>
                <CornerDownLeft />
              </button>
            </form>
          )}
          {shortcuts.length > 0 && (
            <div className="row wrap dy-task-views">
              {shortcuts.map((key) => (
                <button
                  key={key}
                  className="dy-shortcut"
                  aria-label={taskViews[key]}
                  aria-pressed={view === taskViews[key]}
                  onClick={() => switchView(taskViews[key])}
                >
                  {taskViews[key]} <b>{groups[key].length}</b>
                </button>
              ))}
            </div>
          )}
          <div className="row wrap dy-task-select">
            {paging()}
            {rows.length > 0 && view !== '回收站' && (
              <label className="dy-checkbox">
                {selected.length
                  ? '已选 ' + selected.length + ' 件'
                  : pages > 1
                    ? '全选本页'
                    : '全选 ' + rows.length + ' 件'}
                <input
                  type="checkbox"
                  aria-label="选择当前任务"
                  checked={selected.length === rows.length}
                  ref={(node) => {
                    if (node) node.indeterminate = selected.length > 0 && selected.length < rows.length
                  }}
                  onChange={(e) => setBulk(e.target.checked ? rows.map((t) => t.id) : [])}
                />
              </label>
            )}
          </div>
        </div>
        {selected.length > 0 && (
          <div className="row wrap dy-bulk-actions">
            <input
              type="date"
              className="dy-input"
              aria-label="批量改期日期"
              value={reschedule}
              onChange={(e) => setReschedule(e.target.value)}
            />
            {(schedule.pending > 1 || perDay > 0) && (
              <select
                aria-label="每天安排件数"
                className="dy-input"
                value={perDay}
                disabled={busy}
                onChange={(e) => setPerDay(Number(e.target.value))}
              >
                <option value={0}>安排在同一天</option>
                {Array.from({ length: 10 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    每天 {i + 1} 件
                  </option>
                ))}
              </select>
            )}
            <button
              className="btn"
              disabled={busy || !reschedule || !toMove.length}
              onClick={() => changeDates(reschedule)}
            >
              批量改期
            </button>
            <button className="link" disabled={busy || !toInbox.length} onClick={() => changeDates(null)}>
              移入收件箱
            </button>
          </div>
        )}
        {selected.length > 0 && (
          <small className="muted">
            {schedule.pending > 0 &&
              (schedule.invalid
                ? '日期超出范围，请重新选择。'
                : !reschedule
                  ? '请选择改期日期。'
                  : perDay
                    ? schedule.end
                      ? '按列表顺序从 ' +
                        reschedule +
                        ' 排至 ' +
                        schedule.end +
                        '，将改期 ' +
                        toMove.length +
                        ' 件。'
                      : ''
                    : toMove.length
                      ? '将改期 ' + toMove.length + ' 件。'
                      : '所选任务已在该日，请另选日期。')}
            {schedule.skipped > 0 && '分天改期跳过 ' + schedule.skipped + ' 件重复或已关联日程的任务。'}
            {selected.some((t) => t.status === 'completed') && '已完成的任务不会移入收件箱或改期。'}
            {selected.some((t) => t.core_rank) && '移动后取消置顶。'}
            {selected.some((t) => t.status !== 'completed' && t.due_date) && '保留截止日。'}
            {schedule.late > 0 && <span className="danger">有 {schedule.late} 件将排在截止日之后。</span>}
            {pages > 1 && '翻页取消勾选。'}
          </small>
        )}
        {error}
        {rows.length === 0 ? (
          <DailyEmpty
            icon={<Inbox />}
            inset
            reset={
              view !== '全部' || words.length
                ? () => {
                    setSearch('')
                    switchView('全部')
                  }
                : undefined
            }
          >
            {words.length ? '没有匹配的任务' : (emptyTaskViews[view] ?? '这里还没有任务，试着记下一件事。')}
          </DailyEmpty>
        ) : (
          <div>
            {rows.map((task) => (
              <TaskLine
                key={task.id}
                task={task}
                goalTitle={goalTitles.get(task.goal_id || '')}
                spent={byTask.get(task.id) || 0}
                selected={selectedIds.has(task.id)}
                onSelect={() =>
                  setBulk(selectedIds.has(task.id) ? bulk.filter((id) => id !== task.id) : [...bulk, task.id])
                }
              />
            ))}
          </div>
        )}
        {paging(true)}
      </section>
    </div>
  )
}
