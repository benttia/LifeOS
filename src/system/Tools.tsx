import { useState, useMemo, useEffect, useLayoutEffect, useRef, type PointerEvent } from 'react'
import { ArrowRight, BookOpen, ChevronRight, History, Search, ShieldCheck, Trash2, X } from 'lucide-react'
import { command, desktop, type Library } from '../library'
import { useLife, type Page } from '../life'
import { active, now, type Entry } from '../model'
import { Modal, useAction } from '../ui'
import { types, yuan } from '../money/finance'
import {
  kindName,
  matchQuery,
  matchingSubitems,
  indexEntries,
  softRemoved,
  compareVersion,
  type Hit,
} from './discovery'
import { LockControls } from './Access'
import { VERSION, FeedbackForm, SavedFeedback, type FeedbackDraft } from './Feedback'
import './search.css'

export { OverviewTools } from './home'
const pageSize = 40
export type SearchTrail = {
  q: string
  date: string
  area: string
  project: string
  kind: string
  month: string
  page: number
  hit: string
}

function onBackdrop(event: PointerEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget || event.button !== 0) return false
  const { top, bottom, left, right } = event.currentTarget.getBoundingClientRect()
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
}

// Editing the last record under a filter can remove the selected option.
// Keep the active constraint visible until the user changes or clears it.
function searchOptions(values: string[], selected: string, label = (value: string) => value) {
  return (
    <>
      {selected && !values.includes(selected) && <option value={selected}>{label(selected)} · 无记录</option>}
      {values.map((value) => (
        <option key={value} value={value}>
          {label(value)}
        </option>
      ))}
    </>
  )
}

function SubitemPreview({ entry, query }: { entry: Entry; query: string }) {
  const preview = matchingSubitems(entry, query)
  return preview ? (
    <small className="muted ellipsis" title={preview}>
      {preview}
    </small>
  ) : null
}

export function SearchPage({
  initial,
  onClose,
  visit,
}: {
  initial?: SearchTrail
  onClose: () => void
  visit: (page: Page, spaceId: string, focusId: string, trail: SearchTrail) => void
}) {
  const { records, open, items, settings } = useLife()
  const [q, query] = useState(initial?.q || '')
  const [date, set] = useState(initial?.date || '')
  const [area, group] = useState(initial?.area || '')
  const [project, choose] = useState(initial?.project || '')
  const [kind, filter] = useState(initial?.kind || '')
  const [month, setMonth] = useState(initial?.month || '')
  const [page, setPage] = useState(initial?.page || 1)
  const focus = useRef(initial?.hit || '')
  const input = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const results = useRef<HTMLElement>(null)
  const backdropDown = useRef(false)
  const composing = useRef(false)
  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    input.current?.focus()
    return () => node.close()
  }, [])
  const filtered = !!(q || date || month || area || project || kind)
  function firstPage() {
    setPage(1)
    if (results.current) results.current.scrollTop = 0
  }
  function clear() {
    query('')
    set('')
    group('')
    choose('')
    filter('')
    setMonth('')
    openFilters(false)
    firstPage()
    input.current?.focus()
  }
  const all = useMemo(() => indexEntries(records), [records])
  const hits = useMemo(() => {
    const matches = matchQuery(q)
    return all.filter(
      (r) =>
        (!kind || kind === r.kind) &&
        (!area || r.area === area) &&
        (!project || r.project === project) &&
        (!date || date === r.day) &&
        (!month || r.day.startsWith(month + '-')) &&
        matches(r),
    )
  }, [all, q, kind, date, area, project, month])
  const list = (k: 'area' | 'project' | 'kind') => [...new Set(all.map((v) => v[k]).filter(Boolean))]
  const months = useMemo(() => [...new Set(all.map((r) => r.day.slice(0, 7)).filter(Boolean))], [all])
  const areas = list('area')
  const projects = list('project')
  const hasAreas = areas.length > 0 || !!area
  const hasProjects = projects.length > 0 || !!project
  const [advanced, openFilters] = useState(!!(initial?.area || initial?.project))
  const pages = Math.max(1, Math.ceil(hits.length / pageSize))
  const current = Math.min(page, pages)
  const first = (current - 1) * pageSize
  const shown = hits.slice(first, first + pageSize)
  useLayoutEffect(() => {
    if (!focus.current) return
    document.getElementById('result-' + focus.current)?.focus()
    focus.current = ''
  }, [current])
  function jump(next: number, last = false) {
    const target = hits[last ? next * pageSize - 1 : (next - 1) * pageSize]
    if (!target || next === current) return
    focus.current = target.id
    setPage(next)
  }
  function controls(top: boolean) {
    return (
      pages > 1 && (
        <div className="row search-pages" role="group" aria-label={top ? '搜索结果翻页' : '列表底部翻页'}>
          <button
            className="link"
            aria-label={top ? '搜索上一页' : '底部上一页'}
            disabled={current === 1}
            onClick={() => jump(current - 1)}
          >
            上一页
          </button>
          {top ? (
            <select value={current} aria-label="搜索结果页码" onChange={(e) => jump(Number(e.target.value))}>
              {Array.from({ length: pages }, (_, i) => (
                <option key={i} value={i + 1}>
                  第 {i + 1} / {pages} 页
                </option>
              ))}
            </select>
          ) : (
            <small>
              {current} / {pages}
            </small>
          )}
          <button
            className="link"
            aria-label={top ? '搜索下一页' : '底部下一页'}
            disabled={current === pages}
            onClick={() => jump(current + 1)}
          >
            下一页
          </button>
        </div>
      )
    )
  }
  function enter(hit: Hit) {
    const r = hit.entry
    if (r.kind === 'task') return open({ mode: 'task', task: r })
    if (r.kind === 'plan') return open({ mode: 'agenda', item: r })
    if (r.kind === 'session')
      return open({
        mode: 'time',
        type: r.precision === 'exact' ? 'exact' : 'approximate',
        session: r,
        item: items.find((i) => i.id === r.plan_id),
      })
    if (r.kind === 'transaction') return open({ mode: 'money', record: r })
    const route: Partial<Record<Entry['kind'], Page>> = {
      goal: 'goals',
      project: 'projects',
      habit: 'habits',
      journal: 'journal',
      feedback: 'system',
      report: 'reports',
    }
    const trail = { q, date, area, project, kind, month, page: current, hit: hit.id }
    if (r.kind === 'space') visit('space', r.id, r.id === hit.id ? '' : hit.id, trail)
    else visit(route[r.kind] || 'home', '', hit.id, trail)
  }
  return (
    <dialog
      ref={dialog}
      className="global-search sys-page"
      aria-label="全局搜索"
      onCancel={(e) => {
        e.preventDefault()
        if (!composing.current) onClose()
      }}
      onPointerDown={(e) => {
        backdropDown.current = onBackdrop(e)
      }}
      onPointerUp={(e) => {
        const close = backdropDown.current && onBackdrop(e)
        backdropDown.current = false
        if (close) onClose()
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
        if (
          (e.metaKey || e.ctrlKey) &&
          e.key.toLowerCase() === 'k' &&
          settings.profile?.shortcuts !== false
        ) {
          e.preventDefault()
          e.stopPropagation()
          input.current?.focus()
          input.current?.select()
        }
      }}
    >
      <section className="search-query" onChange={firstPage}>
        <div className="row search-bar">
          <label className="find">
            <Search size={21} />
            <input
              aria-label="全局关键词"
              ref={input}
              type="search"
              value={q}
              placeholder="搜索全部记录，多个关键词用空格分隔"
              onCompositionStart={() => {
                composing.current = true
              }}
              onCompositionEnd={() => {
                composing.current = false
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || composing.current) return
                if (e.key === 'Escape') {
                  e.preventDefault()
                  onClose()
                }
                if (e.key === 'Enter' && hits.length === 1) {
                  e.preventDefault()
                  enter(hits[0])
                }
                if (e.key === 'ArrowDown' && hits.length) {
                  e.preventDefault()
                  document.getElementById('result-' + shown[0].id)?.focus()
                }
              }}
              onChange={(e) => query(e.target.value)}
            />
          </label>
          {filtered && (
            <button className="link" aria-label="清空搜索条件" onClick={clear}>
              清空
            </button>
          )}
          <button className="icon-btn" aria-label="关闭搜索" title="关闭搜索 · Esc" onClick={onClose}>
            <X />
          </button>
        </div>
        <div className="search-options">
          <select aria-label="记录类型" value={kind} onChange={(e) => filter(e.target.value)}>
            <option value="">全部记录</option>
            {searchOptions(list('kind'), kind, (k) => kindName[k as Entry['kind']])}
          </select>
          <select
            aria-label="查找月份"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value)
              set('')
            }}
          >
            <option value="">全部月份</option>
            {searchOptions(months, month)}
          </select>
          <input
            aria-label="查找日期"
            type="date"
            value={date}
            onChange={(e) => {
              set(e.target.value)
              setMonth('')
            }}
          />
          {(hasAreas || hasProjects) && (
            <button className="link" aria-expanded={advanced} onClick={() => openFilters(!advanced)}>
              {advanced ? '收起筛选' : '更多筛选'}
              {!advanced && (area || project)
                ? ' · 已选 ' + [area, project].filter(Boolean).length + ' 项'
                : ''}
            </button>
          )}
        </div>
        {advanced && (
          <div className="search-options search-advanced" role="group" aria-label="更多筛选">
            {hasAreas && (
              <select aria-label="查找领域" value={area} onChange={(e) => group(e.target.value)}>
                <option value="">全部领域</option>
                {searchOptions(areas, area)}
              </select>
            )}
            {hasProjects && (
              <select aria-label="查找项目" value={project} onChange={(e) => choose(e.target.value)}>
                <option value="">全部项目</option>
                {searchOptions(projects, project)}
              </select>
            )}
          </div>
        )}
      </section>
      <header className="search-summary">
        <h2 aria-live="polite">找到 {hits.length} 条记录</h2>
        <small className="muted">按日期倒序 · 家庭余额不参与搜索</small>
        {controls(true)}
      </header>
      <section className="search-items" ref={results} aria-label="搜索结果">
        {shown.map((h, idx) => (
          <button
            key={h.id}
            id={'result-' + h.id}
            className="sys-result"
            title={h.title}
            onClick={() => enter(h)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
              e.preventDefault()
              const up = e.key === 'ArrowUp'
              const next = shown[idx + (up ? -1 : 1)]
              if (next) document.getElementById('result-' + next.id)?.focus()
              else if (up && current === 1) input.current?.focus()
              else jump(current + (up ? -1 : 1), up)
            }}
          >
            <span className="badge">{kindName[h.kind]}</span>
            <span className="search-copy">
              <b className="ellipsis">{h.title}</b>
              <SubitemPreview entry={h.entry} query={q} />
              {h.entry.kind === 'transaction' && (
                <small className="muted ellipsis">
                  {[
                    h.entry.status === 'voided' ? '已作废' : '',
                    types[h.entry.type],
                    (q.trim() || kind === 'transaction') && yuan(h.entry.amount_minor),
                    h.entry.category_id,
                    h.entry.channel_id,
                    h.entry.merchant,
                    h.project,
                  ]
                    .filter((v) => v && v !== h.title)
                    .join(' · ')}
                </small>
              )}
              {h.entry.kind !== 'transaction' && (h.area || (h.project && h.project !== h.title)) && (
                <small className="muted ellipsis">
                  {[h.area, h.project].filter((v) => v && v !== h.title).join(' · ')}
                </small>
              )}
            </span>
            <small>
              {h.day}
              {h.time && ' · ' + h.time.slice(0, 5)}
            </small>
            <ChevronRight size={15} />
          </button>
        ))}
        {!hits.length && (
          <p className="empty-text">
            {filtered
              ? '试试更短的关键词，或清空搜索条件。'
              : '资料库还没有可搜索的记录。记下第一件事后就能在这里找到它。'}
          </p>
        )}
        {controls(false)}
      </section>
    </dialog>
  )
}

type Preview = {
  covers?: number
  files: string[]
  changes: { title: string; op: string; kind: Entry['kind'] }[]
  count: number
}
// Preserve short timestamps for ordinary entries. Consecutive backups can
// finish within one second, so a choice must remain unambiguous in every view.
function versionLabels(ids: string[]) {
  const names: Record<string, string> = {
    auto: '定期备份',
    manual: '手动备份',
    upgrade: '升级前',
    restore: '恢复前',
  }
  const labels = new Map<string, string>()
  const seconds = new Map<string, number>()
  const milliseconds = new Map<string, number>()
  const parts = ids.map((id) => {
    const bits = /^life-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})-(\w+)-(.+)\.json$/.exec(id)
    if (!bits) {
      labels.set(id, id)
      return
    }
    const [, y, m, d, h, i, s, ms, method, suffix] = bits
    const date = new Date(y + '-' + m + '-' + d + 'T' + h + ':' + i + ':' + s + 'Z')
    const time = date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
    const name = names[method] || method
    const second = time + name
    const instant = second + ms
    seconds.set(second, (seconds.get(second) || 0) + 1)
    milliseconds.set(instant, (milliseconds.get(instant) || 0) + 1)
    return { id, time, ms, name, suffix, second, instant }
  })
  for (const part of parts) {
    if (!part) continue
    const { id, time, ms, name, suffix, second, instant } = part
    const precision = seconds.get(second) === 1 ? '' : '.' + ms
    const extra = milliseconds.get(instant) === 1 ? '' : ' · ' + suffix
    labels.set(id, time + precision + ' · ' + name + extra)
  }
  return labels
}
function Backups({ lib }: { lib: Library }) {
  const [ids, setIds] = useState<string[]>([])
  const labels = useMemo(() => versionLabels(ids), [ids])
  const [chosen, choose] = useState('')
  const [preview, show] = useState<Preview & { id: string; revision: string }>()
  const [remove, setRemove] = useState(false)
  const [note, message] = useState('')
  const { run, error, busy } = useAction()
  const expected = lib.snapshot!.revision
  function execute<T>(action: string, id = '') {
    return command<T>('history', { action, id, expected })
  }
  const refresh = async () => {
    setIds(await execute<string[]>('list'))
    choose('')
    show(undefined)
    setRemove(false)
  }
  useEffect(() => {
    if (desktop) void run(refresh)
  }, [expected])
  if (!desktop) return <p>资料库版本功能需要桌面版。</p>
  return (
    <div className="stack">
      <h2>
        <History />
        版本快照
      </h2>
      <p className="muted">
        备份当前资料库内的 LifeOS 全部业务记录和已引用的发布封面。外部笔记、Mac 应用密码和 AI 凭据不在快照内。
      </p>
      <div className="row wrap">
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await execute('backup')
              await refresh()
              message('快照已保存')
            })
          }
        >
          立即备份
        </button>
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const r = await execute<{ files: number; records: number }>('check')
              message('完整性检查通过 · ' + r.files + ' 个文件，' + r.records + ' 条记录')
            })
          }
        >
          检查完整性
        </button>
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const count = await command<number | null>('migrate', { expected })
              if (count !== null)
                message(
                  '已在选择的位置新建 LifeOS 副本并校验 ' +
                    count +
                    ' 份文档。可通过“选择其他资料库”打开副本。',
                )
            })
          }
        >
          复制到空文件夹
        </button>
      </div>
      {note && (
        <div className="hint" role="status">
          {note}
        </div>
      )}
      <label className="stack">
        历史快照 · {ids.length} 份
        <select
          aria-label="历史快照"
          disabled={busy}
          value={chosen}
          onChange={(e) => {
            choose(e.target.value)
            show(undefined)
            setRemove(false)
            message('')
          }}
        >
          <option value="">选择备份时间</option>
          {ids.map((id) => (
            <option key={id} value={id}>
              {labels.get(id)}
            </option>
          ))}
        </select>
      </label>
      {chosen && (
        <div className="row wrap">
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () => {
                show({ ...(await execute<Preview>('preview', chosen)), id: chosen, revision: expected })
                setRemove(false)
              })
            }
          >
            预览恢复
          </button>
          <button
            className="link danger"
            disabled={busy}
            onClick={() => {
              show(undefined)
              setRemove(true)
            }}
          >
            清理此快照
          </button>
        </div>
      )}
      {remove && (
        <div className="warning stack">
          将永久删除 {labels.get(chosen)} 这份快照。当前资料库不变。
          <button
            className="btn destructive"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await execute('remove', chosen)
                await refresh()
                message('已清理所选快照')
              })
            }
          >
            确认删除快照
          </button>
        </div>
      )}
      {preview && preview.id === chosen && preview.revision === expected && (
        <div className="stack">
          <p>恢复预览 · {labels.get(chosen)}</p>
          {!!preview.covers && <p>包含 {preview.covers} 张封面，恢复将补回缺失的原图。</p>}
          <p>
            本次涉及 {preview.files.length} 个文件，修改前会再保存一份快照。快照之后新增的记录会移入回收站。
          </p>
          <div className="sys-scroll">
            {preview.files.map((path) => (
              <div key={path}>{path}</div>
            ))}
            {preview.changes.map((c, i) => (
              <div key={i} className="sys-line">
                {c.op} · {kindName[c.kind]}　{c.title}
              </div>
            ))}
          </div>
          <button
            className="btn primary"
            disabled={busy || (!preview.files.length && !preview.covers)}
            onClick={() =>
              run(async () => {
                await execute('restore', preview.id)
                await lib.reload(true)
                message('已按快照恢复')
              })
            }
          >
            确认恢复
          </button>
        </div>
      )}
      {error}
    </div>
  )
}
function Trash() {
  const { records, save, notify } = useLife()
  const removed = softRemoved(records)
  const { run, error, busy } = useAction()
  return (
    <div className="stack">
      <h2>
        <Trash2 />
        回收站 · {removed.length}
      </h2>
      <small className="muted">已作废的流水可从金钱管理的“已作废”恢复。</small>
      {removed.map(({ row, title }) => (
        <div key={row.id} className="between sys-line">
          <span className="ellipsis">
            {kindName[row.kind]} · {title}
          </span>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const restored = { ...row, deleted_at: null, updated_at: now() }
                if (
                  restored.kind === 'task' &&
                  restored.core_rank &&
                  active(records, 'task').some(
                    (t) => t.planned_date === restored.planned_date && restored.core_rank === t.core_rank,
                  )
                )
                  restored.core_rank = null
                await save(restored)
                notify('已恢复记录')
              })
            }
          >
            恢复
          </button>
        </div>
      ))}
      {error}
    </div>
  )
}
export function Tools({ lib, unsaved }: { lib: Library; unsaved: boolean }) {
  const [tab, change] = useState('')
  return (
    <div className="row wrap sys-tools">
      {['应用锁与隐私', '备份与迁移', '回收站'].map((t) => (
        <button className="btn" key={t} disabled={unsaved || lib.busy} onClick={() => change(t)}>
          {t}
        </button>
      ))}
      {tab && (
        <Modal title={tab} onClose={() => change('')}>
          <div className="sys-page">
            {tab === '应用锁与隐私' ? (
              <LockControls />
            ) : tab === '备份与迁移' ? (
              <Backups lib={lib} />
            ) : (
              <Trash />
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
export function SystemPage({
  lib,
  draft,
  change,
}: {
  lib: Library
  draft: FeedbackDraft
  change: (value: FeedbackDraft) => void
}) {
  const { navigate } = useLife()
  const [version, info] = useState('')
  const { busy, run, error } = useAction()
  return (
    <div className="sys-grid sys-page">
      <div className="stack">
        <section className="card stack">
          <h2>
            <BookOpen />
            第一次使用
          </h2>
          <p>
            从工作台记录今天要做的事，到「任务与项目」整理任务，再到「时间管理」安排时间。日记、习惯和报告都在「成长与复盘」。
          </p>
          <div className="row wrap">
            <button className="btn" onClick={() => navigate('home')}>
              回工作台
              <ArrowRight />
            </button>
            {desktop && !lib.demo && (
              <button className="btn" disabled={lib.opening || lib.busy} onClick={() => lib.open('demo')}>
                打开独立示例库
              </button>
            )}
          </div>
          <details>
            <summary>怎样添加自己的工作区？</summary>
            <p>
              在「全局设置 →
              工作区管理」启用需要的内置模板，或新建工作区，勾选要用的功能。停用后历史仍可保留。
            </p>
          </details>
          <details>
            <summary>怎么让今天的事留在桌面？</summary>
            <p>
              在工作台点「桌面」或卡片旁的「···」，选择尺寸和显示范围。默认隐藏标题，勾选允许显示明细后可直接操作。到「全局设置
              → 偏好与数据 → 桌面小组件」管理已添加的浮窗，或查看 Mac 系统小组件说明。
            </p>
          </details>
          <details>
            <summary>怎么从几条灵感写出两份平台稿？</summary>
            <p>
              在个人创作室勾选灵感，点「提炼观点」或「直接建选题」。在选题下加素材、开始写，按需从母稿创建抖音稿和小红书稿。到「发布管理」逐个平台登记实际发布信息和封面，再到「发布与复盘」查看定稿、补指标或把反馈存为新灵感。
            </p>
          </details>
          <details>
            <summary>账单怎样导入？</summary>
            <p>
              在「财务管理 →
              金钱管理」打开微信或支付宝导出的已解压账单。混合支付可按支付方式分配实际账户，批量修改会保留单独调整的行。核对后再确认，每次导入都会新增所选记录。
            </p>
          </details>
          <details>
            <summary>资料库与隐私</summary>
            <p>
              只有 LifeOS 界面受应用锁保护，原文可用 Obsidian
              打开。切换资料库不迁移记录，副本和备份可在设置中管理。切换到示例库后，可点“返回我的资料库”回来，练习记录留在示例库。
            </p>
          </details>
          <small>⌘K 搜索　⌘J 日记　⌘B 记账　⌘L 锁定应用</small>
        </section>
        <section className="card stack">
          <h2>
            <ShieldCheck />
            版本 {VERSION}
          </h2>
          <p>
            「综合报告 →
            年报」可对比两个年份，点指标查看逐月变化。月末对账可只复核变更，全部流水可按交易年份筛选和导出。年度习惯目标支持按年续建。选择随包的版本说明
            JSON 可离线检查更新。
          </p>
          <input
            aria-label="选择版本说明"
            type="file"
            accept=".json"
            disabled={busy}
            onChange={(e) => {
              info('')
              const file = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (file)
                void run(async () => {
                  if (file.size > 65536) throw Error('请选择随安装包提供的版本说明 JSON')
                  const descriptor = await file.text().then((t) => {
                    try {
                      return JSON.parse(t)
                    } catch {
                      return null
                    }
                  })
                  if (descriptor?.product !== 'LifeOS' || typeof descriptor.version !== 'string')
                    throw Error('请选择 LifeOS 的版本说明 JSON')
                  const candidate = descriptor.version
                  info(
                    compareVersion(VERSION, candidate)
                      ? '发现新版本 ' + candidate + '，请先备份再下载安装包。'
                      : '当前已是相同或更新版本',
                  )
                })
            }}
          />
          {version && <p className="hint">{version}</p>}
          {error}
        </section>
      </div>
      <div className="stack">
        <FeedbackForm draft={draft} change={change} />
        <SavedFeedback />
      </div>
    </div>
  )
}
