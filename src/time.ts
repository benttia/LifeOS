import {
  active,
  addDays,
  base,
  iso,
  minutes,
  now,
  shanghai,
  type Entry,
  type CalendarEvent,
  type Link,
  type Plan,
  type Session,
  type Settings,
  type Task,
} from './model'

export type Agenda =
  | Plan
  | (CalendarEvent & {
      kind: 'event'
      task_id: string | null
      area_id: string | null
      project_id: string | null
      link?: Link
      purpose?: string
    })
export type Segment = { record: Session; minutes: number; overlap: boolean; invalid: boolean }
export type Range = { start: string; end: string }

export function agenda(records: Entry[], events: CalendarEvent[], settings: Settings): Agenda[] {
  const links = new Map(active(records, 'link').map((l) => [l.event_id, l]))
  const plans = active(records, 'plan').filter((p) => p.status !== 'cancelled')
  const fromApple = events.map((e) => {
    const link = links.get(e.id)
    return {
      ...e,
      kind: 'event' as const,
      link,
      purpose: settings.calendarPurposes?.[e.calendar_id],
      task_id: link?.task_id || null,
      area_id: link?.area_id ?? settings.calendarAreas[e.calendar_id] ?? null,
      project_id: link?.project_id || null,
    }
  })
  return [...plans, ...fromApple].sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at))
}
export function changeAgenda(
  a: Agenda,
  fields: Partial<Pick<Plan, 'area_id' | 'task_id' | 'project_id'>>,
): Link | Plan {
  if (a.kind === 'plan') return { ...a, ...fields, updated_at: now() }
  return {
    ...(a.link ?? { ...base('link'), event_id: a.id, area_id: null, task_id: null, project_id: null }),
    ...fields,
    updated_at: now(),
  }
}
export const allDay = (a: Agenda) => a.kind === 'event' && a.all_day
export function agendaIn(items: Agenda[], { start, end }: Range) {
  const from = Date.parse(iso(start, '00:00')),
    until = Date.parse(iso(end, '00:00'))
  return items.filter(
    (a) => Date.parse(a.start_at) < until && (Date.parse(a.end_at) > from || Date.parse(a.start_at) >= from),
  )
}
export const isRunning = (s: Session) => !!s.start_at && !s.end_at && !s.deleted_at
export function newTimer(
  title: string,
  area: string | null,
  project: string | null,
  taskId: string | null,
  planId: string | null,
): Session {
  const stamp = now()
  const start = iso(stamp.slice(0, 10), stamp.slice(11, 16))
  return {
    ...base('session'),
    title,
    area_id: area,
    project_id: project,
    task_id: taskId,
    plan_id: planId,
    start_at: start,
    date: start.slice(0, 10),
    end_at: null,
    capture_mode: 'timer',
    duration_minutes: null,
    precision: 'exact',
    note: null,
  }
}
// Local links survive a revoked calendar permission or a deleted occurrence.
// Prefer the explicitly selected task, and respect an intentional unlink.
export function taskFor(s: Session, items: Agenda[], links: Link[] = []) {
  if (s.task_id || !s.plan_id) return s.task_id
  const link = links.find((l) => l.event_id === s.plan_id && !l.deleted_at)
  return link ? link.task_id : items.find((a) => a.id === s.plan_id)?.task_id
}
export function taskTime(t: Task, rows: Segment[], items: Agenda[], links: Link[] = []) {
  return rows.filter((r) => taskFor(r.record, items, links) === t.id).reduce((a, r) => a + r.minutes, 0)
}
export function overlappingAgenda(within: Agenda[]) {
  const ids = new Set<string>()
  let frontier = -Infinity,
    prior: Agenda | undefined
  for (const a of [...within].sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at))) {
    const start = Date.parse(a.start_at),
      end = Date.parse(a.end_at)
    if (allDay(a) || end <= start) continue
    if (prior && start < frontier) {
      ids.add(prior.id)
      ids.add(a.id)
    }
    if (end > frontier) {
      prior = a
      frontier = end
    }
  }
  return within.filter((a) => ids.has(a.id))
}
export function timeReport(sessions: Session[], items: Agenda[], range: Range) {
  const from = Date.parse(iso(range.start, '00:00')),
    until = Date.parse(iso(range.end, '00:00'))
  const within = agendaIn(items, range)
  const bounds = (a: string, b: string) => [Math.max(from, Date.parse(a)), Math.min(until, Date.parse(b))]
  // Round cumulative minutes relative to the original start. Independently
  // rounding two clipped halves would count a one-minute activity twice.
  const clippedMinutes = (origin: string, left: number, right: number, offset = 0) => {
    const start = Date.parse(origin) - offset
    return Math.max(0, Math.round((right - start) / 60000) - Math.round((left - start) / 60000))
  }
  const blockMinutes = (a: Agenda) => {
    const [l, r] = bounds(a.start_at, a.end_at)
    return allDay(a) ? 0 : clippedMinutes(a.start_at, l, r)
  }
  const planned = within.filter((a) => a.kind === 'plan').reduce((sum, a) => sum + blockMinutes(a), 0)
  const calendar = within.filter((a) => a.kind === 'event').reduce((sum, a) => sum + blockMinutes(a), 0)

  // Allocate exact minutes to the earliest-starting entry, tie-broken by ID.
  // Each row remains editable, even if its entire duration was duplicated.
  const stamp = (s: Session) => Date.parse(s.start_at || iso(s.date, '00:00'))
  const valid = sessions.filter((s) => !s.deleted_at && !isRunning(s))
  const relevant = valid
    .filter((s) =>
      s.start_at && s.end_at
        ? Date.parse(s.start_at) < until && Date.parse(s.end_at) > from
        : s.date >= range.start && s.date < range.end,
    )
    .sort((a, b) => stamp(a) - stamp(b) || a.id.localeCompare(b.id))
  const rows: Segment[] = []
  let frontier = -Infinity,
    owner: Segment | undefined
  for (const s of relevant) {
    const row = { record: s, minutes: 0, overlap: false, invalid: false }
    if (!s.start_at && s.precision === 'approximate') {
      row.minutes = s.duration_minutes ?? 0
      rows.push(row)
    } else if (s.start_at && s.end_at) {
      const [l, r] = bounds(s.start_at, s.end_at)
      if (r <= l) continue
      rows.push(row)
      if (s.capture_mode === 'timer' && minutes(s.start_at, s.end_at) > 720) {
        row.invalid = true
        continue
      }
      if (l < frontier) {
        row.overlap = true
        if (owner) owner.overlap = true
      }
      row.minutes = clippedMinutes(s.start_at, Math.max(frontier, l), r, s.focusOffsetMs)
      if (r > frontier) {
        frontier = r
        owner = row
      }
    }
  }
  const actual = rows.reduce((sum, r) => sum + r.minutes, 0)
  const approx = rows.reduce((sum, r) => sum + (r.record.precision === 'approximate' ? r.minutes : 0), 0)
  const completed = new Set(
    valid
      .filter(
        (s) =>
          s.plan_id &&
          (s.capture_mode !== 'timer' || (s.start_at && s.end_at && minutes(s.start_at, s.end_at) <= 720)),
      )
      .map((s) => s.plan_id),
  )
  // A running timer needs an end time, not a second time entry. It still
  // contributes neither minutes nor completion until the user confirms it.
  const timing = new Set(sessions.filter(isRunning).map((s) => s.plan_id))
  const missing = within.filter(
    (a) =>
      !allDay(a) &&
      !completed.has(a.id) &&
      !timing.has(a.id) &&
      !(a.kind === 'event' && a.purpose === '仅供参考'),
  )
  const plans = within.filter((a) => a.kind === 'plan')
  const rate = plans.length
    ? Math.round((plans.filter((p) => completed.has(p.id)).length / plans.length) * 100)
    : null
  const byPlan = new Map<string, number>()
  let unplanned = 0
  for (const { record, minutes, invalid } of rows) {
    if (invalid) continue
    if (!record.plan_id) unplanned += minutes
    else byPlan.set(record.plan_id, (byPlan.get(record.plan_id) ?? 0) + minutes)
  }
  const progress = within
    .filter((a) => !allDay(a))
    .map((item) => {
      const target = blockMinutes(item)
      const spent = byPlan.get(item.id) ?? 0
      return {
        item,
        target,
        spent,
        recorded: completed.has(item.id),
        difference: completed.has(item.id) ? spent - target : null,
      }
    })
  // A missing observation is not zero minutes. Compare only linked work, keeping
  // unplanned minutes, calendar events and unobserved local plans separate.
  const compared = progress.filter((p) => p.item.kind === 'plan' && p.recorded)
  const matched = compared.reduce((sum, p) => sum + p.target, 0)
  const deviation = compared.reduce((sum, p) => sum + p.spent - p.target, 0)
  const deviationRate = matched ? Math.round((deviation * 100) / matched) : null
  return {
    within,
    rows,
    actual,
    approx,
    planned,
    calendar,
    missing,
    rate,
    deviation,
    deviationRate,
    matched,
    progress,
    unplanned,
  }
}
export function groups(rows: Segment[], field: 'area_id' | 'project_id') {
  const result = new Map<string, number>()
  for (const row of rows) {
    if (!row.minutes) continue
    const key = row.record[field] || (field === 'area_id' ? '待分类' : '未指定项目')
    result.set(key, (result.get(key) || 0) + row.minutes)
  }
  return [...result].sort((a, b) => b[1] - a[1])
}

export function snapOffset(offset: number, step = 30) {
  const interval = [5, 10, 15, 30, 60].includes(step) ? step : 30
  return Math.min(1440 - interval, Math.max(0, Math.round(offset / interval) * interval))
}
export function reschedule(plan: Plan, day: string, offset: number, step = 30): Plan {
  const start = Date.parse(iso(day, '00:00')) + snapOffset(offset, step) * 60_000
  return {
    ...plan,
    updated_at: now(),
    start_at: shanghai(start),
    end_at: shanghai(start + Date.parse(plan.end_at) - Date.parse(plan.start_at)),
  }
}
export function days({ start, end }: Range) {
  const result = []
  for (let d = start; d < end; d = addDays(d, 1)) result.push(d)
  return result
}
