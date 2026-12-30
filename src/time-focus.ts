import { base, now, shanghai, type Session } from './model'

export type FocusSubject = Pick<
  Session,
  'title' | 'task_id' | 'project_id' | 'area_id' | 'plan_id' | 'note' | 'space_id'
>
export type FocusOptions = { work: number; short: number; long: number }
export type FocusClock = FocusOptions & {
  phase: 'work' | 'paused' | 'rest' | 'ready'
  round: number
  until: number
  left: number
}

declare module './model' {
  interface Session {
    /** Only the latest work slice owns the clock. Pause and rest are never work. */
    focusClock?: FocusClock | null
    focusRound?: string
    focusCompleted?: boolean
    focusOffsetMs?: number
  }
}

export const initialFocus: FocusOptions = { work: 25, short: 5, long: 15 }
export function countdown(ms: number) {
  const s = Math.ceil(Math.max(0, ms) / 1000)
  return [Math.floor(s / 60), s % 60].map((v) => String(v).padStart(2, '0')).join(':')
}
export function leftMs(clock: FocusClock, at: number) {
  return clock.phase === 'paused' ? clock.left : clock.phase === 'ready' ? 0 : Math.max(0, clock.until - at)
}
export function restMinutes(clock: FocusClock) {
  return clock.round % 4 === 0 ? clock.long : clock.short
}
function stamp(ms: number) {
  return shanghai(ms).replace('+08:00', '.' + String(ms % 1000).padStart(3, '0') + '+08:00')
}

export function startRound(subject: FocusSubject, options: FocusOptions, at: number, round = 1): Session {
  const s = base('session')
  const { title, area_id, project_id, task_id, plan_id, space_id, note } = subject
  const start_at = stamp(at)
  return {
    ...s,
    title,
    area_id,
    project_id,
    task_id,
    plan_id,
    space_id: space_id ?? null,
    note,
    start_at,
    end_at: null,
    date: start_at.slice(0, 10),
    duration_minutes: null,
    capture_mode: 'timer',
    precision: 'exact',
    focusClock: { ...options, phase: 'work', round, until: at + options.work * 60000, left: 0 },
    focusRound: s.id,
    focusOffsetMs: 0,
  }
}

export type FocusAction = 'pause' | 'resume' | 'expire' | 'next' | 'stop'
export function advanceFocus(s: Session, action: FocusAction, at: number): Session[] {
  const c = s.focusClock
  if (!c || !s.start_at) throw Error('该轮专注已结束。')
  const touched = { ...s, updated_at: now() }
  const release = { ...touched, focusClock: null }
  const options = { work: c.work, short: c.short, long: c.long }
  if (action === 'resume' && c.phase === 'paused') {
    const segment = startRound(s, options, at, c.round)
    segment.focusClock = { ...segment.focusClock!, until: at + c.left }
    segment.focusRound = s.focusRound
    segment.focusOffsetMs = c.work * 60000 - c.left
    return [release, segment]
  }
  if (action === 'next' && (c.phase === 'rest' || c.phase === 'ready')) {
    return [release, startRound(s, options, at, c.round + 1)]
  }
  if (action === 'expire' && c.phase === 'rest' && at >= c.until) {
    return [{ ...touched, focusClock: { ...c, phase: 'ready' } }]
  }
  if (c.phase === 'work' && !s.end_at && ['stop', 'pause', 'expire'].includes(action)) {
    const from = Date.parse(s.start_at)
    if (action === 'expire' && at < c.until) throw Error('本轮专注尚未结束。')
    if (at < from) throw Error('系统时间早于专注开始时间，请检查设备时间。')
    const end = Math.min(Math.max(from + 1, at), c.until)
    const offset = s.focusOffsetMs ?? 0
    const duration_minutes = Math.round((offset + end - from) / 60000) - Math.round(offset / 60000)
    const closed = { ...release, end_at: stamp(end), duration_minutes, focusCompleted: end === c.until }
    if (action === 'stop') return [{ ...closed, deleted_at: at === from ? now() : null }]
    if (end === c.until) {
      const until = end + restMinutes(c) * 60000
      return [{ ...closed, focusClock: { ...c, phase: at >= until ? 'ready' : 'rest', until, left: 0 } }]
    }
    return [{ ...closed, focusClock: { ...c, phase: 'paused', left: c.until - end } }]
  }
  if (action === 'stop' && s.end_at) return [release]
  throw Error('专注状态已更新，请重试。')
}
