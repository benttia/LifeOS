import {
  addDays,
  duration,
  moveMonth,
  type Entry,
  type Report,
  type Settings,
  type Transaction,
} from '../model'
import { reviewState } from '../money/audit'
import { occurredDay, posted, yuan } from '../money/finance'
import { days } from '../time'
import { digest, reportPeriod, type Digest } from './insights'
import { changes, latestMonth, latestQuarter } from './reportArchive'

export function quarterName(start: string) {
  return start.slice(0, 4) + ' 年第' + '一二三四'[Math.floor((Number(start.slice(5, 7)) - 1) / 3)] + '季度'
}

export function periodAudit(view: Digest, reviewed: Settings['reviewedLedgerDates'], today: string) {
  const { range } = view
  const byDay = new Map<string, Transaction[]>()
  for (const bill of view.bills) {
    if (!posted(bill)) continue
    const day = occurredDay(bill)
    const batch = byDay.get(day) ?? []
    batch.push(bill)
    byDay.set(day, batch)
  }
  const changed: string[] = [],
    unchecked: string[] = []
  let checked = 0
  for (const day of days(range)) {
    const state = reviewState(byDay.get(day) ?? [], reviewed, day, today)
    if (state === '有变更') changed.push(day)
    if (state === '待核对') unchecked.push(day)
    if (state === '已核对') checked++
  }
  const count = changed.length + unchecked.length
  const first = changed[0] ?? unchecked[0]
  const auditLabel = count
    ? '待核对 ' + count + ' 天' + (changed.length ? '（含 ' + changed.length + ' 天变更）' : '')
    : checked
      ? '已核对 ' + checked + ' 天'
      : range.start > today
        ? '未到期'
        : view.ledger.count
          ? '尚未到期'
          : '未记账'
  return { first, count, changed: changed.length, auditLabel }
}

// Recalculate from the ledger. A month-end report can predate imports or corrections.
export function reviewPeriods(
  records: Entry[],
  start: string,
  reports: Report[],
  reviewed: Settings['reviewedLedgerDates'],
  today: string,
  annual = false,
) {
  const starts = annual ? [0, 3, 6, 9] : [0, 1, 2]
  return starts.map((offset) => {
    const range = reportPeriod(moveMonth(start, offset), annual ? 'quarter' : 'month')
    const view = digest(records, range)
    const saved = annual ? latestQuarter(reports, range.start) : latestMonth(reports, range.start)
    const audit = periodAudit(view, reviewed, today)
    const unfinished = view.pending.filter((t) => t.planned_date && t.planned_date <= today)
    const drafts = view.journals
      .filter((j) => j.status === 'draft' && j.date <= today)
      .map((j) => j.date)
      .sort()
    return {
      start: range.start,
      key: annual ? quarterName(range.start) : range.start.slice(0, 7),
      label: annual ? '第' + '一二三四'[offset / 3] + '季度' : Number(range.start.slice(5, 7)) + ' 月',
      view,
      pendingTasks: unfinished.length,
      firstTask: unfinished[0]?.planned_date,
      drafts: drafts.length,
      firstDraft: drafts[0],
      ...audit,
      time: view.time.rows.some((r) => !r.invalid) ? duration(view.time.actual) : '—',
      tasks: view.task.length ? view.done + ' / ' + view.task.length : '—',
      net: view.ledger.count ? yuan(view.ledger.net) : '—',
      differences: changes(saved, view.ledger),
    }
  })
}
export type ReviewPeriods = ReturnType<typeof reviewPeriods>

export function reviewBody(
  parts: ReviewPeriods,
  current: Digest,
  previous: Digest,
  today: string,
  reflection: string,
) {
  const annual = parts.length === 4
  const name = (day: string) => (annual ? day.slice(0, 4) + ' 年度回顾' : quarterName(day))
  const unit = annual ? '年' : '季'
  const summary = [
    '## ' + name(current.range.start),
    '有效流水 ' +
      current.ledger.count +
      ' 笔，账目待核对 ' +
      parts.reduce((n, m) => n + m.count, 0) +
      ' 天。',
    [
      (annual ? '| 季度' : '| 月份') + ' | 实际投入 | 完成/安排 | 日记完成 | 流水笔数 | 净支出 | 账目 |',
      '|---|---:|---:|---:|---:|---:|---|',
      ...parts.map(
        (m) =>
          '| ' +
          [m.key, m.time, m.tasks, m.view.written, m.view.ledger.count, m.net, m.auditLabel].join(' | ') +
          ' |',
      ),
    ].join('\n'),
    ...parts
      .filter((m) => m.differences.length)
      .map((m) => m.key + (annual ? ' 比已存季报' : ' 比已存月报') + m.differences.join(' · ')),
  ]
  if (addDays(current.range.end, -1) > today)
    summary.push('本' + unit + '度尚未结束，统计包含已录入的本' + unit + '安排。')
  else if (
    previous.task.length ||
    previous.time.rows.length ||
    previous.journals.length ||
    previous.ledger.count
  ) {
    summary.push(
      (annual ? '上年参考 · ' : '上季参考 · ') +
        name(previous.range.start) +
        '　实际投入 ' +
        (previous.time.rows.some((r) => !r.invalid) ? duration(previous.time.actual) : '—') +
        '　完成事项 ' +
        previous.done +
        ' / ' +
        previous.task.length +
        '　日记完成 ' +
        previous.written +
        ' 篇　净支出 ' +
        (previous.ledger.count ? yuan(previous.ledger.net) : '未记账'),
    )
  }
  if (reflection) summary.push('## 本' + unit + '小结', reflection)
  return summary.join('\n\n')
}
