import { addDays, base, moveMonth, now, type Settings, type Transaction } from '../model'
import { accountName, occurredDay, posted, repayment, toMinor } from './finance'
import type { Account, Finance, Template } from './types'

export function withFinance(settings: Settings, update: Partial<Finance>): Settings {
  return { ...settings, updated_at: now(), finance: { ...settings.finance, ...update } }
}

export function configured(settings: Settings): Account[] {
  const map = new Map(settings.finance?.accounts?.map((a) => [a.id, a]))
  const ids = new Set([...settings.accounts, ...map.keys()])
  return Array.from(
    ids,
    (id) =>
      map.get(id) ?? {
        id,
        label: accountName(id),
        included: true,
        liability: id === 'credit',
        disabled: false,
        owner: '本人',
        openings: [],
      },
  )
}
export function enabled(settings: Settings) {
  const disabled = new Set(settings.finance?.accounts?.filter((a) => a.disabled).map((a) => a.id))
  return settings.accounts.filter((id) => !disabled.has(id))
}

export function displayAccount(settings: Settings, id: string) {
  return settings.finance?.accounts?.find((a) => a.id === id)?.label || accountName(id)
}

export function parseBalance(input: string) {
  const v = input.trim()
  return /^0+(?:\.0{1,2})?$/.test(v) ? 0 : toMinor(v)
}

// Invalidate the checked flag when a linked payment changes, even in Obsidian.
export function paymentRevision(records: Transaction[], ids: string[]) {
  const selected = new Set(ids)
  return JSON.stringify(
    records
      .filter((t) => selected.has(t.id) && posted(t) && repayment(t))
      .map((t) => [t.id, t.account_id, t.amount_minor, t.occurred_at])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  )
}

export function balanceSheet(settings: Settings, records: Transaction[], date: string, owner = '') {
  const accounts = configured(settings).filter((a) => (owner ? a.owner === owner : a.included))
  const balances = new Map(
    accounts.map((a) => {
      const opening = a.openings.filter((o) => o.date <= date).sort((a, b) => b.date.localeCompare(a.date))[0]
      return [
        a.id,
        opening ? { start: opening.date, value: a.liability ? -opening.amount : opening.amount } : null,
      ]
    }),
  )
  function apply(id: string, day: string, delta: number) {
    const row = balances.get(id)
    if (row && row.start <= day) row.value += delta
  }
  for (const r of records) {
    if (!posted(r)) continue
    const day = occurredDay(r)
    if (!day || day > date) continue
    apply(r.account_id, day, r.type === 'expense' || r.type === 'transfer' ? -r.amount_minor : r.amount_minor)
    if (r.type === 'transfer' && r.target_account_id) apply(r.target_account_id, day, r.amount_minor)
  }
  const rows = accounts.map((a) => ({ ...a, balance: balances.get(a.id)?.value ?? null }))
  const missing = rows.filter((row) => row.balance === null)
  const assets = rows.reduce((sum, row) => sum + Math.max(row.balance ?? 0, 0), 0)
  const liabilities = rows.reduce((sum, row) => sum - Math.min(row.balance ?? 0, 0), 0)
  const complete = missing.length === 0 && rows.length > 0
  return {
    rows,
    missing,
    assets,
    liabilities,
    net: complete ? assets - liabilities : null,
    ratio: complete && assets ? liabilities / assets : null,
  }
}

export function nextDate(date: string, cycle: Template['cycle'], day: number) {
  if (cycle === 'none') return ''
  if (cycle === 'week') return addDays(date, 7)
  const month = moveMonth(date.slice(0, 7) + '-01', cycle === 'year' ? 12 : 1)
  const max = Number(addDays(moveMonth(month, 1), -1).slice(8))
  return month.slice(0, 8) + String(Math.min(max, day)).padStart(2, '0')
}

export function templateFrom(r: Transaction, title: string, cycle: Template['cycle']): Template {
  const date = occurredDay(r)
  const day = Number(date.slice(8))
  const {
    kind: _kind,
    id: _id,
    deleted_at: _deleted,
    created_at: _created,
    updated_at: _updated,
    imported: _imported,
    ...fields
  } = r
  return {
    id: 'template_' + base('transaction').id,
    title,
    day,
    cycle,
    next: nextDate(date, cycle, day),
    fields: { ...fields, status: 'posted', reimbursement: fields.reimbursement ? 'pending' : undefined },
  }
}
