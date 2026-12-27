import { useRef, useState } from 'react'
import { Plus, RotateCcw } from 'lucide-react'
import { useLife } from '../../life'
import { active, base, newTask, patch as mergeRecords, today, toggle, type Entry } from '../../model'
import type { Publication, Space, SpaceNote } from '../types'
import { CoverChooser } from './Cover'
import { capture, firstPost, publicationStatus, validatePublication, validDay, workType } from './rules'
import './publishing.css'
export { ReleaseBoard } from './ReleaseBoard'

type Props = {
  space: Space
  n: SpaceNote
  patch: (fields: Partial<SpaceNote>, entries?: Entry[]) => void
  queued?: Entry[]
  onUploading?: (busy: boolean) => void
  onUnqueue?: (id: string) => void
}
const labels = { published: '已发布', planned: '待发布', withdrawn: '已撤销' }

export function PublishForm({ space, n, patch, queued = [], onUploading, onUnqueue }: Props) {
  const { records } = useLife()
  const [withdraw, setWithdraw] = useState<number>()
  const [error, show] = useState('')
  const uploads = useRef(0)
  const previous = space.entries?.find((note) => note.id === n.id)
  const posts = n.posts ?? []
  const tasks = active(mergeRecords(records, queued), 'task').filter(
    (t) => t.space_id === space.id && t.status !== 'cancelled',
  )
  // Materialise all legacy statuses before switching the aggregate type.
  function update(next: Publication[], entries?: Entry[]) {
    const rows = next.map((p) => {
      if (p.status) return { ...p }
      const status = publicationStatus(n, p)
      return { ...p, status, snapshot: status === 'published' ? capture(previous || n, p, true) : p.snapshot }
    })
    for (const task of queued) {
      if (task.kind !== 'task' || !posts.some((p) => p.task_id === task.id)) continue
      const referenced = rows.some((p) => p.task_id === task.id && p.status !== 'withdrawn')
      if (!referenced) {
        onUnqueue?.(task.id)
        // Unsaved tasks must not leave dangling links on withdrawn records.
        if (!records.some((r) => r.id === task.id))
          for (const row of rows) if (row.task_id === task.id) row.task_id = undefined
      }
    }
    patch({ posts: rows, type: workType(rows) }, entries)
    show('')
    setWithdraw(undefined)
  }
  function edit(index: number, fields: Partial<Publication>, entries?: Entry[]) {
    update(
      posts.map((p, i) => (i === index ? { ...p, ...fields } : p)),
      entries,
    )
  }
  function withdrawPost(index: number, replan: boolean) {
    const p = posts[index]
    const snapshot = p.snapshot ?? capture(previous ?? n, p, !p.status)
    const rows = posts.map((item, i) =>
      i === index ? { ...item, status: 'withdrawn' as const, snapshot } : item,
    )
    // Keep the withdrawn snapshot read-only and retain its reporting history.
    // A rescheduled release gets a new identity and no stale reviews or task.
    if (replan)
      rows.push({
        id: base('space').id,
        status: 'planned',
        channel: p.channel,
        account: p.account,
        draft_id: p.draft_id,
        cover: p.cover,
        covered_at: p.covered_at,
        skip_cover: p.skip_cover,
        date: today(),
      })
    update(rows)
  }
  function add(draftId?: string) {
    const draft = n.drafts?.find((d) => d.id === draftId)
    const status = n.type === '作品' && !previous && !draft ? 'published' : 'planned'
    update([
      ...posts,
      {
        id: base('space').id,
        channel: draft?.channel ?? '',
        date: status === 'published' ? n.date || today() : n.date >= today() ? n.date : today(),
        status,
        draft_id: draft?.id,
      },
    ])
  }
  function confirm(index: number, p: Publication) {
    const next = { ...p, status: 'published' as const }
    try {
      validatePublication({ ...n, posts: [next] })
      edit(index, { status: 'published', snapshot: next.snapshot ?? capture(n, next) })
    } catch (e) {
      show(e instanceof Error ? e.message : String(e))
    }
  }
  const before = previous && firstPost(previous)
  const after = firstPost(n)
  return (
    <div className="pub-form">
      <div className="between wrap">
        <b>发布平台</b>
        <div className="row wrap">
          {n.drafts?.map((d) => (
            <button type="button" key={d.id} className="link" onClick={() => add(d.id)}>
              <Plus />
              {d.channel}稿{posts.some((p) => p.draft_id === d.id) ? '再次发布' : '排期'}
            </button>
          ))}
          <button type="button" className="link" onClick={() => add()}>
            <Plus />
            添加平台
          </button>
        </div>
      </div>
      {!posts.length && (
        <small>可以按平台稿排期，也可以用母稿直接添加平台。这里只登记发布记录，不代发内容。</small>
      )}
      {before && after?.date !== before.date && (
        <div className="hint">
          原首发 {before.date}。
          {after
            ? '保存后作品计入 ' + after.date + '，平台次数按各自日期统计。'
            : '保存后将撤销该篇作品的目标贡献。'}
        </div>
      )}
      {posts.map((p, i) => {
        const status = publicationStatus(n, p)
        const draft = n.drafts?.find((d) => d.id === p.draft_id)
        const title = p.snapshot?.title || draft?.title || n.title || '未命名稿件'
        const task = tasks.find((t) => t.id === p.task_id)
        const original = previous?.posts?.find((old) => old.id === p.id)
        const locked = !!p.snapshot || (!!original && publicationStatus(previous!, original) === 'published')
        const nextFirst = withdraw === i && firstPost({ ...n, posts: posts.filter((_, j) => i !== j) })
        return (
          <article className="pub-post" key={p.id ?? i}>
            <div className="between wrap">
              <div className="row wrap">
                <span className="badge" data-status={status}>
                  {labels[status]}
                </span>
                <b>{title}</b>
              </div>
              <div className="row wrap">
                {status === 'planned' && (
                  <button type="button" className="btn primary" onClick={() => confirm(i, p)}>
                    确认发布
                  </button>
                )}
                {status === 'withdrawn' ? (
                  <button type="button" className="link" onClick={() => confirm(i, p)}>
                    <RotateCcw />
                    恢复发布
                  </button>
                ) : status === 'published' ? (
                  <button type="button" className="link danger" onClick={() => setWithdraw(i)}>
                    撤销发布
                  </button>
                ) : (
                  <button
                    type="button"
                    className="link danger"
                    onClick={() => update(posts.filter((_, j) => j !== i))}
                  >
                    取消排期
                  </button>
                )}
              </div>
            </div>
            {withdraw === i && (
              <div className="warning">
                {nextFirst
                  ? '撤销后本篇仍计 1 篇，首发日期为 ' + nextFirst.date + '。'
                  : '最后一条发布将被撤销，本篇不再计入目标。'}
                正文、封面和复盘数据仍可恢复。
                <div className="row wrap">
                  <button type="button" className="btn" onClick={() => setWithdraw(undefined)}>
                    保留
                  </button>
                  <button type="button" className="btn destructive" onClick={() => withdrawPost(i, false)}>
                    确认撤销发布
                  </button>
                  <button type="button" className="btn" onClick={() => withdrawPost(i, true)}>
                    撤销并重新排期
                  </button>
                </div>
              </div>
            )}
            {status === 'withdrawn' ? (
              <small>
                {p.channel} · {p.date}　不计入作品和发布次数。
              </small>
            ) : (
              <>
                <div className="pub-columns">
                  <CoverChooser
                    post={p}
                    title={title}
                    change={(v) => edit(i, v)}
                    onUploading={(busy) => {
                      uploads.current += busy ? 1 : -1
                      onUploading?.(uploads.current > 0)
                    }}
                  />
                  <div className="pub-fields-grid">
                    {!!n.drafts?.length && (
                      <label>
                        发布版本
                        <select
                          value={p.draft_id ?? ''}
                          disabled={locked}
                          onChange={(e) => {
                            const selected = n.drafts?.find((d) => d.id === e.target.value)
                            edit(i, { draft_id: selected?.id, channel: selected?.channel ?? p.channel })
                          }}
                        >
                          <option value="">母稿</option>
                          {n.drafts.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.channel} · {d.title}
                            </option>
                          ))}
                          {p.draft_id && !draft && <option value={p.draft_id}>历史版本</option>}
                        </select>
                      </label>
                    )}
                    <label>
                      平台
                      <input
                        maxLength={40}
                        readOnly={locked}
                        placeholder="抖音、小红书等"
                        value={p.channel}
                        onChange={(e) => edit(i, { channel: e.target.value })}
                      />
                    </label>
                    <label>
                      账号
                      <input
                        maxLength={100}
                        value={p.account ?? ''}
                        placeholder="选填"
                        onChange={(e) => edit(i, { account: e.target.value })}
                      />
                    </label>
                    <label>
                      发布日期
                      <input
                        type="date"
                        value={p.date}
                        max={status === 'published' ? today() : undefined}
                        onChange={(e) => edit(i, { date: e.target.value })}
                      />
                    </label>
                    <label>
                      发布时间
                      <input
                        type="time"
                        value={p.time ?? ''}
                        onChange={(e) => edit(i, { time: e.target.value })}
                      />
                    </label>
                    <label>
                      平台粉丝数
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={p.followers ?? ''}
                        placeholder="选填"
                        onChange={(e) =>
                          edit(i, { followers: e.target.value === '' ? undefined : e.target.valueAsNumber })
                        }
                      />
                    </label>
                    <label>
                      作品链接
                      <input
                        type="url"
                        value={p.url ?? ''}
                        placeholder="选填"
                        onChange={(e) => edit(i, { url: e.target.value.trim() })}
                      />
                    </label>
                  </div>
                </div>
                {status === 'published' && (
                  <small>
                    {p.snapshot?.legacy
                      ? '历史共用稿'
                      : p.snapshot
                        ? '本次发布已保留独立定稿'
                        : '保存时将保留这次发布的定稿'}{' '}
                    · 正文修改请另建发布记录。
                  </small>
                )}
                {space.modules.includes('tasks') && (
                  <div className="pub-task row wrap">
                    <select
                      aria-label={'关联发布任务 · ' + p.channel}
                      value={p.task_id ?? ''}
                      onChange={(e) => edit(i, { task_id: e.target.value || undefined })}
                    >
                      <option value="">不关联发布任务</option>
                      {tasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                      {p.task_id && !task && <option value={p.task_id}>原任务已不可用</option>}
                    </select>
                    {!task && status === 'planned' && (
                      <button
                        type="button"
                        className="link"
                        disabled={!validDay(p.date) || !p.channel.trim()}
                        onClick={() => {
                          const item = {
                            ...newTask('发布 · ' + p.channel.trim() + ' · ' + title, p.date),
                            space_id: space.id,
                            project_id: n.project_id || null,
                          }
                          edit(i, { task_id: item.id }, [item])
                        }}
                      >
                        按排期建任务
                      </button>
                    )}
                    {task &&
                      (task.status === 'completed' ? (
                        <span>发布任务已完成</span>
                      ) : status === 'published' ? (
                        <button type="button" className="link" onClick={() => edit(i, {}, [toggle(task)])}>
                          同时完成发布任务
                        </button>
                      ) : (
                        <small>任务日期 {task.planned_date || '尚未安排'} · 改期请到任务中调整</small>
                      ))}
                  </div>
                )}
              </>
            )}
          </article>
        )
      })}
      {error && (
        <div role="alert" className="warning">
          {error}
        </div>
      )}
      {!!posts.length && (
        <small>
          保存记录后生效。第一次有效发布增加 1 篇作品，其他平台只增加发布次数。确认前请核对实际时间。
        </small>
      )}
    </div>
  )
}
