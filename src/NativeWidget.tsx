import { useEffect, useMemo, useRef, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { active, today, type Entry } from './model'
import { useAccess } from './system/Access'
import { useLife } from './life'
import { command, reason } from './library'
import { taskGroups } from './daily/taskViews'
import { nativeDesktop } from './desktop/Bridge'
import { studios, todayRows } from './desktop/cards'

const pref = 'lifeos.widget.selected'
const event = 'lifeos:widget-choice'
export function widgetTotals(records: Entry[], day: string) {
  const tasks = active(records, 'task')
  const planned = todayRows(records, tasks, day)
  const { due, late } = taskGroups(records, tasks, day, day)
  return {
    total: planned.length,
    done: planned.filter((t) => t.status === 'completed').length,
    due: due.length,
    late: late.length,
  }
}
export function NativeWidgetSettings() {
  const [on, set] = useState(false)
  const { notify } = useLife()
  useEffect(() => {
    if (!nativeDesktop) return
    const listener = (e: Event) => set((e as CustomEvent<boolean>).detail)
    window.addEventListener(event, listener)
    window.dispatchEvent(new Event('lifeos:widget-read'))
    return () => window.removeEventListener(event, listener)
  }, [])
  return (
    <details className="native-widget">
      <summary>Mac 系统小组件 · 今日事项</summary>
      <div className="stack">
        <p>
          在 Mac 桌面按住 Control 点按空白处，选择「编辑小组件」，搜索
          LifeOS。点击卡片可进入今日事项。若系统未列出本地测试版，请使用上方的 LifeOS 浮窗。
        </p>
        <label className="checkline">
          <input
            type="checkbox"
            checked={on}
            disabled={!nativeDesktop}
            onChange={(e) => {
              window.dispatchEvent(new CustomEvent('lifeos:widget-toggle', { detail: e.target.checked }))
              notify(e.target.checked ? '已请求显示本库数量摘要' : '已请求隐藏数量摘要')
            }}
          />
          允许系统卡片显示本库任务数量
        </label>
        <small>
          仅提供完成数、计划数、今天截止、逾期数和更新时间。macOS
          决定刷新时间，锁定或关闭后可能暂时保留上一次的数量。需要即时遮盖时请只用浮窗。
        </small>
      </div>
    </details>
  )
}
export function NativeWidgetBridge({
  root,
  blocked,
  jump,
}: {
  root: string
  blocked: boolean
  jump: (p: 'tasks' | 'space' | 'spaces' | 'time' | 'habits', space: string, focus: string) => void
}) {
  const { locked } = useAccess()
  const { records, clock, notify } = useLife()
  const [enabled, update] = useState(false)
  const day = clock.slice(0, 10)
  const latest = useRef({ jump, records, locked, blocked })
  latest.current = { jump, records, locked, blocked }
  useEffect(() => {
    if (!nativeDesktop) return
    let live = true
    let key = ''
    const read = () => {
      const on = !!key && localStorage.getItem(pref) === key
      update(on)
      window.dispatchEvent(new CustomEvent(event, { detail: on }))
    }
    const toggle = (ev: Event) => {
      if (!key) return
      if ((ev as CustomEvent<boolean>).detail) localStorage.setItem(pref, key)
      else localStorage.removeItem(pref)
      read()
    }
    void crypto.subtle
      .digest('SHA-256', new TextEncoder().encode(root))
      .then((bytes) => {
        if (!live) return
        key = Array.from(new Uint8Array(bytes)).join('-')
        read()
      })
      .catch(() => notify('系统小组件设置不可用。'))
    window.addEventListener('lifeos:widget-read', read)
    window.addEventListener('lifeos:widget-toggle', toggle)
    return () => {
      live = false
      window.removeEventListener('lifeos:widget-read', read)
      window.removeEventListener('lifeos:widget-toggle', toggle)
    }
  }, [root])
  useEffect(() => {
    if (!nativeDesktop || locked || blocked) return
    let live = true
    const open = async () => {
      if (!live || latest.current.locked || latest.current.blocked) return
      const route = await command<string | null>('widget_destination')
      if (!route || !live || latest.current.locked || latest.current.blocked) return
      const { jump, records } = latest.current
      if (route === 'studio') {
        const s = studios(records)[0]
        jump(s ? 'space' : 'spaces', s?.id || '', '')
      } else if (route === 'time') jump('time', '', '')
      else if (route === 'habits') jump('tasks', '', '')
      else jump('tasks', '', '@tasks:' + route)
    }
    const listener = getCurrentWindow().listen('widget-destination', () => void open().catch(() => {}))
    void listener.then(open).catch(() => {})
    return () => {
      live = false
      void listener.then((off) => off()).catch(() => {})
    }
  }, [locked, blocked])
  const publish = nativeDesktop && enabled && !locked && !blocked && day === today()
  const payload = useMemo(
    () => (publish ? JSON.stringify(widgetTotals(records, day)) : ''),
    [publish, records, day],
  )
  const last = useRef(false)
  useEffect(() => {
    if (!nativeDesktop) return
    if (!payload && !last.current && !localStorage.getItem(pref)) return
    last.current = !!payload
    void command('publish_widget', { summary: payload ? JSON.parse(payload) : null }).catch((e) =>
      notify(reason(e)),
    )
  }, [day, payload])
  return null
}
