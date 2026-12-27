import { base, now, type Task } from '../model'
import type { Manuscript, Space, SpaceNote, StudioRef, PlatformDraft, StudioRecovery } from './types'

export const isWork = (item: SpaceNote) => ['稿件', '待发布', '作品'].includes(item.type)
export const isStudio = (s: Space) =>
  s.variant === 'creator' || (s.variant === 'custom' && s.modules.includes('studio'))
export const studioPages = ['灵感库', '选题与写作', '素材库', '发布与复盘'] as const
export type StudioPage = (typeof studioPages)[number]
export function pageFor(n: SpaceNote): StudioPage {
  if (n.type === '素材') return '素材库'
  if (n.type === '作品' || n.type === '待发布') return '发布与复盘'
  if (n.type === '选题' || isWork(n)) return '选题与写作'
  return '灵感库'
}
export function studioRef(n: SpaceNote, role?: string): StudioRef {
  const { id, title, body, updated_at } = n
  return { id, title, body, updated_at, role }
}
export function draftFrom(channel: string, n: SpaceNote, source?: Manuscript): PlatformDraft {
  return {
    id: base('space').id,
    updated_at: now(),
    channel,
    title: source?.title ?? n.title,
    body: source?.body ?? '',
    refs: source?.refs?.map((r) => ({ ...r })),
    base_text: n.body,
    base_title: n.title,
  }
}
export function checkpoint(item: Manuscript, reason: string) {
  const { title, body, refs } = item
  const existing = item.revisions ?? []
  return [{ title, body, refs, date: now(), reason }, ...existing].slice(0, 30)
}
export function versionChange(item: Manuscript, prev?: Manuscript) {
  if (!prev || (item.title === prev.title && item.body === prev.body)) return item.revisions
  const revisions = item.revisions ?? []
  if (revisions.some((r) => r.title === prev.title && r.body === prev.body)) return revisions
  return checkpoint({ ...prev, revisions }, '上次保存')
}
export function workEntries(item: SpaceNote) {
  return [
    ...new Set([
      ...(item.linked_entries ?? []),
      ...(item.posts ?? []).flatMap((p) => (p.task_id ? [p.task_id] : [])),
      ...(item.drafts ?? []).flatMap((d) => d.linked_entries ?? []),
    ]),
  ]
}
export function studioLinks(notes: SpaceNote[]) {
  const results = new Map<string, Map<string, { n: SpaceNote; labels: Set<string> }>>()
  function link(id: string | undefined, n: SpaceNote, label: string) {
    if (!id || id === n.id) return
    const targets = results.get(id) ?? new Map()
    const existing = targets.get(n.id) ?? { n, labels: new Set() }
    existing.labels.add(label)
    targets.set(n.id, existing)
    results.set(id, targets)
  }
  for (const n of notes) {
    if (n.deleted_at) continue
    link(n.topic_id, n, n.type === '素材' ? '主选题素材' : '本题作品')
    link(n.source_id, n, '衍生记录')
    n.related?.forEach((id) => link(id, n, '相关记录'))
    n.refs?.forEach((r) =>
      link(r.id, n, isWork(n) ? '母稿采用' : n.type === '选题' ? '选题引用' : '观点依据'),
    )
    n.drafts?.forEach((d) => d.refs?.forEach((r) => link(r.id, n, d.channel + '稿采用')))
  }
  return results
}
export function removeTopic(space: Space, id: string, next?: string) {
  return {
    ...space,
    entries: space.entries?.map((n) =>
      n.topic_id === id && !n.deleted_at ? { ...n, topic_id: next, updated_at: now() } : n,
    ),
  }
}
export function saveRecovery(space: Space, id: string, draft?: StudioRecovery): Space {
  const remaining = (space.recoveries ?? []).filter((r) => r.note.id !== id)
  return { ...space, updated_at: now(), recoveries: draft ? [draft, ...remaining] : remaining }
}
export function checkedQueue(queue: StudioRecovery['queue'], tasks: Task[]) {
  return (queue ?? []).map(({ previous, next }) => {
    const current = tasks.find((t) => t.id === next.id)
    if (JSON.stringify(current) !== JSON.stringify(previous))
      throw Error('关联任务已经变化，请核对原任务后再操作。')
    return next
  })
}
