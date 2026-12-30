import type { PrivacyControls } from './system/Access'
import type { startFocus } from './Focus'
import { createContext, useContext } from 'react'
import type { Entry, Save, Settings, Session, Transaction } from './model'
import type { Agenda } from './time'
import type { Editor } from './editors'
import { desktop, command } from './library'

export type Page =
  | 'home'
  | 'time'
  | 'timeBoard'
  | 'privacy'
  | 'money'
  | 'settings'
  | 'goals'
  | 'tasks'
  | 'projects'
  | 'habits'
  | 'journal'
  | 'spaces'
  | 'space'
  | 'family'
  | 'reports'
  | 'assistant'
  | 'system'
export type MoneyEdit = { mode: 'money'; record?: Transaction; refund?: boolean }
export type Context = PrivacyControls & {
  startFocus: typeof startFocus
  records: Entry[]
  save: Save
  settings: Settings
  date: string
  setDate: (d: string) => void
  navigate: (p: Page, spaceId?: string, focusId?: string) => void
  notify: (msg: string) => void
  open: (edit: Editor | MoneyEdit) => void
  spaceId: string
  focusId: string
  busy: boolean
  clock: string
  calendarNames: Record<string, string>
  items: Agenda[]
  running?: Session
  revealed: boolean
  reveal: () => void
  hide: () => void
}
export const Life = createContext<Context | null>(null)
export function useLife() {
  const value = useContext(Life)
  if (!value) throw new Error('页面需要当前资料库')
  return value
}
export async function exportText(name: string, content: string) {
  if (desktop) return command<boolean>('export_text', { name, content })
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
  return true
}
