import { Fragment, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FolderOpen,
  ListFilter,
  PanelTop,
  Tags,
  Timer,
  type LucideIcon,
} from 'lucide-react'
import {
  addDays,
  dayName,
  duration,
  hm,
  iso,
  md,
  minutes,
  moveMonth,
  period,
  shanghai,
  type Link,
  type Plan,
  type Save,
  type Session,
  type Task,
} from './model'
import {
  allDay,
  groups,
  isRunning,
  overlappingAgenda,
  taskFor,
  timeReport,
  type Agenda,
  type Segment,
} from './time'
import { hourHeight, positions, slotName, timeLabel, timelineHours, type TimedItem } from './time-layout'
import { Modal, useAction } from './ui'
import type { Editor } from './editors'
import { useLife } from './life'
import { Board, type BoardCard } from './Board'
import { active, base, today } from './model'
import { projectSchedule, virtualRecord } from './daily/schedule'
import { scopeToSpace } from './daily/rules'
import { startFocus } from './Focus'
import { ScheduleBar, TaskChip, unslotted, useMoveTask } from './spaces/Timing'
import './time.css'

type TimeProps = {
  date: string
  setDate: (date: string) => void
  clock: string
  items: Agenda[]
  sessions: Session[]
  tasks: Task[]
  links: Link[]
  open: (editor: Editor) => void
  save: Save
  running?: Session
}
type Report = ReturnType<typeof timeReport>
type Dimension = 'area_id' | 'project_id'
type Details = { title: string; rows?: Segment[]; items?: Agenda[] }
type Drill = (details: Details) => void

const palette = ['#79916c', '#8298a9', '#c98d6c', '#bc8591', '#a291ae', '#689b91', '#ba9d59']
const defaultColors = new Map([
  ['工作', 0],
  ['学习', 1],
  ['生活', 2],
  ['健康', 3],
  ['休闲', 4],
])
function color(name: string) {
  if (!name || name === '待分类' || name === '未指定项目') return '#aaa396'
  let n = 0
  for (const c of name) n = (n * 31 + c.charCodeAt(0)) % palette.length
  return palette[defaultColors.get(name) ?? n]
}
function tagStyle(name: string) {
  return { '--t-dye': color(name) } as CSSProperties
}
function category(record: Session, field: Dimension) {
  return record[field] || (field === 'area_id' ? '待分类' : '未指定项目')
}
function delta(report: Report) {
  if (!report.planned) return '暂无任务计划'
  if (!report.matched) return '尚无已执行的计划'
  const diff = report.deviation
  if (!diff) return '与任务计划等长'
  return (diff > 0 ? '多于' : '少于') + '任务计划 ' + duration(Math.abs(diff))
}
function editorFor(item: TimedItem): Editor {
  return item.kind === 'session'
    ? { mode: 'time', type: item.precision === 'exact' ? 'exact' : 'approximate', session: item }
    : { mode: 'agenda', item }
}
function Heading({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: LucideIcon
  title: string
  hint?: string
  children?: ReactNode
}) {
  return (
    <div className="t-heading">
      <div>
        <Icon size={18} />
        <div>
          <h2>{title}</h2>
          {hint && <small>{hint}</small>}
        </div>
      </div>
      {children}
    </div>
  )
}

function Entries({
  rows = [],
  items = [],
  tasks,
  links,
  all,
  open,
}: {
  rows?: Segment[]
  items?: Agenda[]
  tasks: Task[]
  links: Link[]
  all: Agenda[]
  open: TimeProps['open']
}) {
  const names = new Map(tasks.map((t) => [t.id, t.title]))
  // An open drill-down can outlive the calendar snapshot that opened it.
  // Resolve visible items again to avoid showing an event after revocation.
  const ids = new Set(items.map((a) => a.id))
  const visibleItems = all.filter((a) => ids.has(a.id))
  if (!rows.length && !visibleItems.length) return <p className="t-empty">所选日期内没有记录。</p>
  return (
    <div className="t-list">
      {visibleItems.map((item) => (
        <button
          key={item.id}
          onClick={() => open(editorFor(item))}
          title={item.title}
          aria-label={'查看日程 · ' + item.title}
          style={tagStyle(item.area_id || '')}
        >
          <div>
            <strong>{item.title}</strong>
            <small>
              {md(shanghai(Date.parse(item.start_at)))} · {item.kind === 'event' ? '日历安排' : '任务计划'} ·{' '}
              {item.area_id || '待分类'}
              {item.kind === 'plan' && item.status === 'completed' && ' · 已完成'}
              {item.task_id &&
                names.has(item.task_id) &&
                names.get(item.task_id) !== item.title &&
                ' · ' + names.get(item.task_id)}
            </small>
          </div>
          <span>{slotName(item)}</span>
          <ChevronRight size={15} />
        </button>
      ))}
      {rows.map(({ record: s, minutes: count, overlap, invalid }) => {
        const task = names.get(taskFor(s, all, links) || '')
        const label = md(s.start_at ? shanghai(Date.parse(s.start_at)) : s.date) + ' · ' + slotName(s)
        return (
          <button
            key={s.id}
            onClick={() => open(editorFor(s))}
            title={s.title}
            aria-label={'编辑记录 · ' + s.title}
            style={tagStyle(s.area_id || '')}
          >
            <div>
              <strong>{s.title}</strong>
              <small>
                {label} · {s.area_id || '待分类'}
                {s.project_id && ' · ' + s.project_id}
                {task && ' · 事项 ' + task}
              </small>
              {(invalid || overlap) && (
                <small className="t-alert">
                  {invalid ? '计时超过 12 小时，请核对起止时间' : '重叠部分只计入开始较早的记录'}
                </small>
              )}
            </div>
            <span>{invalid ? '未计入' : (overlap ? '计入 ' : '') + duration(count)}</span>
            <ChevronRight size={15} />
          </button>
        )
      })}
    </div>
  )
}

type DayProps = TimeProps & { report: Report }
function Timeline({ date, clock, report, save, open, running, tasks, links, items }: DayProps) {
  const move = useMoveTask()
  const waiting = unslotted(tasks, items, date)
  const [execution, execute] = useState<{ plan: Plan; start: string }>()
  const [list, setList] = useState(false)
  const [fullDay, setFullDay] = useState(false)
  const { error, run, busy } = useAction()
  const [resize, setResize] = useState<{ id: string; end: string }>()
  const events = report.within.filter(allDay)
  const plans = report.within.filter((x) => !allDay(x))
  const exact = report.rows.filter((r) => r.record.start_at).map((r) => r.record)
  const problems = new Set(report.rows.filter((r) => r.invalid || r.overlap).map((r) => r.record.id))
  if (
    running?.start_at &&
    Date.parse(running.start_at) < Date.parse(iso(addDays(date, 1), '00:00')) &&
    clock >= iso(date, '00:00')
  )
    exact.push(running)
  const focus = timelineHours([...plans, ...exact], date, clock)
  const { first, last } = fullDay ? { first: 0, last: 24 } : focus
  const nowMinute = minutes(iso(date, '00:00'), iso(clock.slice(0, 10), hm(clock)))
  const height = (last - first) * hourHeight
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => first + i)
  const taskOf = (plan: Plan) => tasks.find((t) => t.id === plan.task_id)
  function column(kind: 'plan' | 'exact', records: TimedItem[]) {
    const left = kind === 'plan'
    return (
      <div
        className="t-track"
        aria-label={left ? '计划与日历' : '实际时间'}
        onDragOver={(e) => move.drag(e, date, first, !left)}
        onDrop={(e) => move.drag(e, date, first, !left, true, (plan, start) => execute({ plan, start }))}
      >
        {positions(records, date, first, clock, last).map(({ item, top, height: h, lane, lanes }) => {
          const label = slotName(item)
          const warning = problems.has(item.id)
          const draggable = item.kind === 'plan' && !move.busy && item.start_at.slice(0, 10) === date
          const live = item.kind === 'session' && isRunning(item)
          const task = item.kind === 'plan' ? taskOf(item) : undefined
          const done = item.kind === 'plan' && (item.status === 'completed' || task?.status === 'completed')
          return (
            <Fragment key={item.id}>
              <button
                data-action={(!!task && !done) || undefined}
                className={
                  't-event' +
                  (done ? ' done' : '') +
                  (warning ? ' t-anomaly' : '') +
                  (live ? ' t-ticking' : '')
                }
                style={{
                  ...tagStyle(item.area_id || ''),
                  top,
                  height: h - 1,
                  left: (lane / lanes) * 100 + '%',
                  width: 100 / lanes + '%',
                }}
                draggable={draggable}
                onDragStart={(e) => {
                  if (draggable) move.begin(e, taskOf(item), item, true)
                  else e.preventDefault()
                }}
                onDragEnd={move.clear}
                onClick={() =>
                  item.kind === 'session' && item.focusClock ? startFocus() : open(editorFor(item))
                }
                title={
                  label +
                  ' · ' +
                  item.title +
                  ' · ' +
                  (item.area_id || '待分类') +
                  (draggable ? ' · 可拖动改期' : '')
                }
              >
                <strong>
                  {item.kind === 'event' && <CalendarClock size={12} />}
                  {warning && <CircleAlert size={12} />}
                  {live && <Timer size={12} />}
                  {done && '✓ '}
                  {item.title}
                </strong>
                {h >= 37 && <small>{resize?.id === item.id ? '至 ' + hm(resize.end) : label}</small>}
                {item.kind === 'session' &&
                  item.end_at &&
                  item.start_at &&
                  !item.focusClock &&
                  !busy &&
                  item.end_at.slice(0, 10) === date && (
                    <span
                      className="t-duration-grip"
                      title="拖动调整实际结束时间"
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        const origin = e.clientY
                        const original = Date.parse(item.end_at!)
                        const target = e.currentTarget
                        let end = original
                        target.setPointerCapture(e.pointerId)
                        target.onpointermove = (ev) => {
                          end = original + Math.round(((ev.clientY - origin) / hourHeight) * 12) * 300000
                          end = Math.max(Date.parse(item.start_at!) + 60000, Math.min(end, Date.now()))
                          setResize({ id: item.id, end: shanghai(end) })
                        }
                        target.onpointerup = () => {
                          if (
                            end !== original &&
                            end <= Date.now() &&
                            minutes(item.start_at!, shanghai(end)) > 0
                          )
                            void run(async () => {
                              if (
                                item.capture_mode === 'timer' &&
                                minutes(item.start_at!, shanghai(end)) > 720
                              )
                                throw Error('计时记录不能超过 12 小时。')
                              if (
                                sessionsOverlap(
                                  report.rows.map((r) => r.record),
                                  item.plan_id,
                                  item.start_at!,
                                  shanghai(end),
                                  item.id,
                                )
                              )
                                throw Error('同一安排的时间不可重叠。')
                              await save({
                                ...item,
                                end_at: shanghai(end),
                                duration_minutes: minutes(item.start_at!, shanghai(end)),
                                updated_at: shanghai(Date.now()),
                              })
                            })
                        }
                        target.onlostpointercapture = () => {
                          target.onpointermove = null
                          target.onpointerup = null
                          setResize(undefined)
                        }
                      }}
                    />
                  )}
              </button>
              {task && item.kind === 'plan' && !done && (
                <button
                  className="t-play"
                  aria-label={'开始专注 · ' + task.title}
                  title="开始专注"
                  style={{
                    top: top + Math.max(0, (h - 28) / 2),
                    height: Math.min(h - 1, 28),
                    right: ((lanes - lane - 1) / lanes) * 100 + '%',
                  }}
                  onClick={() => startFocus(task, item)}
                >
                  <Timer size={14} />
                </button>
              )}
            </Fragment>
          )
        })}
        {move.hover && move.hover.actual === !left && (
          <span className="t-drop" style={{ top: (move.hover.minute / 60 - first) * hourHeight }}>
            {timeLabel(move.hover.minute)}
          </span>
        )}
        {!left && nowMinute >= first * 60 && nowMinute < last * 60 && (
          <span className="t-now" style={{ top: (nowMinute / 60 - first) * hourHeight }}>
            <b>{hm(clock)}</b>
          </span>
        )}
      </div>
    )
  }
  return (
    <section className="card t-timeline">
      <Heading
        icon={CalendarClock}
        title={date === clock.slice(0, 10) ? '今日时间轴' : '当日时间轴'}
        hint={
          list
            ? '点击记录查看或修改'
            : '拖动计划调整时间，拖到右栏记录实际执行。按 ' + move.step + ' 分钟吸附。'
        }
      >
        <div className="row">
          {!list && (fullDay || focus.first > 0 || focus.last < 24) && (
            <button
              className="link"
              onClick={() => {
                setFullDay(!fullDay)
              }}
            >
              {fullDay ? '聚焦时段' : '显示全天'}
            </button>
          )}
          <button className="btn" onClick={() => setList(!list)}>
            {list ? <PanelTop size={15} /> : <ListFilter size={15} />}
            {list ? '时间轴' : '列表'}
          </button>
        </div>
      </Heading>
      {move.error}
      {error}
      {waiting.length > 0 && (
        <div className="row wrap t-waiting">
          <small>待安排 {waiting.length} 项</small>
          {waiting.map((t) => (
            <TaskChip key={t.id} task={t} move={move} />
          ))}
        </div>
      )}
      {execution && (
        <Execution {...execution} task={taskOf(execution.plan)} close={() => execute(undefined)} />
      )}
      {list ? (
        <div className="t-scroller">
          <h3>计划与日历</h3>
          <Entries items={report.within} tasks={tasks} links={links} all={items} open={open} />
          <h3>实际记录</h3>
          <Entries rows={report.rows} tasks={tasks} links={links} all={items} open={open} />
        </div>
      ) : (
        <>
          {!!events.length && (
            <div className="t-allday">
              <small>全天</small>
              {events.map((a) => (
                <button key={a.id} title={a.title} onClick={() => open(editorFor(a))}>
                  {a.title}
                </button>
              ))}
            </div>
          )}
          <div className="t-column-title">
            <span />
            <b>计划与日历</b>
            <b>实际</b>
          </div>
          <div className="t-grid" style={{ height, '--hour': hourHeight + 'px' } as CSSProperties}>
            <div>
              {ticks.map((hour, i) => (
                <span key={hour} style={{ top: i * hourHeight }}>
                  {String(hour).padStart(2, '0')}
                </span>
              ))}
            </div>
            {column('plan', plans)}
            {column('exact', exact)}
          </div>
        </>
      )}
    </section>
  )
}

function Distribution({
  rows,
  drill,
  title,
  compact = false,
  initial = 'area_id',
}: {
  initial?: Dimension
  rows: Segment[]
  drill: Drill
  title: string
  compact?: boolean
}) {
  const [field, setField] = useState<Dimension>(initial)
  const distribution = groups(rows, field)
  const sum = distribution.reduce((n, [, m]) => n + m, 0)
  function show(group: string) {
    drill({ title: title + ' · ' + group, rows: rows.filter((r) => category(r.record, field) === group) })
  }
  return (
    <div className={'t-distribution' + (compact ? ' t-compact' : '')}>
      <Heading icon={field === 'area_id' ? Tags : FolderOpen} title={title}>
        <div className="seg">
          <button aria-pressed={field === 'area_id'} onClick={() => setField('area_id')}>
            领域
          </button>
          <button aria-pressed={field === 'project_id'} onClick={() => setField('project_id')}>
            项目
          </button>
        </div>
      </Heading>
      {distribution.length ? (
        <>
          <div className="t-stack" aria-hidden="true">
            {distribution.map(([name, m]) => (
              <span key={name} style={{ background: color(name), flex: m }} />
            ))}
          </div>
          <div className="t-groups">
            {distribution.map(([name, m]) => (
              <button
                key={name}
                style={tagStyle(name)}
                onClick={() => show(name)}
                title={name + ' · ' + duration(m)}
              >
                <i />
                <strong>{name}</strong>
                <small>{Math.round((m / sum) * 100)}%</small>
                <span>{duration(m)}</span>
                <ChevronRight size={13} />
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="t-empty">执行任务后，这里会显示时间分布。</div>
      )}
    </div>
  )
}

function sessionsOverlap(sessions: Session[], id: string | null, start: string, end: string, ignore = '') {
  return (
    !!id &&
    sessions.some(
      (s) =>
        s.id !== ignore &&
        !s.deleted_at &&
        s.plan_id === id &&
        s.start_at &&
        Date.parse(s.start_at) < Date.parse(end) &&
        (!s.end_at || Date.parse(s.end_at) > Date.parse(start)),
    )
  )
}

function Execution({
  plan,
  task,
  start,
  close,
}: {
  plan: Plan
  task?: Task
  start: string
  close: () => void
}) {
  const { records, save, notify } = useLife()
  const [actual, setActual] = useState(hm(start))
  const estimate = shanghai(
    Math.min(Date.now(), Date.parse(start) + Date.parse(plan.end_at) - Date.parse(plan.start_at)),
  )
  const [end, setEnd] = useState(hm(estimate))
  const [nextDay, setNext] = useState(estimate.slice(0, 10) > start.slice(0, 10))
  const { run, busy, error } = useAction()
  const date = start.slice(0, 10)
  const beginning = iso(date, actual)
  const finish = iso(nextDay ? addDays(date, 1) : date, end)
  const elapsed = minutes(beginning, finish)
  const before = minutes(beginning, plan.start_at)
  const future = Date.parse(beginning) > Date.now()
  const sessions = records.filter((e): e is Session => e.kind === 'session')
  const ongoing = sessions.some((s) => !s.deleted_at && (s.focusClock || isRunning(s)))
  return (
    <Modal title="确认实际执行" onClose={close}>
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            if (!Number.isInteger(elapsed) || elapsed <= 0) throw Error('结束时间应晚于开始时间。')
            if (Date.parse(finish) > Date.now()) throw Error('实际结束时间不能晚于现在。')
            if (sessionsOverlap(sessions, plan.id, beginning, finish))
              throw Error('同一计划已有重叠记录，请调整时间或检查右栏。')
            await save({
              ...base('session'),
              title: plan.title,
              project_id: plan.project_id,
              task_id: plan.task_id,
              plan_id: plan.id,
              area_id: plan.area_id,
              space_id: plan.space_id || null,
              date,
              start_at: beginning,
              end_at: finish,
              precision: 'exact',
              duration_minutes: elapsed,
              capture_mode: 'manual',
              note: null,
            })
            notify('已记入 ' + duration(elapsed) + '，原计划已保留')
            close()
          })
        }}
      >
        <strong className="t-plan-title">{plan.title}</strong>
        <small>
          {md(date)} · 计划 {slotName(plan)} ·{' '}
          {before === 0 ? '准时' : (before > 0 ? '提前' : '推迟') + duration(Math.abs(before))}开始
        </small>
        <div className="t-execution">
          <label>
            实际开始
            <input required type="time" value={actual} onChange={(e) => setActual(e.target.value)} />
          </label>
          <label>
            实际结束
            <input required type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        <label className="checkline">
          <input type="checkbox" checked={nextDay} onChange={(e) => setNext(e.target.checked)} />
          次日结束
        </label>
        {future ? (
          <p className="warning">实际开始时间不能晚于现在。</p>
        ) : ongoing ? (
          <small>当前已有专注，请先结束或检查已执行时段。</small>
        ) : null}
        {error}
        <div className="row wrap">
          <button className="btn primary" disabled={busy || future}>
            确认实际时间{elapsed > 0 ? ' · ' + duration(elapsed) : ''}
          </button>
          {task && (
            <button
              type="button"
              className="btn"
              disabled={busy || future || ongoing || !actual}
              onClick={() => {
                close()
                startFocus(task, plan, beginning)
              }}
            >
              从此刻开始专注
            </button>
          )}
        </div>
      </form>
    </Modal>
  )
}

type Unit = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'custom'
const units: Record<Unit, string> = {
  day: '日',
  week: '周',
  month: '月',
  quarter: '季',
  year: '年',
  custom: '自定义',
}
function bounds(date: string, unit: Unit, custom: { start: string; end: string }) {
  if (unit === 'custom') return { start: custom.start, end: addDays(custom.end, 1) }
  if (unit === 'quarter' || unit === 'year') {
    const start =
      unit === 'year' ? date.slice(0, 4) + '-01-01' : moveMonth(date, -((+date.slice(5, 7) - 1) % 3))
    return { start, end: moveMonth(start, unit === 'quarter' ? 3 : 12) }
  }
  return period(date, unit)
}

function Analytics({
  date,
  setDate,
  sessions,
  items: visible,
  tasks: currentTasks,
  links,
  initialMode,
  open,
}: TimeProps & { initialMode?: 'day' | 'week' | 'month' }) {
  const [detail, drill] = useState<Details>()
  const { records, spaceId } = useLife()
  const [unit, change] = useState<Unit>(
    initialMode === 'day' ? 'day' : initialMode === 'week' ? 'week' : 'month',
  )
  const [custom, setCustom] = useState({ start: date.slice(0, 7) + '-01', end: date })
  const range = bounds(date, unit, custom)
  const scope = useMemo(() => {
    if (unit === 'week' || unit === 'day' || unit === 'month') return undefined
    const raw = records.filter((e) => !virtualRecord(e))
    const projection = projectSchedule(raw, date, { start: addDays(range.start, -1), end: range.end })
    const visible = scopeToSpace(projection, spaceId)
    const tasks = active(projection, 'task').filter(visible)
    const plans = active(projection, 'plan').filter((p) => p.status !== 'cancelled' && visible(p))
    return { tasks, plans }
  }, [date, unit, records, spaceId, range.start, range.end])
  const tasks = scope?.tasks || currentTasks
  const items = useMemo(
    () =>
      scope
        ? [...scope.plans, ...visible.filter((a) => a.kind === 'event')].sort(
            (a, b) => Date.parse(a.start_at) - Date.parse(b.start_at),
          )
        : visible,
    [scope, visible],
  )
  const report = useMemo(() => timeReport(sessions, items, range), [sessions, items, range.start, range.end])
  const shift = (n: number) =>
    setDate(
      unit === 'day' || unit === 'week'
        ? addDays(date, n * (unit === 'day' ? 1 : 7))
        : moveMonth(date, n * (unit === 'year' ? 12 : unit === 'quarter' ? 3 : 1)),
    )
  const { rows, within, progress } = report
  const focus = rows.filter((r) => r.record.focusRound)
  const rounds = new Set(
    focus
      .filter(
        (r) =>
          r.record.focusCompleted &&
          r.record.end_at &&
          Date.parse(r.record.end_at) <= Date.parse(iso(range.end, '00:00')),
      )
      .map((r) => r.record.focusRound),
  )
  const planned = within.filter((a) => a.kind === 'plan')
  const finished = planned.filter((a) => a.kind === 'plan' && a.status === 'completed').length
  const problems = rows.filter((r) => r.overlap || r.invalid)
  const conflicts = overlappingAgenda(within)
  const groupMonth = Date.parse(range.end) - Date.parse(range.start) > 32 * 86400000
  const trend = useMemo(() => {
    const first = unit === 'day' ? period(date, 'week') : range
    const samples: { start: string; end: string }[] = []
    for (let d = first.start; d < first.end;) {
      const next = groupMonth ? moveMonth(d, 1) : addDays(d, 1)
      samples.push({ start: d, end: next < first.end ? next : first.end })
      d = next
    }
    const selected = timeReport(sessions, items, first)
    const sliced = selected.rows.map((r) => r.record)
    return samples.map((period) => ({
      ...period,
      report: timeReport(sliced, selected.within, period),
      label: groupMonth
        ? +period.start.slice(5, 7) + '月'
        : samples.length === 7
          ? '周' + dayName(period.start).slice(-1)
          : String(+period.start.slice(-2)),
    }))
  }, [sessions, items, range.start, range.end, unit, date, groupMonth])
  const max = Math.max(60, ...trend.flatMap((p) => [p.report.planned, p.report.actual]))
  const unplanned = rows.filter((r) => !r.record.plan_id)
  const metrics: BoardCard[] = [
    {
      id: 'actual',
      title: '实际投入',
      w: 1,
      content: (
        <button className="t-measure" onClick={() => drill({ title: '实际投入', rows })}>
          {duration(report.actual)}
          <small>{rows.length} 段记录</small>
        </button>
      ),
    },
    {
      id: 'planned',
      title: '计划时长',
      w: 1,
      content: (
        <button className="t-measure" onClick={() => drill({ title: '任务安排', items: planned })}>
          {duration(report.planned)}
          <small>{planned.length} 项计划</small>
        </button>
      ),
    },
    {
      id: 'count',
      title: '番茄专注',
      w: 1,
      content: (
        <button className="t-measure" onClick={() => drill({ title: '番茄专注', rows: focus })}>
          {rounds.size} 轮
          <small>累计 {duration(focus.reduce((sum, r) => sum + r.minutes, 0))} · 不含休息</small>
        </button>
      ),
    },
    {
      id: 'rate',
      title: '计划完成率',
      w: 1,
      content: (
        <button className="t-measure" onClick={() => drill({ title: '执行情况', items: planned })}>
          {planned.length ? Math.round((100 * finished) / planned.length) + '%' : '—'}
          <small>
            已完成 {finished} / {planned.length}
          </small>
        </button>
      ),
    },
    {
      id: 'trend',
      title: unit === 'day' ? '所在周投入趋势' : '投入趋势',
      w: 2,
      content: (
        <div className="t-graph">
          <div
            className={'t-chart' + (!groupMonth && trend.length > 16 ? ' t-compact-trend' : '')}
            data-scale={groupMonth ? 'month' : 'day'}
          >
            {trend.map(({ start, label, report: r }) => (
              <button
                key={start}
                aria-label={start + ' · 计划 ' + duration(r.planned) + ' · 实际 ' + duration(r.actual)}
                title={start + ' · 计划 ' + duration(r.planned) + ' · 实际 ' + duration(r.actual)}
                onClick={() => drill({ title: start + ' · 时间明细', items: r.within, rows: r.rows })}
              >
                <span>
                  {!!r.planned && (
                    <i className="t-plan-line" style={{ bottom: (100 * r.planned) / max + '%' }} />
                  )}
                  <b style={{ height: (100 * r.actual) / max + '%' }}>
                    {groups(r.rows, 'area_id').map(([name, n]) => (
                      <i key={name} style={{ background: color(name), flex: n }} />
                    ))}
                  </b>
                </span>
                <small>{label}</small>
              </button>
            ))}
          </div>
          <div className="t-legend">
            <span>
              <i className="t-plan-line" />
              计划
            </span>
            {groups(rows, 'area_id').map(([key]) => (
              <span key={key}>
                <i style={{ background: color(key) }} />
                {key}
              </span>
            ))}
          </div>
        </div>
      ),
    },
    {
      id: 'areas',
      title: '时间分布',
      bare: true,
      w: 2,
      content: (
        <section className="card">
          <Distribution title="时间分布" rows={rows} drill={drill} />
        </section>
      ),
    },
    {
      id: 'projects',
      title: '项目投入排行',
      bare: true,
      w: 2,
      content: (
        <section className="card">
          <Distribution title="项目投入排行" rows={rows} drill={drill} initial="project_id" />
        </section>
      ),
    },
    {
      id: 'variance',
      title: '计划与实际',
      w: 2,
      content: (
        <div className="t-bias">
          <p>{delta(report)}</p>
          <button
            className="link"
            style={{ justifySelf: 'start' }}
            onClick={() => drill({ title: '计划外投入', rows: unplanned })}
          >
            计划外投入 {duration(report.unplanned)}
          </button>
          <small>偏差仅比较已执行的任务计划。外部日历单列。</small>
          {!!conflicts.length && (
            <button className="link" onClick={() => drill({ title: '日程重叠', items: conflicts })}>
              {conflicts.length} 项日程重叠
            </button>
          )}
          {!!problems.length && (
            <button className="link danger" onClick={() => drill({ title: '核对记录', rows: problems })}>
              {problems.length} 条实际记录需核对
            </button>
          )}
          {progress
            .filter((p) => p.recorded && p.item.kind === 'plan')
            .slice(0, 6)
            .map((p) => (
              <div className="between" key={p.item.id}>
                <span className="ellipsis" title={p.item.title}>
                  {p.item.title}
                </span>
                <small>
                  {duration(p.target)} → {duration(p.spent)}
                </small>
              </div>
            ))}
        </div>
      ),
    },
    {
      id: 'extra',
      title: '计划外投入',
      hidden: true,
      content: (
        <button className="t-measure" onClick={() => drill({ title: '计划外投入', rows: unplanned })}>
          {duration(report.unplanned)}
          <small>{unplanned.length} 段记录</small>
        </button>
      ),
    },
    {
      id: 'apple',
      title: '外部日历',
      hidden: true,
      content: (
        <button
          className="t-measure"
          onClick={() => drill({ title: '外部日历', items: within.filter((a) => a.kind === 'event') })}
        >
          {duration(report.calendar)}
          <small>仅供参考</small>
        </button>
      ),
    },
  ]
  return (
    <>
      <Board id="time" cards={metrics}>
        <div className="seg">
          {(Object.keys(units) as Unit[]).map((k) => (
            <button aria-pressed={unit === k} key={k} onClick={() => change(k)}>
              {units[k]}
            </button>
          ))}
        </div>
        {unit === 'custom' ? (
          <div className="row wrap t-custom-range">
            <input
              type="date"
              aria-label="起始日期"
              value={custom.start}
              max={custom.end}
              min={moveMonth(custom.end, -120)}
              onChange={(e) =>
                e.target.value && e.target.validity.valid && setCustom({ ...custom, start: e.target.value })
              }
            />
            至
            <input
              type="date"
              aria-label="结束日期"
              value={custom.end}
              min={custom.start}
              max={moveMonth(custom.start, 120)}
              onChange={(e) =>
                e.target.value && e.target.validity.valid && setCustom({ ...custom, end: e.target.value })
              }
            />
          </div>
        ) : (
          <div className="t-period">
            <button className="icon-btn" aria-label="上一周期" onClick={() => shift(-1)}>
              <ChevronLeft />
            </button>
            <button className="link" title="回到当前周期" onClick={() => setDate(today())}>
              {range.start}
              {unit !== 'day' ? ' – ' + md(addDays(range.end, -1)) : ''}
            </button>
            <button className="icon-btn" aria-label="下一周期" onClick={() => shift(1)}>
              <ChevronRight />
            </button>
          </div>
        )}
      </Board>
      {detail && (
        <Modal title={detail.title} onClose={() => drill(undefined)}>
          <Entries
            tasks={tasks}
            links={links}
            all={items}
            rows={detail.rows}
            items={detail.items}
            open={(e) => {
              drill(undefined)
              if (e.mode === 'agenda' && e.item.kind === 'plan') {
                const task = tasks.find((t) => t.id === e.item.task_id)
                if (task) {
                  if (!currentTasks.some((t) => t.id === task.id) && task.planned_date)
                    setDate(task.planned_date)
                  return open({ mode: 'task', task })
                }
              }
              open(e)
            }}
          />
        </Modal>
      )}
    </>
  )
}

export function TimePage(
  props: TimeProps & {
    initialMode?: 'day' | 'week' | 'month'
    calendarStatus?: ReactNode
    browseDate: (day: string) => void
    returnDate?: string
    board?: boolean
  },
) {
  const [mode, setMode] = useState(props.initialMode ?? 'month')
  const { date, items, tasks, sessions, open } = props
  const report = useMemo(() => timeReport(sessions, items, period(date, 'day')), [date, sessions, items])
  const inspect: TimeProps['open'] = (editor) => {
    if (editor.mode === 'time' && editor.session?.focusClock) return startFocus()
    if (editor.mode === 'agenda' && editor.item.kind === 'plan') {
      const task = tasks.find((t) => t.id === editor.item.task_id)
      if (task) return open({ mode: 'task', task })
    }
    open(editor)
  }
  return (
    <div className="time-page">
      {props.board ? (
        <Analytics {...props} setDate={props.browseDate} open={inspect} />
      ) : (
        <>
          <ScheduleBar {...props} setDate={props.browseDate} mode={mode} setMode={setMode} />
          {mode === 'day' && (
            <>
              <Timeline key={date} {...props} report={report} open={inspect} />
              <section className="card stack t-executions">
                <div className="between wrap">
                  <h2>执行情况</h2>
                  <small>
                    计划 {duration(report.planned)} · 实际 {duration(report.actual)}
                  </small>
                </div>
                {report.progress
                  .filter((p) => p.item.kind === 'plan')
                  .map((p) => {
                    const plan = p.item as Plan
                    const task = tasks.find((t) => t.id === plan.task_id)
                    const done = plan.status === 'completed' || task?.status === 'completed'
                    const first = report.rows.find((r) => r.record.plan_id === plan.id)
                    const early = first?.record.start_at ? minutes(first.record.start_at, plan.start_at) : 0
                    return (
                      <div key={plan.id} className="between wrap t-task-progress">
                        <button className="link" title={plan.title} onClick={() => inspect(editorFor(plan))}>
                          {plan.title}
                        </button>
                        <small>
                          {slotName(plan)}{' '}
                          {early ? (early > 0 ? ' · 提前 ' : ' · 推迟 ') + duration(Math.abs(early)) : ''} ·{' '}
                          {done && '已完成 · '}
                          {p.recorded ? '实际 ' + duration(p.spent) : done ? '未记录用时' : '尚无记录'}
                        </small>
                        {task && !done && (
                          <button className="link" onClick={() => startFocus(task, plan)}>
                            开始专注
                          </button>
                        )}
                      </div>
                    )
                  })}
                {!report.progress.some((p) => p.item.kind === 'plan') && (
                  <small>在项目中给任务安排时间，即可在这里执行。</small>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  )
}
