import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, PencilLine, Plus, Undo2 } from 'lucide-react'
import { useLife } from '../life'
import { active, today } from '../model'
import { useAction } from '../ui'
import { newNote, noteLines, searchNotes, writeSpaceNote } from './data'
import { NoteDetail } from './Notebook'
import { PageToolbar } from '../PageLayout'
import { RecordEmpty, RecordSearch, RecordTypes } from './RecordControls'
import { ReleaseBoard } from './publishing/Publish'
import { publicationEdits } from './publishing/rules'
import { StudioAI } from './StudioAI'
import { StudioEditor } from './StudioEditor'
import { isWork, pageFor, studioLinks, studioPages, studioRef, workEntries, type StudioPage } from './studio'
import type { Space, SpaceNote, StudioRecovery } from './types'
import './studio.css'

type Edit = { note: SpaceNote; recovery?: StudioRecovery; draft?: string }
const filters: Record<StudioPage, string[]> = {
  灵感库: ['全部', '未整理', '已引用', '观点', '收藏', '已归档'],
  选题与写作: ['全部', '选题', '稿件', '独立稿件', '已归档'],
  素材库: ['全部', '待归类', '已复用', '来源待核', '已归档'],
  发布与复盘: [],
}
const types: Record<StudioPage, string> = {
  灵感库: '灵感',
  选题与写作: '选题',
  素材库: '素材',
  发布与复盘: '灵感',
}

export function Studio({ space }: { space: Space }) {
  const { date, focusId, save, records } = useLife()
  const { busy, run, error } = useAction()
  const notes = useMemo(() => searchNotes(space.entries ?? [], '', ''), [space.entries])
  const links = useMemo(() => studioLinks(notes), [notes])
  const [page, setPage] = useState<StudioPage>(() =>
    notes.some((n) => n.posts?.length)
      ? '发布与复盘'
      : !notes.length || notes.some((n) => n.type === '灵感' && !n.shelved)
        ? '灵感库'
        : pageFor(notes[0]),
  )
  const [kind, filter] = useState('全部')
  const [topic, setTopic] = useState('')
  const [search, setSearch] = useState('')
  const [selected, choose] = useState<string[]>([])
  const [editing, setEdit] = useState<Edit>()
  const [detail, open] = useState('')
  const [limit, more] = useState(30)
  const [trash, toggleTrash] = useState(false)
  const deleted = space.entries?.filter((n) => n.deleted_at) ?? []
  const selectedIds = new Set(selected)
  const chosen = notes.filter((n) => selectedIds.has(n.id))
  const editor = (n: SpaceNote, draft?: string) => {
    const recovery = space.recoveries?.find((r) => r.note.id === n.id)
    setEdit({ note: recovery?.note ?? n, draft, recovery })
  }
  const create = (type: string, fields: Partial<SpaceNote> = {}) =>
    editor({ ...newNote(type, date), ...fields })
  function navigate(page: StudioPage, id = '') {
    setPage(page)
    filter('全部')
    setTopic('')
    open(id)
    setSearch('')
    more(30)
    choose([])
  }
  function select(n: SpaceNote) {
    navigate(isWork(n) ? '选题与写作' : pageFor(n), n.id)
    if (n.shelved) filter('已归档')
  }
  useEffect(() => {
    if (!focusId) return
    const [action, id, draft] = focusId.split(':')
    if (action === 'new' && id === '灵感') {
      create('灵感')
      return
    }
    const n = notes.find((t) => t.id === (action === 'draft' ? id : focusId))
    if (!n) return
    if (action !== 'draft' && n.posts?.length) navigate('发布与复盘')
    else select(n)
    if (action === 'draft') editor(n, draft ?? n.active_draft ?? '')
  }, [focusId])
  useEffect(() => {
    if (detail) document.getElementById('sp-note-' + detail)?.scrollIntoView({ block: 'nearest' })
  }, [detail])
  const newFrom = (type: '观点' | '选题', body = '') =>
    create(type, {
      refs: chosen.map((n) => studioRef(n)),
      body,
      title: body.trim().split('\n')[0].slice(0, 80),
    })
  const filtered = searchNotes(notes, search, '').filter((n) => {
    if (page === '灵感库' && !['灵感', '观点'].includes(n.type)) return false
    if (
      page === '素材库' &&
      (n.type !== '素材' || (topic && n.topic_id !== topic && !links.get(n.id)?.has(topic)))
    )
      return false
    if (page === '选题与写作' && n.type !== '选题' && !isWork(n)) return false
    if (kind === '已归档') return n.shelved
    if (n.shelved) return false
    switch (kind) {
      case '全部':
        return true
      case '收藏':
        return n.favorite
      case '未整理':
        return !links.has(n.id) && n.type === '灵感'
      case '已引用':
        return links.has(n.id)
      case '稿件':
        return isWork(n)
      case '独立稿件':
        return isWork(n) && !n.topic_id
      case '待归类':
        return !n.topic_id
      case '已复用':
        return links.has(n.id)
      case '来源待核':
        return !n.verified
      default:
        return kind === n.type
    }
  })
  const latest = notes
    .filter((n) => isWork(n) && !n.shelved)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]
  const planned = notes.filter(
    (n) =>
      !n.shelved &&
      n.posts?.some(
        (p) => p.date === today() && (p.status === 'planned' || (!p.status && n.type === '待发布')),
      ),
  )
  const visible = filtered.slice(0, Math.max(limit, filtered.findIndex((n) => n.id === detail) + 1))
  const pageIsIdeas = page === '灵感库'
  const pageIsPublish = page === '发布与复盘'
  const addType = kind === '观点' ? '观点' : kind.includes('稿件') ? '稿件' : types[page]
  const hasFilter = Boolean(search || kind !== '全部' || topic)
  const outsideFilter =
    chosen.length && hasFilter ? chosen.length - filtered.filter((n) => selectedIds.has(n.id)).length : 0
  return (
    <section className="stack studio card" aria-label="个人创作">
      <PageToolbar
        className="studio-toolbar"
        start={
          <div className="studio-pages row wrap" role="group" aria-label="创作视图">
            {studioPages.map((label) => (
              <button key={label} aria-pressed={page === label} onClick={() => navigate(label)}>
                {label}
              </button>
            ))}
          </div>
        }
        end={
          <>
            {addType !== '稿件' && (
              <button
                className="btn"
                title={'新增' + addType}
                onClick={() => create(addType, topic && addType === '素材' ? { topic_id: topic } : {})}
              >
                <Plus />
                新增记录
              </button>
            )}
            <button className="btn primary" onClick={() => create('稿件')}>
              <PencilLine />
              写稿
            </button>
          </>
        }
      />
      {space.recoveries
        ?.filter((r) => r.note.id !== editing?.note.id)
        .map((r) => (
          <div className="hint between wrap" key={r.note.id}>
            <span>
              自动保存 · {r.note.title || '未命名' + r.note.type}　{r.saved_at.slice(0, 16).replace('T', ' ')}
            </span>
            <button className="link" onClick={() => setEdit({ note: r.note, recovery: r })}>
              恢复草稿
            </button>
          </div>
        ))}
      {!pageIsPublish && (
        <PageToolbar
          className="studio-filter"
          start={
            <RecordTypes
              types={filters[page]}
              value={kind}
              onChange={(type) => {
                filter(type)
                more(30)
              }}
            />
          }
          end={
            <>
              {page === '素材库' && (
                <select aria-label="按选题查看素材" value={topic} onChange={(e) => setTopic(e.target.value)}>
                  <option value="">所有选题</option>
                  {notes
                    .filter((n) => n.type === '选题')
                    .map((n) => (
                      <option value={n.id} key={n.id}>
                        {n.title}
                      </option>
                    ))}
                </select>
              )}
              <RecordSearch
                value={search}
                onChange={(query) => {
                  setSearch(query)
                  more(30)
                }}
              />
            </>
          }
        />
      )}
      {!chosen.length &&
        (latest || (planned.length > 0 && !pageIsPublish) || (pageIsIdeas && !!visible.length)) && (
          <div className="row wrap studio-resume">
            {pageIsIdeas && !!visible.length && <small>勾选记录，可提炼观点或创建选题。</small>}
            {latest && (
              <button className="link" onClick={() => editor(latest, latest.active_draft ?? '')}>
                <PencilLine size={15} />
                继续写
                <span className="ellipsis" title={latest.title}>
                  {latest.title}
                </span>
              </button>
            )}
            {planned.length > 0 && !pageIsPublish && (
              <button className="link" onClick={() => navigate('发布与复盘')}>
                今天要发 {planned.length} 篇 <ArrowRight size={15} />
              </button>
            )}
          </div>
        )}
      {pageIsIdeas && !!chosen.length && (
        <div className="studio-actions row wrap">
          <span role="status">
            已选 {chosen.length} 条{outsideFilter > 0 && `，含筛选外 ${outsideFilter} 条`}
          </span>
          <button className="btn" onClick={() => newFrom('观点')}>
            提炼观点
          </button>
          <button className="btn" onClick={() => newFrom('选题')}>
            直接建选题
          </button>
          <StudioAI
            stage="ideas"
            sources={chosen.map((n) => ({
              id: n.id,
              label: n.title,
              text: [n.title, n.body].join('\n'),
            }))}
            onAccept={(text) => newFrom('观点', text)}
            acceptLabel="用建议新建观点"
          />
          <button className="link" onClick={() => choose([])}>
            清空选择
          </button>
        </div>
      )}
      {pageIsPublish ? (
        <ReleaseBoard space={space} notes={notes} open={select} edit={editor} />
      ) : (
        <>
          {!visible.length && (
            <RecordEmpty
              hint={
                pageIsIdeas
                  ? '还没有灵感。随手记下一个问题，以后再整理。'
                  : page === '素材库'
                    ? '保存摘录、链接或文件位置，随时归到选题下。'
                    : '可以直接写稿，也可以先想清楚读者和问题。'
              }
              clear={
                hasFilter
                  ? () => {
                      filter('全部')
                      setTopic('')
                      setSearch('')
                      more(30)
                    }
                  : undefined
              }
            />
          )}
          {!!visible.length && (
            <div>
              {visible.map((n) => {
                const used = Array.from(links.get(n.id)?.values() ?? [])
                const parent = notes.find((t) => t.id === n.topic_id)
                const status =
                  n.type === '素材'
                    ? (parent?.title ?? '待归类')
                    : isWork(n)
                      ? [parent?.title ?? '独立稿件', ...(n.drafts ?? []).map((d) => d.channel)].join(' · ')
                      : ''
                return (
                  <article className="sp-note" id={'sp-note-' + n.id} key={n.id}>
                    <div className="between">
                      {pageIsIdeas && (
                        <input
                          type="checkbox"
                          aria-label={'选择' + n.title}
                          title="勾选后可提炼观点或创建选题"
                          checked={selectedIds.has(n.id)}
                          onChange={(e) =>
                            choose(
                              e.target.checked ? [...selected, n.id] : selected.filter((id) => id !== n.id),
                            )
                          }
                        />
                      )}
                      <button
                        className="studio-title"
                        aria-expanded={detail === n.id}
                        onClick={() => open(detail === n.id ? '' : n.id)}
                      >
                        <span className="badge">{n.type}</span>
                        <div>
                          <b>
                            {n.favorite ? '★ ' : ''}
                            {n.title}
                          </b>
                          <small>
                            {[
                              n.date,
                              status,
                              used.length
                                ? (n.type === '选题' ? '关联 ' : '被引用 ') + used.length + ' 条'
                                : '',
                              noteLines(n),
                            ]
                              .filter(Boolean)
                              .join('　')}
                          </small>
                        </div>
                      </button>
                      {n.type === '选题' && (
                        <button
                          className="link"
                          onClick={() => create('稿件', { topic_id: n.id, title: n.title })}
                        >
                          开始写
                        </button>
                      )}
                      <button
                        className="link"
                        aria-label={'编辑' + n.title}
                        onClick={() => editor(n, isWork(n) ? (n.active_draft ?? '') : undefined)}
                      >
                        编辑
                      </button>
                    </div>
                    {detail === n.id && (
                      <>
                        <NoteDetail
                          n={{ ...n, linked_entries: workEntries(n) }}
                          space={space}
                          select={select}
                        />
                        <div className="studio-detail">
                          {n.type === '选题' && (
                            <>
                              <p>
                                {[n.audience, n.thesis, n.gaps && '还差 · ' + n.gaps]
                                  .filter(Boolean)
                                  .join('　')}
                              </p>
                              <div className="row wrap">
                                <button className="link" onClick={() => create('素材', { topic_id: n.id })}>
                                  为选题加素材
                                </button>
                                {space.modules.includes('tasks') && (
                                  <button
                                    className="link"
                                    onClick={() => editor(n, isWork(n) ? (n.active_draft ?? '') : undefined)}
                                  >
                                    编辑选题与任务
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                          {parent && (
                            <button className="link" onClick={() => select(parent)}>
                              主选题 · {parent.title}
                            </button>
                          )}
                          {n.source_id &&
                            notes
                              .filter((source) => source.id === n.source_id)
                              .map((source) => (
                                <button key={source.id} className="link" onClick={() => select(source)}>
                                  回到来源 · {source.title}
                                </button>
                              ))}
                          {n.refs?.map((r) => {
                            const source = notes.find((t) => t.id === r.id)
                            return (
                              <details key={r.id}>
                                <summary>
                                  {r.role || '引用'} · {r.title}
                                  {source && (source.title !== r.title || source.body !== r.body)
                                    ? '（有更新）'
                                    : ''}
                                </summary>
                                <p>{r.body}</p>
                                <p>{r.note}</p>
                                {source && (
                                  <button className="link" onClick={() => select(source)}>
                                    查看原记录
                                  </button>
                                )}
                              </details>
                            )
                          })}
                          {n.drafts?.map((d) => (
                            <button className="link" key={d.id} onClick={() => editor(n, d.id)}>
                              {d.channel} · {d.title}　{d.finalized_at ? '已定稿' : '草稿'}
                            </button>
                          ))}
                          {used.map(({ n: other, labels }) => (
                            <button className="link" key={other.id} onClick={() => select(other)}>
                              {[...labels].join('、')} · {other.title}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </article>
                )
              })}
            </div>
          )}
          {visible.length < filtered.length && (
            <button className="link" onClick={() => more(visible.length + 30)}>
              查看更多 · 剩余 {filtered.length - visible.length} 条
            </button>
          )}
        </>
      )}
      {!!deleted.length && (
        <div className="stack">
          <button className="link" onClick={() => toggleTrash(!trash)}>
            已移除 · {deleted.length}
          </button>
          {trash &&
            deleted.map((n) => (
              <div className="between" key={n.id}>
                {n.title}
                <button
                  className="link"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const restored = {
                        ...n,
                        deleted_at: null,
                        topic_id: notes.some((t) => t.id === n.topic_id) ? n.topic_id : undefined,
                      }
                      await save(
                        writeSpaceNote(space, restored),
                        ...publicationEdits(active(records, 'goal'), restored, n),
                      )
                      navigate(pageFor(restored))
                    })
                  }
                >
                  <Undo2 />
                  恢复
                </button>
              </div>
            ))}
        </div>
      )}
      {error}
      {editing && (
        <StudioEditor
          key={editing.note.id}
          space={space}
          initial={editing.note}
          recovery={editing.recovery}
          draft={editing.draft}
          close={(n) => {
            setEdit(undefined)
            if (n && !n.deleted_at) {
              if (pageFor(n) === '发布与复盘') navigate('发布与复盘')
              else select(n)
            }
          }}
        />
      )}
    </section>
  )
}
