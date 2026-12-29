import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  AlarmClock,
  CalendarClock,
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  Clock3,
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
  days,
  groups,
  isRunning,
  overlappingAgenda,
  reschedule,
  snapOffset,
  taskFor,
  timeReport,
  type Agenda,
  type Segment,
} from './time'
import { hourHeight, positions, slotName, timeLabel, timelineHours, type TimedItem } from './time-layout'
import { Modal, useAction } from './ui'
import type { Editor } from './editors'
import { useLife } from './life'
import { reviewableAgenda } from './daily/rules'
import { ScheduleBar, VerifyTime } from './spaces/Timing'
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
type Details = { title: string; rows?: Segment[]; items?: Agenda[]; backfill?: boolean }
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
  if (!report.planned) return '暂无本地计划'
  if (!report.matched) return '本地计划待核对'
  const diff = report.deviation
  if (!diff) return '与本地计划等长'
  return (diff > 0 ? '多于' : '少于') + '本地计划 ' + duration(Math.abs(diff))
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
  backfill,
  tasks,
  links,
  all,
  open,
}: {
  rows?: Segment[]
  items?: Agenda[]
  backfill?: boolean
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
          onClick={() => open(backfill ? { mode: 'time', type: 'exact', item } : editorFor(item))}
          title={item.title}
          aria-label={backfill ? undefined : '查看日程 · ' + item.title}
          style={tagStyle(item.area_id || '')}
        >
          <div>
            <strong>{item.title}</strong>
            <small>
              {md(shanghai(Date.parse(item.start_at)))} · {item.kind === 'event' ? '日历安排' : '本地计划'} ·{' '}
              {item.area_id || '待分类'}
              {item.task_id && names.has(item.task_id) && ' · ' + names.get(item.task_id)}
            </small>
          </div>
          <span>{slotName(item)}</span>
          {backfill && <span>补记</span>}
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
  const step = useLife().settings.timeSnap ?? 30
  const [list, setList] = useState(false)
  const [fullDay, setFullDay] = useState(false)
  const [hover, setHover] = useState<{ kind: 'plan' | 'exact'; minute: number }>()
  const [target, setTarget] = useState<number>()
  const drag = useRef<{ plan: Plan; dy: number } | null>(null)
  const { error, run, busy } = useAction()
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
  const snap = (node: HTMLElement, clientY: number, dy = 0) => {
    const minute = first * 60 + (60 * (clientY - node.getBoundingClientRect().top - dy)) / hourHeight
    return Math.max(first * 60, Math.min(last * 60 - step, snapOffset(minute, step)))
  }
  function column(kind: 'plan' | 'exact', records: TimedItem[]) {
    const left = kind === 'plan'
    const hint = left ? '添加计划' : '补记时间'
    return (
      <div
        className="t-track"
        aria-label={left ? '计划与日历' : '实际时间'}
        onDragOver={(e) => {
          if (!left || !drag.current) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          setTarget(snap(e.currentTarget, e.clientY, drag.current.dy))
        }}
        onDrop={(e) => {
          if (!left || !drag.current) return
          e.preventDefault()
          const { plan, dy } = drag.current
          const offset = snap(e.currentTarget, e.clientY, dy)
          drag.current = null
          setTarget(undefined)
          void run(() => save(reschedule(plan, date, offset, step)))
        }}
      >
        <button
          className="t-blank"
          aria-label={'在时间轴上' + hint}
          onMouseMove={(e) => {
            const minute = snap(e.currentTarget, e.clientY)
            if (hover?.kind !== kind || hover.minute !== minute) setHover({ kind, minute })
          }}
          onMouseLeave={() => setHover(undefined)}
          onClick={(e) =>
            open({
              mode: 'time',
              type: kind,
              at: e.detail ? timeLabel(snap(e.currentTarget, e.clientY)) : undefined,
            })
          }
        >
          {hover?.kind === kind && !drag.current && (
            <span
              aria-hidden="true"
              style={{
                top: Math.max(2, Math.min(height - 30, (hover.minute / 60 - first) * hourHeight - 30)),
              }}
            >
              {timeLabel(hover.minute)} {hint}
            </span>
          )}
        </button>
        {positions(records, date, first, clock, last).map(({ item, top, height: h, lane, lanes }) => {
          const label = slotName(item)
          const warning = problems.has(item.id)
          const draggable = item.kind === 'plan' && !busy && item.start_at.slice(0, 10) === date
          const live = item.kind === 'session' && isRunning(item)
          return (
            <button
              key={item.id}
              className={'t-event' + (warning ? ' t-anomaly' : '') + (live ? ' t-ticking' : '')}
              style={{
                ...tagStyle(item.area_id || ''),
                top,
                height: h - 1,
                left: (lane / lanes) * 100 + '%',
                width: 100 / lanes + '%',
              }}
              draggable={draggable}
              onDragStart={(e) => {
                if (item.kind !== 'plan' || !draggable) {
                  e.preventDefault()
                  return
                }
                drag.current = { plan: item, dy: e.clientY - e.currentTarget.getBoundingClientRect().top }
                e.dataTransfer.setData('text/plain', item.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => {
                drag.current = null
                setTarget(undefined)
              }}
              onClick={() => open(editorFor(item))}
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
                {item.title}
              </strong>
              {h >= 37 && <small>{label}</small>}
            </button>
          )
        })}
        {left && target !== undefined && (
          <span className="t-drop" style={{ top: (target / 60 - first) * hourHeight }}>
            {timeLabel(target)}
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
        hint={list ? '点击记录查看或修改' : '点击空白处添加，拖动计划按 ' + step + ' 分钟调整'}
      >
        <div className="row">
          {!list && (fullDay || focus.first > 0 || focus.last < 24) && (
            <button
              className="link"
              onClick={() => {
                setFullDay(!fullDay)
                setHover(undefined)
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
      {error}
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
  previous,
}: {
  previous?: ReactNode
  rows: Segment[]
  drill: Drill
  title: string
  compact?: boolean
}) {
  const [field, setField] = useState<Dimension>('area_id')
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
        <div className="t-empty">补记实际时间后，可在这里查看投入分布。{previous}</div>
      )}
    </div>
  )
}

function usePending(report: Report) {
  const { records, clock } = useLife()
  return report.missing.filter((a) => reviewableAgenda(a, records, clock))
}

function Review({
  report,
  missing,
  open,
  drill,
  alerts,
}: {
  report: Report
  missing: Agenda[]
  open: TimeProps['open']
  drill: Drill
  alerts: Segment[]
}) {
  const collisions = overlappingAgenda(report.within)
  const unassigned = report.rows.filter((r) => !r.record.area_id)
  const needTags = report.within.filter((a) => !a.area_id)
  return (
    <section className="card t-check">
      <Heading icon={ClipboardCheck} title="待确认时间" hint="检查已结束且尚未补记的安排">
        <span className="t-counter">{missing.length} 段</span>
      </Heading>
      {alerts.length > 0 && (
        <button className="t-problem" onClick={() => drill({ title: '时间异常', rows: alerts })}>
          <CircleAlert size={15} />
          {alerts.length} 条记录有重叠或超时，点击核对
          <ChevronRight size={14} />
        </button>
      )}
      {collisions.length > 0 && (
        <button className="t-problem" onClick={() => drill({ title: '日程重叠', items: collisions })}>
          <CalendarClock size={15} />
          {collisions.length} 个安排时间重叠，点击查看
          <ChevronRight size={14} />
        </button>
      )}
      {missing.length > 0 ? (
        <div className="t-pending">
          {missing.map((a) => (
            <button key={a.id} title={a.title} onClick={() => open({ mode: 'time', type: 'exact', item: a })}>
              <div>
                <strong>{a.title}</strong>
                <small>
                  {slotName(a)} · {a.kind === 'plan' ? '本地计划' : '日历安排'}
                </small>
              </div>
              <span>补记</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="t-empty">目前没有需要补记的安排。</p>
      )}
      {unassigned.length + needTags.length > 0 && (
        <button
          className="t-untagged"
          onClick={() => drill({ title: '待分类', items: needTags, rows: unassigned })}
        >
          <Tags size={14} />
          待分类 · {needTags.length} 个安排，{unassigned.length} 条实际记录
          <ChevronRight size={14} />
        </button>
      )}
    </section>
  )
}

function Trends({
  date,
  setDate,
  sessions,
  items,
  drill,
  clock,
  open,
  tasks,
  links,
  unit,
  setUnit,
}: TimeProps & { drill: Drill; unit: 'week' | 'month'; setUnit: (unit: 'week' | 'month') => void }) {
  const weekly = unit === 'week'
  const range = period(date, unit)
  const report = useMemo(() => timeReport(sessions, items, range), [sessions, items, range.start, range.end])
  const missing = usePending(report)
  const dayValues = useMemo(() => {
    const selected = report.rows.map((r) => r.record)
    return days(range).map((d) => {
      const { actual, planned, calendar, rows } = timeReport(selected, report.within, period(d, 'day'))
      return { d, actual, planned, calendar, parts: groups(rows, 'area_id') }
    })
  }, [report, range.start, range.end])
  const max = Math.max(60, ...dayValues.flatMap((day) => [day.actual, day.planned, day.calendar]))
  const last = addDays(range.end, -1)
  const periodTitle = weekly
    ? md(range.start) + ' – ' + md(last)
    : date.slice(0, 4) + '年' + Number(date.slice(5, 7)) + '月'
  const jump = (n: number) => setDate(weekly ? addDays(date, 7 * n) : moveMonth(date, n))
  const label = weekly ? '周' : '月'
  const stats = report.rows
  const estimate = stats.filter((r) => r.record.precision === 'approximate')
  return (
    <section className="card t-report">
      <Heading icon={ChartNoAxesColumn} title={label + '度时间分配'} hint="每天的实际投入与安排时长对照">
        <div className="t-period">
          <div className="seg">
            <button aria-pressed={weekly} onClick={() => setUnit('week')}>
              周
            </button>
            <button aria-pressed={!weekly} onClick={() => setUnit('month')}>
              月
            </button>
          </div>
          <button className="icon-btn" aria-label={'上一' + label} onClick={() => jump(-1)}>
            <ChevronLeft size={16} />
          </button>
          <span>{periodTitle}</span>
          <button className="icon-btn" aria-label={'下一' + label} onClick={() => jump(1)}>
            <ChevronRight size={16} />
          </button>
        </div>
      </Heading>
      <div className="t-trend">
        <div className="t-mini">
          <button onClick={() => drill({ title: periodTitle + ' · 实际投入', rows: stats })}>
            实际投入<strong>{duration(report.actual)}</strong>
          </button>
          <button onClick={() => drill({ title: periodTitle + ' · 估算', rows: estimate })}>
            其中估算<strong>{duration(report.approx)}</strong>
          </button>
          <button
            onClick={() =>
              drill({
                title: periodTitle + ' · 日历安排',
                items: report.within.filter((a) => a.kind === 'event'),
              })
            }
          >
            日历安排<strong>{duration(report.calendar)}</strong>
          </button>
          <button
            onClick={() =>
              drill({
                title: periodTitle + ' · 本地计划',
                items: report.within.filter((a) => a.kind === 'plan'),
              })
            }
          >
            本地计划<strong>{duration(report.planned)}</strong>
          </button>
        </div>
        <div className={'t-chart' + (weekly ? '' : ' t-month')}>
          {dayValues.map(({ d, actual, planned, calendar, parts }, i) => {
            const tooltip =
              md(d) +
              ' · 实际 ' +
              duration(actual) +
              ' · 本地计划 ' +
              duration(planned) +
              ' · 日历安排 ' +
              duration(calendar)
            return (
              <button
                key={d}
                onClick={() => setDate(d)}
                title={tooltip}
                aria-label={tooltip}
                aria-pressed={date === d}
              >
                <span>
                  {planned > 0 && (
                    <i className="t-plan-line" style={{ bottom: (planned / max) * 100 + '%' }} />
                  )}
                  {calendar > 0 && (
                    <i className="t-cal-line" style={{ bottom: (calendar / max) * 100 + '%' }} />
                  )}
                  <b style={{ height: (actual / max) * 100 + '%' }}>
                    {parts.map(([name, n]) => (
                      <i key={name} style={{ background: color(name), flex: n }} />
                    ))}
                  </b>
                </span>
                <small>{weekly ? '周' + dayName(d).slice(-1) : i + 1}</small>
              </button>
            )
          })}
        </div>
        <div className="t-legend">
          {report.planned > 0 && (
            <span>
              <i className="t-plan-line" />
              本地计划
            </span>
          )}
          {report.calendar > 0 && (
            <span>
              <i className="t-cal-line" />
              日历安排
            </span>
          )}
          {groups(stats, 'area_id').map(([name]) => (
            <span key={name} title={name}>
              <i style={{ background: color(name) }} />
              {name}
            </span>
          ))}
        </div>
      </div>
      {!!missing.length && (
        <details className="t-catchup" key={unit + range.start}>
          <summary>待补记 {missing.length} 段 · 查看已结束的安排</summary>
          <Entries items={missing} all={items} tasks={tasks} links={links} open={open} backfill />
        </details>
      )}
      <div className="t-review-stats">
        <Distribution title={label + '度投入'} rows={stats} drill={drill} compact />
        <div className="t-bias">
          <h3>计划与实际</h3>
          <p>
            {delta(report)}
            {report.deviationRate !== null &&
              ' · ' + (report.deviationRate > 0 ? '+' : '') + report.deviationRate + '%'}
          </p>
          <div>
            计划兑现率 <b>{report.rate === null ? '—' : report.rate + '%'}</b>
          </div>
          <div>
            计划外投入 <b>{duration(report.unplanned)}</b>
          </div>
          <small>兑现率按已记录的本地计划占比计算。偏差只对比已关联的计划，苹果日历单列。</small>
        </div>
      </div>
      <small className="t-stamp">
        数据截至 {last < clock.slice(0, 10) ? last + ' 24:00' : clock.slice(0, 16).replace('T', ' ')}
        （上海时间）
      </small>
    </section>
  )
}

export function TimePage(
  props: TimeProps & {
    initialMode?: 'day' | 'week' | 'month'
    calendarStatus?: ReactNode
    browseDate: (day: string) => void
    returnDate?: string
  },
) {
  const { date, clock, sessions, items, tasks, links, open } = props
  const [detail, setDetail] = useState<Details>()
  const [mode, setMode] = useState<'day' | 'week' | 'month'>(props.initialMode ?? 'day')
  const [unit, setUnit] = useState<'week' | 'month'>(props.initialMode === 'month' ? 'month' : 'week')
  const report = useMemo(() => timeReport(sessions, items, period(date, 'day')), [date, sessions, items])
  const alerts = report.rows.filter((r) => r.invalid || r.overlap)
  const missing = usePending(report)
  const day = date === clock.slice(0, 10) ? '今日' : '当日'
  const { actual, approx, planned, calendar } = report
  const previous = useMemo(() => {
    if (actual) return ''
    let prior = ''
    for (const s of sessions) {
      if (s.deleted_at || isRunning(s)) continue
      const end = s.end_at ? Date.parse(s.end_at) : NaN
      if (s.start_at && !(end > Date.parse(s.start_at))) continue
      if (!s.start_at && !(s.duration_minutes && s.duration_minutes > 0)) continue
      const d = Number.isFinite(end) ? shanghai(end - 1).slice(0, 10) : s.date
      if (d < date && d > prior) prior = d
    }
    return prior
  }, [sessions, date, actual])
  return (
    <div className="time-page">
      <ScheduleBar
        {...props}
        mode={mode}
        setMode={(m) => {
          setMode(m)
          if (m !== 'day') setUnit(m)
        }}
      />
      <div className="t-summary summary-strip">
        <button onClick={() => setDetail({ title: day + '实际投入', rows: report.rows })}>
          <span>
            <Clock3 size={15} />
            {day}已记录
          </span>
          <strong>{duration(actual)}</strong>
          <small>{approx ? '其中估算 ' + duration(approx) : delta(report)}</small>
        </button>
        <button onClick={() => setDetail({ title: day + '安排', items: report.within })}>
          <span>
            <CalendarClock size={15} />
            日历安排
          </span>
          <strong>{duration(calendar)}</strong>
          <small>本地计划另计 {duration(planned)}</small>
        </button>
        <button onClick={() => setDetail({ title: '待确认时间', backfill: true })}>
          <span>
            <AlarmClock size={15} />
            待确认时间
          </span>
          <strong>{missing.length} 段</strong>
          <small>{alerts.length ? alerts.length + ' 条异常记录' : '已结束但未补记的安排'}</small>
        </button>
      </div>
      {mode === 'day' && (
        <div className="t-day">
          <Timeline {...props} report={report} />
          <div className="t-side">
            <section className="card">
              <Distribution
                title={day + '时间去向'}
                rows={report.rows}
                drill={setDetail}
                previous={
                  previous && (
                    <button className="link" onClick={() => props.browseDate(previous)}>
                      查看上次记录 · {previous}
                      <ChevronRight />
                    </button>
                  )
                }
              />
              {props.returnDate && (
                <button className="link" onClick={() => props.setDate(props.returnDate!)}>
                  返回工作日 · {props.returnDate}
                </button>
              )}
            </section>
            <Review report={report} missing={missing} open={open} drill={setDetail} alerts={alerts} />
          </div>
        </div>
      )}
      <VerifyTime report={report} date={date} pending={missing} />
      <Trends {...props} drill={setDetail} unit={unit} setUnit={setUnit} />
      {detail && (
        <Modal title={detail.title} onClose={() => setDetail(undefined)}>
          <Entries
            tasks={tasks}
            links={links}
            all={items}
            backfill={detail.backfill}
            rows={detail.backfill ? alerts : detail.rows}
            items={detail.backfill ? missing : detail.items}
            open={(editor) => {
              setDetail(undefined)
              open(editor)
            }}
          />
        </Modal>
      )}
    </div>
  )
}
