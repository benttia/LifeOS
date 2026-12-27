import {
  active,
  addDays,
  duration,
  moveMonth,
  shanghai,
  type Entry,
  type Report,
  type Settings,
} from '../model'
import { occurredDay, posted, yuan } from '../money/finance'
import { digest, rangeName, reportDate, type Digest } from './insights'
import { changes, latestYear, savedFigures } from './reportArchive'
import { periodAudit } from './reviewPeriods'

// List years by business date. A bill imported in January still belongs to December.
export function recordYears(records: Entry[], today: string) {
  const years = new Set<string>()
  function take(date?: string | null) {
    if (date && date <= today && /^\d{4}-\d\d-\d\d$/.test(date)) years.add(date.slice(0, 4))
  }
  for (const r of records) {
    if (r.deleted_at) continue
    switch (r.kind) {
      case 'transaction':
        if (posted(r)) take(occurredDay(r))
        break
      case 'task':
        if (r.status !== 'cancelled') take(r.planned_date)
        break
      case 'habit':
        Object.keys(r.logs).forEach(take)
        break
      case 'journal':
      case 'report':
        take(r.date)
        break
      case 'session':
        take(r.date)
        if (r.end_at && Number.isFinite(Date.parse(r.end_at)))
          take(shanghai(Date.parse(r.end_at) - 1).slice(0, 10))
        break
      case 'settings':
        Object.keys(r.reviewedLedgerDates || {}).forEach(take)
        break
    }
  }
  return [...years].sort().reverse()
}

export const measures = {
  net: '净支出',
  income: '收入',
  balance: '结余',
  count: '有效流水',
  time: '实际投入',
  done: '完成事项',
  written: '日记完成',
  habit: '习惯达标',
}
export type Measure = keyof typeof measures
export const measureKeys = Object.keys(measures) as Measure[]
export type CompareChoice = { year: string; base: string; metric?: Measure }
export function defaultYears(years: string[], anchor: string, reports: Report[]): CompareChoice {
  const saved = years.filter((y) => latestYear(reports, y + '-01-01'))
  const list = !years.includes(anchor) && saved.length >= 2 ? saved : years
  const year = list.includes(anchor) && anchor !== list.at(-1) ? anchor : list[0]
  const base = anchor === list.at(-1) ? anchor : list.find((y) => y < year)!
  return { year, base }
}
function figures(view: Digest, habitDates: Map<string, boolean>) {
  const logged = [...habitDates].filter(([date]) => date >= view.range.start && date < view.range.end)
  const { count, net, income, balance } = view.ledger
  return {
    net: count ? net : null,
    income: count ? income : null,
    balance: count ? balance : null,
    count: count || null,
    time: view.time.rows.some((r) => !r.invalid) ? view.time.actual : null,
    done: view.task.length ? view.done : null,
    written: view.journals.length ? view.written : null,
    habit: logged.length ? logged.filter(([, complete]) => complete).length : null,
  }
}
type Figures = ReturnType<typeof figures>
function format(k: Measure, n: number) {
  switch (k) {
    case 'time':
      return duration(n)
    case 'count':
      return n + ' 笔'
    case 'done':
      return n + ' 件'
    case 'written':
      return n + ' 篇'
    case 'habit':
      return n + ' 天'
    default:
      return yuan(n)
  }
}
function compare(k: Measure, a: Figures, b: Figures) {
  const left = a[k],
    right = b[k]
  const diff = left === null || right === null ? null : right - left
  return {
    magnitude: diff === null ? null : Math.abs(diff),
    left: left === null ? '—' : format(k, left),
    right: right === null ? '—' : format(k, right),
    diff: diff === null ? '—' : diff === 0 ? '持平' : (diff > 0 ? '多 ' : '少 ') + format(k, Math.abs(diff)),
  }
}
export function compareYears(
  records: Entry[],
  reports: Report[],
  reviewed: Settings['reviewedLedgerDates'],
  today: string,
  year: string,
  base: string,
) {
  const last = year === today.slice(0, 4) ? today : year + '-12-31'
  const partial = !last.endsWith('-12-31')
  const habitDates = new Map<string, boolean>()
  for (const habit of active(records, 'habit'))
    for (const [date, log] of Object.entries(habit.logs))
      habitDates.set(date, !!habitDates.get(date) || log.result === 'completed')
  function summarize(endDay: string) {
    const y = endDay.slice(0, 4)
    const range = { start: y + '-01-01', end: addDays(endDay, 1) }
    const view = digest(records, range)
    const audit = periodAudit(view, reviewed, today)
    const saved = latestYear(reports, range.start)
    const delta = changes(saved, view.ledger)
    const archived = partial
      ? ''
      : !saved
        ? '未存年报'
        : delta.length
          ? '比已存年报' + delta.join(' · ')
          : savedFigures(saved)
            ? '与已存年报收支一致'
            : '已存年报无可比金额'
    // Restrict monthly calculations to the same source rows. Reuse timeReport's
    // overlap rules for sessions that straddle month or year boundaries.
    const rows = [...view.bills, ...view.task, ...view.journals, ...view.time.rows.map((r) => r.record)]
    const months = Array.from({ length: +endDay.slice(5, 7) }, (_, i) => {
      const start = moveMonth(range.start, i),
        next = moveMonth(start, 1)
      return {
        start,
        values: figures(digest(rows, { start, end: next > range.end ? range.end : next }), habitDates),
      }
    })
    return {
      year: y,
      days: rangeName(range),
      endDay,
      audit,
      archived,
      months,
      values: figures(view, habitDates),
    }
  }
  const older = summarize(reportDate(last, 'year', Number(base) - Number(year)))
  const newer = summarize(last)
  const totals = measureKeys.map((k) => ({ key: k, ...compare(k, older.values, newer.values) }))
  const months = (k: Measure) =>
    newer.months.map((m, i) => ({
      label: i + 1 + ' 月',
      leftDate: older.months[i].start,
      rightDate: m.start,
      ...compare(k, older.months[i].values, m.values),
    }))
  return { older, newer, partial, totals, months }
}
export const compareNote =
  '按上海日期和最新记录统计。事项按计划日期归属，取最新完成状态。习惯按至少一项达标的日期计数。缺少记录时用“—”表示，不计算差额。'
export function comparisonText(pair: ReturnType<typeof compareYears>, stamp: string) {
  const { older, newer, totals } = pair
  function table(label: string, rows: { name: string; left: string; right: string; diff: string }[]) {
    return [
      '| ' + label + ' | ' + older.year + ' | ' + newer.year + ' | 变化 |',
      '|---|---:|---:|---:|',
      ...rows.map((r) => '| ' + [r.name, r.left, r.right, r.diff].join(' | ') + ' |'),
    ].join('\n')
  }
  return [
    '# LifeOS 年度对比 · ' + newer.year + ' 对比 ' + older.year,
    '生成时间　' + stamp,
    compareNote,
    ...[older, newer].map((y) => [y.days, y.audit.auditLabel, y.archived].filter(Boolean).join('　')),
    table(
      '指标',
      totals.map((m) => ({ ...m, name: measures[m.key] })),
    ),
    ...measureKeys.map(
      (k) =>
        '## ' +
        measures[k] +
        '\n\n' +
        table(
          '月份',
          pair.months(k).map((m) => ({ ...m, name: m.label })),
        ),
    ),
  ].join('\n\n')
}
