import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, Moon, PenLine } from 'lucide-react'
import { useLife } from '../life'
import { PageToolbar } from '../PageLayout'
import { active, duration, hm, md, now, period, today, type Transaction } from '../model'
import { occurredDay, posted, totals, yuan } from '../money/finance'
import { timeReport } from '../time'
import { DateNav, useAction } from '../ui'
import { blankJournal, habitState, reviewableAgenda, tagList } from './rules'
import { SearchBox, SpaceField } from './shared'
import { journalPageSize, journalView } from './journalView'
import type { Journal } from './types'

const prompts = [
  '今天发生了什么？',
  '我今天的情绪、能量和身体感受如何？',
  '今天最值得肯定的一件事是什么？',
  '什么事情让我卡住或被触发？我真正需要的是什么？',
  '我今天有什么反思、收获，或想分享的观点？',
  '明天最重要的调整是什么？',
  '自由书写',
]
export function ledgerKey(records: Transaction[]) {
  // Local change indicator only. Keep transaction details out of settings.
  const summary = records
    .map((t) => JSON.stringify(Object.entries(t).sort(([a], [b]) => a.localeCompare(b))))
    .sort()
    .join('\n')
  let marker = 2166136261
  for (let i = 0; i < summary.length; i++) marker = Math.imul(marker ^ summary.charCodeAt(i), 16777619)
  return records.length + '-' + (marker >>> 0).toString(16)
}
function useSummary() {
  const { date, records, items, spaceId, clock } = useLife()
  const space = active(records, 'space').find((s) => s.id === spaceId)
  const includes = (module: string) => !space || space.modules.includes(module)
  const projects = active(records, 'project')
    .filter((p) => p.space_id === spaceId)
    .map((p) => p.title)
  const visible = (v: { space_id?: string | null; project_id?: string | null }) =>
    !spaceId || v.space_id === spaceId || (!v.space_id && projects.includes(v.project_id || ''))
  const report = timeReport(active(records, 'session'), items, period(date, 'day'))
  const time = {
    actual: report.rows.reduce((sum, r) => sum + (visible(r.record) ? r.minutes : 0), 0),
    missing: report.missing.filter((a) => reviewableAgenda(a, records, clock)),
  }
  const spending = active(records, 'transaction').filter(
    (t) => visible(t) && posted(t) && occurredDay(t) === date,
  )
  const money = totals(spending)
  const habits = active(records, 'habit').filter((h) => visible(h) && habitState(h, date) === 'completed')
  return { time, spending, money, habits, includes }
}
function DaySummary() {
  const { time, money, habits, includes } = useSummary()
  if (!['time', 'money', 'habits'].some(includes)) return null
  return (
    <div className="dy-stats dy-summary">
      {includes('time') && (
        <span>
          实际投入<b>{time.actual ? duration(time.actual) : '未记录'}</b>
        </span>
      )}
      {includes('money') && (
        <span>
          当日净支出<b>{money.count ? yuan(money.net) : '未记账'}</b>
        </span>
      )}
      {includes('habits') && (
        <span>
          习惯达标<b>{habits.length ? habits.length + ' 项' : '暂无达标记录'}</b>
        </span>
      )}
    </div>
  )
}
function sameJournal(a?: Journal, b?: Journal) {
  // The backend may reorder YAML keys between saving and reloading.
  const content = (row?: Journal) =>
    row && JSON.stringify(Object.entries(row).sort(([a], [b]) => a.localeCompare(b)))
  return a === b || content(a) === content(b)
}
function JournalEditor({
  record,
  nextDraft,
  selected,
}: {
  record: Journal | undefined
  nextDraft?: Journal
  selected: boolean
}) {
  const { date, setDate, spaceId, save, notify, busy } = useLife()
  const [draft, setDraft] = useState(() => record || blankJournal(date, spaceId))
  const [tagString, setTagString] = useState(draft.tags.join('，'))
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [writing, setWriting] = useState(false)
  const [editing, setEditing] = useState(() => draft.status !== 'completed')
  const source = useRef(record)
  const body = useRef<HTMLTextAreaElement>(null)
  // Focus only when a draft opens, never when a search or filter changes in place.
  const openedFromDrafts = useRef(selected)
  useLayoutEffect(() => {
    const input = body.current
    if (!input || !openedFromDrafts.current) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [])
  const revision = useRef(0)
  const ime = useRef(false)
  const pending = useRef(false)
  const afterSave = useRef<(() => void) | undefined>(undefined)
  const advance = useRef<{ saved: Journal; target: string } | undefined>(undefined)
  const changedOutside = dirty && !sameJournal(source.current, record) && !pending.current
  function change(patch: Partial<Journal>) {
    // Typing while a save is in flight cancels the earlier request to leave.
    advance.current = undefined
    afterSave.current = undefined
    setDraft((v) => ({ ...v, ...patch, status: 'draft' }))
    revision.current++
    setDirty(true)
    setError('')
  }
  function revert() {
    afterSave.current = undefined
    source.current = record
    setDraft(record || blankJournal(date, spaceId))
    setTagString(record?.tags.join('，') || '')
    setEditing(record?.status !== 'completed')
    setError('')
    setDirty(false)
  }
  useEffect(() => {
    if (!dirty && !pending.current && !sameJournal(source.current, record)) revert()
  }, [record, dirty, writing])
  async function write(status: Journal['status'], manual = true, target?: string) {
    if (pending.current || busy || changedOutside || ime.current) return
    pending.current = true
    setWriting(true)
    const sequence = revision.current
    try {
      const next = { ...draft, updated_at: now(), status, tags: tagList(tagString) }
      await save(next)
      source.current = next
      if (sequence === revision.current) {
        setDraft(next)
        setDirty(false)
        if (status === 'completed') {
          setEditing(false)
          if (target) advance.current = { saved: next, target }
        }
      }
      if (manual) notify(status === 'completed' ? '日记已完成' : '草稿已保存')
      setError('')
    } catch (e) {
      afterSave.current = undefined
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      pending.current = false
      setWriting(false)
    }
  }
  useEffect(() => {
    if (!dirty || writing || busy || error || changedOutside) return
    const timeout = window.setTimeout(() => void write('draft', false), 850)
    return () => clearTimeout(timeout)
  }, [draft, tagString, dirty, writing, busy, error, changedOutside, record])
  // Bind to the committed editor state before the next click can leave the
  // completed page. A passive guard may still see an outdated pending save.
  useLayoutEffect(() => {
    function guard(e: Event) {
      // The native write may have resolved one render before the editor
      // reflects the result. Queue navigation through that gap as well.
      const saving = pending.current || writing
      if (dirty || saving) {
        e.preventDefault()
        if (e.type === 'lifeos:leave') {
          if (error || changedOutside || ime.current || (busy && !saving)) {
            afterSave.current = undefined
            notify('日记仍有待保存的修改，请先确认保存。')
            return
          }
          const resume = (e as CustomEvent).detail
          if (typeof resume === 'function') afterSave.current = resume
          if (!saving) void write('draft')
        }
      }
    }
    window.addEventListener('lifeos:leave', guard)
    window.addEventListener('beforeunload', guard)
    return () => {
      window.removeEventListener('lifeos:leave', guard)
      window.removeEventListener('beforeunload', guard)
    }
  })
  useEffect(() => {
    // Wait for a clean render and its updated leave guard before retrying navigation.
    if (error) afterSave.current = undefined
    if (dirty || writing || busy || error) return
    const requested = advance.current
    advance.current = undefined
    if (afterSave.current) {
      const resume = afterSave.current
      afterSave.current = undefined
      resume()
    } else if (requested && nextDraft?.id === requested.target && sameJournal(requested.saved, record)) {
      // A conflict may have resolved to the external version. Only leave after verifying our write.
      setDate(nextDraft.date)
    }
  }, [dirty, writing, busy, error, nextDraft, record, setDate])
  function insert(text: string) {
    const node = body.current
    const begin = node?.selectionStart ?? draft.body.length
    const end = node?.selectionEnd ?? draft.body.length
    const before = draft.body.slice(0, begin),
      after = draft.body.slice(end)
    const prefix = before + (before && !before.endsWith('\n') ? '\n\n' : '') + '## ' + text + '\n'
    change({ body: prefix + draft.body.slice(begin, end) + after })
    window.requestAnimationFrame(() => {
      node?.focus()
      node?.setSelectionRange(prefix.length, prefix.length)
    })
  }
  return (
    <section className="card stack dy-journal">
      <div className="between wrap">
        <h2>
          <BookOpen />
          {md(date)}的日记
        </h2>
        <small className="muted" role="status">
          {writing
            ? '保存中…'
            : dirty
              ? '待保存'
              : record
                ? record.status === 'completed'
                  ? '已完成'
                  : '草稿已保存 · ' + hm(record.updated_at)
                : '每天一篇 · 自动保存'}
        </small>
      </div>
      <div className="between wrap dy-journal-summary">
        <DaySummary />
        {editing && (
          <details className="dy-prompts">
            <summary>添加写作提示</summary>
            {prompts.map((text) => (
              <button key={text} className="link" onClick={() => insert(text)}>
                <PenLine />
                {text}
              </button>
            ))}
          </details>
        )}
      </div>
      {editing ? (
        <div className="fields dy-fields">
          <textarea
            ref={body}
            rows={8}
            aria-label="日记正文"
            value={draft.body}
            className="dy-page"
            placeholder="今天想留下什么？"
            onCompositionStart={() => {
              afterSave.current = undefined
              ime.current = true
            }}
            onCompositionEnd={(e) => {
              ime.current = false
              change({ body: e.currentTarget.value })
            }}
            onChange={(e) => change({ body: e.target.value })}
          />
          <small className="muted">{draft.body.trim().length} 字 · 支持 Markdown</small>
          <div className="dy-journal-tools">
            {(['mood', 'energy'] as const).map((k) => (
              <label key={k}>
                {k === 'mood' ? '心情' : '精力'}
                <select
                  value={draft[k] ?? ''}
                  onChange={(e) => change({ [k]: e.target.value ? Number(e.target.value) : null })}
                >
                  <option value="">未选择</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option value={n} key={n}>
                      {n} / 5
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              标签
              <input
                aria-label="日记标签"
                maxLength={200}
                value={tagString}
                placeholder="用逗号分隔"
                onChange={(e) => {
                  setTagString(e.target.value)
                  change({})
                }}
              />
            </label>
            <SpaceField
              module="journal"
              value={draft.space_id}
              onChange={(space_id) => change({ space_id })}
            />
          </div>

          {error && (
            <div role="alert" className="warning">
              {error}
            </div>
          )}
          {changedOutside && (
            <div className="warning">正文已从资料库更新，请先保留正在编辑的内容，再重新读取。</div>
          )}
          <div className="row wrap dy-journal-actions">
            {changedOutside ? (
              <button className="link" onClick={revert}>
                使用资料库版本
              </button>
            ) : (
              <button className="btn" disabled={writing || busy} onClick={() => void write('draft')}>
                保存草稿
              </button>
            )}
            <div className="row wrap">
              <button
                className="btn primary"
                disabled={writing || busy || changedOutside}
                onClick={() => void write('completed')}
              >
                <Check />
                完成日记
              </button>
              {selected && nextDraft && (
                <button
                  className="btn"
                  disabled={writing || busy || changedOutside}
                  onClick={() => void write('completed', true, nextDraft.id)}
                >
                  完成并继续 <ArrowRight />
                </button>
              )}
            </div>
          </div>
          {selected && nextDraft && <small className="muted">下一篇草稿 · {nextDraft.date}</small>}
        </div>
      ) : (
        <>
          {draft.mood || draft.energy || draft.tags.length ? (
            <div className="row wrap">
              {draft.mood && <span className="badge">心情 {draft.mood} / 5</span>}
              {draft.energy && <span className="badge">精力 {draft.energy} / 5</span>}
              {draft.tags.map((t) => (
                <span className="badge" key={t}>
                  #{t}
                </span>
              ))}
            </div>
          ) : null}
          <div className="dy-page">{draft.body || '今天没有写下正文。'}</div>
          <div className="between wrap">
            <small className="muted">
              更新于 {draft.updated_at.slice(0, 10)} {hm(draft.updated_at)}
            </small>
            <button className="btn" onClick={() => setEditing(true)}>
              <PenLine />
              继续编辑
            </button>
          </div>
        </>
      )}
    </section>
  )
}

function journalPreview(j: Journal, words: string[]) {
  const body = j.body.trim().replace(/^##\s*/, '')
  const tags = j.tags.map((t) => '#' + t).join(' · ')
  if (words.length) {
    for (const text of [body, tags, j.title]) {
      const lower = text.toLocaleLowerCase()
      const needle = words.find((word) => lower.includes(word))
      if (!needle) continue
      const i = lower.indexOf(needle)
      const start = text === tags && i < 12 ? 0 : Math.max(0, i - 4)
      return (
        <>
          {start > 0 && '…'}
          {text.slice(start, i)}
          <mark>{text.slice(i, i + needle.length)}</mark>
          {text.slice(i + needle.length, i + needle.length + 48)}
        </>
      )
    }
  }
  return (body || tags || '未填写正文').slice(0, 72)
}
export function JournalPage() {
  const { records, date, setDate, spaceId, navigate, save, notify } = useLife()
  const { run, error, busy } = useAction()
  const [query, setQuery] = useState('')
  const [month, setMonth] = useState('')
  const [status, setStatus] = useState('全部')
  const index = useRef<HTMLDivElement>(null)
  const [browsing, setBrowsing] = useState<number | null>(null)
  const journals = useMemo(() => active(records, 'journal'), [records])
  const record = journals.find((j) => j.date === date)
  const removed = records.find((r): r is Journal => r.kind === 'journal' && r.date === date && !!r.deleted_at)
  const scoped = useMemo(
    () => journals.filter((j) => !spaceId || j.space_id === spaceId),
    [journals, spaceId],
  )
  const months = [...new Set(scoped.map((j) => j.date.slice(0, 7)))].sort().reverse()
  const currentDay = today()
  const { words, counts, visible, selected, pages, next } = useMemo(
    () => journalView(scoped, date, currentDay, month, status, query),
    [scoped, date, currentDay, month, status, query],
  )
  useLayoutEffect(() => setBrowsing(null), [date, month, status, query])
  const page = Math.min(browsing ?? Math.floor(Math.max(0, selected) / journalPageSize), pages - 1)
  const shown = visible.slice(page * journalPageSize, (page + 1) * journalPageSize)
  useEffect(() => {
    const list = index.current
    if (!list) return
    const current = list.querySelector<HTMLElement>('[aria-current=date]')
    if (!current) {
      list.scrollTop = 0
      return
    }
    const dy = current.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (dy < 0 || dy + current.offsetHeight > list.clientHeight) list.scrollTop += dy
  }, [date, month, status, query, page, selected])
  return (
    <div className="dy stack dy-page-layout">
      <PageToolbar
        start={<DateNav date={date} setDate={setDate} />}
        end={
          <SearchBox
            hint="搜索日期、正文或标签"
            placeholder="搜索日期、正文或标签"
            value={query}
            change={setQuery}
          />
        }
      />
      <div className="dy-book" data-searching={query.trim() ? true : undefined}>
        {!record && removed ? (
          <section className="card stack">
            <h2>这一天的日记在回收站</h2>
            <p>同一日期保留一篇日记。恢复后，可以继续编辑原文。</p>
            <div>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await save({ ...removed, deleted_at: null, updated_at: now() })
                    notify('已恢复当天的日记')
                  })
                }
              >
                恢复这篇日记
              </button>
            </div>
            {error}
          </section>
        ) : spaceId && record && record.space_id !== spaceId ? (
          <section className="card stack">
            <h2>这一天已有一篇日记</h2>
            <p>可到日记与复盘中打开，或更改所属工作区。</p>
            <div>
              <button className="link" onClick={() => navigate('journal', '', record.id)}>
                查看当天日记
                <ArrowRight />
              </button>
            </div>
          </section>
        ) : (
          <JournalEditor
            key={date + '-' + spaceId}
            record={record}
            nextDraft={next}
            selected={status === '草稿' && selected >= 0}
          />
        )}
        <aside className="card stack dy-journal-index">
          <div className="between wrap">
            <h2>日记回顾</h2>
            {(months.length > 1 || month) && (
              <select
                className="dy-input"
                aria-label="日记回顾月份"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              >
                <option value="">全部月份</option>
                {months.map((m) => (
                  <option value={m} key={m}>
                    {m.slice(0, 4)}年{Number(m.slice(5))}月
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="seg wrap dy-journal-filters">
            {Object.entries(counts).map(([v, count]) => (
              <button key={v} aria-label={v} aria-pressed={status === v} onClick={() => setStatus(v)}>
                {v} {count}
              </button>
            ))}
          </div>
          {!visible.length && (
            <small className="muted">
              {query
                ? '没有匹配的日记'
                : status !== '全部' || month
                  ? '所选范围没有日记。'
                  : '写下第一篇后，可以按日期回看。'}
            </small>
          )}
          {pages > 1 && (
            <div className="between">
              <button
                className="icon-btn"
                aria-label="上一页日记"
                disabled={page === 0}
                onClick={() => setBrowsing(page - 1)}
              >
                <ChevronLeft />
              </button>
              <small className="muted">
                第 {page + 1} / {pages} 页
              </small>
              <button
                className="icon-btn"
                aria-label="下一页日记"
                disabled={page === pages - 1}
                onClick={() => setBrowsing(page + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
          <div className="dy-index" ref={index}>
            {shown.map((j) => (
              <button
                key={j.id}
                aria-current={j.date === date ? 'date' : undefined}
                onClick={() => setDate(j.date)}
              >
                <span className="between">
                  {j.date}
                  {status === '全部' && <small>{j.status === 'completed' ? '已完成' : '草稿'}</small>}
                </span>
                <small className="ellipsis">{journalPreview(j, words)}</small>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}

export function ClosingCard() {
  const { records, date, navigate, settings, save, busy, open } = useLife()
  const { time, spending } = useSummary()
  const next = time.missing[0]
  const { error, run } = useAction()
  const journal = active(records, 'journal').find((j) => j.date === date)
  const reviewed = settings.reviewedLedgerDates?.[date] === ledgerKey(spending)
  const toggleReview = () => {
    const dates = { ...settings.reviewedLedgerDates }
    if (reviewed) delete dates[date]
    else dates[date] = ledgerKey(spending)
    void run(() => save({ ...settings, reviewedLedgerDates: dates, updated_at: now() }))
  }
  return (
    <section className="card dy dy-closing">
      <header className="between">
        <h2>
          <Moon />
          {date === today() ? '今日' : '当日'}收尾
        </h2>
        <button className="link" onClick={() => navigate('reports')}>
          查看报告
          <ArrowRight />
        </button>
      </header>
      <div className="dy-end">
        <button
          title={next && '补记 · ' + next.title}
          onClick={() => (next ? open({ mode: 'time', type: 'exact', item: next }) : navigate('time'))}
        >
          <span>时间核对</span>
          <small className="ellipsis">
            {next
              ? time.missing.length + ' 项待补记 · ' + next.title
              : time.actual
                ? duration(time.actual)
                : '查看时间记录'}
          </small>
        </button>
        <div>
          <button onClick={() => navigate('money')}>
            <span>账目核对</span>
            <small>
              {reviewed ? '已确认' : spending.length ? spending.length + ' 笔待核对' : '尚未记账'}
            </small>
          </button>
          <button className="link" onClick={toggleReview} disabled={busy || date > today()}>
            {reviewed ? '撤销确认' : spending.length ? '确认账目' : '确认零收支'}
          </button>
        </div>
        <button onClick={() => navigate('journal')}>
          <span>{journal ? '打开日记' : '写日记'}</span>
          <small>{journal?.status === 'completed' ? '已完成' : journal ? '继续草稿' : '记录这一天'}</small>
        </button>
      </div>
      {error}
    </section>
  )
}
