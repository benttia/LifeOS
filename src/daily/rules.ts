import {
  active,
  addDays,
  base,
  moveMonth,
  now,
  period,
  revise,
  today,
  type Entry,
  type Space,
  type Task,
} from '../model'
import type { Goal, Habit, HabitLog, Journal, Project, Repeat } from './types'
import { syncSchedule, virtualRecord } from './schedule'
import type { Agenda } from '../time'

export const blankGoal = (spaceId = ''): Goal => ({
  ...base('goal'),
  title: '',
  type: 'numeric',
  area_id: null,
  status: 'active',
  start: 0,
  target: 100,
  unit: '',
  deadline: null,
  home_rank: null,
  stages: [],
  events: [],
  space_id: spaceId || null,
})
export const blankProject = (spaceId = ''): Project => ({
  ...base('project'),
  title: '',
  goal_id: null,
  area_id: null,
  deadline: null,
  archived: false,
  note: '',
  milestones: [],
  space_id: spaceId || null,
})
export const blankHabit = (spaceId = ''): Habit => ({
  ...base('habit'),
  title: '',
  group: '',
  reminder: '',
  schedule: 'daily',
  weekdays: [1, 2, 3, 4, 5],
  weeklyTarget: 3,
  target: 1,
  archived: false,
  pauses: [],
  logs: {},
  space_id: spaceId || null,
})
export const blankJournal = (date: string, spaceId = ''): Journal => ({
  ...base('journal'),
  title: date + ' 日记',
  date,
  body: '',
  mood: null,
  energy: null,
  tags: [],
  status: 'draft',
  space_id: spaceId || null,
})
export const goalStatus = { active: '进行中', paused: '暂停', completed: '完成', abandoned: '放弃' }
export const repeatNames = {
  none: '不重复',
  daily: '每天',
  weekday: '工作日（周一至周五）',
  weekly: '每周',
  weekdays: '指定星期',
  monthly: '每月',
  yearly: '每年',
  interval: '自定义间隔',
}
export const priorities = { low: '低', normal: '普通', high: '高' }
export const priorityRank = { low: 2, normal: 1, high: 0 }
const fraction = (x: number) => Math.min(1, Math.max(0, x))
const round = (n: number) => Math.round(n * 1e6) / 1e6
export function linkedHabit(goal: Goal, records: Entry[]) {
  const id = goal.habit_link?.habit_id
  if (!id) return
  return records.find((r): r is Habit => r.kind === 'habit' && !r.deleted_at && r.id === id)
}
// Renew only a complete calendar month or year. A custom interval keeps its own dates.
export function nextHabitPeriod(goal: Goal, records: Entry[], asOf: string) {
  const link = goal.habit_link
  if (
    goal.type !== 'numeric' ||
    !link ||
    !goal.deadline ||
    goal.deadline > asOf ||
    (goal.status !== 'active' && goal.status !== 'completed') ||
    !Number.isFinite(Date.parse(goal.deadline))
  )
    return
  const annual = goal.deadline.endsWith('-12-31') && link.start === goal.deadline.slice(0, 4) + '-01-01'
  if (!annual && link.start !== goal.deadline.slice(0, 7) + '-01') return
  const start = moveMonth(goal.deadline, 1)
  if (start.length !== 10 || addDays(start, -1) !== goal.deadline) return
  const habit = linkedHabit(goal, records)
  if (
    !habit ||
    habit.archived ||
    !spaceVisible(records, habit.space_id, 'habits') ||
    !spaceVisible(records, goal.space_id, 'goals')
  )
    return
  const deadline = addDays(moveMonth(start, annual ? 12 : 1), -1)
  if (
    active(records, 'goal').some(
      (other) =>
        other.habit_link?.habit_id === link.habit_id &&
        other.habit_link.start === start &&
        other.deadline === deadline &&
        (other.space_id || '') === (goal.space_id || ''),
    )
  )
    return
  const days = 1 + (Date.parse(deadline) - Date.parse(start)) / 86400000
  return {
    start,
    deadline,
    days,
    habit,
    target: Math.min(goal.target, days),
    annual,
    action: annual ? '按年续建' : '按月续建',
  }
}
// Report periods end at an exclusive midnight. A linked goal counts all qualifying
// days since its own start through that cutoff, including later backfills.
export function goalProgress(goal: Goal, records: Entry[] = [], until?: string) {
  if (goal.type === 'numeric') {
    let current: number
    if (goal.habit_link) {
      const habit = linkedHabit(goal, records)
      if (!habit) return { current: 0, percent: null, label: '关联习惯已移除' }
      const end =
        goal.deadline && Number.isFinite(Date.parse(goal.deadline)) ? addDays(goal.deadline, 1) : null
      current = habitCount(habit, goal.habit_link.start, end && (!until || end < until) ? end : until)
    } else
      current = round(
        goal.events.reduce(
          (n, e) => (e.mode === 'set' ? (e.value ?? n) : e.mode === 'increment' ? n + (e.value || 0) : n),
          goal.start,
        ),
      )
    const diff = goal.target - goal.start
    return {
      current,
      percent: diff ? Math.floor(fraction((current - goal.start) / diff) * 100 + 1e-9) : null,
      label: current + ' / ' + goal.target + goal.unit,
    }
  }
  const current = goal.stages.filter((s) => s.target && s.current >= s.target).length
  const allKnown =
    goal.stages.length > 0 && goal.stages.every((s) => s.target && s.target > 0 && s.weight > 0)
  const weight = goal.stages.reduce((n, s) => n + s.weight, 0)
  const percent = allKnown
    ? Math.floor(
        (100 * goal.stages.reduce((n, s) => n + s.weight * fraction(s.current / s.target!), 0)) / weight +
          1e-9,
      )
    : null
  return {
    current,
    percent,
    label: allKnown
      ? current + ' / ' + goal.stages.length + ' 个里程碑'
      : goal.stages.map((s) => s.title + ' ' + s.current + (s.target ? '/' + s.target : '')).join(' · ') ||
        '待设置里程碑',
  }
}
// Replacing or removing one publication must not alter the order of later manual readings.
export function updateFromSource(
  goal: Goal,
  sourceId: string,
  value: number | null,
  note: string,
  mode: 'increment' | 'set' = 'increment',
): Goal {
  if (goal.type !== 'numeric' || goal.habit_link || !sourceId) return goal
  const at = now()
  const previous = goal.events.find((e) => e.source === sourceId)
  if (!previous && value === null) return goal
  const sourceEvent = { source: sourceId, value: value ?? 0, at: previous?.at || at, note, mode }
  if (
    previous &&
    value !== null &&
    previous.mode === mode &&
    previous.value === value &&
    previous.note === note
  )
    return goal
  const events =
    value === null
      ? goal.events.filter((e) => e.source !== sourceId)
      : previous
        ? goal.events.map((e) => (e.source === sourceId ? sourceEvent : e))
        : [...goal.events, sourceEvent]
  return { ...goal, events, updated_at: at }
}

export function availableRank(used: (number | null | undefined)[], limit: number, preferred?: number | null) {
  // Restored workspaces may request an already occupied slot.
  if (used.filter(Boolean).length >= limit) return null
  if (preferred && preferred > 0 && preferred <= limit && !used.includes(preferred)) return preferred
  for (let r = 1; r <= limit; r++) if (!used.includes(r)) return r
  return null
}
// A hidden workspace keeps its preferences without reserving dashboard slots.
// On return, existing pins have priority. Waiting pins automatically reappear
// when room opens. No task or goal has to be rewritten during the transition.
export function resumePins(records: Entry[], next: Space): Space {
  if (!next.enabled) return next
  const spaces = active(records, 'space')
  const previous = spaces.find((s) => s.id === next.id)
  if (!previous) return next
  const order = { ...next.pin_order }
  for (const module of ['tasks', 'goals'] as const) {
    if (!next.modules.includes(module) || (previous.enabled && previous.modules.includes(module))) continue
    order[module] = spaces.reduce((n, s) => Math.max(n, s.pin_order?.[module] || 0), 0) + 1
  }
  return { ...next, pin_order: order }
}
function homePins<T extends Goal | Task>(
  records: Entry[],
  rows: T[],
  module: 'tasks' | 'goals',
  limit: number,
  rank: (row: T) => number,
) {
  const order = new Map(
    active(records, 'space')
      .filter((s) => s.enabled && s.modules.includes(module))
      .map((s) => [s.id, s.pin_order?.[module] || 0]),
  )
  const priority = (row: T) => (row.space_id ? order.get(row.space_id) || 0 : 0)
  return rows
    .filter((r) => !r.space_id || order.has(r.space_id))
    .sort((a, b) => priority(a) - priority(b) || rank(a) - rank(b))
    .slice(0, limit)
    .sort((a, b) => rank(a) - rank(b))
}
export function pinnedGoals(records: Entry[]) {
  const goals = active(records, 'goal').filter((g) => g.status === 'active' && g.home_rank)
  return homePins(records, goals, 'goals', 4, (g) => g.home_rank!)
}
export function pinnedTasks(records: Entry[], date: string) {
  const tasks = active(records, 'task').filter(
    (t) => t.planned_date === date && t.status !== 'cancelled' && t.core_rank,
  )
  return homePins(records, tasks, 'tasks', 3, (t) => t.core_rank!)
}
export function taskRank(records: Entry[], id: string, date: string, preferred?: number | null) {
  return availableRank(
    pinnedTasks(records, date)
      .filter((t) => t.id !== id)
      .map((t) => t.core_rank),
    3,
    preferred,
  )
}
export function nextRepeat(d: string, repeat: Repeat, anchor: number) {
  if (repeat === 'monthly') {
    const next = moveMonth(d, 1)
    const last = Number(addDays(moveMonth(next, 1), -1).slice(-2))
    return addDays(next, Math.min(last, anchor) - 1)
  }
  const next = addDays(d, repeat === 'weekly' ? 7 : 1)
  if (repeat !== 'weekday') return next
  const weekday = new Date(next).getUTCDay()
  return addDays(next, weekday === 6 ? 2 : weekday === 0 ? 1 : 0)
}
export function moveTask(task: Task, date: string | null) {
  if (task.status === 'completed' || task.status === 'cancelled') return task
  return revise(task, {
    planned_date: date,
    core_rank: null,
    monthly_day: undefined,
    status: !date ? 'inbox' : task.status === 'in_progress' ? 'in_progress' : 'planned',
  })
}
// A task materialises exactly one successor when completed, including completions from the dashboard.
export function expandRepeat(existing: Entry[], edits: Entry[]): Entry[] {
  const tasks = existing.filter((e): e is Task => e.kind === 'task')
  const used = new Set(
    [...tasks, ...edits.filter((e): e is Task => e.kind === 'task')]
      .map((t) => t.repeated_from)
      .filter(Boolean),
  )
  const extra: Task[] = []
  const rows = edits.map((e) => {
    if (e.kind !== 'task' || e.deleted_at) return e
    const old = tasks.find((t) => t.id === e.id)
    if (old && old.planned_date !== e.planned_date && e.core_rank && e.core_rank === old.core_rank) {
      e = { ...e, core_rank: e.planned_date ? taskRank(existing, e.id, e.planned_date, e.core_rank) : null }
    }
    if (
      e.series_id ||
      !old ||
      old.status === 'completed' ||
      e.status !== 'completed' ||
      !e.repeat ||
      e.repeat === 'none' ||
      used.has(e.id)
    )
      return e
    const day = e.planned_date || today(),
      anchor = e.monthly_day || +day.slice(-2)
    const next = nextRepeat(day, e.repeat, anchor)
    const offset = (Date.parse(next) - Date.parse(day)) / 86400000
    extra.push({
      ...e,
      ...base('task'),
      status: 'planned',
      revision: 1,
      repeated_from: e.id,
      core_rank: null,
      planned_date: next,
      monthly_day: e.repeat === 'monthly' ? anchor : undefined,
      completed_at: null,
      due_date: e.due_date ? addDays(e.due_date, offset) : null,
      subtasks: e.subtasks?.map((s) => ({ ...s, done: false })),
    })
    used.add(e.id)
    return e
  })
  return syncSchedule(existing, [...rows, ...extra])
}
export function habitCount(h: Habit, from?: string, until?: string) {
  return Object.entries(h.logs).filter(
    ([d, log]) => (!from || d >= from) && (!until || d < until) && log.result === 'completed',
  ).length
}
export function habitState(h: Habit, d: string) {
  if (h.logs[d]) return h.logs[d].result
  if (h.pauses.some((p) => d >= p.start && (!p.end || d < p.end))) return 'paused'
  if (h.schedule === 'weekdays' && !h.weekdays.includes(new Date(d).getUTCDay())) return 'off'
  if (h.schedule === 'weekly') {
    const week = period(d, 'week')
    if (habitCount(h, week.start, addDays(d, 1)) >= h.weeklyTarget) return 'off'
  }
  return 'missing'
}
export const habitLabels = {
  completed: '已完成',
  missed: '未完成',
  missing: '未记录',
  partial: '进行中',
  paused: '已暂停',
  off: '非计划日',
}
export function logHabit(h: Habit, date: string, n: number | null) {
  if (date > today()) throw Error('未来日期不能打卡。')
  if (date && n !== null && (!Number.isInteger(n) || n < 0 || n > 9999))
    throw Error('打卡次数应为 0 至 9999 的整数。')
  if (h.pauses.some((p) => date >= p.start && (!p.end || date < p.end)) && n !== null)
    throw Error('此日期处于暂停期。')
  const logs = { ...h.logs },
    at = now()
  if (n === null) delete logs[date]
  else {
    const result: HabitLog['result'] = !n ? 'missed' : n >= h.target ? 'completed' : 'partial'
    logs[date] = { result, value: n, at }
  }
  return { ...h, logs, updated_at: at }
}
export function pauseHabit(h: Habit, date: string) {
  const pauses = [...h.pauses],
    index = pauses.findIndex((p) => !p.end)
  if (index === -1) pauses.push({ start: date })
  else if (pauses[index].start === date) pauses.splice(index, 1)
  else pauses[index] = { ...pauses[index], end: date }
  return { ...h, pauses, updated_at: now() }
}

export function tagList(s: string) {
  return [...new Set(s.split(/[\s,，、#]+/g).filter(Boolean))]
}
export function spaceVisible(records: Entry[], id: string | null | undefined, module: string) {
  return !id || active(records, 'space').some((s) => s.id === id && s.enabled && s.modules.includes(module))
}
// Only records without an explicit workspace inherit their project's workspace.
export function scopeToSpace(records: Entry[], spaceId?: string | null) {
  const projects = new Set(
    spaceId
      ? active(records, 'project')
          .filter((p) => p.space_id === spaceId)
          .map((p) => p.title)
      : [],
  )
  return (row: { space_id?: string | null; project_id?: string | null }) =>
    !spaceId ||
    row.space_id === spaceId ||
    (!row.space_id && !!row.project_id && projects.has(row.project_id))
}
export function reviewableAgenda(a: Agenda, records: Entry[], clock: string) {
  return Date.parse(a.end_at) <= Date.parse(clock) && agendaVisible(a, records)
}
export function agendaVisible(a: Agenda, records: Entry[]) {
  if (a.kind === 'plan' && a.space_id) return spaceVisible(records, a.space_id, 'time')
  const task = a.task_id ? active(records, 'task').find((t) => t.id === a.task_id) : undefined
  if (task?.space_id) return spaceVisible(records, task.space_id, 'time')
  const project = a.project_id || task?.project_id
  const space = project && active(records, 'project').find((p) => p.title === project)?.space_id
  return spaceVisible(records, space, 'time')
}
export function projectRenameEdits(records: Entry[], previous: string, title: string): Entry[] {
  if (!previous || previous === title) return []
  const stamp = now()
  return records.flatMap<Entry>((r) => {
    if (virtualRecord(r)) return []
    if (r.kind === 'task' && r.series?.template.project_id === previous) {
      return [
        revise(r, {
          project_id: r.project_id === previous ? title : r.project_id,
          series: { ...r.series, template: { ...r.series.template, project_id: title } },
        }),
      ]
    }
    if (r.kind === 'space' && r.entries?.some((n) => n.project_id === previous)) {
      return [
        {
          ...r,
          entries: r.entries.map((n) =>
            n.project_id === previous ? { ...n, project_id: title, updated_at: stamp } : n,
          ),
          updated_at: stamp,
        },
      ]
    }
    if (r.kind === 'settings') {
      const paused = r.pausedTimer?.project_id === previous
      const schedules = r.planTemplates?.some((t) => t.slots.some((slot) => slot.project_id === previous))
      const finance = r.finance?.templates?.some((t) => t.fields.project_id === previous)
      if (!paused && !schedules && !finance) return []
      return [
        {
          ...r,
          updated_at: stamp,
          pausedTimer: paused ? { ...r.pausedTimer!, project_id: title } : r.pausedTimer,
          planTemplates: r.planTemplates?.map((t) => ({
            ...t,
            slots: t.slots.map((s) => (s.project_id === previous ? { ...s, project_id: title } : s)),
          })),
          finance: finance
            ? {
                ...r.finance,
                templates: r.finance?.templates?.map((t) =>
                  t.fields.project_id === previous ? { ...t, fields: { ...t.fields, project_id: title } } : t,
                ),
              }
            : r.finance,
        },
      ]
    }
    if (!('project_id' in r) || r.project_id !== previous) return []
    return [
      r.kind === 'task' ? revise(r, { project_id: title }) : { ...r, project_id: title, updated_at: stamp },
    ]
  })
}
