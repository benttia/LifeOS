import { useEffect, useRef, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { command, desktop, reason } from '../library'
import { Surface, type Perform, type State, type Request } from './Surface'
import type { Geometry } from './cards'

export const nativeDesktop =
  desktop &&
  !!(window as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: unknown } } })
    .__TAURI_INTERNALS__?.metadata?.currentWindow
export const isDesktopCard = nativeDesktop && getCurrentWindow().label.startsWith('desk-')
export const bridge = (action: string, label: string, data: unknown = null) =>
  command<void>('desktop_card', { action, label, data })
type Snapshot = State & { sequence: number }
type Reply = { id: string; error?: string }
type Message = { event: 'state'; data: Snapshot } | { event: 'reply'; data: Reply }
export type HostMessage = { label: string } & (
  | { event: 'move' | 'resize'; data: Geometry }
  | { event: 'choose'; data: Request & { id: string } }
  | { event: 'closed' }
  | { event: 'ready'; data?: { refresh?: boolean; probe?: string; dirty?: boolean } }
)
export const listenHost = (handler: (message: HostMessage) => void) =>
  getCurrentWindow().listen<HostMessage>('desktop-host', ({ payload }) => handler(payload))
export function DesktopWindow() {
  const [state, setState] = useState<Snapshot>({ sequence: 0, token: '', at: '' })
  const pending = useRef(new Map<string, (error?: string) => void>())
  useEffect(() => {
    const current = getCurrentWindow()
    document.body.classList.add('desk-native')
    const listener = current.listen<Message>('desktop-view', ({ payload }) => {
      if (payload.event === 'state') {
        const next = payload.data
        setState((v) => (next.sequence > v.sequence ? next : v))
      } else pending.current.get(payload.data.id)?.(payload.data.error)
    })
    void listener
      .then(() => bridge('ready', current.label))
      .catch((e) => setState((v) => ({ ...v, blocked: reason(e) })))
    const refresh = () => void bridge('ready', current.label, { refresh: true }).catch(() => {})
    const timer = window.setInterval(refresh, 60000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      void listener.then((remove) => remove()).catch(() => {})
      document.body.classList.remove('desk-native')
    }
  }, [])
  const send: Perform = (request) => {
    const label = getCurrentWindow().label
    if (request.action === 'focus') return bridge('focus', label)
    return new Promise<void>((resolve, reject) => {
      const id = crypto.randomUUID()
      const timer = window.setTimeout(() => finish('未收到保存结果，请回 LifeOS 确认。'), 15000)
      const finish = (error?: string) => {
        clearTimeout(timer)
        pending.current.delete(id)
        if (error) reject(Error(error))
        else resolve()
      }
      pending.current.set(id, finish)
      bridge('choose', label, { ...request, id }).catch((e) => finish(reason(e)))
    })
  }
  return (
    <Surface
      state={state}
      send={send}
      onHold={(probe, dirty) =>
        void bridge('ready', getCurrentWindow().label, { probe, dirty }).catch(() => {})
      }
    />
  )
}
