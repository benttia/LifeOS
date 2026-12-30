import { useState, useEffect, useMemo, useRef } from 'react'
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Database,
  LayoutDashboard,
  Leaf,
  ListChecks,
  Menu,
  PanelsTopLeft,
  Search,
  Settings2,
  NotebookPen,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { type Page, useLife } from './life'
import { type Library, desktop } from './library'
import { addDays, moveMonth, period, today } from './model'
import { type Space, spaceIcons } from './spaces'
import { days } from './time'
import { calendarActivity } from './daily/calendarActivity'
import { Modal } from './ui'
import { UpdateBadge } from './system/Updates'
import './navigation.css'

export const pageNames: Record<Page, string> = {
  home: '今日工作台',
  tasks: '任务看板',
  projects: '项目管理',
  time: '时间安排',
  timeBoard: '时间去向',
  privacy: '隐私与密码',
  money: '财务看板',
  family: '记账与流水',
  goals: '目标管理',
  habits: '习惯追踪',
  journal: '记事本',
  reports: '综合报告',
  settings: '偏好与数据',
  spaces: '工作区管理',
  assistant: 'AI 账户与助手',
  system: '关于 LifeOS',
  space: '我的工作区',
}

type Section = { title: string; icon: LucideIcon; pages: Page[] }
const primary: Section[] = [
  { title: pageNames.home, icon: LayoutDashboard, pages: ['home'] },
  { title: '项目与任务', icon: ListChecks, pages: ['tasks', 'projects'] },
  { title: '时间管理', icon: Clock3, pages: ['timeBoard', 'time'] },
  { title: '财务管理', icon: Wallet, pages: ['money', 'family'] },
  { title: '记事本', icon: NotebookPen, pages: ['journal'] },
]
const preferences: Section = {
  title: '全局设置',
  icon: Settings2,
  pages: ['settings', 'spaces', 'privacy', 'assistant', 'system'],
}

const workspace: Section = { title: pageNames.space, icon: PanelsTopLeft, pages: ['space'] }
export function sectionFor(page: Page): Section {
  if (page === 'reports') return { title: '综合复盘', icon: LayoutDashboard, pages: ['reports'] }
  if (page === 'space') return workspace
  return primary.find((section) => section.pages.includes(page)) ?? preferences
}

export function SectionLinks({ page }: { page: Page }) {
  const { navigate, spaceId } = useLife()
  const section = sectionFor(page)
  if (spaceId || section.pages.length === 1) return null
  return (
    <nav className="section-links" aria-label="二级导航">
      {section.pages.map((p) => (
        <button
          key={p}
          aria-current={p === page ? 'page' : undefined}
          onClick={() => {
            if (page !== p) navigate(p)
          }}
        >
          {pageNames[p]}
        </button>
      ))}
    </nav>
  )
}

export function Brand() {
  return (
    <div className="brand">
      <span>
        <Leaf />
      </span>
      LifeOS
    </div>
  )
}

function MiniMonth({
  date,
  select,
  timeScope,
}: {
  date: string
  select: (d: string) => void
  timeScope?: string
}) {
  const { records, items } = useLife()
  const [anchor, setAnchor] = useState(date)
  const [hover, preview] = useState('')
  useEffect(() => setAnchor(date), [date])
  const range = period(anchor, 'month')
  const begin = period(range.start, 'week').start
  const end = period(addDays(range.end, -1), 'week').end
  const marks = useMemo(
    () => calendarActivity(records, items, { start: begin, end }, timeScope),
    [records, items, begin, end, timeScope],
  )
  const description = (day: string) => [...(marks.get(day) ?? [])].join(' · ')
  return (
    <section className="mini-month">
      <div className="between">
        <button className="icon-btn" aria-label="日历上个月" onClick={() => setAnchor(moveMonth(anchor, -1))}>
          <ChevronLeft />
        </button>
        <button
          className="month-name"
          title="回到今天"
          onClick={() => {
            setAnchor(today())
            select(today())
          }}
        >
          {anchor.slice(0, 4)} 年 {Number(anchor.slice(5, 7))} 月
        </button>
        <button className="icon-btn" aria-label="日历下个月" onClick={() => setAnchor(moveMonth(anchor, 1))}>
          <ChevronRight />
        </button>
      </div>
      <div className="mini-grid" onMouseLeave={() => preview('')} onBlur={() => preview('')}>
        {[...'一二三四五六日'].map((n) => (
          <span key={n}>{n}</span>
        ))}
        {days({ start: begin, end }).map((d) => (
          <button
            key={d}
            className={(d < range.start || d >= range.end ? 'outside ' : '') + (d === today() ? 'today' : '')}
            aria-label={d}
            aria-description={description(d) || undefined}
            data-activity={marks.has(d) || undefined}
            aria-pressed={d === date}
            onMouseEnter={() => preview(d)}
            onFocus={() => preview(d)}
            onClick={() => select(d)}
          >
            {+d.slice(8)}
          </button>
        ))}
      </div>
      <small className="mini-hint">
        {description(hover) ||
          (timeScope === undefined ? '圆点表示当天有安排或记录' : '圆点表示当天有安排或时间记录')}
      </small>
    </section>
  )
}

type SidebarProps = {
  page: Page
  lib: Library
  spaces: Space[]
  onSearch: () => void
  selectDay: (day: string) => void
}
export function Sidebar({ page, lib, spaces, onSearch, selectDay }: SidebarProps) {
  const { date, spaceId, navigate, settings } = useLife()
  const [drawer, showDrawer] = useState(false)
  const [calendar, showCalendar] = useState(false)
  const [collapsed, collapse] = useState(false)
  const section = sectionFor(page)
  const links = useRef<HTMLElement>(null)
  const root = lib.snapshot!.root
  const shortcuts = settings.profile?.shortcuts !== false
  useEffect(() => {
    if (!drawer) return
    const wide = matchMedia('(min-width: 971px)')
    function resize() {
      if (wide.matches) showDrawer(false)
    }
    wide.addEventListener('change', resize)
    return () => wide.removeEventListener('change', resize)
  }, [drawer])
  useEffect(() => {
    if (spaceId) collapse(false)
  }, [spaceId])
  useEffect(() => {
    const current = links.current?.querySelector<HTMLElement>('[aria-current=page]')
    if (current) current.scrollIntoView({ block: 'nearest' })
  }, [spaceId, section, drawer, collapsed])
  function visit(p: Page, id?: string) {
    showDrawer(false)
    navigate(p, id)
  }
  const nav = (
    <nav ref={links} aria-label="主导航" className="rail-links">
      {primary.map(({ title, icon: Icon, pages }) => (
        <button
          key={title}
          aria-current={!spaceId && pages.includes(page) ? 'page' : undefined}
          title={pages.length > 1 ? pages.map((p) => pageNames[p]).join(' · ') : undefined}
          onClick={() => visit(pages[0])}
        >
          <Icon />
          {title}
        </button>
      ))}
      {spaces.length > 0 && (
        <>
          <button className="space-toggle" aria-expanded={!collapsed} onClick={() => collapse((c) => !c)}>
            我的工作区
            <ChevronDown />
          </button>
          {!collapsed && (
            <div className="space-list">
              {spaces.map((s) => {
                const Glyph = spaceIcons[s.icon || s.variant || 'custom'] ?? PanelsTopLeft
                return (
                  <button
                    key={s.id}
                    title={s.title}
                    className="rail-space"
                    aria-current={spaceId === s.id ? 'page' : undefined}
                    onClick={() => visit('space', s.id)}
                  >
                    <Glyph />
                    <span className="ellipsis">{s.title}</span>
                  </button>
                )
              })}
            </div>
          )}
        </>
      )}
    </nav>
  )
  return (
    <>
      <aside className="sidebar">
        <div className="rail-top">
          <button
            className="icon-btn menu-button"
            aria-label="打开导航"
            aria-haspopup="dialog"
            onClick={() => showDrawer(true)}
          >
            <Menu />
          </button>
          <Brand />
        </div>
        <button
          className="search-trigger"
          aria-label="全局搜索"
          aria-haspopup="dialog"
          aria-keyshortcuts={shortcuts ? 'Meta+K Control+K' : undefined}
          onClick={onSearch}
        >
          <Search size={16} />
          <span>搜索记录</span>
          {shortcuts && <kbd>⌘ K</kbd>}
        </button>
        {!drawer && nav}
        <div className="rail-footer">
          <div className="rail-actions">
            <button
              className="settings-trigger"
              aria-current={section === preferences ? 'page' : undefined}
              title="全局设置"
              onClick={() => visit('settings')}
            >
              <Settings2 />
              全局设置
            </button>
            <UpdateBadge />
            <button
              className="icon-btn"
              title="日历速览"
              aria-label="日历速览"
              aria-haspopup="dialog"
              onClick={() => showCalendar(true)}
            >
              <CalendarDays />
            </button>
          </div>
          <div className="side-foot">
            <Database />
            <div>
              <b className="ellipsis" title={root}>
                {root.split('/').pop()}
              </b>
              <small>
                <i />
                {lib.busy ? '正在保存' : lib.changed ? '外部有更新' : desktop ? '本地资料库' : '临时预览'}
              </small>
            </div>
          </div>
        </div>
      </aside>
      {drawer && (
        <Modal title="导航" dismissOnBackdrop closeLabel="收起导航" onClose={() => showDrawer(false)}>
          {nav}
        </Modal>
      )}
      {calendar && (
        <Modal title="日历速览" dismissOnBackdrop onClose={() => showCalendar(false)}>
          <MiniMonth
            date={date}
            timeScope={page === 'time' || page === 'timeBoard' ? spaceId : undefined}
            select={(d) => {
              showCalendar(false)
              selectDay(d)
            }}
          />
        </Modal>
      )}
    </>
  )
}
