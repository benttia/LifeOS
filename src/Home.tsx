import { useEffect, useState, type ReactNode } from 'react'
import {
  AlignLeft,
  CalendarClock,
  CalendarDays,
  CalendarArrowUp,
  Check,
  CheckCheck,
  Pin,
  ChevronRight,
  CircleDashed,
  CornerDownLeft,
  ListChecks,
  NotebookPen,
  Plus,
  RefreshCw,
  Timer,
  TimerReset,
} from 'lucide-react'
import type { Editor } from './editors'
import type { Calendar } from './calendar'
import {
  active,
  addDays,
  duration,
  hm,
  md,
  newTask,
  period,
  revise,
  shanghai,
  today,
  toggle,
  type Save,
  type Task,
  type Link,
  type Session,
} from './model'
import { FamilyCard, MoneySummary } from './money'
import { ProjectSummary, RepeatSummary } from './daily/TaskBoard'
import { FocusCard } from './Focus'
import { CardLayout, hasTaskPriorities } from './system/home'
import { CardMenu } from './desktop'
import { todayRows } from './desktop/cards'
import type { MoneyProps } from './money/editor'
import { allDay, groups, taskTime, timeReport, type Agenda } from './time'
import { useAction } from './ui'
import { agendaVisible, pinnedTasks, spaceVisible, taskRank } from './daily/rules'
import {
  taskGroups,
  taskPageSize,
  homeTaskOrder,
  taskViewFocus,
  taskViews,
  type TaskView,
} from './daily/taskViews'
import { useLife } from './life'
import './home.css'

import type { Page } from './life'
type Props = {
  input: string
  setInput: (text: string) => void
  date: string
  tasks: Task[]
  sessions: Session[]
  links: Link[]
  items: Agenda[]
  save: Save
  open: (e: Editor) => void
  navigate: (p: Page, spaceId?: string, focusId?: string) => void
  calendar: Calendar
  money: MoneyProps
  running?: Session
  clock: string
}
export function CalendarStatus({
  calendar,
  connect,
  enabled,
}: {
  calendar: Calendar
  connect: () => void
  enabled: boolean
}) {
  const { refresh, pending, error, status, restricted, last, missing } = calendar
  if (!enabled)
    return (
      <button onClick={connect} className="link">
        <CalendarDays />
        连接苹果日历
      </button>
    )
  return (
    <div className="row cal-state">
      <button
        className={'link ' + (restricted || error || missing ? 'danger' : '')}
        title={error || '管理苹果日历'}
        onClick={connect}
      >
        {restricted
          ? '日历读取受限'
          : error
            ? '读取失败'
            : missing
              ? '部分日历不可见'
              : last
                ? '日历已刷新 · ' + hm(last)
                : status === 'undetermined' && !pending
                  ? '等待授权'
                  : '日历读取中'}
      </button>
      <button
        aria-label="刷新日历"
        title="刷新日历"
        className="icon-btn"
        disabled={pending}
        onClick={() => void refresh()}
      >
        <RefreshCw className={pending ? 'spin' : ''} />
      </button>
    </div>
  )
}
function Note({
  title,
  icon,
  progress,
  value,
  sub,
  action,
}: {
  title: string
  icon: ReactNode
  progress?: number
  value: ReactNode
  sub: string
  action: () => void
}) {
  return (
    <button className="paper-note" title={sub} onClick={action}>
      <span className="note-symbol" aria-hidden="true">
        {icon}
        {progress != null && (
          <svg className="note-ring" viewBox="0 0 44 44" fill="none">
            <circle cx="22" cy="22" r="20" stroke="currentColor" opacity=".16" />
            <circle
              cx="22"
              cy="22"
              r="20"
              stroke="currentColor"
              pathLength="100"
              strokeDasharray={progress * 100 + ' 100'}
              transform="rotate(-90 22 22)"
            />
          </svg>
        )}
      </span>
      <span className="note-label">{title}</span>
      <span className="note-data">
        <strong>{value}</strong>
        {sub && <small>{sub}</small>}
      </span>
    </button>
  )
}
function CarryTask({ task, busy }: { task: Task; busy: boolean }) {
  const { records, navigate, open } = useLife()
  const project =
    task.project_id &&
    active(records, 'project').find(
      (p) => p.title === task.project_id && !p.archived && spaceVisible(records, p.space_id, 'projects'),
    )
  const goalId = task.goal_id || (project && project.goal_id)
  const goal =
    goalId &&
    active(records, 'goal').find((g) => g.id === goalId && spaceVisible(records, g.space_id, 'goals'))
  return (
    <div className="carry-subject">
      <button
        className="ellipsis"
        disabled={busy}
        title={task.title}
        onClick={() => open({ mode: 'task', task })}
      >
        {!!task.core_rank && <Pin size={13} aria-label="原计划核心任务" />}
        {task.title}
      </button>
      {(project || goal) && (
        <div className="carry-links">
          {project && (
            <button
              className="ellipsis"
              title={'打开项目 · ' + project.title}
              onClick={() => navigate('projects', '', project.id)}
            >
              项目 · {project.title}
            </button>
          )}
          {goal && (
            <button
              className="ellipsis"
              title={'打开目标 · ' + goal.title}
              onClick={() => navigate('goals', '', goal.id)}
            >
              目标 · {goal.title}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// Keep one-off tasks reachable when a daily routine has many unfinished dates.
// Only group instances of the same series, never unrelated tasks with the same name.
function priorGroups(rows: Task[]) {
  const series = new Map<string, Task[]>()
  const groups: Task[][] = []
  for (const task of rows) {
    const key =
      task.series_id && !task.due_date && JSON.stringify([task.series_id, task.title, task.project_id])
    const group = key && series.get(key)
    if (group) group.push(task)
    else {
      const next = [task]
      groups.push(next)
      if (key) series.set(key, next)
    }
  }
  return groups
}

function RecentTime({ sessions, date }: { sessions: Session[]; date: string }) {
  const { navigate } = useLife()
  const recent = timeReport(sessions, [], { start: addDays(date, -7), end: date })
  if (!recent.actual) return null
  // Reuse the timeline's overlap and midnight rules for each day.
  const source = recent.rows.map((r) => r.record)
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(date, -i - 1)
    return { day, minutes: timeReport(source, [], period(day, 'day')).actual }
  }).filter((d) => d.minutes > 0)
  const peak = Math.max(...days.map((d) => d.minutes))
  return (
    <div className="recent-time">
      <div className="between wrap">
        <span>过去 7 天</span>
        <strong>{duration(recent.actual)}</strong>
      </div>
      {days.map(({ day, minutes }) => (
        <button
          key={day}
          className="row"
          title={'查看 ' + day + ' 时间轴'}
          onClick={() => navigate('time', '', '@time:day:' + day)}
        >
          <span>{md(day)}</span>
          <progress aria-hidden="true" value={minutes} max={peak} />
          <span>{duration(minutes)}</span>
          <ChevronRight size={16} />
        </button>
      ))}
    </div>
  )
}

export function Home({
  input,
  setInput,
  date,
  tasks,
  sessions,
  links,
  items,
  open,
  navigate,
  save,
  calendar,
  money,
  running,
  clock,
}: Props) {
  const { records, busy: saving, settings, startFocus } = useLife()
  const combined = hasTaskPriorities(settings)
  const [filter, setFilter] = useState<{ date: string; view: TaskView; limit?: number }>()
  const [move, setMove] = useState<{ before: Task; to: string; fromView: string }>()
  const { run, busy: moving, error } = useAction()
  const busy = saving || moving
  const moved =
    move?.fromView === date &&
    tasks.find(
      (t) =>
        t.id === move.before.id &&
        t.planned_date === move.to &&
        t.revision === (move.before.revision || 0) + 1,
    )
  const reschedule = (t: Task, to: string) =>
    run(async () => {
      await save(
        revise(t, {
          planned_date: to,
          status: t.status === 'inbox' ? 'planned' : t.status,
          monthly_day: undefined,
        }),
      )
      setMove({ before: t, to, fromView: date })
    })
  const undo = () =>
    run(async () => {
      if (!move || !moved) return
      const { planned_date, status, core_rank, monthly_day } = move.before
      await save(
        revise(moved, {
          planned_date,
          status,
          monthly_day,
          core_rank: planned_date && core_rank ? taskRank(records, moved.id, planned_date, core_rank) : null,
        }),
      )
      setMove(undefined)
    })
  const day = timeReport(sessions, items, period(date, 'day'))

  const schedule = day.within
  const current = date === today()
  const groupsByDate = taskGroups(records, tasks, date, today())
  const { prior } = groupsByDate
  const deadlines = current ? [...groupsByDate.due, ...groupsByDate.late] : []
  const labels = taskViews
  const view =
    filter?.date === date && (filter.view === 'prior' || (current && groupsByDate[filter.view].length))
      ? filter.view
      : undefined
  // Reopening a completed task should not reactivate an exhausted deadline filter.
  useEffect(() => {
    if (filter && !view) setFilter(undefined)
  }, [filter, view])
  const history = view === 'prior'
  const planned = todayRows(records, tasks, date)
  const completed = planned.filter((t) => t.status === 'completed').length
  const listed = (view ? groupsByDate[view] : planned).slice().sort(homeTaskOrder)
  const rows = history ? priorGroups(listed) : listed.map((t) => [t])
  const shown = view ? rows.slice(0, filter?.limit ?? taskPageSize) : rows
  const priority = combined && !view ? pinnedTasks(records, date) : []
  const pinned = new Set(priority.map((t) => t.id))
  const remaining = shown.filter(([t]) => !pinned.has(t.id))
  const suggestions =
    !view && current && !planned.length
      ? priorGroups(prior.slice().sort(homeTaskOrder))
          .slice(0, 3)
          .map((group) => group[0])
      : []
  const deadlineIds = new Set(deadlines.map((t) => t.id))
  const tomorrow = addDays(date, 1)
  const grouped = groups(day.rows, 'area_id')
  const scheduleText = [
    day.calendar ? '日历 ' + duration(day.calendar) : '',
    day.planned ? '计划 ' + duration(day.planned) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const time = () => navigate('time', '', '@time:day')
  const calendarLinked = !!money.settings.calendarIds.length
  const title = current ? '今日' : '当日'
  const next = current
    ? day.within.find(
        (a) =>
          !allDay(a) &&
          Date.parse(a.end_at) > Date.parse(clock) &&
          (a.kind !== 'plan' || a.status === 'planned') &&
          agendaVisible(a, records),
      )
    : undefined

  function taskRow(t: Task) {
    const done = t.status === 'completed'
    const related = items.find((i) => i.task_id === t.id)
    const spent = taskTime(t, day.rows, items, links)
    const detail = [
      related ? hm(related.start_at) : t.start_time,
      t.due_date && deadlineIds.has(t.id)
        ? t.due_date === date
          ? '今天截止'
          : '已逾期 · ' + md(t.due_date) + ' 截止'
        : null,
      view && t.planned_date !== date
        ? !t.planned_date
          ? '收件箱'
          : current && t.planned_date === addDays(date, -1)
            ? '昨天 · ' + t.planned_date
            : '计划 ' + t.planned_date
        : null,
      t.area_id,
      t.project_id,
      spent > 0 ? '已记 ' + duration(spent) : null,
      related && related.title !== t.title ? '关联 · ' + related.title : null,
    ]
      .filter(Boolean)
      .join(' · ')
    return (
      <div key={t.id} className={'task-row ' + (done ? 'done' : '')}>
        <button
          className="check"
          disabled={busy}
          role="checkbox"
          aria-checked={done}
          aria-label={t.title}
          aria-description={pinned.has(t.id) ? '核心任务' : undefined}
          onClick={() => run(() => save(toggle(t)))}
        >
          {done && <Check />}
        </button>
        <button
          className="task-name"
          disabled={busy}
          title={t.title + (t.note ? ' · ' + t.note : '') + ' · 编辑、改期或关联日程'}
          onClick={() => open({ mode: 'task', task: t })}
        >
          <b className="ellipsis">
            {pinned.has(t.id) && <Pin aria-hidden="true" size={13} />}
            {t.title}
          </b>
          {detail && <small className="ellipsis">{detail}</small>}
        </button>
        {history || (view && t.planned_date !== date) ? (
          <button className="link" disabled={busy} onClick={() => reschedule(t, date)}>
            移至{current ? '今天' : md(date)}
          </button>
        ) : (
          <>
            {!done && !related && (!t.repeat || t.repeat === 'none') && (
              <button
                className="icon-btn"
                aria-label={'移至次日 · ' + t.title}
                title={'移至次日 · ' + tomorrow}
                onClick={() => reschedule(t, tomorrow)}
                disabled={busy}
              >
                <CalendarArrowUp />
              </button>
            )}
            {!running && !done && (
              <button
                className="icon-btn"
                aria-label={'开始专注 · ' + t.title}
                title="现在开始专注"
                onClick={() => startFocus(t, related?.kind === 'plan' ? related : undefined)}
              >
                <Timer />
              </button>
            )}
          </>
        )}
      </div>
    )
  }
  return (
    <div className="home">
      <CardLayout
        parts={{
          focus: <ProjectSummary />,
          habits: <RepeatSummary />,
          pomodoro: <FocusCard />,
          family: <FamilyCard />,
          overview: (
            <div className="overview summary-strip">
              <Note
                title="事项进度"
                icon={<CheckCheck />}
                progress={planned.length ? completed / planned.length : 0}
                value={
                  !planned.length ? (
                    <em>暂无安排</em>
                  ) : (
                    <>
                      {completed}
                      <em> / {planned.length} 项</em>
                    </>
                  )
                }
                sub={planned.length && completed === planned.length ? '已全部完成' : ''}
                action={() => {
                  setFilter(undefined)
                  const field = document.querySelector<HTMLInputElement>('#new-task')
                  if (field) field.focus()
                  else navigate('tasks', '', '@tasks:today')
                }}
              />
              <Note
                title="日程安排"
                icon={<CalendarClock />}
                value={
                  <>
                    {day.within.length}
                    <em> 项</em>
                  </>
                }
                sub={scheduleText}
                action={time}
              />
              <Note
                title="实际投入"
                icon={<TimerReset />}
                value={
                  day.actual ? (
                    duration(day.actual)
                  ) : (
                    <>
                      0<em> 分钟</em>
                    </>
                  )
                }
                sub={
                  day.actual && day.approx === day.actual
                    ? '全部为估算'
                    : day.approx
                      ? '含估算 ' + duration(day.approx)
                      : ''
                }
                action={() => navigate('timeBoard')}
              />
            </div>
          ),
          tasks: (
            <section className="card tasks">
              <header className="between wrap">
                <h2>
                  <ListChecks />
                  {view ? labels[view] + ' · ' + listed.length : title + '事项'}
                  {!view && listed.length > 5 && <small className="home-count">{listed.length}</small>}
                </h2>
                <div className="home-card-actions row">
                  {view ? (
                    <div className="row wrap">
                      {!!listed.length && (
                        <button
                          className="link"
                          disabled={busy}
                          onClick={() => navigate('tasks', '', taskViewFocus(view))}
                        >
                          批量整理
                        </button>
                      )}
                      <button className="link" onClick={() => setFilter(undefined)}>
                        返回当日
                        <ChevronRight />
                      </button>
                    </div>
                  ) : prior.length || deadlines.length ? (
                    <div className="row wrap">
                      {(['due', 'late'] as const).map(
                        (key) =>
                          current &&
                          groupsByDate[key].length > 0 && (
                            <button
                              className={'badge task-alert ' + key}
                              key={key}
                              onClick={() => setFilter({ date, view: key })}
                            >
                              {labels[key]} {groupsByDate[key].length}
                            </button>
                          ),
                      )}
                      {prior.length > 0 && (
                        <button className="link" onClick={() => setFilter({ date, view: 'prior' })}>
                          以前未完成 · {prior.length}
                          <ChevronRight />
                        </button>
                      )}
                    </div>
                  ) : (
                    <button className="link" onClick={() => navigate('tasks')}>
                      管理任务
                      <ChevronRight />
                    </button>
                  )}
                  <CardMenu slot="tasks" />
                </div>
              </header>
              <form
                className="quick-add"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!input.trim() || busy) return
                  void run(async () => {
                    await save(newTask(input, date))
                    setInput('')
                    setFilter(undefined)
                  })
                }}
              >
                <Plus />
                <input
                  id="new-task"
                  aria-label="新事项"
                  placeholder={current ? '今天有什么要做的？' : '添加 ' + md(date) + ' 的事项'}
                  value={input}
                  readOnly={busy}
                  maxLength={120}
                  onChange={(e) => setInput(e.target.value)}
                />
                <button
                  className="icon-btn"
                  aria-label="添加事项"
                  title="添加事项（回车）"
                  type="submit"
                  disabled={busy || !input.trim()}
                >
                  <CornerDownLeft />
                </button>
              </form>
              {error}
              {moved && move && (
                <div className="task-moved between" role="status">
                  <span className="ellipsis" title={moved.title}>
                    「{moved.title}」
                  </span>
                  <span>已移至{move.to === today() ? '今天' : md(move.to)}</span>
                  <button className="link" disabled={busy} onClick={undo}>
                    撤销改期
                  </button>
                </div>
              )}
              {suggestions.length > 0 && (
                <div className="carry-tasks" role="group" aria-label="待安排的事项">
                  <div className="between">
                    <span>从未完成事项中安排今天</span>
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => navigate('tasks', '', taskViewFocus('prior'))}
                    >
                      批量安排
                      <ChevronRight />
                    </button>
                  </div>
                  {suggestions.map((t) => (
                    <div className="row" key={t.id}>
                      <CarryTask task={t} busy={busy} />
                      <small>
                        {!t.planned_date
                          ? '收件箱'
                          : t.planned_date === addDays(date, -1)
                            ? '昨天'
                            : t.planned_date.slice(0, 4) === date.slice(0, 4)
                              ? md(t.planned_date)
                              : t.planned_date}
                      </small>
                      <button
                        className="link"
                        disabled={busy}
                        aria-label={'移至今天 · ' + t.title}
                        onClick={() => reschedule(t, date)}
                      >
                        移至今天
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {!suggestions.length && listed.length === 0 && (
                <div className="quiet">
                  <NotebookPen />
                  {history ? '没有遗留事项' : '输入标题，按回车就能记下。'}
                </div>
              )}
              <div
                className="task-list"
                role="group"
                aria-label={title + '事项列表'}
                key={date + (view || '')}
              >
                {priority.length > 0 && (
                  <div className="priority-tasks" role="group" aria-label="核心任务">
                    {priority.map(taskRow)}
                  </div>
                )}
                {remaining.map((group) =>
                  group.length === 1 ? (
                    taskRow(group[0])
                  ) : (
                    <details
                      key={JSON.stringify([group[0].series_id, group[0].title, group[0].project_id])}
                      className="carry-series"
                    >
                      <summary>
                        <span className="ellipsis" title={group[0].title}>
                          {group[0].title}
                        </span>
                        <small>重复任务 · {group.length} 次未完成</small>
                        <ChevronRight aria-hidden="true" size={16} />
                      </summary>
                      {group.map(taskRow)}
                    </details>
                  ),
                )}

                {view && shown.length < rows.length && (
                  <button
                    className="link"
                    onClick={() => setFilter({ date, view, limit: shown.length + taskPageSize })}
                  >
                    查看更多 · 还有 {rows.slice(shown.length).reduce((n, group) => n + group.length, 0)} 件
                  </button>
                )}
              </div>
            </section>
          ),
          money: <MoneySummary {...money} />,
          agenda: (
            <section className="card home-agenda">
              <header className="between">
                <h2>
                  <CalendarDays />
                  {title}日程{schedule.length > 3 && <small className="home-count">{schedule.length}</small>}
                </h2>
                <div className="home-card-actions row">
                  <button className="link" onClick={() => navigate('time')}>
                    时间安排
                  </button>
                  <CardMenu slot="agenda" />
                </div>
              </header>
              {day.within.length === 0 ? (
                <div className="quiet">
                  <CalendarClock />
                  这一天没有日程安排
                </div>
              ) : (
                <div className="agenda-list" role="group" aria-label={title + '日程列表'}>
                  {schedule.map((a) => {
                    const actual = day.progress.find((p) => p.item.id === a.id && p.recorded)
                    const start = shanghai(Date.parse(a.start_at)),
                      end = shanghai(Date.parse(a.end_at))
                    const cal =
                      a.kind === 'event' ? calendar.calendars.find((c) => c.id === a.calendar_id) : undefined
                    const label = allDay(a)
                      ? '全天'
                      : (start.slice(0, 10) < date ? '00:00' : hm(start)) +
                        ' – ' +
                        (end.slice(0, 10) > date ? '24:00' : hm(end))
                    return (
                      <button
                        key={a.id}
                        onClick={() => {
                          const task = tasks.find((t) => t.id === a.task_id)
                          if (task) open({ mode: 'task', task })
                          else time()
                        }}
                        title={a.title}
                        className={'agenda-line ' + (clock >= start && clock < end ? 'ongoing' : '')}
                      >
                        <span>{label}</span>
                        <div style={{ borderColor: cal?.color }}>
                          <b className="ellipsis">{a.title}</b>
                          <small className="ellipsis">
                            {a === next && (
                              <span className="next-up">{clock >= start ? '进行中' : '接下来'} · </span>
                            )}
                            {actual && actual.spent > 0 ? '已记 ' + duration(actual.spent) + ' · ' : ''}
                            {cal?.title || '本地计划'} · {a.area_id || '待分类'}
                            {a.task_id ? ' · 已关联' : ''}
                          </small>
                        </div>
                        <ChevronRight size={15} />
                      </button>
                    )
                  })}
                </div>
              )}
              <div className="agenda-meta">
                <CalendarStatus
                  calendar={calendar}
                  enabled={calendarLinked}
                  connect={() => navigate('settings')}
                />
                <button className="link" onClick={time}>
                  时间轴
                  <ChevronRight />
                </button>
              </div>
            </section>
          ),
          activity: (
            <section className="card activity">
              <header className="between">
                <h2>
                  <AlignLeft />
                  时间去向
                </h2>
                <div className="home-card-actions row">
                  <button className="link" onClick={() => navigate('timeBoard')}>
                    查看明细
                    <ChevronRight />
                  </button>
                  <CardMenu slot="activity" />
                </div>
              </header>
              {grouped.length ? (
                <div className="time-share">
                  <div>
                    {grouped.map(([name, m], i) => (
                      <i
                        title={name + ' · ' + duration(m)}
                        key={name}
                        style={{
                          width: (m / day.actual) * 100 + '%',
                          background: colors[i % colors.length],
                        }}
                      />
                    ))}
                  </div>
                  {grouped.map(([name, m], i) => (
                    <div key={name} className="between">
                      <span className="ellipsis">
                        <i style={{ background: colors[i % colors.length] }} />
                        {name}
                      </span>
                      {duration(m)}
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <div className="quiet compact">
                    <CircleDashed />
                    {title}暂无用时记录
                  </div>
                  {current && <RecentTime sessions={sessions} date={date} />}
                </>
              )}
            </section>
          ),
        }}
      />
    </div>
  )
}
const colors = ['#829871', '#ca9277', '#8da4b2', '#bf8793', '#b7a276', '#978fa1']
