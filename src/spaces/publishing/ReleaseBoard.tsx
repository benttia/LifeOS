import { useEffect, useMemo, useState } from 'react'
import { CalendarClock, ChevronLeft, ChevronRight, NotebookPen, X } from 'lucide-react'
import { useLife } from '../../life'
import { PageToolbar } from '../../PageLayout'
import { RecordSearch, RecordTypes } from '../RecordControls'
import { duration, moveMonth, now, today } from '../../model'
import { Modal, useAction } from '../../ui'
import { associatedEntries, newNote, writeSpaceNote } from '../data'
import { studioRef, workEntries } from '../studio'
import { StudioAI } from '../StudioAI'
import type { PostReview, Publication, Space, SpaceNote } from '../types'
import { Cover } from './Cover'
import {
  ctr,
  metrics,
  metricSummary,
  needsCover,
  needsReview,
  releases,
  reportFor,
  reviewed,
  validDay,
  validateReview,
  type WindowKey,
  type Metric,
} from './rules'

type Row = ReturnType<typeof releases>[number]
type Props = {
  space: Space
  notes: SpaceNote[]
  edit: (n: SpaceNote) => void
  open: (n: SpaceNote) => void
}
const labels = { published: '已发布', planned: '待发布', withdrawn: '已撤销' }
const periods = { day1: '第 1 天', day7: '第 7 天' }
const periodKeys = Object.keys(periods) as WindowKey[]
function postTitle({ n, p }: Row) {
  return p.snapshot?.title || n.drafts?.find((d) => d.id === p.draft_id)?.title || n.title
}
function channel(p: Publication) {
  return [p.channel, p.account].filter(Boolean).join(' · ')
}

function costSummary(entries: ReturnType<typeof associatedEntries>) {
  const sums = (kind: string) => entries.filter((e) => e.type === kind).reduce((sum, e) => sum + e.value, 0)
  return [
    entries.some((e) => e.type === '用时') ? duration(sums('用时')) : '',
    entries.some((e) => e.type === '支出') ? '净支出 ¥' + (sums('支出') / 100).toFixed(2) : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function ReviewForm({ space, row, close }: { space: Space; row: Row; close: () => void }) {
  const { n, p, index } = row
  const { save, notify } = useLife()
  const { run, busy, error } = useAction()
  const [initial] = useState(n)
  const [period, select] = useState<WindowKey>(reviewed(p.reviews?.day1) ? 'day7' : 'day1')
  const [results, set] = useState(p.reviews ?? {})
  const [discard, ask] = useState(false)
  const item = results[period] ?? {}
  function change(fields: Partial<PostReview>) {
    set({ ...results, [period]: { ...item, ...fields, updated_at: now() } })
  }
  const changed = JSON.stringify(results) !== JSON.stringify(p.reviews ?? {})
  async function submit() {
    if (JSON.stringify(initial) !== JSON.stringify(n))
      throw Error('作品在编辑期间发生了变化。请先复制观察记录，再重新打开。')
    for (const key of periodKeys) if (results[key]) validateReview(results[key]!)
    const posts = n.posts?.map((post, i) => (i === index ? { ...post, reviews: results } : post))
    await save(writeSpaceNote(space, { ...n, posts }))
    notify('已保存平台复盘')
    close()
  }
  const dismiss = () => {
    if (!busy) changed ? ask(true) : close()
  }
  return (
    <Modal title={'平台复盘 · ' + channel(p)} onClose={dismiss}>
      {discard ? (
        <div className="stack">
          <p>还有未保存的复盘内容。</p>
          <div className="between">
            <button className="btn" onClick={() => ask(false)}>
              继续编辑
            </button>
            <button className="btn destructive" onClick={close}>
              放弃修改
            </button>
          </div>
        </div>
      ) : (
        <form
          className="fields sp-form"
          onSubmit={(e) => {
            e.preventDefault()
            void run(submit)
          }}
        >
          <b>{postTitle(row)}</b>
          <div className="between wrap">
            <div className="seg">
              {periodKeys.map((key) => (
                <button type="button" key={key} aria-pressed={period === key} onClick={() => select(key)}>
                  {periods[key]}
                  {reviewed(results[key]) ? ' · 已填' : ''}
                </button>
              ))}
            </div>
            <small>{p.date} 发布</small>
          </div>
          <div className="form-grid">
            {(Object.keys(metrics) as Metric[]).map((key) => (
              <label key={key}>
                {metrics[key]}
                <input
                  type="number"
                  step="1"
                  min={key === 'growth' ? undefined : 0}
                  placeholder="未记录"
                  value={item[key] ?? ''}
                  onChange={(e) =>
                    change({ [key]: e.target.value === '' ? undefined : e.target.valueAsNumber })
                  }
                />
              </label>
            ))}
          </div>
          <small>
            {ctr(item) != null ? '封面点击率 ' + ctr(item) + '%' : '填写同一口径的曝光与点击后计算点击率。'}{' '}
            播放与阅读不作为曝光。
          </small>
          <label>
            观察与读者反馈
            <textarea
              rows={4}
              value={item.note ?? ''}
              placeholder="哪句话引发了讨论？下次想试什么？"
              onChange={(e) => change({ note: e.target.value })}
            />
          </label>
          {error}
          <div className="between wrap">
            <small>两段观察一起保存，未知指标可以留空。</small>
            <button disabled={busy || !changed} className="btn primary">
              保存复盘
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}

function PostSummary({
  row,
  space,
  history,
  entries,
  source,
}: {
  row: Row
  space: Space
  history: Row[]
  entries: ReturnType<typeof associatedEntries>
  source: (text: string) => Promise<void>
}) {
  const { p, status, n } = row
  const [show, review] = useState(false)
  const [historyOpen, expand] = useState(false)
  const { busy, run, error } = useAction()
  const title = postTitle(row)
  const legacy = !p.status || p.snapshot?.legacy
  const draft = n.drafts?.find((d) => d.id === p.draft_id)
  const body = p.snapshot?.body ?? draft?.body ?? n.body
  const cost = costSummary(entries.filter((e) => draft?.linked_entries?.includes(e.id)))
  const prior = history.filter(
    (x) => x.status === 'published' && channel(x.p) === channel(p) && validDay(x.p.date) && x.p.date < p.date,
  )
  return (
    <article className="pub-summary">
      <div className="row wrap">
        <b>{channel(p)}</b>
        <span className="badge" data-status={status}>
          {labels[status]}
        </span>
        {needsCover(n, p) && <span className="badge">待补封面</span>}
      </div>
      <div className="pub-picker">
        <Cover key={p.cover} post={p} title={title} />
        <div className="pub-fields">
          <h3>{title}</h3>
          <small>
            {p.date || '日期未知'} {p.time} {p.followers != null ? ' · ' + p.followers + ' 粉丝' : ''}
          </small>
          <p className="pub-excerpt">{body.slice(0, 90) || '未记录正文'}</p>
        </div>
      </div>
      {cost && <small>该平台稿累计 · {cost}</small>}
      <details>
        <summary>{legacy ? '历史共用稿' : status === 'planned' ? '排期稿件' : '发布定稿'}与来源</summary>
        <div className="pub-full">
          <p>{body || '未记录正文'}</p>
          {p.snapshot?.refs?.map((ref, i) => (
            <small key={i}>{[ref.title, ref.role, ref.note].filter(Boolean).join(' · ')}</small>
          ))}
          {p.url && <small>作品链接　{p.url}</small>}
        </div>
      </details>
      {!!p.cover_history?.length && (
        <details onToggle={(e) => expand(e.currentTarget.open)}>
          <summary>
            历次封面 · {p.cover_history.length} 张　当前版本 {p.covered_at?.slice(0, 16).replace('T', ' ')}
          </summary>
          {historyOpen &&
            p.cover_history.map((h, i) => (
              <div className="pub-picker" key={i}>
                <Cover post={{ ...p, cover: h.cover }} title={h.title} />
                <div>
                  <b>{h.title}</b>
                  <br />
                  <small>{h.at.slice(0, 16).replace('T', ' ')}</small>
                </div>
              </div>
            ))}
          <small>记录的是留存时间。标题、发布时段等也可能影响表现。</small>
        </details>
      )}
      {status === 'published' && (
        <>
          {periodKeys.map((day) => {
            const current = p.reviews?.[day]
            const compare =
              reviewed(current) &&
              prior
                .slice()
                .reverse()
                .find((x) => reviewed(x.p.reviews?.[day]))
            return (
              <div key={day} className="pub-readings">
                <b>{periods[day]}</b>
                <span>{metricSummary(current)}</span>
                {current?.note?.trim() && <p>{current.note}</p>}
                {compare && (
                  <details>
                    <summary>上次同平台 · {compare.p.date}</summary>
                    <p>
                      {postTitle(compare)}
                      <br />
                      {metricSummary(compare.p.reviews?.[day])}
                    </p>
                  </details>
                )}
                {current?.note?.trim() && (
                  <button
                    disabled={busy}
                    className="link"
                    onClick={() => void run(() => source(current.note!))}
                  >
                    <NotebookPen />把{periods[day]}反馈存为灵感
                  </button>
                )}
              </div>
            )
          })}
          <button className="btn" onClick={() => review(true)}>
            {needsReview(n, p) ? '记录复盘' : '修改复盘'}
          </button>
          {show && <ReviewForm row={row} space={space} close={() => review(false)} />}
          {error}
        </>
      )}
    </article>
  )
}

function WorkReview({
  space,
  n,
  history,
  open,
  edit,
  close,
}: {
  space: Space
  n: SpaceNote
  history: Row[]
  open: Props['open']
  edit: Props['edit']
  close: () => void
}) {
  const { records, save, notify } = useLife()
  const rows = history.filter((r) => r.n.id === n.id)
  const entries = useMemo(() => {
    const ids = new Set(workEntries(n))
    return ids.size ? associatedEntries(records, space).filter((e) => ids.has(e.id)) : []
  }, [n, space, records])
  const total = costSummary(entries)
  const ideas = space.entries?.filter((e) => !e.deleted_at && e.type === '灵感' && e.source_id === n.id) ?? []
  const posted = rows.filter((x) => x.status === 'published')
  async function inspire(text: string, row?: Row) {
    const body = text.trim()
    if (!body) throw Error('请先填写反馈内容。')
    const via = row ? channel(row.p) + ' · ' + row.p.date : '发布复盘'
    if (ideas.some((i) => i.body === body && i.source === via)) {
      notify('这条反馈已经收进灵感库')
      return
    }
    const idea: SpaceNote = {
      ...newNote('灵感', today()),
      source_id: n.id,
      source: via,
      related: [n.id],
      title: (row ? row.p.channel + '反馈 · ' : '复盘灵感 · ') + body.split('\n')[0].slice(0, 48),
      body,
      refs: [studioRef(n, via)],
    }
    await save(writeSpaceNote(space, idea))
    notify('已带上作品来源，存入灵感库')
  }
  useEffect(() => {
    document.getElementById('pub-detail')?.scrollIntoView({ block: 'nearest' })
  }, [n.id])
  return (
    <div className="sp-detail pub-detail" id="pub-detail">
      <div className="between wrap">
        <h2>{n.title}</h2>
        <div className="row wrap">
          <button className="btn" onClick={() => edit(n)}>
            编辑发布与封面
          </button>
          <button className="icon-btn" aria-label="收起发布详情" onClick={close}>
            <X />
          </button>
        </div>
      </div>
      {!!entries.length && (
        <div className="row wrap">
          <span>{entries.map((e) => e.name).join(' · ')}</span>
          {total && <b>本篇去重合计 · {total}</b>}
        </div>
      )}
      <div className="pub-comparison">
        {rows.map((row) => (
          <PostSummary
            key={row.key}
            row={row}
            space={space}
            history={history}
            entries={entries}
            source={(text) => inspire(text, row)}
          />
        ))}
      </div>
      {posted.length > 0 && (
        <>
          <small>仅比较同平台、同账号和相同观察期。历史样本不能单独证明封面效果。</small>
          <StudioAI
            stage="review"
            acceptLabel="存为新灵感"
            onAccept={(text) => inspire(text)}
            sources={posted.map((r) => ({
              id: r.key,
              label: channel(r.p) + ' · ' + r.p.date,
              text: [
                postTitle(r),
                ...periodKeys.map(
                  (key) =>
                    periods[key] +
                    ' ' +
                    metricSummary(r.p.reviews?.[key]) +
                    ' ' +
                    (r.p.reviews?.[key]?.note || ''),
                ),
              ].join('\n'),
            }))}
          />
        </>
      )}
      {!!ideas.length && (
        <div className="row wrap">
          <small>由本篇衍生</small>
          {ideas.map((i) => (
            <button key={i.id} className="link pub-idea" onClick={() => open(i)}>
              {i.title}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const filters = ['全部', '待发布', '已发布', '待补封面', '待复盘', '已撤销', '日期未知'] as const
type Filter = (typeof filters)[number]
function match(row: Row, filter: Filter) {
  switch (filter) {
    case '待补封面':
      return needsCover(row.n, row.p)
    case '待复盘':
      return needsReview(row.n, row.p)
    case '日期未知':
      return !validDay(row.p.date)
    case '全部':
      return row.status !== 'withdrawn'
    default:
      return labels[row.status] === filter
  }
}

type BoardView = {
  month: string
  period: '月' | '年' | '全部'
  filter: Filter
  platform: string
  query: string
}

export function ReleaseBoard({ space, notes, edit, open }: Props) {
  const { date, focusId } = useLife()
  const [view, setView] = useState<BoardView>({
    month: date.slice(0, 7),
    period: '月',
    filter: '全部',
    platform: '',
    query: '',
  })
  const { month, period, filter, platform, query } = view
  const [limit, more] = useState(16)
  const [detail, show] = useState(focusId)
  useEffect(() => {
    if (focusId) show(focusId)
  }, [focusId])
  function changeView(changes: Partial<BoardView>) {
    setView({ ...view, ...changes })
    more(16)
    show('')
  }
  const prefix = period === '月' ? month : period === '年' ? month.slice(0, 4) : ''
  const all = useMemo(() => releases(notes), [notes])
  const platforms = [...new Set(all.map((r) => channel(r.p)))]
  const searchTerm = query.trim().toLowerCase()
  const rows = all.filter(
    (r) =>
      match(r, filter) &&
      (!prefix || r.p.date?.startsWith(prefix)) &&
      (!platform || channel(r.p) === platform) &&
      (!searchTerm ||
        [postTitle(r), r.n.title, channel(r.p), r.p.reviews?.day1?.note, r.p.reviews?.day7?.note]
          .join(' ')
          .toLowerCase()
          .includes(searchTerm)),
  )
  if (period !== '月' && filter !== '待发布') rows.reverse()
  const selected = notes.find((n) => n.id === detail && n.posts?.length)
  const total = useMemo(() => reportFor(notes), [notes])
  const current = useMemo(() => (prefix ? reportFor(notes, prefix) : total), [notes, prefix, total])
  const visible = rows.slice(0, limit)
  const shownWorks = new Set<string>()
  const go = (offset: number) =>
    changeView({ month: moveMonth(month + '-01', offset * (period === '月' ? 1 : 12)).slice(0, 7) })
  return (
    <div className="stack pub-board">
      <PageToolbar
        start={
          <h3>
            <CalendarClock size={16} /> 发布日历
          </h3>
        }
        end={
          <>
            <div className="seg">
              {(['月', '年', '全部'] as const).map((k) => (
                <button key={k} aria-pressed={period === k} onClick={() => changeView({ period: k })}>
                  {k === '全部' ? '全部时间' : '按' + k}
                </button>
              ))}
            </div>
            {period !== '全部' && (
              <div className="row">
                <button className="icon-btn" aria-label={'上个发布' + period} onClick={() => go(-1)}>
                  <ChevronLeft />
                </button>
                {period === '年' ? (
                  <select
                    aria-label="查看发布年份"
                    className="pub-month"
                    value={month.slice(0, 4)}
                    onChange={(e) => changeView({ month: e.target.value + month.slice(4) })}
                  >
                    {[
                      ...new Set([
                        month.slice(0, 4),
                        today().slice(0, 4),
                        ...all.filter((r) => validDay(r.p.date)).map((r) => r.p.date.slice(0, 4)),
                      ]),
                    ]
                      .sort()
                      .reverse()
                      .map((year) => (
                        <option value={year} key={year}>
                          {year} 年
                        </option>
                      ))}
                  </select>
                ) : (
                  <input
                    className="pub-month"
                    type="month"
                    aria-label="查看发布月份"
                    value={month}
                    onChange={(e) => {
                      if (validDay(e.target.value + '-01')) changeView({ month: e.target.value })
                    }}
                  />
                )}
                <button className="icon-btn" aria-label={'下个发布' + period} onClick={() => go(1)}>
                  <ChevronRight />
                </button>
              </div>
            )}
          </>
        }
      />
      <div className="row wrap sp-tags">
        <span>累计 {total.works} 篇作品</span>
        <span>共 {total.posts} 次发布</span>
        {prefix && (
          <span>
            {prefix} · 首发 {current.works} 篇 · 发布 {current.posts} 次
          </span>
        )}
        {platforms.map((name) => {
          const readings = all.filter(
            (r) =>
              r.status === 'published' &&
              channel(r.p) === name &&
              r.p.followers != null &&
              validDay(r.p.date),
          )
          if (!readings.length) return null
          const latest = readings[readings.length - 1].p.followers!
          const change = latest - readings[0].p.followers!
          return (
            <span key={name}>
              {name} · {latest} 粉丝
              {readings.length > 1 ? '（累计 ' + (change > 0 ? '+' : '') + change + '）' : ''}
            </span>
          )
        })}
      </div>
      <PageToolbar
        className="pub-tools"
        start={
          <RecordTypes
            types={filters.filter((f) => f !== '日期未知' || all.some((r) => match(r, f)))}
            value={filter}
            onChange={(f) => changeView({ filter: f, period: f === '全部' ? period : '全部' })}
          />
        }
        end={
          <>
            <select
              aria-label="筛选发布平台"
              value={platform}
              onChange={(e) => changeView({ platform: e.target.value })}
            >
              <option value="">所有平台</option>
              {platforms.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <RecordSearch
              label="搜索发布与反馈"
              placeholder="标题、平台或反馈"
              value={query}
              onChange={(query) => changeView({ query })}
            />
          </>
        }
      />
      {selected && (
        <WorkReview
          key={selected.id}
          space={space}
          n={selected}
          history={all}
          open={open}
          edit={edit}
          close={() => show('')}
        />
      )}
      <div className="pub-list">
        {visible.map((row) => {
          const title = postTitle(row)
          const first = !shownWorks.has(row.n.id)
          shownWorks.add(row.n.id)
          return (
            <div className="pub-row" key={row.key}>
              <div className="sp-calendar">
                <button aria-pressed={detail === row.n.id} onClick={() => show(row.n.id)}>
                  <span>
                    {row.p.date || '日期未知'} {row.p.time}
                  </span>
                  <span>
                    <b>{title}</b>
                    {title !== row.n.title && <small>母稿 · {row.n.title}</small>}
                  </span>
                  <small>
                    {channel(row.p)} · {labels[row.status]}
                    {needsCover(row.n, row.p) ? ' · 待补封面' : ''}
                  </small>
                </button>
              </div>
              <button
                className="link"
                aria-label={
                  first
                    ? '编辑' + row.n.title
                    : '编辑' + row.n.title + ' · ' + channel(row.p) + ' · ' + row.p.date
                }
                onClick={() => edit(row.n)}
              >
                编辑发布
              </button>
            </div>
          )
        })}
        {!rows.length && (
          <div className="sp-empty">
            <CalendarClock size={24} aria-hidden="true" />
            <p>
              {all.length
                ? '当前条件下没有记录。'
                : '还没有发布计划。在稿件中选择发布管理，为不同平台分别安排日期。'}
            </p>
            {!!all.length && (
              <button
                className="link"
                onClick={() => changeView({ filter: '全部', period: '全部', query: '', platform: '' })}
              >
                查看全部时间
              </button>
            )}
          </div>
        )}
      </div>
      {rows.length > limit && (
        <button className="link" onClick={() => more(limit + 16)}>
          再看 {Math.min(rows.length - limit, 16)} 条 · 共 {rows.length} 条
        </button>
      )}
    </div>
  )
}
