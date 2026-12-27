import { useEffect, useState, type ReactNode } from 'react'
import {
  AlignLeft,
  CalendarClock,
  CalendarDays,
  CalendarArrowUp,
  Check,
  CheckCheck,
  ChevronRight,
  CircleDashed,
  Clock3,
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
import { FocusCard, HabitCard, ClosingCard } from './daily'
import { CardLayout } from './system/home'
import { todayRows } from './desktop/cards'
import type { MoneyProps } from './money/editor'
import { allDay, groups, taskTime, timeReport, type Agenda } from './time'
import { useAction } from './ui'
import { reviewableAgenda, taskRank } from './daily/rules'
import {
  taskGroups,
  taskPageSize,
  homeTaskOrder,
  taskViewFocus,
  taskViews,
  type TaskView,
} from './daily/taskViews'
import { useLife } from './life'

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
  value,
  sub,
  tone,
  action,
}: {
  title: string
  icon: ReactNode
  value: ReactNode
  sub: string
  tone: string
  action: () => void
}) {
  return (
    <button className={'paper-note ' + tone} onClick={action}>
      <span>
        {icon}
        {title}
      </span>
      <strong>{value}</strong>
      <small>{sub}</small>
    </button>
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
  const { records, busy: saving } = useLife()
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
  const pending = new Set(day.missing.filter((a) => reviewableAgenda(a, records, clock)))
  const schedule = [...day.within].sort((a, b) => Number(pending.has(b)) - Number(pending.has(a)))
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
  const shown = view ? listed.slice(0, filter?.limit ?? taskPageSize) : listed
  const deadlineIds = new Set(deadlines.map((t) => t.id))
  const tomorrow = addDays(date, 1)
  const grouped = groups(day.rows, 'area_id')
  const scheduleText = [
    day.calendar ? '日历 ' + duration(day.calendar) : '',
    day.planned ? '计划 ' + duration(day.planned) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const time = () => navigate('time')
  const calendarLinked = !!money.settings.calendarIds.length
  const openTime = (t: Task) => open({ mode: 'time', type: 'approximate', task: t })
  const title = current ? '今日' : '当日'
  return (
    <div className="home">
      <CardLayout
        parts={{
          focus: <FocusCard />,
          habits: <HabitCard />,
          closing: <ClosingCard />,
          family: <FamilyCard />,
          overview: (
            <div className="overview">
              <Note
                title="事项进度"
                tone="green"
                icon={<CheckCheck />}
                value={
                  <>
                    {completed}
                    <em> / {planned.length} 项</em>
                  </>
                }
                sub={
                  planned.length
                    ? planned.length === completed
                      ? '已全部完成'
                      : '还剩 ' + (planned.length - completed) + ' 项'
                    : '点击添加第一件事'
                }
                action={() => {
                  setFilter(undefined)
                  const field = document.querySelector<HTMLInputElement>('#new-task')
                  if (field) field.focus()
                  else navigate('tasks')
                }}
              />
              <Note
                title="日程安排"
                tone="clay"
                icon={<CalendarClock />}
                value={
                  <>
                    {day.within.length}
                    <em> 项</em>
                  </>
                }
                sub={scheduleText || (day.within.length ? '查看日程' : '查看时间轴')}
                action={time}
              />
              <Note
                title="实际投入"
                tone="blush"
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
                      : day.actual
                        ? day.rows.length + ' 条时间记录'
                        : '还没有记录时间'
                }
                action={time}
              />
            </div>
          ),
          tasks: (
            <section className="card tasks">
              <header className="between wrap">
                <h2>
                  <ListChecks />
                  {view ? labels[view] + ' · ' + listed.length : title + '事项'}
                </h2>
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
                  <span className="badge">
                    {completed} / {planned.length}
                  </span>
                )}
              </header>
              <form
                className="quick-add"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!input.trim()) return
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
                  disabled={busy}
                  maxLength={120}
                  onChange={(e) => setInput(e.target.value)}
                />
                <button
                  className="icon-btn"
                  aria-label="添加事项"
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
              {listed.length === 0 && (
                <div className="quiet">
                  <NotebookPen />
                  {history ? '没有遗留事项' : '输入标题，按回车就能记下。'}
                </div>
              )}
              <div className="task-list" key={date + (view || '')}>
                {shown.map((t) => {
                  const done = t.status === 'completed'
                  const related = items.find((i) => i.task_id === t.id)
                  const spent = taskTime(t, day.rows, items, links)
                  const detail = [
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
                    related ? '关联 · ' + related.title : null,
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
                        <b className="ellipsis">{t.title}</b>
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
                          <button
                            className="icon-btn"
                            aria-label={'补记耗时 · ' + t.title}
                            title="补记耗时"
                            onClick={() => openTime(t)}
                          >
                            <Clock3 />
                          </button>
                          {!running && !done && (
                            <button
                              className="icon-btn"
                              aria-label={'开始计时 · ' + t.title}
                              title="现在开始计时"
                              onClick={() => open({ mode: 'time', type: 'timer', task: t })}
                            >
                              <Timer />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )
                })}
                {view && shown.length < listed.length && (
                  <button
                    className="link"
                    onClick={() => setFilter({ date, view, limit: shown.length + taskPageSize })}
                  >
                    查看更多 · 还有 {listed.length - shown.length} 件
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
                  {title}日程
                </h2>
                <button className="link" onClick={() => open({ mode: 'time', type: 'plan' })}>
                  <Plus />
                  添加计划
                </button>
              </header>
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
              {day.within.length === 0 ? (
                <div className="quiet">
                  <CalendarClock />
                  这一天没有日程安排
                </div>
              ) : (
                <div className="agenda-list">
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
                        onClick={() => open({ mode: 'agenda', item: a })}
                        title={a.title}
                        className={'agenda-line ' + (clock >= start && clock < end ? 'ongoing' : '')}
                      >
                        <span>{label}</span>
                        <div style={{ borderColor: cal?.color }}>
                          <b className="ellipsis">{a.title}</b>
                          <small className="ellipsis">
                            {pending.has(a) && <span className="agenda-unlogged">待补记 · </span>}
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
            </section>
          ),
          activity: (
            <section className="card activity">
              <header className="between">
                <h2>
                  <AlignLeft />
                  时间去向
                </h2>
                <button className="link" onClick={time}>
                  查看明细
                  <ChevronRight />
                </button>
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
                <div className="quiet compact">
                  <CircleDashed />
                  记录后可查看各领域用时
                </div>
              )}
            </section>
          ),
        }}
      />
    </div>
  )
}
const colors = ['#829871', '#ca9277', '#8da4b2', '#bf8793', '#b7a276', '#978fa1']
