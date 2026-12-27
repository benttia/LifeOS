import { useMemo, useState } from 'react'
import { useLife } from '../life'
import { active, newTask, today, type Entry } from '../model'
import { associatedEntries, searchNotes } from './data'
import { studioRef } from './studio'
import type { Space, SpaceNote, Manuscript, StudioRef } from './types'

export type StudioPatch = (changes: Partial<SpaceNote>, entries?: Entry[]) => void
export function ReferenceShelf({
  space,
  n,
  item,
  change,
}: {
  space: Space
  n: SpaceNote
  item: Manuscript
  change: (refs: StudioRef[]) => void
}) {
  const [query, look] = useState('')
  const [limit, more] = useState(16)
  const refs = item.refs ?? []
  const notes = space.entries ?? []
  const selected = refs.map((r) => r.id)
  const available = useMemo(
    () =>
      searchNotes(notes, query, '')
        .filter(
          (t) =>
            !t.shelved &&
            t.id !== n.id &&
            !selected.includes(t.id) &&
            (t.type === '灵感' || (n.type !== '观点' && ['观点', '素材'].includes(t.type))),
        )
        .sort(
          (a, b) =>
            Number(Boolean((n.topic_id && b.topic_id === n.topic_id) || b.topic_id === n.id)) -
            Number(Boolean((n.topic_id && a.topic_id === n.topic_id) || a.topic_id === n.id)),
        ),
    [notes, query, n.topic_id, n.id, n.type, item.refs],
  )
  function update(id: string, fields: Partial<StudioRef>) {
    change(refs.map((r) => (r.id === id ? { ...r, ...fields } : r)))
  }
  return (
    <div className="studio-refs">
      <div className="between">
        <b>引用依据 · {refs.length}</b>
      </div>
      {refs.map((r) => {
        const source = notes.find((t) => t.id === r.id && !t.deleted_at)
        const changed = source && (source.body !== r.body || source.title !== r.title)
        return (
          <details key={r.id} className="studio-quote">
            <summary>
              {r.title}
              {changed ? ' · 有更新' : !source ? ' · 来源已移除' : ''}
            </summary>
            <p>{r.body || r.title}</p>
            {changed && (
              <div className="hint">
                <b>当前原文</b>
                <p>
                  {source.title}　{source.body}
                </p>
                <button className="link" onClick={() => update(r.id, studioRef(source, r.role))}>
                  采用新版本
                </button>
              </div>
            )}
            <select
              aria-label={'引用类型 ' + r.title}
              value={r.role ?? ''}
              onChange={(e) => update(r.id, { role: e.target.value })}
            >
              <option value="">未指定用途</option>
              {['支持观点', '反例', '仅供参考'].map((role) => (
                <option key={role}>{role}</option>
              ))}
            </select>
            <input
              aria-label={'用途 ' + r.title}
              placeholder="用途或引用位置"
              value={r.note ?? ''}
              onChange={(e) => update(r.id, { note: e.target.value })}
            />
            <button className="link danger" onClick={() => change(refs.filter((t) => t.id !== r.id))}>
              移除本条引用
            </button>
          </details>
        )
      })}
      <details className="studio-add-ref">
        <summary>＋ 选择{n.type === '观点' ? '灵感' : '灵感、观点或素材'}</summary>
        <input
          type="search"
          aria-label="查找引用"
          placeholder="标题、来源或正文"
          value={query}
          onChange={(e) => {
            look(e.target.value)
            more(16)
          }}
        />
        {available.slice(0, limit).map((t) => (
          <button className="link" key={t.id} onClick={() => change([...refs, studioRef(t)])}>
            {t.type} · {t.title}
            {t.topic_id && (t.topic_id === n.topic_id || t.topic_id === n.id) ? '（本选题）' : ''}
          </button>
        ))}
        {available.length > limit && (
          <button className="link" onClick={() => more(limit + 16)}>
            继续查看
          </button>
        )}
        {!available.length && <small>暂无可添加的记录。</small>}
      </details>
    </div>
  )
}

export function StudioLinks({
  space,
  n,
  item,
  patch,
  link,
  queued,
  unqueue,
}: {
  space: Space
  n: SpaceNote
  item: Manuscript
  patch: StudioPatch
  link: (ids: string[]) => void
  queued: Entry[]
  unqueue: (id: string) => void
}) {
  const { records } = useLife()
  const [query, look] = useState('')
  const [maxLinks, moreLinks] = useState(30)
  const linked = useMemo(() => associatedEntries(records, space), [records, space])
  const available = useMemo(
    () =>
      linked
        .filter(
          (e) =>
            item.linked_entries?.includes(e.id) ||
            (e.type + e.name + e.date).toLowerCase().includes(query.trim().toLowerCase()),
        )
        .sort(
          (a, b) =>
            Number(!!item.linked_entries?.includes(b.id)) - Number(!!item.linked_entries?.includes(a.id)),
        ),
    [linked, item.linked_entries, query],
  )
  const goals = active(records, 'goal').filter((g) => g.type === 'numeric' && !g.habit_link)
  const [task, setTask] = useState('')
  const [when, setWhen] = useState(today)
  return (
    <>
      {['作品', '待发布', '稿件'].includes(n.type) && space.modules.includes('goals') && (
        <label>
          关联作品数量目标
          <select value={n.goal_id ?? ''} onChange={(e) => patch({ goal_id: e.target.value || undefined })}>
            <option value="">不更新目标</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title} · {g.unit}
              </option>
            ))}
          </select>
          <small>同一篇首次发布计 1 篇，多平台不重复累计。</small>
        </label>
      )}
      {space.modules.includes('projects') && (
        <label>
          关联项目
          <input
            list="studio-projects"
            maxLength={60}
            value={n.project_id ?? ''}
            onChange={(e) => patch({ project_id: e.target.value })}
          />
          <datalist id="studio-projects">
            {active(records, 'project').map((p) => (
              <option key={p.id}>{p.title}</option>
            ))}
          </datalist>
        </label>
      )}
      {linked.length > 0 && (
        <details className="sp-links">
          <summary>关联本区记录（已选 {item.linked_entries?.length ?? 0}）</summary>
          <input
            aria-label="查找可关联的记录"
            type="search"
            placeholder="任务、用时、支出或日期"
            value={query}
            onChange={(e) => look(e.target.value)}
          />
          <fieldset>
            {available.slice(0, maxLinks).map((e) => (
              <label key={e.id}>
                <input
                  type="checkbox"
                  checked={item.linked_entries?.includes(e.id) ?? false}
                  onChange={(ev) =>
                    link(
                      ev.target.checked
                        ? [...(item.linked_entries ?? []), e.id]
                        : (item.linked_entries?.filter((id) => id !== e.id) ?? []),
                    )
                  }
                />
                {e.date} · {e.type} · {e.name}
              </label>
            ))}
            {available.length > maxLinks && (
              <button className="link" onClick={() => moreLinks(maxLinks + 30)}>
                继续查看 · 还有 {available.length - maxLinks} 条
              </button>
            )}
            {!available.length && <small>没有匹配的记录。</small>}
          </fieldset>
          <small>关联到当前版本。汇总整篇作品时，同一条记录只计一次。</small>
        </details>
      )}
      {n.type === '选题' && space.modules.includes('tasks') && (
        <details>
          <summary>为选题建任务{queued.length ? ' · ' + queued.length : ''}</summary>
          <label>
            待办内容
            <input
              placeholder={n.gaps || '例如 补一个退款例子'}
              maxLength={120}
              value={task}
              onChange={(e) => setTask(e.target.value)}
            />
          </label>
          <label>
            安排日期
            <input type="date" value={when} onChange={(e) => setWhen(e.target.value)} />
          </label>
          <button
            className="link"
            disabled={
              !(task.trim() || n.gaps?.trim()) ||
              !when ||
              queued.some(
                (t) =>
                  t.kind === 'task' && t.title === (task.trim() || n.gaps?.trim()) && t.planned_date === when,
              )
            }
            onClick={() => {
              const t = {
                ...newTask((task.trim() || n.gaps || '').slice(0, 120), when),
                space_id: space.id,
                project_id: n.project_id || null,
              }
              patch({ linked_entries: [...(n.linked_entries ?? []), t.id] }, [t])
              setTask('')
            }}
          >
            加入待办
          </button>
          {queued
            .filter((t) => t.kind === 'task')
            .map((t) => (
              <p key={t.id}>
                {t.title} · {t.planned_date}（保存选题后生效）
                <button
                  className="link danger"
                  onClick={() => {
                    unqueue(t.id)
                    link((item.linked_entries ?? []).filter((id) => id !== t.id))
                  }}
                >
                  取消加入
                </button>
              </p>
            ))}
        </details>
      )}
    </>
  )
}
