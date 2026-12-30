import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Ellipsis, Monitor, Plus, X } from 'lucide-react'
import { useLife, type Page } from '../life'
import { now, today } from '../model'
import { useCalendar } from '../calendar'
import { agenda } from '../time'
import { startFocus } from '../Focus'
import { Modal } from '../ui'
import { reason, type Library } from '../library'
import { useAccess } from '../system/Access'
import { expandRepeat } from '../daily/rules'
import { sortedSpaces } from '../spaces/data'
import { NativeWidgetSettings } from '../NativeWidget'
import { bridge, nativeDesktop, listenHost, type HostMessage } from './Bridge'
import { Surface, type State, type Request } from './Surface'
import {
  defaultConfig,
  dimensions,
  kinds,
  layers,
  makeCard,
  moduleByKind,
  projectChoices,
  repeatChoices,
  sizes,
  studios,
  type Kind,
  type Config,
  type Geometry,
} from './cards'
import { updateHold } from './updateHold'
import './desktop.css'
export { DesktopWindow, isDesktopCard } from './Bridge'

const desktopKinds = Object.keys(kinds) as Kind[]
const layoutKey = (root: string) => 'lifeos.desktop.1/' + root
function readLayout(root: string): { cards: Config[]; positions: Partial<Record<Kind, Geometry>> } {
  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey(root)) || '{}')
    const cards = desktopKinds.flatMap((kind) => {
      const c = saved.cards?.find((item: Config) => item.kind === kind)
      if (
        !c ||
        !Object.hasOwn(sizes, c.size) ||
        !Object.hasOwn(layers, c.layer) ||
        !Array.isArray(c.habits) ||
        !Array.isArray(c.shortcuts)
      )
        return []
      return [
        {
          ...defaultConfig(kind),
          ...c,
          details: c.details === true,
          birthday: c.birthday === true,
          lived: c.lived === true,
        },
      ]
    })
    return { cards, positions: saved.positions || {} }
  } catch {
    return { cards: [], positions: {} }
  }
}
type Context = {
  cards: Config[]
  edit: (k: Kind) => void
  remove: (k: Kind) => void
  reveal: (k: Kind) => void
  holdForUpdate: () => Promise<() => void>
}
const Desk = createContext<Context | null>(null)
export function useDesktopHold() {
  return useContext(Desk)?.holdForUpdate
}
type Props = {
  children: ReactNode
  lib: Library
  jump: (page: Page, id: string, focus: string, d: string) => void
}

export function DesktopHost({ children, lib, jump }: Props) {
  const life = useLife()
  const access = useAccess()
  const root = lib.snapshot!.root
  const [hold] = useState(updateHold)
  const [resumed, resume] = useState(0)
  const [layout] = useState(() => readLayout(root))
  const [cards, setCards] = useState(layout.cards)
  const [draft, setDraft] = useState<Config>()
  const [preview, setPreview] = useState<Kind>()
  const [session] = useState(() => crypto.randomUUID())
  const label = (kind: Kind) => 'desk-' + session + '-' + kind
  const [connected, setConnected] = useState(false)
  const [issue, setIssue] = useState('')
  const [tick, refresh] = useState(0)
  const seq = useRef(0)
  const locked = useRef(access.locked)
  const busy = useRef(false)
  const conflict = useRef(false)
  const committed = useRef('')
  const blocked = access.locked
    ? 'LifeOS 已锁定'
    : lib.opening
      ? '正在切换资料库'
      : lib.conflict
        ? '请先在 LifeOS 处理冲突'
        : lib.changed
          ? '资料有变化，请重新读取'
          : ''
  const day = today()
  const token = useMemo(() => crypto.randomUUID(), [lib.snapshot, cards, day, blocked])
  const clock = useMemo(() => now(), [day, life.clock, tick])
  // A historical report can switch the main calendar to a different month.
  // Keep the desktop on today's calendar without asking for permissions.
  const separate =
    day.slice(0, 7) !== life.date.slice(0, 7) &&
    !blocked &&
    cards.some((c) => ['agenda', 'closing', 'tomorrow'].includes(c.kind))
  const calendar = useCalendar(separate ? life.settings.calendarIds : [], day, false)
  const plans = useMemo(() => {
    const items = separate ? agenda(life.records, calendar.events, life.settings) : life.items
    return new Map(
      cards.map((card) => [
        card.kind,
        blocked
          ? undefined
          : makeCard(card, { records: life.records, settings: life.settings, items, clock }),
      ]),
    )
  }, [life.records, life.settings, life.items, cards, blocked, clock, calendar.events, separate])
  const current = (k: Kind): State => ({ view: plans.get(k)?.view, token, blocked, at: clock })
  const remember = () => {
    try {
      localStorage.setItem(layoutKey(root), JSON.stringify(layout))
    } catch {
      setIssue('无法保存浮窗位置，请检查本机可用空间。')
    }
  }
  const fail = (e: unknown) => setIssue(reason(e))
  const remove = (k: Kind) => {
    const remaining = layout.cards.filter((c) => c.kind !== k)
    layout.cards = remaining
    setCards(remaining)
    remember()
    if (preview === k) setPreview(undefined)
    if (draft?.kind === k) setDraft(undefined)
  }
  const edit = (kind: Kind) => {
    const existing = cards.find((c) => c.kind === kind)
    setDraft(existing || { ...defaultConfig(kind), studio: studios(life.records)[0]?.id || '' })
  }
  const activate = (c: Config, reveal = false, resetSize = false) => {
    return bridge('open', label(c.kind), {
      ...dimensions[c.size],
      ...layout.positions[c.kind],
      layer: c.layer,
      reveal,
      resetSize,
    })
  }
  const reveal = (kind: Kind) => {
    const card = cards.find((c) => c.kind === kind)
    if (!card) return
    if (nativeDesktop) void activate(card, true).catch(fail)
    else setPreview(kind)
  }
  const save = (card: Config) => {
    const prior = cards.find((c) => c.kind === card.kind)
    const next = [...cards.filter((c) => c.kind !== card.kind), card]
    if (!prior || prior.size !== card.size) {
      const old = layout.positions[card.kind] || {}
      layout.positions[card.kind] = { x: old.x, y: old.y }
    }
    layout.cards = next
    setCards(next)
    remember()
    setDraft(undefined)
    setIssue('')
    if (!nativeDesktop) setPreview(card.kind)
    else life.notify(kinds[card.kind] + '浮窗已启用')
  }
  const focus = (kind: Kind) => (nativeDesktop ? bridge('focus', label(kind)) : Promise.resolve())
  const perform = async (kind: Kind, request: Request) => {
    if (hold.id) throw Error('请等待应用更新完成。')
    window.dispatchEvent(new Event('lifeos:desktop-active'))
    const { action, text } = request
    const plan = plans.get(kind)
    if (action === 'focus' || locked.current || blocked) {
      await focus(kind)
      if (action !== 'focus') throw Error('请先在主窗口确认。')
      return
    }
    if (!plan || request.token !== token || committed.current === token || plan.view.day !== today()) {
      refresh((v) => v + 1)
      throw Error('内容已刷新，请重新确认。')
    }
    if (action === 'settings') {
      await focus(kind)
      if (document.querySelector('dialog[open]')) throw Error('请先完成主窗口中的编辑。')
      setPreview(undefined)
      edit(kind)
      return
    }
    if (busy.current || lib.busy) throw Error('资料正在保存，请稍后再试。')
    const run = plan.actions[action]
    if (!run) throw Error('该操作已不可用。')
    const outcome = run(text || '')
    if ('edits' in outcome) {
      busy.current = true
      conflict.current = false
      try {
        await lib.save(...expandRepeat(life.records, outcome.edits))
        committed.current = token
        if (conflict.current) throw Error('已处理外部冲突，请在主窗口核对结果。')
      } finally {
        busy.current = false
      }
      return
    }
    await focus(kind)
    if (locked.current || document.querySelector('dialog[open]')) throw Error('请先完成主窗口中的编辑。')
    setPreview(undefined)
    if ('pomodoro' in outcome) startFocus()
    else if ('money' in outcome) {
      jump('money', '', '', today())
      life.open({ mode: 'money' })
    } else jump(outcome.page, outcome.space, outcome.focus, outcome.day)
  }
  const publish = (kind: Kind, ready = false) => {
    const snapshot = hold.id
      ? { token: '', at: now(), blocked: '正在准备更新', probe: hold.id }
      : locked.current
        ? { token: '', at: now(), blocked: 'LifeOS 已锁定' }
        : current(kind)
    return bridge('state', label(kind), { ...snapshot, sequence: ++seq.current, ready })
  }
  const holdForUpdate = async () => {
    if (busy.current || document.querySelector('.desk-preview [data-has-draft]'))
      throw Error('请先完成桌面浮窗中的编辑。')
    const live = nativeDesktop ? cards : []
    return hold.acquire(
      live.map((c) => label(c.kind)),
      () => Promise.all(live.map((c) => publish(c.kind))),
      () => resume((v) => v + 1),
    )
  }
  const receiver = useRef<(message: HostMessage) => void>(() => {})
  useLayoutEffect(() => {
    receiver.current = (m) => {
      const card = cards.find((c) => label(c.kind) === m.label)
      if (!card) return
      const k = card.kind
      if (m.event === 'move' || m.event === 'resize') {
        layout.positions[k] = { ...layout.positions[k], ...m.data }
        remember()
      } else if (m.event === 'closed') remove(k)
      else if (m.event === 'ready') {
        if (m.data?.probe) return hold.acknowledge(m.label, m.data.probe, !!m.data.dirty)
        refresh((v) => v + 1)
        void publish(k, !m.data?.refresh).catch(fail)
      } else if (m.event === 'choose') {
        const reply = (error?: string) => bridge('reply', m.label, { id: m.data.id, error })
        void perform(k, m.data)
          .then(
            () => reply(),
            (e) => reply(reason(e)),
          )
          .catch(fail)
      }
    }
  })
  useEffect(() => {
    if (!nativeDesktop) return
    let mounted = true
    const stop = listenHost((m) => receiver.current(m))
    void stop
      .then(() => {
        if (mounted) setConnected(true)
      })
      .catch(fail)
    return () => {
      mounted = false
      void stop.then((fn) => fn()).catch(() => {})
      for (const c of layout.cards) void bridge('remove', label(c.kind)).catch(() => {})
    }
  }, [])
  const ticker =
    cards.some((c) => c.kind === 'timer') &&
    life.records.some(
      (s) =>
        s.kind === 'session' &&
        !s.deleted_at &&
        (s.focusClock?.phase === 'work' || s.focusClock?.phase === 'rest'),
    )
  useEffect(() => {
    if (!ticker || blocked) return
    const timer = window.setInterval(() => refresh((v) => v + 1), 1000)
    return () => window.clearInterval(timer)
  }, [ticker, blocked])
  const previous = useRef<Config[]>([])
  useEffect(() => {
    if (!connected) return
    for (const c of previous.current)
      if (!cards.some((card) => card.kind === c.kind)) void bridge('remove', label(c.kind)).catch(fail)
    for (const c of cards) {
      const prev = previous.current.find((card) => card.kind === c.kind)
      if (prev !== c) void activate(c, true, prev?.size !== c.size).catch(fail)
    }
    previous.current = cards
  }, [cards, connected])
  useLayoutEffect(() => {
    locked.current = access.locked
    const mask = () => {
      locked.current = true
      if (connected) for (const c of cards) void publish(c.kind).catch(fail)
    }
    window.addEventListener('lifeos:lock', mask)
    if (connected) for (const c of cards) void publish(c.kind).catch(fail)
    return () => window.removeEventListener('lifeos:lock', mask)
  }, [access.locked, connected, cards, token, plans, resumed])
  useEffect(() => {
    if (lib.conflict && busy.current) {
      conflict.current = true
      if (nativeDesktop && cards[0]) void focus(cards[0].kind).catch(fail)
    }
  }, [lib.conflict])
  return (
    <Desk.Provider value={{ cards, edit, remove, reveal, holdForUpdate }}>
      {children}
      {issue && !blocked && (
        <div className="toast desk-toast" role="alert">
          {issue}{' '}
          <button className="link" onClick={() => setIssue('')}>
            知道了
          </button>
        </div>
      )}
      {draft && !blocked && (
        <Configure value={draft} set={setDraft} save={save} close={() => setDraft(undefined)} cards={cards} />
      )}
      {preview && !draft && !nativeDesktop && (
        <div className="desk-preview" role="region" aria-label="浮窗预览">
          <Surface
            key={preview}
            state={current(preview)}
            send={(r) => perform(preview, r)}
            close={() => setPreview(undefined)}
          />
        </div>
      )}
    </Desk.Provider>
  )
}

export function DesktopButton() {
  const desk = useContext(Desk)
  if (!desk) return null
  return (
    <button className="icon-btn" aria-label="桌面" title="桌面小组件" onClick={() => desk.edit('tasks')}>
      <Monitor />
    </button>
  )
}
const slots: Partial<Record<string, Kind>> = {
  overview: 'quick',
  focus: 'goal',
  tasks: 'tasks',
  agenda: 'agenda',
  activity: 'timer',
  pomodoro: 'timer',
  habits: 'habits',
  closing: 'closing',
  spaces: 'creator',
  tomorrow: 'tomorrow',
}
export function CardMenu({ slot }: { slot: string }) {
  const desk = useContext(Desk)
  const kind = slots[slot]
  if (!desk || !kind) return null
  return (
    <button
      className="desk-menu icon-btn"
      onClick={() => desk.edit(kind)}
      aria-label={kinds[kind] + ' · 在桌面显示'}
      title="在桌面显示"
    >
      <Ellipsis />
    </button>
  )
}
export function DesktopSettings() {
  const desk = useContext(Desk)
  if (!desk) return null
  return (
    <section className="card stack desktop-settings">
      <div className="between wrap">
        <h2>
          <Monitor />
          桌面小组件
        </h2>
        <button className="link" onClick={() => desk.edit('tasks')}>
          <Plus />
          添加浮窗
        </button>
      </div>
      <p className="muted">
        {nativeDesktop
          ? '应用运行时可用，拖动标题栏移动，拖动边缘缩放。'
          : '当前仅提供页内预览。桌面版支持独立浮窗。'}{' '}
        关闭浮窗会保留原记录。布局仅保存在本机，按资料库区分。
      </p>
      {desk.cards.map((c) => (
        <div key={c.kind} className="between wrap">
          <button className="link" onClick={() => desk.reveal(c.kind)}>
            {kinds[c.kind]}{' '}
            <small>
              {sizes[c.size]} · {layers[c.layer]}
            </small>
          </button>
          <div className="row">
            <button className="btn" onClick={() => desk.edit(c.kind)}>
              设置
            </button>
            <button
              className="icon-btn"
              aria-label={'移除' + kinds[c.kind] + '浮窗'}
              onClick={() => desk.remove(c.kind)}
            >
              <X />
            </button>
          </div>
        </div>
      ))}
      <NativeWidgetSettings />
    </section>
  )
}

function Configure({
  value,
  set,
  save,
  close,
  cards,
}: {
  value: Config
  set: (next: Config) => void
  save: (c: Config) => void
  close: () => void
  cards: Config[]
}) {
  const life = useLife()
  const records = life.records
  const enabled = sortedSpaces(records)
  const options = studios(records)
  const habits = value.kind === 'habits' ? repeatChoices(records, value.space, today()) : []
  const goals = value.kind === 'goal' ? projectChoices(records, value.space) : []
  const c = {
    ...value,
    habits: value.habits.map((id) => habits.find((h) => h.alias === id)?.id || id),
    goal: goals.find((p) => p.origin_id === value.goal)?.id || value.goal,
  }
  const module = moduleByKind[c.kind]
  const spaces = module ? enabled.filter((s) => s.modules.includes(module)) : []
  const selected = cards.some((item) => item.kind === c.kind)
  const update = (fields: Partial<Config>) => set({ ...c, ...fields })
  const pick = (field: 'habits' | 'shortcuts', id: string) =>
    update({ [field]: c[field].includes(id) ? c[field].filter((t) => t !== id) : [...c[field], id] })
  const view = makeCard(c, life).view
  const invalid =
    (c.kind === 'creator' && !options.some((s) => s.id === c.studio)) ||
    (c.kind === 'quick' && !c.shortcuts.length) ||
    (!!c.space && !spaces.some((s) => s.id === c.space))
  const names = c.kind === 'tasks' ? { small: '下一件', medium: '核心三件', large: '含截止提醒' } : undefined
  return (
    <Modal title="在桌面显示" onClose={close}>
      <div className="desk-config">
        <section className="desk-controls">
          <label>
            桌面卡片
            <select
              value={c.kind}
              onChange={(e) => {
                const key = e.target.value as Kind
                set(
                  cards.find((item) => item.kind === key) || {
                    ...defaultConfig(key),
                    studio: options[0]?.id || '',
                  },
                )
              }}
            >
              {desktopKinds.map((key) => (
                <option key={key} value={key}>
                  {kinds[key]}
                  {cards.some((item) => item.kind === key) ? ' · 已启用' : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="desk-option-pair">
            <label>
              初始尺寸
              <select value={c.size} onChange={(e) => update({ size: e.target.value as Config['size'] })}>
                {(Object.keys(sizes) as Config['size'][]).map((size) => (
                  <option key={size} value={size}>
                    {sizes[size]}
                    {names ? ' · ' + names[size] : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              显示层级
              <select value={c.layer} onChange={(e) => update({ layer: e.target.value as Config['layer'] })}>
                {(Object.keys(layers) as Config['layer'][]).map((key) => (
                  <option key={key} value={key}>
                    {layers[key]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {module && (
            <label>
              {c.kind === 'quick' ? '新增事项归属' : '工作区范围'}
              <select
                value={c.space}
                onChange={(e) => update({ space: e.target.value, habits: [], goal: '' })}
              >
                <option value="">{c.kind === 'quick' ? '不归属工作区' : '全部可用工作区与个人记录'}</option>
                {c.space && !spaces.some((s) => s.id === c.space) && (
                  <option value={c.space}>原工作区不可用</option>
                )}
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {c.kind === 'quick' && (
            <div className="row wrap">
              {[
                ['task', '新事项'],
                ['idea', '记灵感'],
                ['expense', '记账入口'],
              ].map(([id, title]) => (
                <label className="checkline" key={id}>
                  <input
                    type="checkbox"
                    checked={c.shortcuts.includes(id)}
                    onChange={() => pick('shortcuts', id)}
                  />
                  {title}
                </label>
              ))}
            </div>
          )}
          {(c.kind === 'creator' || (c.kind === 'quick' && c.shortcuts.includes('idea'))) && (
            <label>
              创作室
              {options.length ? (
                <select value={c.studio} onChange={(e) => update({ studio: e.target.value })}>
                  {!options.some((s) => s.id === c.studio) && <option value="">选择创作室</option>}
                  {options.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              ) : (
                <button
                  className="link"
                  onClick={() => {
                    close()
                    life.navigate('spaces')
                  }}
                >
                  先去启用个人创作室
                </button>
              )}
            </label>
          )}
          {c.kind === 'goal' && (
            <label>
              展示的项目
              <select value={c.goal} onChange={(e) => update({ goal: e.target.value })}>
                <option value="">自动选择项目</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {c.kind === 'habits' && (
            <div className="desk-picker">
              <small className="muted">最多 4 个系列，留空时跟随今日安排。</small>
              {habits.map((h) => (
                <label className="checkline" key={h.id}>
                  <input
                    type="checkbox"
                    disabled={!c.habits.includes(h.id) && c.habits.length >= 4}
                    checked={c.habits.includes(h.id)}
                    onChange={() => pick('habits', h.id)}
                  />
                  {h.title}
                </label>
              ))}
              {c.habits.length > 0 && (
                <button className="link" onClick={() => update({ habits: [] })}>
                  清空所选
                </button>
              )}
            </div>
          )}
          {c.kind !== 'closing' && (
            <label className="checkline">
              <input
                type="checkbox"
                checked={c.details}
                onChange={(e) => update({ details: e.target.checked })}
              />
              允许显示标题与明细
            </label>
          )}
          {c.kind === 'tomorrow' && (
            <div className="row wrap">
              <label className="checkline">
                <input
                  type="checkbox"
                  checked={c.birthday}
                  onChange={(e) => update({ birthday: e.target.checked })}
                />
                显示生日
              </label>
              <label className="checkline">
                <input
                  type="checkbox"
                  checked={c.lived}
                  onChange={(e) => update({ lived: e.target.checked })}
                />
                显示已生活天数
              </label>
            </div>
          )}
          <p className="muted">
            浮窗跟随今天。锁定后隐藏内容，日记正文、稿件正文和金额始终不显示。此处仅保存桌面偏好。
          </p>
          <div className="between">
            <button className="btn" onClick={close}>
              取消
            </button>
            <button className="btn primary" disabled={invalid} onClick={() => save(c)}>
              {selected ? '更新浮窗' : '添加到桌面'}
            </button>
          </div>
        </section>
        <section className="desk-sample">
          <small>浮窗预览　·　{sizes[c.size]}</small>
          <div className="desk-example" inert style={{ maxWidth: dimensions[c.size].w }}>
            <Surface preview state={{ view, token: '', at: life.clock }} send={async () => {}} />
          </div>
          <small>
            {nativeDesktop ? '可拖动标题栏移动，拖动边缘缩放。' : '浏览器仅供预览。桌面应用可独立显示。'}{' '}
            在「全局设置 → 偏好与数据」管理浮窗与系统小组件。
          </small>
        </section>
      </div>
    </Modal>
  )
}
