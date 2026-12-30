import { active, shanghai, type Entry, type Kind } from '../model'
import { occurredDay, toMinor, types } from '../money/finance'
import { ledgerTerm, matchesLedgerAmount } from '../money/ledgerSearch'
import { sortedSpaces } from '../spaces/data'

export const kindName: Record<Kind, string> = {
  goal: '目标',
  project: '项目',
  habit: '习惯',
  journal: '笔记',
  feedback: '反馈',
  report: '报告',
  space: '工作区',
  transaction: '账目',
  plan: '计划',
  session: '用时',
  task: '事项',
  settings: '偏好设置',
  link: '日历关联',
}
export type Hit = {
  id: string
  kind: Kind
  title: string
  text: string
  day: string
  time?: string
  project: string
  area: string
  space?: string
  entry: Entry
}
const normalized = (s: string) => s.normalize('NFKC').toLowerCase()
const keywords = (query: string) => normalized(query).trim().split(/\s+/).filter(Boolean)

function subitems(entry: Entry) {
  if (entry.kind === 'task') return entry.subtasks
  if (entry.kind === 'project') return entry.milestones
}

// Keep one result per parent record, with a preview of matching child titles.
export function matchingSubitems(entry: Entry, query: string) {
  const children = subitems(entry)
  if (!children?.length || !query.trim()) return ''
  const words = keywords(query)
  const titles = children.filter(({ title }) => {
    const text = normalized(title)
    return words.some((word) => text.includes(word))
  })
  if (!titles.length) return ''
  return (entry.kind === 'task' ? '子任务' : '里程碑') + ' · ' + titles.map((item) => item.title).join('、')
}

// A currency amount with cents is exact. In particular, 16.30 must not
// accidentally match 116.30. Plain words can match separate fields.
export function matchQuery(input: string) {
  const parts = keywords(input).map((word) => ({ ...ledgerTerm(word), minor: toMinor(word) }))
  return (h: Hit) =>
    parts.every(({ term, amount, sign, minor }) => {
      if (h.entry.kind === 'transaction') {
        if (amount != null) return matchesLedgerAmount(h.entry, amount, sign)
        if (minor && h.entry.amount_minor === minor) return true
        if (minor && term.includes('.')) return false
      }
      return h.text.includes(term) || h.day.includes(term)
    })
}
export function indexEntries(records: Entry[]): Hit[] {
  // Only explicitly searchable fields are exposed. Never index settings, balances or attachments.
  const out: Hit[] = []
  for (const entry of records) {
    if (entry.deleted_at || entry.kind === 'link' || entry.kind === 'settings' || entry.kind === 'space')
      continue
    const day =
      entry.kind === 'transaction'
        ? occurredDay(entry)
        : entry.kind === 'task'
          ? entry.planned_date
          : entry.kind === 'plan'
            ? shanghai(Date.parse(entry.start_at)).slice(0, 10)
            : 'date' in entry
              ? entry.date
              : 'deadline' in entry
                ? entry.deadline
                : null
    const project = entry.kind === 'project' ? entry.title : 'project_id' in entry ? entry.project_id : ''
    const area = 'area_id' in entry ? entry.area_id : ''
    const title =
      entry.kind === 'transaction'
        ? entry.name || entry.merchant || entry.category_id || types[entry.type]
        : entry.title
    const extra =
      entry.kind === 'transaction'
        ? [
            types[entry.type],
            entry.channel_id,
            entry.category_id,
            entry.merchant,
            entry.status === 'voided' ? '已作废' : '',
          ]
        : entry.kind === 'journal'
          ? entry.tags
          : entry.kind === 'habit'
            ? [entry.group]
            : []
    out.push({
      id: entry.id,
      entry,
      day: day || entry.updated_at?.slice(0, 10) || '',
      time:
        entry.kind === 'transaction' && day
          ? shanghai(Date.parse(entry.occurred_at)).slice(11, 19)
          : undefined,
      kind: entry.kind,
      title,
      text: [
        title,
        project,
        area,
        'body' in entry ? entry.body : '',
        'note' in entry ? entry.note : '',
        ...(subitems(entry)?.map((item) => item.title) ?? []),
        ...extra,
      ]
        .filter(Boolean)
        .join(' '),
      project: project || '',
      area: area || '',
    })
  }
  for (const s of sortedSpaces(records)) {
    out.push({
      entry: s,
      id: s.id,
      kind: 'space',
      title: s.title,
      day: s.updated_at?.slice(0, 10) || '',
      area: '',
      project: '',
      text: s.title,
      space: s.id,
    })
    if (s.variant === 'custom' && !s.modules.includes('studio')) continue
    for (const e of s.entries || []) {
      if (!e.deleted_at)
        out.push({
          entry: s,
          id: e.id,
          kind: 'space',
          title: e.title,
          day: e.date,
          area: '',
          project: e.project_id || '',
          text: [
            s.title,
            e.title,
            e.body,
            e.type,
            e.audience,
            e.thesis,
            e.gaps,
            e.author,
            e.source,
            ...(e.tags || []),
            ...(e.drafts ?? []).flatMap((d) => [d.channel, d.title, d.body]),
            ...(e.posts ?? []).flatMap((p) => [
              p.channel,
              p.snapshot?.title,
              p.snapshot?.body,
              p.account,
              p.reviews?.day1?.note,
              p.reviews?.day7?.note,
            ]),
          ]
            .filter(Boolean)
            .join(' '),
          space: s.id,
        })
    }
  }
  for (const hit of out) hit.text = normalized(hit.text)
  return out.sort((a, b) => b.day.localeCompare(a.day) || (b.time || '').localeCompare(a.time || ''))
}
export function softRemoved(records: Entry[]) {
  return records
    .filter((r) => r.deleted_at && r.kind !== 'settings' && r.kind !== 'link')
    .map((r) => ({
      row: r,
      title: r.kind === 'transaction' ? r.name || r.category_id : 'title' in r ? r.title : kindName[r.kind],
    }))
}
export function availableProjects(records: Entry[]) {
  return active(records, 'project').map((p) => p.title)
}
export function compareVersion(current: string, candidate: string) {
  if (!/^\d+\.\d+\.\d+$/.test(candidate)) throw Error('请使用 LifeOS 版本说明文件')
  const next = candidate.split('.').map(Number)
  for (const [i, n] of current.split('.').map(Number).entries()) {
    if (n !== next[i]) return next[i] > n
  }
  return false
}
