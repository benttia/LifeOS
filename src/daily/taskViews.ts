import { active, addDays, type Entry, type Task } from '../model'

export const taskPageSize = 30
export const taskViews = { prior: '以前未完成', due: '今天截止', late: '已逾期' } as const
export type TaskView = keyof typeof taskViews
export function taskViewFocus(view: TaskView) {
  return '@tasks:' + view
}
export function taskViewFromFocus(focus: string) {
  return (Object.keys(taskViews) as TaskView[]).find((key) => taskViewFocus(key) === focus)
}

// The shortcut and the destination must use exactly the same scope and order.
export function taskGroups(records: Entry[], tasks: Task[], date: string, current: string) {
  const enabled = new Set(
    active(records, 'space')
      .filter((s) => s.enabled && s.modules.includes('tasks'))
      .map((s) => s.id),
  )
  const pending = tasks.filter(
    (t) =>
      !t.deleted_at &&
      t.status !== 'cancelled' &&
      t.status !== 'completed' &&
      (!t.space_id || enabled.has(t.space_id)),
  )
  return {
    prior: pending.filter((t) => !t.planned_date || t.planned_date < date),
    due: pending.filter((t) => t.due_date === current),
    late: pending.filter((t) => t.due_date && t.due_date < current),
  }
}
export function completedOrder(a: Task, b: Task) {
  return (b.completed_at || b.planned_date || b.created_at).localeCompare(
    a.completed_at || a.planned_date || a.created_at,
  )
}
export function homeTaskOrder(a: Task, b: Task) {
  return (
    Number(a.status === 'completed') - Number(b.status === 'completed') ||
    (a.due_date || '9999').localeCompare(b.due_date || '9999') ||
    (a.core_rank || 4) - (b.core_rank || 4) ||
    (b.planned_date || '').localeCompare(a.planned_date || '') ||
    (b.created_at || b.id).localeCompare(a.created_at || a.id)
  )
}

// Only the optional spread mode skips tasks that have their own schedule.
// A task already on the assigned date counts towards the daily limit but is not rewritten.
export function taskSchedule(selected: Task[], records: Entry[], date: string, perDay: number) {
  const pending = selected.filter(
    (t) => t.status !== 'completed' && t.status !== 'cancelled' && !t.deleted_at,
  )
  // Calendar events may not be in the current date window, but their local links remain.
  const linked = new Set<string>()
  if (perDay)
    for (const row of records) {
      if (
        !row.deleted_at &&
        (row.kind === 'link' || (row.kind === 'plan' && row.status !== 'cancelled')) &&
        row.task_id
      )
        linked.add(row.task_id)
    }
  const rows = perDay
    ? pending.filter((t) => !linked.has(t.id) && (!t.repeat || t.repeat === 'none'))
    : pending
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))
  const planned = rows.map((task, index) => ({
    task,
    day: perDay && valid ? addDays(date, Math.floor(index / perDay)) : date,
  }))
  const end = planned.at(-1)?.day
  const invalid = !!end && (!valid || !/^\d{4}-\d{2}-\d{2}$/.test(end))
  const changes = invalid || !date ? [] : planned.filter(({ task, day }) => task.planned_date !== day)
  const late = changes.filter(({ task, day }) => task.due_date && day > task.due_date).length
  return { changes, end, invalid, late, skipped: pending.length - rows.length, pending: pending.length }
}

// Keep a selected task available even if a filter would exclude it. Selecting
// "不关联" must be the only way to clear an existing association in this picker.
export function taskChoices(tasks: Task[], day: string, selected: string, query: string, all: boolean) {
  const current = tasks.find((t) => t.id === selected)
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const counts = new Map<string, number>()
  for (const t of tasks) counts.set(t.title, (counts.get(t.title) || 0) + 1)
  const sameDay = (t: Task) => !!day && (t.planned_date === day || t.completed_at?.slice(0, 10) === day)
  const matching = tasks
    .filter((t) => {
      if (!words.length) return true
      const text = [t.title, t.planned_date, t.completed_at?.slice(0, 10), t.project_id, t.note]
        .join(' ')
        .toLocaleLowerCase()
      return words.every((w) => text.includes(w))
    })
    .sort(
      (a, b) =>
        Number(sameDay(b)) - Number(sameDay(a)) ||
        Number(a.status === 'completed') - Number(b.status === 'completed') ||
        completedOrder(a, b),
    )
  const visible = matching.slice(0, all ? matching.length : taskPageSize)
  const retained = !!current && !visible.includes(current)
  if (retained) visible.unshift(current)
  const rows = visible.map((task) => {
    const date = task.planned_date || '收件箱'
    const completed = task.completed_at?.slice(0, 10)
    const status =
      task.status === 'completed' ? (completed && completed !== date ? completed + ' 完成' : '已完成') : null
    return {
      task,
      label:
        tasks.length > taskPageSize || (counts.get(task.title) ?? 0) > 1
          ? [date, task.title, task.project_id, status].filter(Boolean).join(' · ')
          : task.title,
    }
  })
  return { rows, total: matching.length, current, retained }
}
