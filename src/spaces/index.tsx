import { lazy, Suspense, useMemo, useState } from 'react'
import {
  Archive,
  ArrowDown,
  ArrowUp,
  BookOpen,
  BriefcaseBusiness,
  CalendarClock,
  CheckCheck,
  ChevronRight,
  Flag,
  Flower2,
  Heart,
  House,
  Layers,
  NotebookPen,
  PenLine,
  Plane,
  Plus,
  Puzzle,
  Settings2,
  Sparkles,
  Target,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { active, duration, now, type Entry } from '../model'
import { goalProgress, habitCount, resumePins } from '../daily/rules'
import { useLife } from '../life'
import { PageToolbar } from '../PageLayout'
import { Modal, useAction } from '../ui'
import type { Space, ModuleKey, Variant } from './types'
import { allSpaces, createSpace, modules, spaceTotals, variants } from './data'
import { isStudio } from './studio'
import { Notebook } from './Notebook'
import { RecordEmpty } from './RecordControls'
import './spaces.css'

const Studio = lazy(async () => ({ default: (await import('./StudioPage')).Studio }))
export { sortedSpaces } from './data'
export { TimerTools } from './Timing'
export type { Space } from './types'

export const spaceIcons: Record<string, LucideIcon> = {
  creator: PenLine,
  exam: Flag,
  wellness: Flower2,
  archive: Archive,
  custom: Puzzle,
  home: House,
  trip: Plane,
  work: BriefcaseBusiness,
  read: BookOpen,
  love: Heart,
}
const iconNames: Record<string, string> = {
  creator: '钢笔',
  exam: '旗帜',
  wellness: '花朵',
  archive: '档案盒',
  custom: '拼图',
  home: '房屋',
  trip: '飞机',
  work: '公文包',
  read: '书本',
  love: '爱心',
}
const moduleIcons: Record<ModuleKey, LucideIcon> = {
  goals: Target,
  tasks: CheckCheck,
  projects: Layers,
  habits: Sparkles,
  journal: NotebookPen,
  time: CalendarClock,
  money: Wallet,
}
const keys = Object.keys(modules) as ModuleKey[]
const displayMoney = (value: number) =>
  '¥' + (value / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
function SpaceMark({ space }: { space: Space }) {
  const Glyph = spaceIcons[space.icon ?? space.variant ?? 'custom'] ?? Puzzle
  return (
    <span className="sp-mark">
      <Glyph size={18} />
    </span>
  )
}
function EditSpace({
  initial,
  spaces,
  close,
  newSpace = false,
}: {
  initial: Space
  spaces: Space[]
  close: () => void
  newSpace?: boolean
}) {
  const { records, save, notify } = useLife()
  const [s, set] = useState(initial)
  const { run, busy, error } = useAction()
  const removed = initial.modules.filter((k) => !s.modules.includes(k))
  function toggleModule(mod: string) {
    set({ ...s, modules: s.modules.includes(mod) ? s.modules.filter((k) => k !== mod) : [...s.modules, mod] })
  }
  async function submit() {
    const title = s.title.trim()
    if (!title) throw Error('请填写工作区名称')
    if (spaces.some((other) => other.id !== s.id && other.title.toLowerCase() === title.toLowerCase()))
      throw Error('已有同名工作区，请换一个名称。')
    if (!s.modules.length && s.variant === 'custom') throw Error('请至少勾选一项功能。')
    await save(resumePins(records, { ...s, title, updated_at: now() }))
    notify((newSpace ? '已新建 ' : '已更新 ') + title)
    close()
  }
  return (
    <Modal title={newSpace ? '新建工作区' : '工作区设置'} onClose={close}>
      <form
        className="fields sp-form"
        onSubmit={(e) => {
          e.preventDefault()
          void run(submit)
        }}
      >
        <label>
          工作区名称
          <input
            data-focus
            required
            maxLength={40}
            value={s.title}
            placeholder="例如 家庭装修"
            onChange={(e) => set({ ...s, title: e.target.value })}
          />
        </label>
        {newSpace && (
          <label>
            工作区类型
            <select
              value={s.variant}
              onChange={(e) => {
                const variant = e.target.value as Variant
                set({ ...s, variant, icon: variant, modules: [...variants[variant].modules] })
              }}
            >
              <option value="custom">自由组合</option>
              {Object.entries(variants)
                .filter(([k]) => k !== 'custom')
                .map(([k, d]) => (
                  <option value={k} key={k}>
                    {d.title}
                  </option>
                ))}
            </select>
          </label>
        )}
        <div>
          <small>图标</small>
          <div className="sp-icons">
            {Object.entries(spaceIcons).map(([id, Icon]) => (
              <button
                key={id}
                type="button"
                className="icon-btn"
                aria-label={iconNames[id]}
                title={iconNames[id]}
                aria-pressed={s.icon === id}
                onClick={() => set({ ...s, icon: id })}
              >
                <Icon />
              </button>
            ))}
          </div>
        </div>
        <fieldset>
          <legend>选用功能</legend>
          {keys.map((key) => (
            <label key={key}>
              <input type="checkbox" checked={s.modules.includes(key)} onChange={() => toggleModule(key)} />
              {modules[key]}
            </label>
          ))}
          {s.variant === 'custom' && (
            <label>
              <input
                type="checkbox"
                checked={s.modules.includes('studio')}
                onChange={() => toggleModule('studio')}
              />
              个人创作室
            </label>
          )}
        </fieldset>
        {removed.length > 0 ? (
          <div className="warning">
            将隐藏{removed.map((k) => (k === 'studio' ? '个人创作室' : modules[k as ModuleKey])).join('、')}
            ，相关记录仍保留在日常模块的统计和明细中。
          </div>
        ) : (
          <small className="muted">
            可以随时调整所选功能。{s.variant !== 'custom' && '专属记录会始终留在此工作区。'}
          </small>
        )}
        {error}
        <div className="between">
          <button type="button" className="link" onClick={close}>
            取消
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {newSpace ? '创建并启用' : '保存设置'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
export function SpacesPage() {
  const { records, navigate, save, notify } = useLife()
  const spaces = useMemo(() => allSpaces(records), [records])
  const [edit, setEdit] = useState<Space>()
  const { run, busy, error } = useAction()
  const toggle = (s: Space) =>
    run(async () => {
      await save(resumePins(records, { ...s, enabled: !s.enabled, updated_at: now() }))
      notify(s.enabled ? '已停用，原有记录继续保留' : '已启用 ' + s.title)
    })
  function move(index: number, by: number) {
    const reordered = [...spaces]
    reordered.splice(index + by, 0, ...reordered.splice(index, 1))
    void run(() => save(...reordered.map((s, i) => ({ ...s, order: i, updated_at: now() }))))
  }
  return (
    <div className="sp-root stack card">
      <PageToolbar
        start={
          <h2>
            已启用 {spaces.filter((s) => s.enabled).length} / {spaces.length} 个工作区
          </h2>
        }
        end={
          <button
            className="btn primary"
            onClick={() => setEdit({ ...createSpace('custom'), order: spaces.length })}
          >
            <Plus />
            新建工作区
          </button>
        }
      />
      {error}
      <div className="sp-shelves">
        <div className="sp-heading" aria-hidden="true">
          <span>工作区</span>
          <span>关联功能</span>
          <span>排序与设置</span>
          <span>启用</span>
        </div>
        {spaces.map((s, i) => {
          const d = variants[s.variant ?? 'custom'] ?? variants.custom
          const count = s.entries?.filter((entry) => !entry.deleted_at).length ?? 0
          return (
            <article key={s.id} className="sp-space" aria-label={s.title} data-enabled={s.enabled}>
              <SpaceMark space={s} />
              <div className="sp-caption">
                <div className="row wrap">
                  {s.enabled ? (
                    <button
                      className="sp-enter"
                      aria-label={'进入' + s.title}
                      onClick={() => navigate('space', s.id)}
                    >
                      {s.title} <ChevronRight size={14} />
                    </button>
                  ) : (
                    <b>{s.title}</b>
                  )}
                  {s.id !== 'space_' + s.variant && (
                    <small>{s.variant === 'custom' ? '自定义' : d.title + ' · 自定义'}</small>
                  )}
                  {count > 0 && <small>{count} 条专属记录</small>}
                </div>
                {!s.enabled && s.variant !== 'custom' && <p>{d.hint}</p>}
              </div>
              <p className="sp-summary">
                {s.modules
                  .map((mod) => (mod === 'studio' ? '个人创作室' : modules[mod as ModuleKey]))
                  .join(' · ') || '仅专属记录'}
              </p>
              <div className="row sp-order">
                <button
                  className="icon-btn"
                  aria-label={'上移' + s.title}
                  title="上移"
                  disabled={!i || busy}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp />
                </button>
                <button
                  className="icon-btn"
                  aria-label={'下移' + s.title}
                  title="下移"
                  disabled={i === spaces.length - 1 || busy}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown />
                </button>
                <button className="link" aria-label={'设置' + s.title} onClick={() => setEdit(s)}>
                  设置
                </button>
              </div>
              <button
                role="switch"
                aria-label={(s.enabled ? '停用' : '启用') + s.title}
                title={s.enabled ? '停用并保留记录' : '启用'}
                className="sp-switch"
                aria-checked={s.enabled}
                disabled={busy}
                onClick={() => void toggle(s)}
              >
                <i />
              </button>
            </article>
          )
        })}
      </div>
      <small>启用后显示在侧栏，停用会保留记录和关联。重新启用时，原置顶项会在工作台有空位后恢复。</small>
      {edit && (
        <EditSpace
          initial={edit}
          spaces={spaces}
          close={() => setEdit(undefined)}
          newSpace={!spaces.some((s) => s.id === edit.id)}
        />
      )}
    </div>
  )
}

function moduleData(records: Entry[], space: Space) {
  const t = spaceTotals(records, space)
  const goals = active(records, 'goal').filter((g) => g.space_id === space.id)
  const journals = active(records, 'journal')
    .filter((g) => g.space_id === space.id)
    .sort((a, b) => b.date.localeCompare(a.date))
  const habits = active(records, 'habit').filter((g) => g.space_id === space.id && !g.archived)
  const open = t.work.filter((t) => !['completed', 'cancelled'].includes(t.status))
  return {
    tasks: { value: open.length + ' 件待办', names: open.map((n) => n.title) },
    projects: { value: t.projects.size + ' 个项目', names: [...t.projects] },
    habits: { value: habits.length + ' 个习惯', names: habits.map((n) => n.title) },
    goals: { value: goals.length + ' 个目标', names: goals.map((n) => n.title) },
    journal: { value: journals.length + ' 篇日记', names: journals.map((n) => n.date) },
    time: { value: t.rows.length ? duration(t.minutes) : '未记录', names: t.selected.map((n) => n.title) },
    money: {
      value: t.costs.length ? displayMoney(t.expense) : '未记支出',
      names: t.costs.map((n) => n.name || n.merchant || n.category_id || '支出'),
    },
  }
}

function WorkspaceActivity({ space }: { space: Space }) {
  const { records, open, navigate } = useLife()
  const [filter, change] = useState('')
  const recent = useMemo(() => {
    const { work, rows, costs } = spaceTotals(records, space)
    const events: {
      id: string
      module: ModuleKey
      title: string
      detail: string
      stamp: string
      act: () => void
    }[] = []
    function add(module: ModuleKey, record: Entry, title: string, detail: string, act: () => void) {
      if (space.modules.includes(module))
        events.push({ id: record.id, module, title, detail, stamp: record.updated_at, act })
    }
    for (const t of work)
      add('tasks', t, t.title, t.status === 'completed' ? '已完成' : t.planned_date || '收件箱', () =>
        open({ mode: 'task', task: t }),
      )
    for (const { record: s, minutes } of rows)
      add('time', s, s.title, s.date + ' · ' + duration(minutes), () =>
        open({ mode: 'time', type: s.precision === 'exact' ? 'exact' : 'approximate', session: s }),
      )
    for (const t of costs)
      add(
        'money',
        t,
        t.name || t.merchant || '支出',
        (t.category_id || '待分类') + ' · ' + displayMoney(t.amount_minor),
        () => open({ mode: 'money', record: t }),
      )
    for (const p of active(records, 'project').filter((r) => r.space_id === space.id))
      add('projects', p, p.title, p.archived ? '已归档' : p.deadline || '进行中', () =>
        navigate('projects', space.id, p.id),
      )
    for (const g of active(records, 'goal').filter((r) => r.space_id === space.id))
      add('goals', g, g.title, goalProgress(g, records).label, () => navigate('goals', space.id, g.id))
    for (const h of active(records, 'habit').filter((r) => r.space_id === space.id && !r.archived))
      add('habits', h, h.title, '已打卡 ' + habitCount(h) + ' 天', () => navigate('habits', space.id, h.id))
    for (const j of active(records, 'journal').filter((r) => r.space_id === space.id))
      add('journal', j, j.title, j.status === 'completed' ? '完成' : '草稿', () =>
        navigate('journal', space.id, j.id),
      )
    return events.sort((a, b) => b.stamp.localeCompare(a.stamp))
  }, [space, records, navigate, open])
  const visible = recent.filter((r) => !filter || r.module === filter).slice(0, 12)
  return (
    <section className="sp-section card stack">
      <PageToolbar
        start={<h2>最近更新</h2>}
        end={
          <div className="row wrap sp-filter">
            {['', ...keys.filter((k) => space.modules.includes(k))].map((k) => (
              <button key={k} className="badge" aria-pressed={filter === k} onClick={() => change(k)}>
                {modules[k as ModuleKey] || '全部'}
              </button>
            ))}
          </div>
        }
      />
      {visible.length ? (
        <div>
          {visible.map((r) => {
            const Icon = moduleIcons[r.module]
            return (
              <button key={r.id} className="sp-activity" onClick={r.act}>
                <span>
                  <Icon size={15} /> {modules[r.module]}
                </span>
                <b className="ellipsis" title={r.title}>
                  {r.title}
                </b>
                <small className="ellipsis" title={r.detail}>
                  {r.detail}
                </small>
                <ChevronRight size={15} />
              </button>
            )
          })}
        </div>
      ) : (
        <RecordEmpty
          hint={filter ? '该功能还没有关联记录。' : '可从上方功能新增记录，或在已有记录中选择此工作区。'}
        />
      )}
    </section>
  )
}

function useSpace() {
  const { records, spaceId } = useLife()
  const spaces = useMemo(() => allSpaces(records), [records])
  return { spaces, space: spaces.find((s) => s.id === spaceId && s.enabled) }
}

export function SpaceTools() {
  const { navigate } = useLife()
  const { space, spaces } = useSpace()
  const [editing, setEditing] = useState(false)
  if (!space) return null
  return (
    <div className="row sp-tools">
      <button className="link" onClick={() => navigate('spaces')}>
        全部工作区
      </button>
      <button className="btn" onClick={() => setEditing(true)}>
        <Settings2 />
        调整功能
      </button>
      {editing && <EditSpace initial={space} spaces={spaces} close={() => setEditing(false)} />}
    </div>
  )
}

export function SpacePage() {
  const { records, navigate } = useLife()
  const { space } = useSpace()
  const data = useMemo(() => space && moduleData(records, space), [space, records])
  if (!space || !data)
    return (
      <section className="card between wrap">
        <p>工作区未启用，已有记录仍在资料库中。</p>
        <button className="btn" onClick={() => navigate('spaces')}>
          管理工作区
        </button>
      </section>
    )
  const linkedModules = keys.filter((k) => space.modules.includes(k))
  return (
    <div className="sp-root stack" key={space.id}>
      {isStudio(space) && (
        <Suspense fallback={<p role="status">正在打开创作室…</p>}>
          <Studio key={space.id} space={space} />
        </Suspense>
      )}
      {linkedModules.length > 0 && (
        <div
          className="sp-modules summary-strip"
          role="group"
          aria-label="关联功能"
          data-count={linkedModules.length}
        >
          {linkedModules.map((k) => {
            const Icon = moduleIcons[k]
            const m = data[k]
            return (
              <button key={k} aria-label={'进入' + modules[k]} onClick={() => navigate(k, space.id)}>
                <span className="row">
                  <Icon size={16} /> {modules[k]}
                  <ChevronRight size={14} />
                </span>
                <b>{m.value}</b>
                {!!m.names.length && (
                  <small className="ellipsis" title={m.names.slice(0, 4).join(' · ')}>
                    {m.names.slice(0, 2).join(' · ')}
                  </small>
                )}
              </button>
            )
          })}
        </div>
      )}
      {!isStudio(space) && space.variant && space.variant !== 'custom' && variants[space.variant] && (
        <Notebook key={space.id} space={space} />
      )}
      {(!space.variant || space.variant === 'custom') && linkedModules.length > 0 && (
        <WorkspaceActivity key={space.modules.join('/')} space={space} />
      )}
    </div>
  )
}
