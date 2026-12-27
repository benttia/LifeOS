import type { Journal } from './types'

// A whole month fits on one page, even when every day has an entry.
export const journalPageSize = 31

export function journalView(
  journals: Journal[],
  date: string,
  current: string,
  month: string,
  status: string,
  query: string,
) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const matches = journals.filter((j) => {
    if (month && !j.date.startsWith(month)) return false
    if (!words.length) return true
    const text = [j.title, j.date, j.body, ...j.tags.map((t) => '#' + t)].join(' ').toLocaleLowerCase()
    return words.every((w) => text.includes(w))
  })
  const drafts = matches.filter((j) => j.status === 'draft')
  const counts = { 全部: matches.length, 草稿: drafts.length, 已完成: matches.length - drafts.length }
  const visible = (
    status === '全部' ? matches : status === '草稿' ? drafts : matches.filter((j) => j.status === 'completed')
  ).sort((a, b) => b.date.localeCompare(a.date))
  const selected = visible.findIndex((j) => j.date === date)
  const pages = Math.max(1, Math.ceil(visible.length / journalPageSize))
  // Keep the same next date after the just-completed record drops out of the list.
  const candidates =
    status === '草稿' && date <= current ? visible.filter((j) => j.date !== date && j.date <= current) : []
  const next = candidates.find((j) => j.date < date) ?? candidates[0]
  return { words, counts, visible, selected, pages, next }
}
