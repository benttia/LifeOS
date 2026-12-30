import type { Transaction } from '../model'

export type Channel = '微信' | '支付宝'
export type Book = { id: string; title: string }
export interface MoneyFields {
  book_id?: string
  funding_book_id?: string
  name?: string
  project_id?: string | null
  space_id?: string | null
  payer?: string
  reimbursement?: 'pending' | 'done'
  imported?: { channel: Channel; filename: string; row: number }
}

export type Account = {
  id: string
  label: string
  owner: string
  included: boolean
  disabled: boolean
  liability: boolean
  // A checkpoint is the balance at 00:00 Shanghai time, before that day's transactions.
  openings: { date: string; amount: number }[]
}

export type Template = {
  id: string
  title: string
  cycle: 'none' | 'week' | 'month' | 'year'
  next: string
  day: number
  fields: Omit<Transaction, 'kind' | 'id' | 'deleted_at' | 'created_at' | 'updated_at' | 'imported'>
}

export type Budget = { month: string; category: string; amount: number }
export type Statement = { end: string; due: number; payments: string[]; checked: boolean; verified?: string }
export type BalanceSnapshot = { date: string; owner: string; assets: number; liabilities: number }
export type Finance = {
  accountIds?: string[]
  reviewedLedgerDates?: Record<string, string>
  billingEnd?: number
  dueDay?: number
  accounts?: Account[]
  defaultAccount?: string
  defaultCategory?: string
  defaultChannel?: string
  templates?: Template[]
  budgets?: Budget[]
  statements?: Statement[]
  snapshots?: BalanceSnapshot[]
}
export interface FinanceSettings {
  activeBookId?: string
  books?: Book[]
  bookFinances?: Record<string, Finance>
  finance?: Finance
}
