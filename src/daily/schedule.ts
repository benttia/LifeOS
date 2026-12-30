import {
  active,
  addDays,
  hm,
  iso,
  minutes,
  moveMonth,
  now,
  period,
  revise,
  shanghai,
  today,
  type Plan,
  type Task,
  type Entry,
  type Project,
  type Habit,
} from '../model'
import type { SeriesRule } from './types'

export const defaultProject = '日常事务'
const virtual = new WeakSet<Entry>()
export const virtualRecord = (row: Entry) => virtual.has(row)
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
const weekDay = (day: string) => new Date(day).getUTCDay()
const workingDays = [1, 2, 3, 4, 5]
export function taskTemplate(t: Task): SeriesRule['template'] {
  const {
    title,
    project_id,
    project_ref,
    area_id,
    space_id,
    priority,
    goal_id,
    note,
    subtasks,
    start_time,
    planned_minutes,
    remind,
    due_date,
  } = t
  return {
    title,
    project_id,
    project_ref,
    area_id,
    space_id,
    priority,
    goal_id,
    note,
    subtasks: subtasks?.map((s) => ({ ...s, done: false })),
    start_time,
    planned_minutes,
    remind,
    due_date,
  }
}
export function newRule(t: Task): SeriesRule {
  const anchor = t.planned_date || today()
  return {
    anchor,
    repeat: t.repeat || 'none',
    monthDay: t.repeat === 'monthly' ? t.monthly_day : undefined,
    interval: 2,
    weekdays: [weekDay(anchor)],
    stop: 'never',
    count: 30,
    template: taskTemplate(t),
  }
}
// Compute only the requested date window. No future task rows need to be written.
function ordinalOn(rule: SeriesRule, day: string): number {
  const { anchor, repeat } = rule
  if (day < anchor) return 0
  const elapsed = days(anchor, day)
  let ordinal = elapsed + 1
  if (repeat === 'weekly' || repeat === 'interval') {
    const step = repeat === 'weekly' ? 7 : Math.max(rule.interval, 1)
    if (elapsed % step) return 0
    ordinal = 1 + elapsed / step
  } else if (repeat === 'weekday' || repeat === 'weekdays') {
    const allowed = repeat === 'weekday' ? workingDays : rule.weekdays
    const w = weekDay(day)
    if (!allowed.includes(w)) return 0
    ordinal = Math.floor(elapsed / 7) * allowed.length
    for (let back = 0; back <= elapsed % 7; back++) if (allowed.includes((w + 7 - back) % 7)) ordinal++
  } else if (repeat === 'monthly' || repeat === 'yearly') {
    if (repeat === 'yearly' && anchor.slice(5, 7) !== day.slice(5, 7)) return 0
    const last = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7), 0)).getUTCDate()
    if (+day.slice(-2) !== Math.min(last, rule.monthDay || +anchor.slice(-2))) return 0
    const years = +day.slice(0, 4) - +anchor.slice(0, 4)
    ordinal = 1 + (repeat === 'monthly' ? years * 12 + +day.slice(5, 7) - +anchor.slice(5, 7) : years)
  } else if (repeat === 'none') return 0
  return ordinal
}

export function occurs(rule: SeriesRule, day: string): boolean {
  const { anchor, stop, count, until, before } = rule
  if (
    (before && day >= before) ||
    (stop === 'until' && until && day > until) ||
    (stop === 'days' && days(anchor, day) >= count)
  )
    return false
  const ordinal = ordinalOn(rule, day)
  return ordinal > 0 && (stop !== 'planned' || ordinal <= count)
}

export type EditRange = 'one' | 'following' | 'all'
export function applyRule(
  records: Entry[],
  old: Task,
  next: Task,
  rule: SeriesRule,
  scope: EditRange,
): Task[] {
  const source = old.series_id
    ? records.find((t): t is Task => t.kind === 'task' && t.id === old.series_id && !!t.series)
    : undefined
  const previous = source?.series
  const occurrence = old.occurrence || old.planned_date
  if (previous && scope === 'one') return [{ ...next, repeat: previous.repeat }]
  if (!next.planned_date && rule.repeat !== 'none') throw Error('请选择首次执行的日期。')
  const whole = !!source && scope === 'all'
  const anchor = whole && source.id !== old.id ? previous!.anchor : next.planned_date!
  const changed: SeriesRule = {
    ...rule,
    key: rule.key || source?.id || next.id,
    anchor,
    template: taskTemplate(next),
  }
  // A split moves the first date of a segment, not the end condition.
  // A user who explicitly edits the count starts a new quota at the split.
  const carry = previous && previous.stop === rule.stop && previous.count === rule.count
  if (
    previous &&
    rule.repeat === previous.repeat &&
    old.planned_date === next.planned_date &&
    ['monthly', 'yearly'].includes(rule.repeat)
  ) {
    changed.monthDay = previous.monthDay || +previous.anchor.slice(-2)
  } else changed.monthDay = undefined
  if (carry && occurrence && scope === 'following' && source.id !== old.id) {
    if (rule.stop === 'planned') changed.count = Math.max(1, rule.count - ordinalOn(previous, occurrence) + 1)
    if (rule.stop === 'days') changed.count = Math.max(1, rule.count - days(previous.anchor, occurrence))
  }
  changed.completionFrom =
    changed.stop === 'completed' ? (carry ? previous.completionFrom || previous.anchor : anchor) : undefined
  if (whole && source.id !== old.id && next.due_date && next.planned_date)
    changed.template.due_date = addDays(anchor, days(next.planned_date, next.due_date))
  if (rule.repeat !== 'none') {
    if (rule.stop === 'until' && (!rule.until || rule.until < anchor))
      throw Error('结束日期不能早于首次执行日期。')
    if (!occurs(changed, anchor)) throw Error('首次执行日期需符合所选重复规则。')
    if (
      ['days', 'planned', 'completed'].includes(rule.stop) &&
      (!Number.isInteger(rule.count) || rule.count < 1 || rule.count > 100000)
    )
      throw Error('请输入 1 到 100000 的有效次数或天数。')
    if (rule.repeat === 'interval' && (!Number.isInteger(rule.interval) || rule.interval < 1))
      throw Error('间隔天数至少为 1 天。')
  }
  const edits: Task[] = []
  if (previous && source && source.id !== old.id && occurrence) {
    if (whole) {
      const update =
        source.status === 'completed' || source.status === 'cancelled' || !!source.deleted_at
          ? {}
          : changed.template
      edits.push(
        revise(source, {
          ...update,
          series: rule.repeat === 'none' ? undefined : changed,
          repeat: rule.repeat,
        }),
      )
      edits.push({ ...next, repeat: rule.repeat })
      return edits
    }
    edits.push(revise(source, { series: { ...previous, before: occurrence } }))
  }
  return [
    ...edits,
    {
      ...next,
      repeat: rule.repeat,
      series: rule.repeat === 'none' ? undefined : changed,
      series_id: rule.repeat === 'none' ? undefined : next.id,
      occurrence: rule.repeat === 'none' ? undefined : anchor,
    },
  ]
}
function sessionPlan(task: Task, previous?: Plan): Plan {
  const start_at = iso(task.planned_date!, task.start_time!)
  return {
    ...previous,
    kind: 'plan',
    id: previous?.id || 'plan~' + task.id,
    created_at: previous?.created_at || task.created_at,
    updated_at: task.updated_at,
    deleted_at: null,
    title: task.title,
    task_id: task.id,
    area_id: task.area_id,
    project_id: task.project_id,
    space_id: task.space_id,
    status: task.status === 'completed' ? 'completed' : task.status === 'cancelled' ? 'cancelled' : 'planned',
    start_at,
    end_at: shanghai(Date.parse(start_at) + (task.planned_minutes || 30) * 60000),
  }
}
export function scheduleTask(task: Task, plan: Plan | undefined, start: string, length: number): Entry[] {
  if (!Number.isFinite(Date.parse(start)) || !Number.isInteger(length) || length <= 0)
    throw Error('请确认执行时间。')
  const stamp = shanghai(Date.parse(start))
  const next = revise(task, {
    planned_date: stamp.slice(0, 10),
    start_time: hm(stamp),
    planned_minutes: length,
    status: task.status === 'inbox' ? 'planned' : task.status,
  })
  return [next, sessionPlan(next, plan)]
}

// Project old goals and habits into ordinary projects. The legacy rows remain
// untouched for archived reviews; deterministic IDs survive changes of month.
function includeProjects(raw: Entry[]): Entry[] {
  const ids = new Set(raw.map((e) => e.id))
  const projects = active(raw, 'project')
  const byName = new Map(projects.map((p) => [p.title, p]))
  const origins = new Map(projects.filter((p) => p.origin_id).map((p) => [p.origin_id, p]))
  const extras: Entry[] = []
  const add = (p: Project) => {
    if (ids.has(p.id)) return
    extras.push(p)
    ids.add(p.id)
    byName.set(p.title, p)
    if (p.origin_id) origins.set(p.origin_id, p)
  }
  for (const row of raw) {
    if (row.deleted_at || !(row.kind === 'goal' || row.kind === 'habit') || origins.has(row.id)) continue
    const isGoal = row.kind === 'goal'
    let title = row.title
    for (let index = 2; byName.has(title); index++) title = row.title + ' (' + index + ')'
    add({
      kind: 'project',
      id: 'project~' + row.id,
      origin_id: row.id,
      created_at: row.created_at,
      updated_at: row.updated_at,
      deleted_at: null,
      space_id: row.space_id,
      area_id: isGoal ? row.area_id : null,
      goal_id: isGoal ? row.id : null,
      title,
      deadline: isGoal ? row.deadline : null,
      tags: [isGoal ? '目标' : '习惯'],
      note: '',
      archived: isGoal ? row.status === 'abandoned' : row.archived,
      milestones: isGoal
        ? row.stages.map((s) => ({ title: s.title, done: !!s.target && s.current >= s.target }))
        : [],
    })
  }
  const defaultName = projects.find((p) => p.id === 'project~daily')?.title || defaultProject
  const aliases = new Map(projects.flatMap((p) => (p.formerTitles || []).map((t) => [t, p.title] as const)))
  const prepared = raw.map((row) => {
    // Never attempt to open or edit a protected file here. Resolve old text
    // identifiers only in the unlocked in-memory projection.
    if ('project_id' in row && row.project_id && aliases.has(row.project_id) && !byName.has(row.project_id)) {
      row = { ...row, project_id: aliases.get(row.project_id)! }
    }
    if (row.kind !== 'task' || row.deleted_at) return row
    const name = row.series?.template.project_id
    if (row.series && name && aliases.has(name) && !byName.has(name)) {
      row = {
        ...row,
        series: { ...row.series, template: { ...row.series.template, project_id: aliases.get(name)! } },
      }
    }
    const project = byName.get(row.project_id || '') || origins.get(row.goal_id || '')
    if (row.project_id && row.project_ref) return row
    return { ...row, project_id: row.project_id || project?.title || defaultName, project_ref: project?.id }
  })
  if (!byName.has(defaultName))
    add({
      kind: 'project',
      id: 'project~daily',
      created_at: raw[0]?.created_at || now(),
      updated_at: raw[0]?.updated_at || now(),
      deleted_at: null,
      area_id: null,
      goal_id: null,
      title: defaultName,
      deadline: null,
      tags: [],
      note: '',
      archived: false,
      milestones: [],
    })
  for (const h of active(raw, 'habit')) {
    const project = origins.get(h.id)
    const id = 'task~' + h.id
    if (!project || ids.has(id)) continue
    const anchor = [...Object.keys(h.logs), (h.created_at || today()).slice(0, 10)].sort()[0]
    const task: Task = {
      kind: 'task',
      id,
      legacy_habit: h.id,
      title: h.title,
      area_id: null,
      project_id: project.title,
      project_ref: project.id,
      space_id: h.space_id,
      status: 'planned',
      planned_date: anchor,
      completed_at: null,
      revision: 1,
      note: null,
      created_at: h.created_at,
      updated_at: h.updated_at,
      deleted_at: null,
      repeat: h.schedule === 'weekdays' ? 'weekdays' : 'daily',
      start_time: /^([01]\d|2[0-3]):[0-5]\d$/.test(h.reminder) ? h.reminder : null,
      planned_minutes: 30,
      remind: h.reminder ? { anchor: 'start', minutes: 0 } : undefined,
      occurrence: anchor,
      series_id: id,
    }
    task.series = { ...newRule(task), weekdays: h.weekdays }
    extras.push(task)
  }
  return [...prepared, ...extras]
}
function habitTask(task: Task, habit: Habit | undefined, day: string): Task | undefined {
  if (!habit) return task
  const log = habit.logs[day]
  if (log)
    return {
      ...task,
      status:
        log.result === 'completed' ? 'completed' : log.result === 'partial' ? 'in_progress' : 'cancelled',
      completed_at: log.result === 'completed' ? log.at : null,
    }
  if (habit.archived || habit.pauses.some((p) => day >= p.start && (!p.end || day < p.end))) return
  if (habit.schedule === 'weekly') {
    const from = period(day, 'week').start
    let n = 0
    for (let d = from; d < day; d = addDays(d, 1)) if (habit.logs[d]?.result === 'completed') n++
    if (n >= habit.weeklyTarget) return
  }
  return task
}
export function projectSchedule(raw: Entry[], date: string, range?: { start: string; end: string }): Entry[] {
  const records = includeProjects(raw)
  // A disabled workspace keeps its saved rows and habit history, but shouldn't
  // fill the calendar and task picker with new pending occurrences.
  const inactive = new Set(
    active(records, 'space')
      .filter((s) => !s.enabled || !s.modules.includes('tasks'))
      .map((s) => s.id),
  )
  const storedTasks = new Set(raw.filter((e) => e.kind === 'task').map((t) => t.id))
  const projections: Entry[] = []
  const existing = new Set(records.map((e) => e.id))
  const completed = new Map<string, string[]>()
  const plans = new Map<string, Plan>()
  const habits = new Map(active(records, 'habit').map((h) => [h.id, h]))
  const archived = new Set(
    active(records, 'project')
      .filter((p) => p.archived)
      .map((p) => p.title),
  )
  const previous = new Set<string>()
  const keys = new Map(
    records.flatMap((e) => (e.kind === 'task' && e.series ? [[e.id, e.series.key || e.id] as const] : [])),
  )
  for (const row of records) {
    if (row.kind === 'plan' && row.task_id && !row.deleted_at && row.status !== 'cancelled')
      plans.set(row.task_id, row)
    if (row.kind === 'task' && row.repeated_from) previous.add(row.repeated_from)
    if (row.kind === 'task' && row.series_id && row.status === 'completed' && !row.deleted_at) {
      const key = keys.get(row.series_id) || row.series_id
      const list = completed.get(key) || []
      list.push(row.occurrence || row.planned_date || '')
      completed.set(key, list)
    }
  }
  const window = new Set<string>()
  for (const focus of new Set([date, today()])) {
    if (!/^\d{4}-\d\d-\d\d$/.test(focus) || !Number.isFinite(Date.parse(focus))) continue
    const start = addDays(focus.slice(0, 7) + '-01', -35)
    const end = addDays(moveMonth(focus, 1), 9)
    const span = Math.min(days(start, end), 90)
    for (let i = 0; i < span; i++) window.add(addDays(start, i))
  }
  if (range) {
    const span = Math.min(days(range.start, range.end), 366 * 100)
    for (let i = 0; i < span; i++) window.add(addDays(range.start, i))
  }
  const result: Entry[] = []
  for (let row of records) {
    if (row.kind !== 'task') {
      result.push(row)
      continue
    }
    const oldPlan = plans.get(row.id)
    if (oldPlan && row.start_time === undefined && oldPlan.start_at.slice(0, 10) === row.planned_date)
      row = {
        ...row,
        start_time: hm(oldPlan.start_at),
        planned_minutes: minutes(oldPlan.start_at, oldPlan.end_at),
      }
    if (
      !row.series_id &&
      row.repeat &&
      row.repeat !== 'none' &&
      row.planned_date &&
      !previous.has(row.id) &&
      !row.deleted_at &&
      row.status !== 'completed'
    ) {
      row = { ...row, series_id: row.id, occurrence: row.planned_date, series: newRule(row) }
    }
    const source = row
    const habit = habits.get(row.legacy_habit || '')
    const rule = row.series
    const suspended = inactive.has(rule?.template.space_id || '')
    if (!rule || !habit) result.push(row)
    else if (!suspended || storedTasks.has(row.id) || habit.logs[rule.anchor]) {
      const initial =
        (occurs(rule, rule.anchor) || habit.logs[rule.anchor]) && habitTask(row, habit, rule.anchor)
      if (initial) result.push(initial)
      else result.push({ ...row, status: 'cancelled' })
    }
    if (!rule || archived.has(rule.template.project_id || '') || (suspended && !habit)) continue
    const limit =
      rule.stop === 'completed'
        ? completed
            .get(rule.key || row.id)
            ?.filter((d) => d >= (rule.completionFrom || rule.anchor))
            .sort()[rule.count - 1]
        : undefined
    const dates = new Set(window)
    // Sparse yearly and custom rules must retain an editable upcoming occurrence
    // in the project's task list even when it lies outside the visible calendar.
    if (rule.anchor <= date && !limit && (!rule.before || date < rule.before)) {
      if (rule.repeat === 'interval') {
        const soon = days(rule.anchor, date)
        const every = Math.max(1, rule.interval)
        const next = addDays(rule.anchor, Math.ceil(soon / every) * every)
        dates.add(next)
        dates.add(addDays(next, every))
      } else if (rule.repeat === 'yearly' || rule.repeat === 'monthly') {
        const anchorDay = rule.monthDay || +rule.anchor.slice(-2)
        const base =
          rule.repeat === 'yearly'
            ? date.slice(0, 4) + rule.anchor.slice(4, 7) + '-01'
            : date.slice(0, 7) + '-01'
        for (let n = 0; n <= 2; n++) {
          const month = moveMonth(base, n * (rule.repeat === 'yearly' ? 12 : 1))
          const last = +addDays(moveMonth(month, 1), -1).slice(-2)
          dates.add(addDays(month, Math.min(anchorDay, last) - 1))
        }
      }
    }
    for (const day of dates) {
      if (suspended && !habit?.logs[day]) continue
      if (day === rule.anchor || (limit && day > limit) || (!occurs(rule, day) && !habit?.logs[day])) continue
      const id = (rule.key || source.id) + '~' + day
      if (existing.has(id) || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)) continue
      const t = habitTask(
        {
          ...source,
          ...rule.template,
          id,
          series: undefined,
          occurrence: day,
          series_id: source.id,
          repeat: rule.repeat,
          planned_date: day,
          core_rank: null,
          revision: 1,
          deleted_at: null,
          status: 'planned',
          completed_at: null,
          due_date: rule.template.due_date ? addDays(day, days(rule.anchor, rule.template.due_date)) : null,
        },
        habit,
        day,
      )
      if (t) {
        projections.push(t)
        virtual.add(t)
      }
    }
  }
  for (const t of [...result, ...projections]) {
    if (
      t.kind !== 'task' ||
      t.deleted_at ||
      !t.start_time ||
      !t.planned_date ||
      plans.has(t.id) ||
      existing.has('plan~' + t.id)
    )
      continue
    const p = sessionPlan(t)
    virtual.add(p)
    projections.push(p)
  }
  const view = [...result, ...projections]
  if (!archived.size) return view
  // Shared projection for the workbench, calendar, reminders and task list.
  // Archiving never writes cancellation/deletion flags to the user's records.
  const finished = new Set(
    active(view, 'task')
      .filter((t) => t.status === 'completed')
      .map((t) => t.id),
  )
  const hidden = new Set(
    active(view, 'task')
      .filter((t) => !finished.has(t.id) && archived.has(t.project_id || ''))
      .map((t) => t.id),
  )
  return view.filter((row) => {
    if (row.kind === 'task') return !hidden.has(row.id)
    if (row.kind === 'plan') {
      if (row.status === 'completed' || finished.has(row.task_id || '')) return true
      return !hidden.has(row.task_id || '') && !archived.has(row.project_id || '')
    }
    return true
  })
}
// Materialize changes and their plans in the same atomic save. Projections
// untouched by the user never reach files or conflict resolution.
export function syncSchedule(records: Entry[], edits: Entry[]): Entry[] {
  if (!edits.some((e) => e.kind === 'task' || (e.kind === 'session' && e.task_id))) return edits
  const byId = new Map(records.map((e) => [e.id, e]))
  // Preserve the exact occurrence a user started even if the series changes
  // later. This also keeps the original planned slot for historical reports.
  const ids = new Set(edits.map((e) => e.id))
  for (const e of edits)
    if (e.kind === 'session' && e.task_id && !ids.has(e.task_id)) {
      const task = byId.get(e.task_id)
      if (task?.kind === 'task' && virtualRecord(task)) {
        edits = [...edits, task]
        ids.add(task.id)
      }
    }
  const merged = new Map(edits.map((e) => [e.id, e]))
  const plans = new Map<string, Plan>()
  const attached = new Set<string>()
  for (const e of records)
    if (e.kind === 'plan' && e.task_id && (!e.deleted_at || e.id === 'plan~' + e.task_id))
      plans.set(e.task_id, e)
  for (const e of edits) if (e.kind === 'plan' && e.task_id) attached.add(e.task_id)
  const projects = [...active(edits, 'project'), ...active(records, 'project')]
  const fallback = projects.find((p) => p.id === 'project~daily')?.title || defaultProject
  for (const row of edits) {
    if (row.kind !== 'task') continue
    const project_id = row.project_id || fallback
    const project_ref = projects.find((p) => p.title === project_id)?.id || row.project_ref
    const task = { ...row, project_id, project_ref }
    if (task.series && task.series.template.project_id === task.project_id && project_ref)
      task.series = { ...task.series, template: { ...task.series.template, project_ref } }
    merged.set(task.id, task)
    const old = plans.get(task.id)
    if (!attached.has(task.id)) {
      if (
        old &&
        (task.deleted_at || !task.planned_date || task.start_time === null || task.status === 'cancelled')
      ) {
        merged.set(old.id, {
          ...old,
          updated_at: task.updated_at,
          deleted_at: task.deleted_at || task.updated_at,
        })
      } else if (task.planned_date && task.start_time) {
        const plan = sessionPlan(task, old)
        merged.set(plan.id, plan)
      }
    }
    const original = byId.get(task.id)
    const h = merged.get(task.legacy_habit || '') || byId.get(task.legacy_habit || '')
    if (
      h?.kind === 'habit' &&
      task.planned_date &&
      task.status !== (original?.kind === 'task' ? original.status : null)
    ) {
      const logs = { ...h.logs }
      if (task.status === 'completed' || task.status === 'cancelled')
        logs[task.planned_date] = {
          result: task.status === 'completed' ? 'completed' : 'missed',
          value: task.status === 'completed' ? h.target : 0,
          at: now(),
        }
      else delete logs[task.planned_date]
      merged.set(h.id, { ...h, logs, updated_at: now() })
    }
  }
  return [...merged.values()]
}
