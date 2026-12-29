import { hm, iso, minutes, shanghai } from './model'
import { allDay, type Agenda } from './time'
import type { Session } from './model'

export type TimedItem = Agenda | Session

export function slotName(item: TimedItem) {
  if (item.kind !== 'session' && allDay(item)) return '全天'
  if (!item.start_at) return '估算'
  const start = shanghai(Date.parse(item.start_at))
  if (!item.end_at) return hm(start) + ' 至今'
  const end = shanghai(Date.parse(item.end_at))
  const d = Math.round((Date.parse(end.slice(0, 10)) - Date.parse(start.slice(0, 10))) / 86400000)
  return hm(start) + '–' + (d === 1 ? '次日 ' : d > 1 ? '+' + d + '天 ' : '') + hm(end)
}

export function timeLabel(minute: number) {
  return [Math.floor(minute / 60), minute % 60].map((v) => String(v).padStart(2, '0')).join(':')
}

// Use whole hours around all timed entries. All-day events and estimates
// have no position on the axis. The full day remains available for planning.
export function timelineHours(records: TimedItem[], date: string, clock: string) {
  const start = iso(date, '00:00')
  let first = 24,
    last = 0
  for (const item of records) {
    if (!item.start_at || (item.kind !== 'session' && allDay(item))) continue
    const from = minutes(start, item.start_at)
    const to = minutes(start, item.end_at || clock)
    if (!Number.isFinite(from) || from >= 1440 || to < 0) continue
    first = Math.min(first, Math.max(0, Math.floor(from / 60)))
    last = Math.max(last, Math.min(24, Math.ceil(Math.max(from + 1, Number.isFinite(to) ? to : from) / 60)))
  }
  if (first === 24) {
    const center = date === clock.slice(0, 10) ? Number(clock.slice(11, 13)) : 13
    first = center
    last = center
  }
  const count = Math.min(24, Math.max(10, last - first + 4))
  const startHour = Math.min(24 - count, Math.max(0, Math.floor((first + last - count) / 2)))
  return { first: startHour, last: startHour + count }
}

export const hourHeight = 26
const minBlock = 20

type Position = {
  item: TimedItem
  top: number
  height: number
  lane: number
  lanes: number
}

// Keep the start position precise. Very short records get a readable target.
// Partition connected clusters independently, so one overlap does not narrow
// the entire column. Intervals are clipped for display, never split in storage.
export function positions(
  records: TimedItem[],
  date: string,
  firstHour: number,
  clock: string,
  lastHour = 24,
) {
  const start = iso(date, '00:00'),
    pixelsPerMinute = hourHeight / 60
  const height = (lastHour - firstHour) * hourHeight
  const placed: Position[] = []
  for (const item of records) {
    if (!item.start_at || (item.kind !== 'session' && allDay(item))) continue
    const from = minutes(start, item.start_at),
      to = minutes(start, item.end_at || clock)
    if (from >= lastHour * 60 || to < firstHour * 60 || (to === firstHour * 60 && from < to)) continue
    const top = Math.min(height - minBlock, Math.max(0, from - firstHour * 60) * pixelsPerMinute)
    const bottom = Math.min(height, (to - firstHour * 60) * pixelsPerMinute)
    placed.push({ item, top, height: Math.max(minBlock, bottom - top), lane: 0, lanes: 1 })
  }
  placed.sort((a, b) => a.top - b.top || b.height - a.height)
  const laneEnds: number[] = []
  let groupStart = 0
  function finish(until: number) {
    for (let i = groupStart; i < until; i++) placed[i].lanes = laneEnds.length
    groupStart = until
    laneEnds.length = 0
  }
  placed.forEach((block, index) => {
    if (laneEnds.every((end) => end <= block.top)) finish(index)
    const free = laneEnds.findIndex((end) => end <= block.top)
    block.lane = free < 0 ? laneEnds.length : free
    laneEnds[block.lane] = block.top + block.height
  })
  finish(placed.length)
  return placed
}
