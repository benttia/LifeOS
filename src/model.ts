import type { Goal, Project, Habit, Journal, TaskFields, DailySettings } from './daily/types'
import type { Space, SpaceSettings, TimeFields } from './spaces/types'
import type { FinanceSettings, MoneyFields } from './money/types'
export type { Goal, Project, Habit, Journal, Space }
// LifeOS uses civil dates in Asia/Shanghai. Timestamps include the UTC offset.
export function shanghai(t: number) {
  return new Date(t + 8 * 3600_000).toISOString().slice(0, 19) + '+08:00'
}
export const now = () => shanghai(Date.now())
export const today = () => now().slice(0, 10)
export const iso = (date: string, time: string) =>
  date + 'T' + time + (time.length === 5 ? ':00' : '') + '+08:00'
export const addDays = (d: string, n: number) =>
  new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10)
export const dayName = (d: string) => '星期' + '日一二三四五六'[new Date(d).getUTCDay()]
export const md = (d: string) => +d.slice(5, 7) + '月' + +d.slice(8, 10) + '日'
export const hm = (t: string) => t.slice(11, 16)
export const duration = (m: number) =>
  (m >= 60 ? Math.floor(m / 60) + '小时' : '') + (m % 60 || !m ? (m % 60) + '分钟' : '')
export const minutes = (start: string, end: string) =>
  Math.round((Date.parse(end) - Date.parse(start)) / 60_000)
export function moveMonth(d: string, n: number) {
  const date = new Date(d.slice(0, 7) + '-01')
  date.setUTCMonth(date.getUTCMonth() + n)
  return date.toISOString().slice(0, 10)
}
export function period(d: string, unit: 'day' | 'week' | 'month') {
  if (unit === 'day') return { start: d, end: addDays(d, 1) }
  if (unit === 'month') return { start: d.slice(0, 7) + '-01', end: moveMonth(d, 1) }
  const start = addDays(d, -((new Date(d).getUTCDay() + 6) % 7))
  return { start, end: addDays(start, 7) }
}
function ulid() {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  let time = Date.now(),
    id = ''
  for (let i = 0; i < 10; i++) {
    id = alphabet[time % 32] + id
    time = Math.floor(time / 32)
  }
  for (const byte of crypto.getRandomValues(new Uint8Array(16))) id += alphabet[byte % 32]
  return id
}

export type Kind =
  | 'report'
  | 'feedback'
  | 'goal'
  | 'project'
  | 'habit'
  | 'journal'
  | 'space'
  | 'task'
  | 'plan'
  | 'session'
  | 'transaction'
  | 'settings'
  | 'link'
export interface Base {
  kind: Kind
  id: string
  created_at: string
  updated_at: string
  deleted_at: string | null
}
export function base<K extends Kind>(kind: K): Base & { kind: K } {
  const timestamp = now()
  return { kind, id: kind + '_' + ulid(), created_at: timestamp, updated_at: timestamp, deleted_at: null }
}
export interface Transaction extends Base, MoneyFields {
  kind: 'transaction'
  type: 'expense' | 'income' | 'transfer' | 'refund'
  occurred_at: string
  amount_minor: number
  currency: 'CNY'
  account_id: string
  target_account_id: string | null
  channel_id: string | null
  category_id: string | null
  merchant: string | null
  note: string | null
  status: 'posted' | 'voided'
  linked_transaction_id: string | null
}
export interface Settings extends Base, FinanceSettings, DailySettings, SpaceSettings {
  profile?: { name: string; birthday: string; theme: string; shortcuts: boolean; reminderPush?: boolean }
  homeCards?: string[]
  backupDays?: number

  kind: 'settings'
  accounts: string[]
  expenseCategories: string[]
  incomeCategories: string[]
  dueDay: number
  billingEnd: number
  areas: string[]
  calendarIds: string[]
  calendarAreas: Record<string, string>
  reminder: string
  dismissedDay?: string
}
export function defaults(): Settings {
  return {
    ...base('settings'),
    accounts: ['cash', 'bank', 'credit'],
    dueDay: 29,
    billingEnd: 10,
    expenseCategories: ['餐饮', '交通', '日用', '居家', '购物', '健康', '学习', '娱乐', '人情', '其他'],
    incomeCategories: ['工资', '奖金', '兼职', '理财', '其他'],
    areas: ['工作', '学习', '生活', '健康', '休闲'],
    calendarIds: [],
    calendarAreas: {},
    reminder: '22:00',
  }
}
interface Subject {
  title: string
  area_id: string | null
  project_id: string | null
}
export interface Task extends Base, Subject, TaskFields {
  kind: 'task'
  status: 'planned' | 'completed' | 'cancelled' | 'in_progress' | 'inbox'
  planned_date: string | null
  completed_at: string | null
  revision: number
  note: string | null
}
export interface Plan extends Base, Subject, TimeFields {
  kind: 'plan'
  status: 'planned' | 'completed' | 'cancelled'
  task_id: string | null
  start_at: string
  end_at: string
}
export interface Session extends Base, Subject, TimeFields {
  kind: 'session'
  task_id: string | null
  plan_id: string | null
  date: string
  start_at: string | null
  end_at: string | null
  duration_minutes: number | null
  precision: 'exact' | 'approximate'
  capture_mode: 'manual' | 'timer' | 'backfill'
  note: string | null
}
export interface Link extends Base {
  kind: 'link'
  event_id: string
  task_id: string | null
  area_id: string | null
  project_id: string | null
}
export interface CalendarEvent {
  id: string
  calendar_id: string
  title: string
  start_at: string
  end_at: string
  all_day: boolean
}
export type CalendarData = {
  status: 'undetermined' | 'restricted' | 'authorized' | 'denied' | 'unsupported'
  calendars: { id: string; title: string; color: string }[]
  events: CalendarEvent[]
}
export type SavedPlan = { text: string; day?: string; task_id?: string }
export interface ReviewSnapshot {
  version: number
  net: number
  income: number
  count: number
  plan?: SavedPlan
}
export interface Report extends Base {
  monthly?: ReviewSnapshot
  annual?: ReviewSnapshot & { reflection?: string }
  quarterly?: ReviewSnapshot & { reflection?: string }
  kind: 'report'
  title: string
  date: string
  body: string
}
export interface Feedback extends Base {
  kind: 'feedback'
  title: string
  date: string
  body: string
}
export type Entry =
  | Goal
  | Project
  | Habit
  | Journal
  | Space
  | Report
  | Feedback
  | Task
  | Plan
  | Session
  | Transaction
  | Settings
  | Link
export type Snapshot = { records: Entry[]; revision: string; root: string; warning?: string }
export type Save = (...edits: Entry[]) => Promise<void>
export function newTask(title: string, date: string): Task {
  return {
    ...base('task'),
    title: title.trim(),
    status: 'planned',
    planned_date: date,
    completed_at: null,
    revision: 1,
    note: null,
    area_id: null,
    project_id: null,
  }
}
export function revise(task: Task, patch: Partial<Task>): Task {
  return { ...task, ...patch, updated_at: now(), revision: (task.revision || 0) + 1 }
}
export function toggle(task: Task): Task {
  return revise(
    task,
    task.status === 'completed'
      ? { status: task.planned_date ? 'planned' : 'inbox', completed_at: null }
      : { status: 'completed', completed_at: now() },
  )
}
export function patch(entries: Entry[], edits: Entry[]) {
  const next = new Map(entries.map((e) => [e.id, e]))
  for (const e of edits) next.set(e.id, e)
  return Array.from(next.values())
}
export function active<K extends Kind>(entries: Entry[], kind: K) {
  return entries.filter((e): e is Extract<Entry, { kind: K }> => e.kind === kind && !e.deleted_at)
}
