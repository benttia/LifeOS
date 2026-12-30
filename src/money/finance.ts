import type { Settings, Transaction } from '../model'

export type Period = 'week' | 'month' | 'bill'
type Rule = Pick<Settings, 'billingEnd' | 'dueDay'>
export type Flow = 'expense' | 'income'
export type Range = { start: string; end: string }
export const types = { expense: '支出', income: '收入', transfer: '转账', refund: '退款' } as const
const accounts = new Map([
  ['cash', '现金'],
  ['bank', '银行卡'],
  ['credit', '信用卡'],
])
export function accountName(id: string) {
  return accounts.get(id) ?? id
}

const formatter = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
export function yuan(minor: number) {
  return (minor < 0 ? '−' : '') + '¥' + formatter.format(Math.abs(minor) / 100)
}

export function categoryShare(share: number | null) {
  if (share === null) return ''
  const percent = (share * 100).toFixed(1)
  if (share > 0 && percent === '0.0') return '<0.1%'
  if (share < 1 && percent === '100.0') return '>99.9%'
  return percent + '%'
}

// Reject hidden rounding, exponents and negative amounts. Direction is a separate field.
export function toMinor(value: string) {
  const match = /^([0-9]+)(?:\.([0-9]{1,2}))?$/.exec(value.trim())
  if (!match) return null
  const minor = Number(match[1] + (match[2] || '').padEnd(2, '0'))
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null
}

const day = 86400000
function civil(timestamp: number) {
  return new Date(timestamp).toISOString().slice(0, 10)
}

export function occurredDay(t: Transaction) {
  if (t.occurred_at.endsWith('+08:00')) return t.occurred_at.slice(0, 10)
  const time = Date.parse(t.occurred_at)
  return isNaN(time) ? '' : civil(time + 8 * 3600000)
}

// Dates in the reports are Shanghai calendar dates. UTC arithmetic here operates on
// YYYY-MM-DD keys and is independent of the machine's local time zone.
function monthDay(date: string, delta: number, d: number) {
  const [year, month] = date.split('-').map(Number)
  return civil(Date.UTC(year, month - 1 + delta, d))
}

export function billFor(date: string, { billingEnd, dueDay }: Rule) {
  const after = Number(date.slice(8)) > billingEnd ? 1 : 0
  const end = monthDay(date, after, billingEnd)
  const dueMonth = after + (dueDay < billingEnd ? 1 : 0)
  const due = monthDay(date, dueMonth, dueDay)
  return {
    start: monthDay(date, after - 1, billingEnd + 1),
    end,
    // Never infer a bank's fallback date, e.g. Feb 29 in a non-leap year.
    due: due.slice(0, 7) === monthDay(date, dueMonth, 1).slice(0, 7) ? due : null,
  }
}

export function periodFor(date: string, period: Period, rule: Rule): Range {
  if (period === 'bill') return billFor(date, rule)
  if (period === 'month') return { start: monthDay(date, 0, 1), end: monthDay(date, 1, 0) }
  const t = Date.parse(date)
  const monday = t - ((new Date(t).getUTCDay() + 6) % 7) * day
  return { start: civil(monday), end: civil(monday + 6 * day) }
}

export function shiftPeriod(date: string, period: Period, delta: number, rule: Rule) {
  if (period === 'week') return civil(Date.parse(date) + 7 * delta * day)
  if (period === 'bill') return monthDay(billFor(date, rule).end, delta, rule.billingEnd)
  const last = monthDay(date, delta + 1, 0)
  return monthDay(date, delta, Math.min(Number(date.slice(8)), Number(last.slice(8))))
}

export const posted = (t: Transaction) => !t.deleted_at && t.status === 'posted'
export const repayment = (t: Transaction) => t.type === 'transfer' && t.target_account_id === 'credit'
export const spending = (t: Transaction) => t.type === 'expense' || t.type === 'refund'
export const cardFlow = (t: Transaction) => (spending(t) && t.account_id === 'credit') || repayment(t)

export function transactionLabel(r: Transaction) {
  if (r.name?.trim()) return r.name
  if (repayment(r)) return '信用卡还款'
  return r.merchant || r.note || r.category_id || types[r.type]
}
export function amountText(r: Transaction) {
  const sign = r.type === 'expense' ? '−' : r.type === 'transfer' ? '' : '+'
  return sign + yuan(r.amount_minor)
}

export function inRange(records: Transaction[], { start, end }: Range, billOnly = false) {
  return records.filter((t) => {
    const date = occurredDay(t)
    return start <= date && date <= end && !t.deleted_at && (!billOnly || cardFlow(t))
  })
}

export function totals(records: Transaction[]) {
  let count = 0,
    income = 0,
    expense = 0,
    refund = 0,
    transferred = 0,
    repaid = 0
  for (const t of records) {
    if (!posted(t)) continue
    count++
    if (t.type === 'income') income += t.amount_minor
    if (t.type === 'expense') expense += t.amount_minor
    if (t.type === 'refund') refund += t.amount_minor
    if (repayment(t)) repaid += t.amount_minor
    else if (t.type === 'transfer') transferred += t.amount_minor
  }
  const net = expense - refund
  return { count, income, expense, refund, transferred, repaid, net, balance: income - net }
}

export function categories(records: Transaction[], flow: Flow) {
  const values = new Map<string, number>()
  for (const t of records) {
    if (!posted(t) || !(flow === 'expense' ? spending(t) : t.type === 'income')) continue
    const name = t.category_id || '待分类'
    const sign = t.type === 'refund' ? -1 : 1
    values.set(name, (values.get(name) ?? 0) + t.amount_minor * sign)
  }
  const rows = Array.from(values, ([name, amount]) => ({ name, amount }))
  const sum = rows.reduce((total, row) => total + row.amount, 0)
  const ratios = sum > 0 && rows.every((row) => row.amount >= 0)
  return rows
    .sort((a, b) => b.amount - a.amount)
    .map((row) => ({
      ...row,
      share: ratios ? row.amount / sum : null,
    }))
}

export function refunded(records: Transaction[], except?: string) {
  const amounts = new Map<string, number>()
  for (const t of records) {
    const id = t.linked_transaction_id
    if (id && posted(t) && t.type === 'refund' && t.id !== except)
      amounts.set(id, (amounts.get(id) ?? 0) + t.amount_minor)
  }
  return amounts
}

export function duplicate(records: Transaction[], draft: Transaction) {
  return records.some(
    (t) =>
      posted(t) &&
      t.id !== draft.id &&
      t.type === draft.type &&
      t.account_id === draft.account_id &&
      t.amount_minor === draft.amount_minor &&
      (t.target_account_id ?? null) === draft.target_account_id &&
      (t.linked_transaction_id ?? null) === draft.linked_transaction_id &&
      occurredDay(t) === occurredDay(draft),
  )
}

export function validationError(records: Transaction[], t: Transaction) {
  // Prevent orphaned or over-refunded purchases even when editing an older month.
  const returns = records.filter((r) => posted(r) && r.type === 'refund' && r.linked_transaction_id === t.id)
  if (returns.length) {
    if (
      !posted(t) ||
      t.type !== 'expense' ||
      returns.some((r) => r.account_id !== t.account_id || r.category_id !== t.category_id)
    )
      return '这笔支出已关联退款。要作废、改类型、账户或分类，请先处理对应退款。'
    if (returns.reduce((sum, r) => sum + r.amount_minor, 0) > t.amount_minor)
      return '支出金额不能低于已退款总额。'
    if (returns.some((r) => occurredDay(r) < occurredDay(t))) return '消费日期不能晚于退款日期。'
  }
  if (!posted(t)) return null
  if (!Number.isSafeInteger(t.amount_minor) || t.amount_minor <= 0)
    return '请输入有效的正数金额，最多两位小数。'
  if (!occurredDay(t)) return '请选择有效的交易日期。'
  if (!t.account_id) return '请选择账户。'
  if (t.type === 'transfer') {
    if (!t.target_account_id || t.account_id === t.target_account_id) return '转出与转入账户必须不同。'
  } else if (t.type === 'refund') {
    const original = records.find(
      (r) => posted(r) && r.type === 'expense' && r.id === t.linked_transaction_id,
    )
    if (!original || original.id === t.id) return '请选择一笔有效的原消费。'
    if (occurredDay(t) < occurredDay(original)) return '退款日期不能早于消费日期。'
    if (original.account_id !== t.account_id || original.category_id !== t.category_id)
      return '退款需沿用原消费的账户与分类。'
    const left = original.amount_minor - (refunded(records, t.id).get(original.id) ?? 0)
    if (t.amount_minor > left) return '退款超出可退金额，剩余可退 ' + yuan(left) + '。'
  } else if (!t.category_id?.trim()) return '请选择收支分类。'
  return null
}
