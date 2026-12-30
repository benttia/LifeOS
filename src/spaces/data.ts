import { active, base, now, type Entry } from '../model'
import { timeReport } from '../time'
import type { Space, SpaceNote, ModuleKey, Variant } from './types'

export const modules: Record<ModuleKey, string> = {
  goals: '目标',
  projects: '项目',
  tasks: '任务',
  time: '时间',
  money: '支出',
  habits: '习惯',
  journal: '记事本',
}
export const variants: Record<
  Variant,
  { title: string; hint: string; modules: ModuleKey[]; types: string[] }
> = {
  creator: {
    title: '个人创作室',
    hint: '从第一个灵感到作品发布，记录每个平台的反馈。',
    modules: ['goals', 'projects', 'tasks', 'time', 'money'],
    types: ['灵感', '观点', '选题', '素材', '稿件', '待发布', '作品'],
  },
  exam: {
    title: '上岸作战室',
    hint: '按备考阶段安排复习，找出需要加强的考点。',
    modules: ['goals', 'tasks', 'time', 'habits'],
    types: ['考试', '复习计划', '练习', '错题', '模拟考试'],
  },
  wellness: {
    title: '变美训练营',
    hint: '关注身体变化，对照各阶段的训练和养护。',
    modules: ['goals', 'tasks', 'habits', 'time', 'money'],
    types: ['阶段目标', '身体记录', '训练计划', '运动', '护理'],
  },
  archive: {
    title: '成长档案馆',
    hint: '从日记、阅读和项目实践提炼自己的知识卡片。',
    modules: ['journal', 'projects', 'goals'],
    types: ['观点', '概念', '方法'],
  },
  custom: { title: '自由组合', hint: '选择已有功能，建立只属于这个工作区的视图。', modules: [], types: [] },
}
export const presets: Variant[] = (Object.keys(variants) as Variant[]).filter((v) => v !== 'custom')
export function createSpace(variant: Variant, builtin = false): Space {
  const def = variants[variant]
  const common = base('space')
  return {
    ...common,
    id: builtin ? 'space_' + variant : common.id,
    title: builtin ? def.title : '',
    variant,
    order: builtin ? presets.indexOf(variant) : 1000,
    icon: variant,
    enabled: !builtin,
    modules: [...def.modules],
    entries: [],
  }
}
export function sortedSpaces(records: Entry[]) {
  return active(records, 'space')
    .filter((s) => s.enabled)
    .sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000))
}
export function allSpaces(records: Entry[]) {
  const stored = active(records, 'space')
  return [
    ...presets.map((v) => createSpace(v, true)).filter((s) => !stored.some((t) => t.id === s.id)),
    ...stored,
  ].sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000))
}
export function writeSpaceNote(space: Space, note: SpaceNote): Space {
  return {
    ...space,
    updated_at: now(),
    entries: [{ ...note, updated_at: now() }, ...(space.entries ?? []).filter((n) => n.id !== note.id)],
  }
}
export function newNote(type: string, date: string): SpaceNote {
  return { id: 'note_' + base('space').id, title: '', date, type, body: '', updated_at: now() }
}
export function archiveNote(
  space: Space,
  title: string,
  body: string,
  source: string,
  date: string,
  source_id?: string,
) {
  if (space.variant !== 'archive' || !space.enabled) throw Error('请选择一个已启用的成长档案馆')
  return writeSpaceNote(space, { ...newNote('观点', date), title, body, source, source_id })
}

export function answers(notes: SpaceNote[]) {
  const map = new Map<string, { total: number; correct: number }>()
  for (const n of notes) {
    if (n.deleted_at || !n.total || n.correct == null || !['练习', '模拟考试'].includes(n.type)) continue
    const key = [n.subject, n.unit].filter(Boolean).join(' · ') || '未分科'
    const prev = map.get(key) ?? { total: 0, correct: 0 }
    map.set(key, { total: prev.total + n.total, correct: prev.correct + n.correct })
  }
  return [...map]
    .map(([title, s]) => ({ title, ...s, rate: Math.round((1000 * s.correct) / s.total) / 10 }))
    .sort((a, b) => a.rate - b.rate)
}

// Use the actual recorded time/ledger entries and their stable IDs, never a
// copied expense or a second time entry on the workspace itself.
export function spaceTotals(records: Entry[], space: Space, project?: string) {
  const projects = new Set(
    active(records, 'project')
      .filter((p) => p.space_id === space.id)
      .map((p) => p.title),
  )
  const related = (r: { space_id?: string | null; project_id?: string | null }) =>
    project
      ? r.project_id === project
      : r.space_id === space.id || (!r.space_id && !!r.project_id && projects.has(r.project_id))
  const work = active(records, 'task').filter(related)
  const taskIds = new Set(work.map((t) => t.id))
  const sessions = active(records, 'session')
  const selected = sessions.filter(
    (s) => related(s) || (!s.project_id && !s.space_id && s.task_id && taskIds.has(s.task_id)),
  )
  const ids = new Set(selected.map((s) => s.id))
  const rows = timeReport(sessions, [], { start: '0001-01-01', end: '9999-12-31' }).rows.filter((r) =>
    ids.has(r.record.id),
  )
  const transactions = active(records, 'transaction').filter((t) => t.status === 'posted')
  const costs = transactions.filter((t) => t.type === 'expense' && related(t))
  const expenses = new Set(costs.map((t) => t.id))
  const refunds = transactions.filter(
    (t) => t.type === 'refund' && expenses.has(t.linked_transaction_id ?? ''),
  )
  return {
    projects,
    work,
    selected,
    rows,
    costs,
    minutes: rows.reduce((sum, r) => sum + r.minutes, 0),
    expense:
      costs.reduce((sum, t) => sum + t.amount_minor, 0) - refunds.reduce((sum, t) => sum + t.amount_minor, 0),
  }
}

// A work may share its project with other publications. Explicit links permit
// per-piece review without assuming all project spending belongs to this work.
export function associatedEntries(records: Entry[], space: Space) {
  const { work, selected, costs, rows } = spaceTotals(records, space)
  const elapsed = new Map((space.modules.includes('time') ? rows : []).map((r) => [r.record.id, r.minutes]))
  const refunds = new Map<string, number>()
  for (const t of active(records, 'transaction')) {
    if (t.type === 'refund' && t.status === 'posted' && t.linked_transaction_id) {
      refunds.set(t.linked_transaction_id, (refunds.get(t.linked_transaction_id) ?? 0) + t.amount_minor)
    }
  }
  return [
    ...(space.modules.includes('tasks')
      ? work
          .filter((task) => task.status !== 'cancelled')
          .map((task) => ({
            id: task.id,
            date: task.planned_date || '',
            name: task.title,
            type: '任务',
            value: task.status === 'completed' ? 1 : 0,
          }))
      : []),
    ...selected
      .filter((s) => elapsed.has(s.id))
      .map((s) => ({ id: s.id, date: s.date, name: s.title, type: '用时', value: elapsed.get(s.id)! })),
    ...(space.modules.includes('money')
      ? costs.map((t) => ({
          id: t.id,
          date: t.occurred_at.slice(0, 10),
          name: t.name || t.merchant || t.category_id || '支出',
          type: '支出',
          value: t.amount_minor - (refunds.get(t.id) ?? 0),
        }))
      : []),
  ].sort((a, b) => b.date.localeCompare(a.date))
}
export function searchNotes(notes: SpaceNote[], text: string, kind: string) {
  const term = text.trim().toLowerCase()
  return notes
    .filter(
      (n) =>
        !n.deleted_at &&
        (!kind || n.type === kind) &&
        (!term ||
          [
            n.title,
            n.body,
            n.subject,
            n.unit,
            n.stage,
            n.source,
            n.author,
            n.audience,
            n.thesis,
            n.gaps,
            ...(n.drafts ?? []).flatMap((d) => [d.title, d.channel, d.body]),
            n.project_id,
            ...(n.tags ?? []),
            ...(n.posts ?? []).map((p) => p.channel),
          ]
            .join(' ')
            .toLowerCase()
            .includes(term)),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.updated_at.localeCompare(a.updated_at))
}

export function published(n: SpaceNote) {
  return !!(!n.deleted_at && n.posts?.some((p) => (p.status ? p.status === 'published' : n.type === '作品')))
}
export function validateNote(space: Space, n: SpaceNote) {
  if (!n.title.trim() || !n.date) throw Error('请填写标题和日期。')
  if (
    (space.variant === 'creator' || space.modules.includes('studio')) &&
    n.type === '作品' &&
    !n.posts?.length
  )
    throw Error('作品至少应有一个发布平台，未发布的内容可改为稿件。')
  if (['练习', '模拟考试'].includes(n.type)) {
    if ((n.total == null) !== (n.correct == null)) throw Error('请同时填写题量和答对题数，或同时留空。')
    if (n.total != null && n.correct != null && (n.correct > n.total || n.total < 1 || n.correct < 0))
      throw Error('请核对题数，正确题数不能超过总题数。')
  }
  if (n.type === '运动' && !n.minutes) throw Error('请填写运动时长。')
}
export function noteLines(n: SpaceNote) {
  return [
    n.stage,
    n.subject,
    n.unit,
    n.total && n.correct != null
      ? n.correct + ' / ' + n.total + ' 题 · 正确率 ' + Math.round((n.correct / n.total) * 100) + '%'
      : '',
    n.score != null ? n.score + ' 分' : '',
    n.weight != null ? n.weight + ' kg' : '',
    n.waist != null ? '腰围 ' + n.waist + ' cm' : '',
    n.hip != null ? '臀围 ' + n.hip + ' cm' : '',
    n.minutes ? n.minutes + ' 分钟' : '',
    ...(n.type === '作品' || n.type === '待发布' ? (n.posts ?? []) : []).map(
      (p) => p.date + ' ' + p.channel + (p.followers != null ? ' · ' + p.followers + ' 粉丝' : ''),
    ),
    n.project_id,
    n.source,
    ...(n.tags ?? []).map((t) => '#' + t),
  ]
    .filter(Boolean)
    .join('　')
}
