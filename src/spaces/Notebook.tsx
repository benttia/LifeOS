import { useEffect, useState } from 'react'
import { ChevronRight, Plus, Undo2 } from 'lucide-react'
import { duration, today } from '../model'
import { useLife } from '../life'
import { useAction } from '../ui'
import {
  answers,
  associatedEntries,
  newNote,
  noteLines,
  searchNotes,
  spaceTotals,
  variants,
  writeSpaceNote,
} from './data'
import type { Space, SpaceNote } from './types'
import { NoteEditor } from './NoteEditor'
import { PageToolbar } from '../PageLayout'
import { RecordEmpty, RecordSearch, RecordTypes } from './RecordControls'

function Exam({ notes }: { notes: SpaceNote[] }) {
  const rows = answers(notes)
  const next = notes.filter((n) => n.type === '考试' && n.date >= today()).at(-1)
  const elapsed = notes
    .filter((n) => n.type === '练习' || n.type === '模拟考试')
    .reduce((a, n) => a + (n.minutes || 0), 0)
  return (
    <div className="stack">
      <div className="between wrap">
        <h2>复习表现</h2>
        <small>
          练习与模拟用时 {duration(elapsed)} · 错题 {notes.filter((n) => n.type === '错题').length} 条
        </small>
      </div>
      {next && (
        <div className="hint">
          下一场考试　{next.date}　{next.title}
        </div>
      )}
      {rows.length ? (
        <>
          <small className="muted">按答对比例从低到高排列，各科目以实际记录题量统计。</small>
          <div className="sp-score">
            {rows.map((r) => (
              <div key={r.title}>
                <b>{r.title}</b>
                <progress max={100} value={r.rate} />
                <span>
                  {r.correct} / {r.total} 题 · {r.rate}%
                </span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="muted">记录练习题量和答对题数后，可在这里找出需要加强的模块。</p>
      )}
    </div>
  )
}
function Wellness({ notes }: { notes: SpaceNote[] }) {
  const pics = notes.filter((n) => n.photo?.startsWith('data:image/jpeg;base64,'))
  const [left, selectLeft] = useState('')
  const [right, selectRight] = useState('')
  const [visible, show] = useState(false)
  const rows = notes.filter((n) => n.type === '身体记录')
  return (
    <div className="stack">
      <div className="between wrap">
        <h2>身体变化</h2>
        <small>
          运动累计 {duration(notes.reduce((sum, n) => sum + (n.type === '运动' ? (n.minutes ?? 0) : 0), 0))}
        </small>
      </div>
      <div className="sp-measures">
        {(['weight', 'waist', 'hip'] as const).map((key, i) => {
          const sequence = rows.filter((n) => n[key] != null).reverse()
          const current = sequence.at(-1)?.[key]
          const difference = Number(((current ?? 0) - (sequence[0]?.[key] ?? 0)).toFixed(2))
          const values = sequence.slice(-12).map((r) => r[key]!)
          const low = Math.min(...values),
            high = Math.max(...values)
          return (
            <div key={key}>
              <small>{['体重 kg', '腰围 cm', '臀围 cm'][i]}</small>
              <h2>{current ?? '—'}</h2>
              {values.length > 1 ? (
                <>
                  <div className="sp-bars">
                    {values.map((value, j) => (
                      <span
                        key={j}
                        style={{
                          height: (high === low ? 60 : 20 + (80 * (value - low)) / (high - low)) + '%',
                        }}
                        title={sequence.slice(-12)[j].date + ' · ' + value}
                      />
                    ))}
                  </div>
                  <small>
                    较首次 {difference > 0 ? '+' : ''}
                    {difference}
                  </small>
                </>
              ) : (
                <small>{current == null ? '待测量' : '首次测量'}</small>
              )}
            </div>
          )
        })}
      </div>
      {!!pics.length && (
        <>
          <button className="link" onClick={() => show(!visible)}>
            {visible ? '收起阶段照片' : '选择照片对比'}
          </button>
          {visible && (
            <div className="sp-compare">
              {[left, right].map((id, index) => {
                const n = pics.find((p) => p.id === id) ?? pics[index ? 0 : pics.length - 1]
                return (
                  <div key={index}>
                    <select
                      aria-label={index ? '对比照片二' : '对比照片一'}
                      value={n.id}
                      onChange={(e) => (index ? selectRight : selectLeft)(e.target.value)}
                    >
                      {pics.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.date} · {p.stage || p.title}
                        </option>
                      ))}
                    </select>
                    <img src={n.photo} alt={n.title} />
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
export function NoteDetail({
  n,
  space,
  select,
}: {
  n: SpaceNote
  space: Space
  select: (n: SpaceNote) => void
}) {
  const { records, navigate } = useLife()
  const source = records.find((r) => r.id === n.source_id && !r.deleted_at)
  const related =
    space.entries?.filter((t) => !t.deleted_at && (n.related?.includes(t.id) || t.related?.includes(n.id))) ??
    []
  const sum =
    n.project_id && space.modules.includes('projects') ? spaceTotals(records, space, n.project_id) : null
  const attached = n.linked_entries?.length
    ? associatedEntries(records, space).filter((entry) => n.linked_entries?.includes(entry.id))
    : []
  const totals = (type: string) =>
    attached.filter((e) => e.type === type).reduce((sum, e) => sum + e.value, 0)
  return (
    <div className="sp-detail">
      {n.body && <p>{n.body}</p>}
      {attached.length > 0 && (
        <>
          <div className="row wrap">
            <small>本条记录</small>
            {attached.some((e) => e.type === '任务') && (
              <span>
                完成 {totals('任务')} / {attached.filter((e) => e.type === '任务').length} 件
              </span>
            )}
            {attached.some((e) => e.type === '用时') && <span>用时 {duration(totals('用时'))}</span>}
            {attached.some((e) => e.type === '支出') && (
              <span>净支出 ¥{(totals('支出') / 100).toFixed(2)}</span>
            )}
          </div>
          <small>{attached.map((e) => e.name).join(' · ')}</small>
        </>
      )}
      {n.posts?.map(
        (p, i) =>
          p.url && (
            <p key={i}>
              {p.channel}　{p.url}
            </p>
          ),
      )}
      {sum && (
        <div className="row wrap">
          <small>项目累计</small>
          {space.modules.includes('time') && <span>{duration(sum.minutes)}</span>}
          {space.modules.includes('money') && <span>净支出 ¥{(sum.expense / 100).toFixed(2)}</span>}
        </div>
      )}
      {source?.kind === 'journal' && space.modules.includes('journal') && (
        <button className="link" onClick={() => navigate('journal', '', source.id)}>
          打开原日记
          <ChevronRight />
        </button>
      )}
      {source?.kind === 'project' && space.modules.includes('projects') && (
        <button className="link" onClick={() => navigate('projects', '', source.id)}>
          打开原项目
          <ChevronRight />
        </button>
      )}
      {!!related.length && (
        <div className="row wrap">
          <small>关联卡片</small>
          {related.map((t) => (
            <button key={t.id} className="link" onClick={() => select(t)}>
              {t.title}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
export function Notebook({ space }: { space: Space }) {
  const { date, focusId, save } = useLife()
  const v = space.variant!
  const def = variants[v]
  const [kind, setKind] = useState('')
  const [search, setSearch] = useState('')
  const [editing, edit] = useState<SpaceNote>()
  const [detail, open] = useState(focusId)
  const [trash, toggleTrash] = useState(false)
  const { busy, run, error } = useAction()
  const notes = searchNotes(space.entries ?? [], '', '')
  const filtered = searchNotes(notes, search, kind)
  const deleted = space.entries?.filter((n) => n.deleted_at) ?? []
  const select = (n: SpaceNote) => {
    setKind('')
    setSearch('')
    open(n.id)
  }
  useEffect(() => {
    if (focusId) {
      open(focusId)
      setKind('')
      setSearch('')
    }
  }, [focusId])
  useEffect(() => {
    if (detail) document.getElementById('sp-note-' + detail)?.scrollIntoView({ block: 'nearest' })
  }, [detail])
  const restore = (n: SpaceNote) =>
    run(async () => {
      const restored = { ...n, deleted_at: null }
      await save(writeSpaceNote(space, restored))
    })
  return (
    <>
      {v !== 'archive' && notes.length > 0 && (
        <section className="sp-section card">
          {v === 'exam' ? <Exam notes={notes} /> : <Wellness notes={notes} />}
        </section>
      )}
      <section className="sp-section card stack">
        <PageToolbar
          className="sp-records-toolbar"
          start={
            <>
              <h2>
                {
                  {
                    creator: '内容管理',
                    exam: '备考记录',
                    wellness: '训练与养护',
                    archive: '知识卡片',
                    custom: '',
                  }[v]
                }
              </h2>
              <RecordTypes types={['', ...def.types]} value={kind} onChange={setKind} />
            </>
          }
          end={
            <>
              <RecordSearch value={search} onChange={setSearch} />
              <button className="btn primary" onClick={() => edit(newNote(kind || def.types[0], date))}>
                <Plus />
                {v === 'archive' ? '新增卡片' : '新增记录'}
              </button>
            </>
          }
        />
        {!filtered.length ? (
          <RecordEmpty
            hint={def.hint}
            clear={
              search || kind
                ? () => {
                    setKind('')
                    setSearch('')
                  }
                : undefined
            }
          />
        ) : (
          <div>
            {filtered.map((n) => (
              <article key={n.id} className="sp-note" id={'sp-note-' + n.id}>
                <div className="between">
                  <button aria-expanded={detail === n.id} onClick={() => open(n.id === detail ? '' : n.id)}>
                    <span className="badge">{n.type}</span>
                    <div>
                      <b>{n.title}</b>
                      <small>
                        {n.date}　{noteLines(n)}
                      </small>
                    </div>
                  </button>
                  <button className="link" aria-label={'编辑' + n.title} onClick={() => edit(n)}>
                    编辑
                  </button>
                </div>
                {detail === n.id && <NoteDetail n={n} space={space} select={select} />}
              </article>
            ))}
          </div>
        )}
        {!!deleted.length && (
          <div className="stack">
            <button className="link" onClick={() => toggleTrash(!trash)}>
              已移除 · {deleted.length}
            </button>
            {trash &&
              deleted.map((n) => (
                <div className="between" key={n.id}>
                  <span>{n.title}</span>
                  <button disabled={busy} className="link" onClick={() => void restore(n)}>
                    <Undo2 />
                    恢复
                  </button>
                </div>
              ))}
          </div>
        )}
        {error}
      </section>
      {editing && <NoteEditor initial={editing} space={space} close={() => edit(undefined)} />}
    </>
  )
}
