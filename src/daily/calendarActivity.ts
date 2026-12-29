import { active, addDays, shanghai, type Entry } from '../model'
import { occurredDay, posted } from '../money/finance'
import { isRunning, type Agenda, type Range } from '../time'
import { scopeToSpace } from './rules'

// Only index the weeks currently displayed. Expose categories, never amounts or titles.
export function calendarActivity(records: Entry[], items: Agenda[], range: Range, timeScope?: string) {
  const marks = new Map<string, Set<string>>()
  const inTime = timeScope !== undefined
  const inScope = scopeToSpace(records, timeScope)
  const modules = new Map(
    active(records, 'space')
      .filter((s) => s.enabled)
      .map((s) => [s.id, s.modules]),
  )
  const visible = (id: string | null | undefined, module: string) =>
    !id || modules.get(id)?.some((m) => m === module)
  const mark = (d: string | null, label: string) => {
    if (!d || d < range.start || d >= range.end) return
    if (!marks.has(d)) marks.set(d, new Set())
    marks.get(d)!.add(label)
  }
  function interval(start: string, end: string, label: string) {
    const a = Date.parse(start),
      b = Date.parse(end)
    if (!(b > a)) return
    const first = shanghai(a).slice(0, 10),
      last = shanghai(b - 1).slice(0, 10)
    for (let d = first < range.start ? range.start : first; d <= last && d < range.end; d = addDays(d, 1))
      mark(d, label)
  }
  for (const a of items) {
    if (a.kind === 'plan' ? !inScope(a) || !visible(a.space_id, 'time') : !!timeScope) continue
    interval(a.start_at, a.end_at, '安排')
  }
  for (const r of records) {
    if (r.deleted_at) continue
    if (r.kind === 'session') {
      if (!inScope(r) || !visible(r.space_id, 'time') || isRunning(r)) continue
      if (r.start_at && r.end_at) interval(r.start_at, r.end_at, '时间')
      else mark(r.date, '时间')
      continue
    }
    if (inTime) continue
    if (r.kind === 'task' && r.status !== 'cancelled' && visible(r.space_id, 'tasks'))
      mark(r.planned_date, '事项')
    if (r.kind === 'transaction' && posted(r) && visible(r.space_id, 'money')) mark(occurredDay(r), '收支')
    if (r.kind === 'journal' && visible(r.space_id, 'journal')) mark(r.date, '日记')
    if (r.kind === 'habit' && visible(r.space_id, 'habits'))
      for (const d of Object.keys(r.logs)) mark(d, '习惯')
  }
  return marks
}
