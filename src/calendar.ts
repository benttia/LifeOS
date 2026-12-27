import { useCallback, useEffect, useRef, useState } from 'react'
import { command, desktop, reason } from './library'
import { moveMonth, now, type CalendarData } from './model'

const empty: CalendarData = { status: desktop ? 'undetermined' : 'unsupported', calendars: [], events: [] }
export const statusText = {
  authorized: '已连接',
  undetermined: '未连接',
  restricted: '系统限制访问',
  denied: '读取受限',
  unsupported: '仅桌面端可用',
}
export function useCalendar(ids: string[], date: string, viewSettings: boolean) {
  const [data, setData] = useState<CalendarData>(empty)
  const [last, setLast] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const requestId = useRef(0)
  const prompting = useRef(false)
  const month = date.slice(0, 7)
  const selection = JSON.stringify(ids)
  const refresh = useCallback(
    async (request = false) => {
      if (!desktop || (request && prompting.current)) return
      const id = ++requestId.current
      if (request) prompting.current = true
      setPending(true)
      setError('')
      try {
        const args = {
          ids: JSON.parse(selection),
          start: moveMonth(month + '-01', -1),
          end: moveMonth(month + '-01', 2),
          request,
        }
        const result = await command<CalendarData>('calendar', args)
        if (id !== requestId.current) return
        setData(result)
        setLast(result.status === 'authorized' ? now() : '')
      } catch (e) {
        if (id === requestId.current) {
          setError(reason(e))
          setData(empty)
          setLast('')
        }
      } finally {
        if (request) prompting.current = false
        if (id === requestId.current) setPending(false)
      }
    },
    [selection, month],
  )
  useEffect(() => {
    if (ids.length === 0 && !viewSettings) {
      setData(empty)
      setLast('')
      setPending(false)
      return
    }
    void refresh()
    function focused() {
      if (!document.hidden && !prompting.current) void refresh()
    }
    window.addEventListener('focus', focused)
    const handle = setInterval(focused, 120000)
    return () => {
      requestId.current++
      clearInterval(handle)
      window.removeEventListener('focus', focused)
    }
  }, [refresh, viewSettings, ids.length])
  const missing = data.status === 'authorized' && ids.some((id) => !data.calendars.find((c) => c.id === id))
  const restricted = data.status === 'denied' || data.status === 'restricted'
  return { ...data, refresh, last, error, pending, missing, restricted }
}
export type Calendar = ReturnType<typeof useCalendar>
