import { base, iso, now, today, type Goal } from '../../model'
import { updateFromSource } from '../../daily/rules'
import type { PostReview, Publication, SpaceNote } from '../types'
import { published } from '../data'

// Before 1.9.0 a whole work had a single state. Read that state until a post is
// edited. Saving another entry must never promote a scheduled post to published.
export function publicationStatus(n: SpaceNote, p: Publication) {
  return p.status ?? (n.type === '作品' ? 'published' : 'planned')
}

export function needsCover(n: SpaceNote, p: Publication) {
  return !n.deleted_at && !p.cover && !p.skip_cover && !p.snapshot?.legacy && p.status === 'published'
}

export const metrics = {
  views: '阅读或播放',
  interactions: '互动',
  saves: '收藏',
  growth: '涨粉',
  impressions: '封面曝光',
  clicks: '封面点击',
}
export type Metric = keyof typeof metrics
export type WindowKey = 'day1' | 'day7'
export function reviewed(review?: PostReview) {
  return (
    !!review && (!!review.note?.trim() || Object.keys(metrics).some((key) => review[key as Metric] != null))
  )
}
export function needsReview(n: SpaceNote, p: Publication) {
  return (
    !n.deleted_at &&
    publicationStatus(n, p) === 'published' &&
    !reviewed(p.reviews?.day1) &&
    !reviewed(p.reviews?.day7)
  )
}
export function ctr(review?: PostReview) {
  if (
    !review?.impressions ||
    review.clicks == null ||
    review.clicks > review.impressions ||
    review.clicks < 0
  )
    return
  return Math.round((1000 * review.clicks) / review.impressions) / 10
}
export function metricSummary(review?: PostReview) {
  const values = (Object.keys(metrics) as Metric[])
    .filter((k) => review?.[k] != null)
    .map((k) => metrics[k] + ' ' + review![k])
  const rate = ctr(review)
  if (rate != null) values.push('封面点击率 ' + rate + '%')
  return values.join(' · ') || '未记录'
}
export function validateReview(review: PostReview) {
  for (const key of Object.keys(metrics) as Metric[]) {
    const value = review[key]
    if (value != null && (!Number.isSafeInteger(value) || (key !== 'growth' && value < 0)))
      throw Error('请检查' + metrics[key] + '。仅涨粉允许负数，其余均为非负整数。')
  }
  if (review.impressions != null && review.clicks != null && review.clicks > review.impressions)
    throw Error('同一观察期内，封面点击不能超过曝光。')
}
export function validDay(date: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  )
}

export function firstPost(n: SpaceNote) {
  let first: Publication | undefined
  for (const p of n.posts ?? []) {
    if (publicationStatus(n, p) !== 'published') continue
    // A later known date cannot prove the year of an undated legacy release.
    if (!validDay(p.date)) return undefined
    if (!first || p.date + (p.time || '') < first.date + (first.time || '')) first = p
  }
  return first
}

export function publicationEdits(goals: Goal[], note: SpaceNote, old?: SpaceNote) {
  const edits: Goal[] = []
  const first = firstPost(note)
  for (const goal of goals) {
    const applies = goal.id === note.goal_id && published(note)
    if (!applies && goal.id !== old?.goal_id) continue
    let update = updateFromSource(goal, note.id, applies ? 1 : null, '发布作品 · ' + note.title)
    // Keep original event order around manual readings. The event's calendar
    // period follows first publication, unless it was an undated legacy entry.
    const previous = goal.events.find((e) => e.source === note.id)
    if (
      applies &&
      first &&
      first.status &&
      (!first.snapshot?.legacy || (old && firstPost(old)?.date !== first.date)) &&
      (!previous || (old && firstPost(old)?.date !== first.date))
    ) {
      const at = iso(first.date, first.time || '00:00')
      if (update.events.some((e) => e.source === note.id && e.at !== at)) {
        update = {
          ...update,
          updated_at: now(),
          events: update.events.map((e) => (e.source === note.id ? { ...e, at } : e)),
        }
      }
    }
    if (update !== goal) edits.push(update)
  }
  return edits
}

export function workType(posts: Publication[]) {
  if (posts.some((p) => p.status === 'published')) return '作品'
  return posts.some((p) => p.status === 'planned') ? '待发布' : '稿件'
}

export function capture(
  note: SpaceNote,
  post: Publication,
  legacy = false,
): NonNullable<Publication['snapshot']> {
  const draft = note.drafts?.find((d) => d.id === post.draft_id)
  return {
    title:
      draft?.title.trim() ||
      note.title.trim() ||
      (draft?.body ?? note.body).trim().split('\n')[0].slice(0, 80),
    body: draft?.body ?? note.body,
    at: now(),
    refs: (draft?.refs ?? note.refs)?.map(({ title, role, note }) => ({ title, role, note })),
    legacy: legacy || undefined,
  }
}

export function preparePublication(n: SpaceNote, old?: SpaceNote): SpaceNote {
  if (!n.posts?.length) return n
  const posts = n.posts.map((p) => {
    const status = publicationStatus(n, p)
    const legacy = !p.id && !p.status && !!old
    return {
      ...p,
      channel: p.channel.trim(),
      id: p.id || base('space').id,
      status,
      snapshot: p.snapshot ?? (status === 'published' ? capture(legacy ? old! : n, p, legacy) : undefined),
    }
  })
  return { ...n, posts, type: workType(posts) }
}
export function validatePublication(note: SpaceNote) {
  for (const post of note.posts ?? []) {
    if (publicationStatus(note, post) === 'withdrawn') continue
    if (!post.channel.trim()) throw Error('请填写发布平台。')
    if (
      (!validDay(post.date) && !post.snapshot?.legacy) ||
      (publicationStatus(note, post) === 'published' &&
        (post.date > today() || (post.date === today() && post.time && post.time > now().slice(11, 16))))
    )
      throw Error('请检查发布日期和时间，未来发布请选择待发布。')
    if (post.followers != null && (!Number.isSafeInteger(post.followers) || post.followers < 0))
      throw Error('请填写有效的粉丝数。')
    if (post.url && !/^https?:\/\/[^\s]+$/i.test(post.url))
      throw Error('请填写以 http 或 https 开头的完整作品链接。')
  }
}

export function replaceCover(post: Publication, cover: string | undefined, title: string): Publication {
  const at = now()
  const previous =
    post.cover && post.cover !== cover
      ? [
          ...(post.cover_history || []),
          {
            cover: post.cover,
            at: post.covered_at || post.snapshot?.at || at,
            title: post.snapshot?.title || title,
          },
        ]
      : post.cover_history
  return { ...post, cover, covered_at: cover ? at : undefined, skip_cover: !cover, cover_history: previous }
}

export function releases(notes: SpaceNote[]) {
  return notes
    .filter((n) => !n.deleted_at)
    .flatMap((n) =>
      (n.posts ?? []).map((p, index) => ({
        n,
        p,
        index,
        status: publicationStatus(n, p),
        key: n.id + '-' + (p.id ?? index),
      })),
    )
    .sort((a, b) => (a.p.date + (a.p.time || '')).localeCompare(b.p.date + (b.p.time || '')))
}

export function reportFor(notes: SpaceNote[], prefix = '') {
  let works = 0,
    posts = 0
  for (const n of notes) {
    if (!published(n)) continue
    if (!prefix || firstPost(n)?.date.startsWith(prefix)) works++
    for (const p of n.posts ?? []) {
      if (
        publicationStatus(n, p) === 'published' &&
        (!prefix || (validDay(p.date) && p.date.startsWith(prefix)))
      )
        posts++
    }
  }
  return { works, posts }
}
