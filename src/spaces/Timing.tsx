import { useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, SlidersHorizontal } from 'lucide-react'
import {
  active,
  addDays,
  dayName,
  duration,
  hm,
  iso,
  md,
  minutes,
  moveMonth,
  now,
  period,
  revise,
  shanghai,
  today,
  type Task,
  type Plan,
} from '../model'
import { agendaIn, allDay, days, reschedule, snapOffset, timeReport, type Agenda } from '../time'
import { hourHeight, positions, slotName, timeLabel } from '../time-layout'
import { scheduleTask } from '../daily/schedule'
import { useLife } from '../life'
import { Modal, useAction } from '../ui'
import { PageToolbar } from '../PageLayout'
export { FocusCard as TimerTools } from '../Focus'

function ScheduleSettings({ close }: { close: () => void }) {
  const { settings, calendarNames, save, notify } = useLife()
  const [step, snap] = useState(settings.timeSnap ?? 15)
  const [capacity, setCapacity] = useState(settings.dailyCapacity ?? 8)
  const [purposes, mark] = useState(settings.calendarPurposes ?? {})
  const { run, busy, error } = useAction()
  return (
    <Modal title="排程偏好" onClose={close}>
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await save({
              ...settings,
              timeSnap: step,
              dailyCapacity: capacity,
              calendarPurposes: purposes,
              updated_at: now(),
            })
            notify('排程偏好已更新')
            close()
          })
        }}
      >
        <label>
          计划吸附间隔
          <select value={step} onChange={(e) => snap(+e.target.value)}>
            {[5, 10, 15, 30, 60].map((m) => (
              <option key={m} value={m}>
                {m} 分钟
              </option>
            ))}
          </select>
        </label>
        <label>
          每日安排超过多少小时提醒
          <input
            type="number"
            step={0.5}
            min={0.5}
            max={24}
            value={capacity}
            required
            onChange={(e) => setCapacity(+e.target.value)}
          />
        </label>
        {!!settings.calendarIds.length && (
          <>
            <h3>苹果日历用途</h3>
            {settings.calendarIds.map((id) => (
              <label key={id}>
                {calendarNames[id] || id}
                <select
                  value={purposes[id] ?? '日程安排'}
                  onChange={(e) => mark({ ...purposes, [id]: e.target.value })}
                >
                  {['日程安排', '预定计划', '实际记录', '仅供参考'].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
            ))}
            <small>用途只作标注。外部日历只作日程参考，实际用时来自任务执行。</small>
          </>
        )}
        {error}
        <button className="btn primary" disabled={busy}>
          保存偏好
        </button>
      </form>
    </Modal>
  )
}

type Mode = 'day' | 'week' | 'month'
type Props = {
  items: Agenda[]
  tasks: Task[]
  date: string
  setDate: (day: string) => void
  calendarStatus?: ReactNode
  mode: Mode
  setMode: (mode: Mode) => void
}
type Drag = { task?: Task; plan?: Plan; dy: number }
export function useMoveTask() {
  const { notify, save, settings } = useLife()
  const { run, error, busy } = useAction()
  const payload = useRef<Drag | null>(null)
  const [hover, setHover] = useState<{ day: string; minute: number; actual: boolean }>()
  const step = settings.timeSnap || 15
  function clear() {
    payload.current = null
    setHover(undefined)
  }
  function begin(e: DragEvent<HTMLElement>, task?: Task, plan?: Plan, keepOffset = false) {
    if (busy || (!task && !plan)) {
      e.preventDefault()
      return
    }
    payload.current = {
      task,
      plan,
      dy: keepOffset ? e.clientY - e.currentTarget.getBoundingClientRect().top : 0,
    }
    e.dataTransfer.setData('text/plain', task?.id || plan!.id)
    e.dataTransfer.effectAllowed = 'move'
  }
  function drag(
    e: DragEvent<HTMLElement>,
    day: string,
    first?: number,
    actual = false,
    drop = false,
    onActual?: (p: Plan, start: string) => void,
  ) {
    if (!payload.current || (actual && !payload.current.plan)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const { task, plan, dy } = payload.current
    const baseTime =
      first === undefined
        ? undefined
        : snapOffset(
            first * 60 + ((e.clientY - e.currentTarget.getBoundingClientRect().top - dy) * 60) / hourHeight,
            step,
          )
    if (!drop) {
      setHover({ day, minute: baseTime ?? 0, actual })
      return
    }
    clear()
    const slot =
      baseTime === undefined
        ? plan
          ? hm(shanghai(Date.parse(plan.start_at)))
          : task?.start_time
        : timeLabel(baseTime)
    if (actual && plan && slot) {
      onActual?.(plan, iso(day, slot))
      return
    }
    void run(async () => {
      if (task && slot) {
        await save(
          ...scheduleTask(
            task,
            plan,
            iso(day, slot),
            plan ? minutes(plan.start_at, plan.end_at) : task.planned_minutes || 30,
          ),
        )
      } else if (task) {
        await save(revise(task, { planned_date: day, status: 'planned' }))
      } else if (plan) {
        // A legacy unlinked plan can be repositioned but never silently becomes a new task.
        await save(
          baseTime === undefined
            ? {
                ...plan,
                start_at: iso(day, slot!),
                end_at: shanghai(
                  Date.parse(iso(day, slot!)) + Date.parse(plan.end_at) - Date.parse(plan.start_at),
                ),
                updated_at: now(),
              }
            : reschedule(plan, day, baseTime, step),
        )
      }
      notify('已安排到 ' + md(day) + (slot ? ' ' + slot : '') + (task?.series_id ? '，仅调整本次' : ''))
    })
  }
  return { begin, clear, drag, hover, busy, error, step }
}

export function unslotted(tasks: Task[], items: Agenda[], day: string) {
  const linked = new Set(items.filter((a) => a.kind === 'plan').map((a) => a.task_id))
  return tasks.filter(
    (t) => t.planned_date === day && !linked.has(t.id) && !t.deleted_at && t.status !== 'cancelled',
  )
}
export function TaskChip({ task, move }: { task: Task; move: ReturnType<typeof useMoveTask> }) {
  const { open } = useLife()
  return (
    <button
      className="t-chip ellipsis"
      title={task.title}
      draggable={task.status !== 'completed'}
      onClick={() => open({ mode: 'task', task })}
      onDragStart={(e) => move.begin(e, task)}
      onDragEnd={move.clear}
    >
      {task.status === 'completed' ? '✓ ' : ''}
      {task.title}
    </button>
  )
}

export function ScheduleBar({ calendarStatus, mode, setMode, items, date, setDate, tasks }: Props) {
  const [editing, edit] = useState(false)
  const [full, setFull] = useState(false)
  const { settings, records, spaceId, clock, open } = useLife()
  const move = useMoveTask()
  const range = period(date, mode)
  const monthly = mode === 'month'
  const capacity = (settings.dailyCapacity ?? 8) * 60
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const columns = useMemo(() => {
    const projects = active(records, 'project').filter(
      (p) => !p.archived && p.deadline && (!spaceId || p.space_id === spaceId),
    )
    const window = agendaIn(items, range)
    const pending = new Map<string, Task[]>()
    const linked = new Set(items.filter((a) => a.kind === 'plan').map((a) => a.task_id))
    for (const task of tasks) {
      const d = task.planned_date
      if (
        !d ||
        d < range.start ||
        d >= range.end ||
        linked.has(task.id) ||
        task.deleted_at ||
        task.status === 'cancelled'
      )
        continue
      const list = pending.get(d) || []
      list.push(task)
      pending.set(d, list)
    }
    return days(range).map((day) => {
      const { within, planned, calendar } = timeReport([], window, period(day, 'day'))
      const waiting = pending.get(day) || []
      const deadlines = projects.filter((p) => p.deadline === day).map((p) => p.title)
      const all = within.length + waiting.length
      const done =
        within.filter((a) => a.kind === 'plan' && a.status === 'completed').length +
        waiting.filter((t) => t.status === 'completed').length
      return { day, within, waiting, deadlines, all, done, load: planned + calendar }
    })
  }, [range.start, range.end, items, records, tasks, spaceId])
  const times = columns.flatMap((d) => d.within.filter((a) => !allDay(a)))
  const first = full
    ? 0
    : Math.min(
        7,
        ...times.map((t) =>
          t.start_at.slice(0, 10) !== t.end_at.slice(0, 10)
            ? 0
            : +hm(shanghai(Date.parse(t.start_at))).slice(0, 2),
        ),
      )
  const last = full
    ? 24
    : Math.max(
        21,
        ...times.map((t) =>
          t.start_at.slice(0, 10) !== t.end_at.slice(0, 10)
            ? 24
            : Math.min(24, Number(hm(shanghai(Date.parse(t.end_at))).slice(0, 2)) + 1),
        ),
      )
  const shift = (n: number) =>
    setDate(monthly ? moveMonth(date, n) : addDays(date, n * (mode === 'week' ? 7 : 1)))
  const periodLabel = monthly
    ? date.slice(0, 4) + '年' + Number(date.slice(5, 7)) + '月'
    : mode === 'week'
      ? md(range.start) + ' – ' + md(addDays(range.end, -1))
      : md(date) + ' · ' + dayName(date)
  function drill(day: string) {
    setDate(day)
    setMode(monthly ? 'week' : 'day')
  }
  function label(day: string) {
    return (
      <button
        className="t-datehead"
        aria-label={'查看 ' + day + ' ' + dayName(day)}
        onClick={(event) => {
          event.stopPropagation()
          drill(day)
        }}
      >
        <span>
          {mode === 'week' ? '周' + dayName(day).slice(-1) + ' ' : ''}
          {Number(day.slice(-2))}
        </span>
      </button>
    )
  }
  return (
    <>
      <PageToolbar
        start={
          <div className="seg">
            {(['month', 'week', 'day'] as Mode[]).map((u, i) => (
              <button key={u} aria-pressed={mode === u} onClick={() => setMode(u)}>
                {['月日历', '周日历', '日时间轴'][i]}
              </button>
            ))}
          </div>
        }
        end={
          <div className="row wrap schedule-tools">
            {calendarStatus}
            <button className="link" onClick={() => edit(true)}>
              <SlidersHorizontal />
              排程偏好
            </button>
          </div>
        }
      />
      {mode !== 'day' && (
        <section className="card t-calendar">
          <div className="between wrap">
            <div className="row">
              <button className="icon-btn" aria-label="上个周期" onClick={() => shift(-1)}>
                <ChevronLeft />
              </button>
              <h2>{periodLabel}</h2>
              <button className="icon-btn" aria-label="下个周期" onClick={() => shift(1)}>
                <ChevronRight />
              </button>
              <button className="link" onClick={() => setDate(today())}>
                今天
              </button>
            </div>
            <small>
              {monthly ? '点日期查看当周 · 拖动任务可改期' : '点日期进入时间轴 · 拖动任务调整排期'}
            </small>
            {!monthly && (
              <button className="link" onClick={() => setFull(!full)}>
                {full ? '聚焦时段' : '显示全天'}
              </button>
            )}
          </div>
          {move.error}
          {monthly ? (
            <div className="t-month-grid">
              {[...'一二三四五六日'].map((d) => (
                <small key={d}>周{d}</small>
              ))}
              {Array.from({ length: (new Date(range.start).getUTCDay() || 7) - 1 }, (_, i) => (
                <div key={'before' + i} className="t-fill" aria-hidden="true">
                  {Number(addDays(range.start, i - (new Date(range.start).getUTCDay() || 7) + 1).slice(-2))}
                </div>
              ))}
              {columns.map(({ day, within, waiting, load, all, done, deadlines }) => {
                const over = load > capacity
                const slots = [...within, ...waiting]
                return (
                  <div
                    className={
                      't-calendar-day' +
                      (day === date ? ' selected' : '') +
                      (day === today() ? ' today' : '') +
                      (move.hover?.day === day ? ' over' : '')
                    }
                    key={day}
                    data-day={day}
                    onDragOver={(e) => move.drag(e, day)}
                    onDrop={(e) => move.drag(e, day, undefined, false, true)}
                    onClick={() => drill(day)}
                  >
                    <div className="between">
                      {label(day)}
                      {all > 0 && (
                        <small
                          className={over ? 't-overloaded' : ''}
                          title={done + ' / ' + all + ' 已完成 · ' + duration(load)}
                        >
                          {over ? '超量' : load ? duration(load) : all + ' 项'}
                        </small>
                      )}
                    </div>
                    {deadlines.length > 0 && (
                      <span className="t-due ellipsis" title={deadlines.join('、')}>
                        截止 · {deadlines.join('、')}
                      </span>
                    )}
                    {slots.slice(0, deadlines.length ? 1 : 2).map((a) => {
                      const task =
                        a.kind === 'task' ? a : a.kind === 'event' ? undefined : byId.get(a.task_id || '')
                      const plan = a.kind === 'plan' ? a : undefined
                      const done = task?.status === 'completed' || plan?.status === 'completed'
                      return (
                        <button
                          key={a.id}
                          draggable={!done && a.kind !== 'event'}
                          className={
                            't-calendar-item ellipsis' +
                            (done ? ' done' : '') +
                            (a.kind === 'event' ? ' apple' : '')
                          }
                          title={a.kind === 'task' ? a.title : slotName(a) + ' · ' + a.title}
                          onDragStart={(e) => move.begin(e, task, plan)}
                          onDragEnd={move.clear}
                          onClick={(e) => {
                            e.stopPropagation()
                            if (task) open({ mode: 'task', task })
                            else if (a.kind !== 'task') open({ mode: 'agenda', item: a })
                          }}
                        >
                          {done ? (
                            '✓ '
                          ) : a.kind === 'task' || allDay(a) ? (
                            ''
                          ) : (
                            <span className="t-month-time">{hm(shanghai(Date.parse(a.start_at))) + ' '}</span>
                          )}
                          {a.title}
                        </button>
                      )
                    })}
                    {all > (deadlines.length ? 1 : 2) && (
                      <button
                        className="t-more"
                        aria-label={'查看 ' + day + ' 全部 ' + all + ' 项'}
                        onClick={(event) => {
                          event.stopPropagation()
                          setDate(day)
                          setMode('day')
                        }}
                      >
                        另有 {all - (deadlines.length ? 1 : 2)} 项
                      </button>
                    )}
                  </div>
                )
              })}
              {Array.from({ length: (8 - new Date(range.end).getUTCDay()) % 7 }, (_, i) => (
                <div key={'after' + i} className="t-fill" aria-hidden="true">
                  {i + 1}
                </div>
              ))}
            </div>
          ) : (
            <div className="t-week-scroll">
              <div className="t-week-grid" style={{ '--hour': hourHeight + 'px' } as CSSProperties}>
                <small>{columns.some((d) => d.waiting.length) ? '待安排' : '时间'}</small>
                {columns.map(({ day, within, waiting, deadlines, load }) => (
                  <div key={day} className={'t-week-head' + (day === today() ? ' today' : '')}>
                    {label(day)}
                    {(load > capacity ||
                      deadlines.length > 0 ||
                      within.some(allDay) ||
                      waiting.length > 0) && (
                      <div className="t-week-queue" aria-label={day + ' 待安排与全天事项'}>
                        {load > capacity && (
                          <small className="t-overloaded">超量 {duration(load - capacity)}</small>
                        )}
                        {deadlines.map((title) => (
                          <span key={title} title={title} className="t-due ellipsis">
                            截止 · {title}
                          </span>
                        ))}
                        {within.filter(allDay).map((a) => (
                          <button
                            className="t-chip ellipsis"
                            title={a.title}
                            key={a.id}
                            onClick={() => open({ mode: 'agenda', item: a })}
                          >
                            {a.title}
                          </button>
                        ))}
                        {waiting.map((t) => (
                          <TaskChip task={t} key={t.id} move={move} />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                <div className="t-hours" style={{ height: hourHeight * (last - first) }}>
                  {Array.from({ length: last - first + 1 }, (_, i) => (
                    <small style={{ top: i * hourHeight }} key={i}>
                      {String(first + i).padStart(2, '0')}
                    </small>
                  ))}
                </div>
                {columns.map(({ day, within }) => (
                  <div
                    key={day}
                    className="t-track"
                    aria-label={day + ' 日程'}
                    data-day={day}
                    onDragOver={(e) => move.drag(e, day, first)}
                    onDrop={(e) => move.drag(e, day, first, false, true)}
                  >
                    {positions(within, day, first, clock, last).map(({ item, top, height, lane, lanes }) => {
                      if (item.kind === 'session') return null
                      const task = byId.get(item.task_id || '')
                      const complete =
                        task?.status === 'completed' || (item.kind === 'plan' && item.status === 'completed')
                      return (
                        <button
                          className={
                            't-event' + (complete ? ' done' : '') + (item.kind === 'event' ? ' apple' : '')
                          }
                          key={item.id}
                          data-overlap={lanes > 1 || undefined}
                          title={slotName(item) + ' · ' + item.title}
                          style={{
                            top,
                            height: height - 1,
                            left: (lane * 100) / lanes + '%',
                            width: 100 / lanes + '%',
                          }}
                          draggable={!complete && item.kind === 'plan' && item.start_at.slice(0, 10) === day}
                          onDragStart={(e) =>
                            move.begin(e, task, item.kind === 'plan' ? item : undefined, true)
                          }
                          onDragEnd={move.clear}
                          onClick={() =>
                            task ? open({ mode: 'task', task }) : open({ mode: 'agenda', item })
                          }
                        >
                          <strong>
                            {complete ? '✓ ' : ''}
                            {item.title}
                          </strong>
                          {height >= 36 && <small>{slotName(item)}</small>}
                        </button>
                      )
                    })}
                    {move.hover?.day === day && (
                      <span className="t-drop" style={{ top: (move.hover.minute / 60 - first) * hourHeight }}>
                        {timeLabel(move.hover.minute)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
      {editing && <ScheduleSettings close={() => edit(false)} />}
    </>
  )
}
