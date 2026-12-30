import type { ReactNode } from 'react'
import { ChartNoAxesCombined, Sunrise } from 'lucide-react'
import { useLife } from '../life'
import { active, addDays, md, today, type Settings } from '../model'
import { Board, type BoardCard } from '../Board'
import { bookOf, currentBook, settingsForBook } from '../money/books'
import { amountText, transactionLabel, totals, posted, occurredDay, types, yuan } from '../money/finance'
import { CardMenu, DesktopButton } from '../desktop'
import { agendaIn } from '../time'
import { period } from '../model'
import { sortedSpaces } from '../spaces/data'
import { agendaVisible, spaceVisible } from '../daily/rules'

export const homeOptions = {
  overview: '当日摘要',
  tasks: '今日事项',
  agenda: '今日日程',
  focus: '项目进度',
  pomodoro: '番茄专注',
  budget: '月度预算',
  flow: '近期流水',
  notes: '最近笔记',
  money: '今日收支',
  activity: '时间去向',
  habits: '重复任务执行情况',
  family: '家庭资产',
  closing: '综合复盘',
  spaces: '工作区入口',
  tomorrow: '明日预览',
}
type Slot = keyof typeof homeOptions
const keys = Object.keys(homeOptions) as Slot[]
// The sidebar already lists every active workspace. Keep the extra tile opt-in.
const defaultSlots: Slot[] = [
  'overview',
  'tasks',
  'agenda',
  'pomodoro',
  'money',
  'activity',
  'focus',
  'habits',
  'closing',
]
const tiles: Slot[] = ['tasks', 'agenda', 'money', 'activity']
function order(settings: Settings) {
  // Before 1.4, the four tiles shared one switch. Only expand it where it was enabled.
  const list = (settings.boards?.home?.map((c) => c.id) || settings.homeCards)
    ?.flatMap((k) => (k === 'schedule' ? tiles : [k]))
    .filter((k): k is Slot => keys.includes(k as Slot))
  return list?.length ? [...new Set(list)] : defaultSlots
}

// A pinned task always has a single home, even after the user rearranges the tiles.
export function hasTaskPriorities(settings: Settings) {
  const slots = order(settings)
  return slots.includes('tasks')
}
export function CardLayout({ parts }: { parts: Partial<Record<Slot, ReactNode>> }) {
  const { settings, records, navigate, date, setDate, items, isLocked, open } = useLife()
  const spaces = sortedSpaces(records)
  const next = addDays(date, 1)
  const tasks = active(records, 'task').filter(
    (t) =>
      t.planned_date === next &&
      !['cancelled', 'completed'].includes(t.status) &&
      spaceVisible(records, t.space_id, 'tasks'),
  )
  const plans = agendaIn(items, period(next, 'day')).filter(
    (a) => (a.kind !== 'plan' || a.status === 'planned') && agendaVisible(a, records),
  )
  const extra: Partial<Record<Slot, ReactNode>> = {
    spaces: spaces.length ? (
      <section className="card stack">
        <div className="between">
          <h2>我的工作区</h2>
          <CardMenu slot="spaces" />
        </div>
        <div className="row wrap">
          {spaces.map((s) => (
            <button className="btn" key={s.id} onClick={() => navigate('space', s.id)}>
              {s.title}
            </button>
          ))}
        </div>
      </section>
    ) : null,
    tomorrow: (
      <section className="card between wrap">
        <div>
          <h2>
            <Sunrise />
            {date === today() ? '明日预览' : '次日预览 · ' + next}
            <CardMenu slot="tomorrow" />
          </h2>
          <p className="muted">
            {plans.length} 项安排 · {tasks.length} 件待办　{plans[0]?.title || tasks[0]?.title}
          </p>
        </div>
        <button
          className="link"
          onClick={() => {
            setDate(next)
            window.scrollTo(0, 0)
          }}
        >
          查看下一天
        </button>
      </section>
    ),
  }

  const book = currentBook(settings)
  const locked = isLocked('book:' + book)
  const tx = active(records, 'transaction')
    .filter((t) => bookOf(t) === book && posted(t))
    .sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at))
  const month = date.slice(0, 7)
  const budget = settingsForBook(settings, book).finance?.budgets?.find(
    (b) => b.month === month && !b.category,
  )?.amount
  const spent = totals(tx.filter((t) => occurredDay(t).startsWith(month))).net
  extra.budget = locked ? (
    '账本已锁定'
  ) : (
    <button className="link" onClick={() => navigate('money')}>
      {budget ? '已支出 ' + yuan(spent) + ' / ' + yuan(budget) : '去财务看板设置月预算'}
    </button>
  )
  extra.flow = locked ? (
    '账本已锁定'
  ) : (
    <div className="home-flow">
      {tx.slice(0, 5).map((t) => {
        const day = occurredDay(t)
        const label = transactionLabel(t)
        return (
          <button
            key={t.id}
            className="between"
            title={'编辑 · ' + label}
            onClick={() => open({ mode: 'money', record: t })}
          >
            <span className="ellipsis">{label}</span>
            <small>
              {day.slice(0, 4) === today().slice(0, 4) ? md(day) : day} · {types[t.type]}
            </small>
            <b>{amountText(t)}</b>
          </button>
        )
      })}
      {!tx.length && '暂无流水'}
      <button className="link" onClick={() => navigate('family')}>
        查看全部流水
      </button>
    </div>
  )
  extra.notes = (
    <div className="stack">
      {active(records, 'journal')
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .slice(0, 4)
        .map((n) => (
          <button
            key={n.id}
            title={n.title}
            className="link ellipsis"
            onClick={() => navigate('journal', '', n.id)}
          >
            {n.title}
          </button>
        ))}
      <button className="link" onClick={() => navigate('journal')}>
        打开记事本
      </button>
    </div>
  )
  extra.closing = (
    <div className="stack">
      <p>按周、月、季度和年度回顾时间、事项和收支。</p>
      <button className="btn" onClick={() => navigate('reports')}>
        打开综合复盘
      </button>
    </div>
  )
  const all = { ...extra, ...parts }
  const chosen = order(settings)
  const initial = settings.homeCards?.length && !settings.boards?.home ? chosen : defaultSlots
  const cards: BoardCard[] = [...new Set([...initial, ...keys])]
    .filter((k) => all[k])
    .map((k) => {
      const bare = [
        'overview',
        'tasks',
        'agenda',
        'money',
        'activity',
        'family',
        'spaces',
        'tomorrow',
      ].includes(k)
      return {
        id: k,
        title: homeOptions[k],
        hidden: !initial.includes(k),
        w: k === 'overview' ? 4 : 2,
        bare,
        action:
          !bare && ['focus', 'pomodoro', 'habits', 'closing'].includes(k) ? <CardMenu slot={k} /> : undefined,
        content: (
          <div className={'slot-' + k}>
            {all[k]}
            {k === 'overview' && <CardMenu slot={k} />}
          </div>
        ),
      }
    })
  return (
    <div className="home-parts">
      <Board id="home" cards={cards}>
        <button className="btn" onClick={() => navigate('reports')}>
          <ChartNoAxesCombined />
          综合复盘
        </button>
      </Board>
    </div>
  )
}
export function OverviewTools() {
  return <DesktopButton />
}
