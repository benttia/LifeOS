import { ledgerKey } from '../daily/journal'
import type { Settings, Transaction } from '../model'
import { occurredDay, posted } from './finance'

// Both reports and the full ledger pass all posted entries for this Shanghai day.
// An empty day only counts after the user has explicitly confirmed it.
export function reviewState(
  rows: Transaction[],
  reviewed: Settings['reviewedLedgerDates'],
  date: string,
  today: string,
) {
  if (date > today) return '未到期'
  const marker = reviewed?.[date]
  if (marker != null) return marker === ledgerKey(rows) ? '已核对' : '有变更'
  return rows.length ? '待核对' : '未记账'
}

type PendingMonth = { month: string; count: number; changed: number; first: string }

// Walk actual ledger dates only. Confirmed dates must participate even when
// the last transaction was moved, deleted or voided after confirmation.
export function otherAuditMonths(
  records: Transaction[],
  reviewed: Settings['reviewedLedgerDates'],
  currentMonth: string,
  today: string,
  since = '',
) {
  const byDay = new Map<string, Transaction[]>()
  const otherDay = (d: string) => d && d >= since && d <= today && d.slice(0, 7) !== currentMonth
  for (const day of Object.keys(reviewed || {})) {
    if (
      otherDay(day) &&
      /^\d{4}-\d{2}-\d{2}$/.test(day) &&
      Number.isFinite(Date.parse(day)) &&
      new Date(day).toISOString().slice(0, 10) === day
    )
      byDay.set(day, [])
  }
  for (const t of records) {
    if (!posted(t)) continue
    const day = occurredDay(t)
    if (!otherDay(day)) continue
    const rows = byDay.get(day)
    if (rows) rows.push(t)
    else byDay.set(day, [t])
  }
  const months = new Map<string, PendingMonth>()
  for (const [day, rows] of byDay) {
    const state = reviewState(rows, reviewed, day, today)
    if (state !== '有变更' && state !== '待核对') continue
    const month = day.slice(0, 7)
    const item = months.get(month) || { month, count: 0, changed: 0, first: day }
    item.count++
    if (state === '有变更') {
      if (item.changed === 0 || day < item.first) item.first = day
      item.changed++
    } else if (!item.changed && day < item.first) item.first = day
    months.set(month, item)
  }
  return Array.from(months.values()).sort(
    (a, b) => Number(!!b.changed) - Number(!!a.changed) || b.month.localeCompare(a.month),
  )
}
