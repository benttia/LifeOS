import { type Report, type SavedPlan } from '../model'
import { yuan } from '../money/finance'
import { reportPeriod, type Digest } from './insights'

function inMonth(report: Report, start: string) {
  return report.title.startsWith('月报 · ') && report.date.slice(0, 7) === start.slice(0, 7)
}

export function latestMonth(rows: Report[], start: string) {
  return rows.find((r) => inMonth(r, start))
}

export function latestQuarter(rows: Report[], start: string) {
  return rows.find((r) => inQuarter(r, start))
}
function inQuarter(r: Report, start: string) {
  return r.title.startsWith('季报 · ') && reportPeriod(r.date, 'quarter').start === start
}
function inYear(r: Report, start: string) {
  return r.title.startsWith('年报 · ') && r.date.slice(0, 4) === start.slice(0, 4)
}
export function latestYear(rows: Report[], start: string) {
  return rows.find((r) => inYear(r, start))
}
export type ReviewUnit = 'month' | 'quarter' | 'year'
export const snapshot = (r: Report) => r.annual ?? r.quarterly ?? r.monthly

// Legacy reports have no sequence number. Keep gaps left by a removed revision.
export function nextVersion(rows: Report[], start: string, unit: ReviewUnit = 'month') {
  const matches = { month: inMonth, quarter: inQuarter, year: inYear }[unit]
  const same = rows.filter((r) => matches(r, start))
  return (
    same.reduce((last, r) => {
      const n = snapshot(r)?.version
      return n && Number.isSafeInteger(n) && n > last ? n : last
    }, same.length) + 1
  )
}

// Only read sections produced by the previous exporter. A note or a title
// is not an identity: old reports have no reliable link to an existing task.
export function savedPlan(report?: Report): SavedPlan | undefined {
  if (!report) return
  const saved = snapshot(report)
  if (saved) {
    const plan = saved.plan
    if (typeof plan?.text === 'string' && (!plan.day || typeof plan.day === 'string')) return plan
    return
  }
  const match = /\n\n## 下月计划\n\n([^\n]+)(?:\n\n任务计划日　(\d{4}-\d{2}-\d{2}))?$/.exec(
    report.body.trimEnd(),
  )
  if (match) return { text: match[1], day: match[2] }
}
export function planBody(plan?: SavedPlan, unit: ReviewUnit = 'month') {
  return plan?.text
    ? '\n\n## ' +
        { month: '下月', quarter: '下季', year: '明年' }[unit] +
        '计划\n\n' +
        plan.text +
        (plan.day ? '\n\n任务计划日　' + plan.day : '')
    : ''
}
function minor(amount: string) {
  const n = Number(amount.replace(/[¥,.]/g, '').replace('−', '-'))
  return Number.isSafeInteger(n) ? n : undefined
}
export function savedFigures(report?: Report) {
  if (!report) return
  const saved = snapshot(report)
  if (saved) {
    const { income, net, count } = saved
    if ([income, net, count].every(Number.isSafeInteger) && count >= 0 && income >= 0)
      return { income, net, count }
    return
  }
  const rows = report.body.match(/\n\n## 月度概览\n\n有效流水 (\d+) 笔，/)
  // 1.6.0 year reports saved money totals but never stored a transaction count.
  const legacyYear = report.title.startsWith('年报 · ')
  if (!rows && !legacyYear) return
  const count = legacyYear ? undefined : Number(rows?.[1])
  if (count === 0 && report.body.includes('\n\n## 收支\n\n未记账\n\n')) return { count: 0, net: 0, income: 0 }
  const values = report.body.match(/\n\n## 收支\n\n收入 (¥[\d,]+\.\d{2})　净支出 (−?¥[\d,]+\.\d{2})　结余 /)
  if (!values) return
  const income = minor(values[1]),
    net = minor(values[2])
  if (income !== undefined && net !== undefined && (count === undefined || Number.isSafeInteger(count)))
    return { count, net, income }
}
export function changes(report: Report | undefined, ledger: Digest['ledger']) {
  const from = savedFigures(report)
  if (!from) return []
  const labels: string[] = []
  for (const [key, label] of [
    ['net', '净支出'],
    ['income', '收入'],
    ['count', '流水'],
  ] as const) {
    const baseline = from[key]
    if (baseline === undefined) continue
    const delta = ledger[key] - baseline
    if (delta)
      labels.push(
        label +
          (delta > 0 ? '多 ' : '少 ') +
          (key === 'count' ? Math.abs(delta) + ' 笔' : yuan(Math.abs(delta))),
      )
  }
  return labels
}
