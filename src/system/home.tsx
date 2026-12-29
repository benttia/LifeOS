import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, SlidersHorizontal, Sunrise } from 'lucide-react'
import { useLife } from '../life'
import { active, addDays, now, today, type Settings } from '../model'
import { Modal, useAction } from '../ui'
import { CardMenu, DesktopButton } from '../desktop'
import { agendaIn } from '../time'
import { period } from '../model'
import { sortedSpaces } from '../spaces/data'
import { agendaVisible, spaceVisible } from '../daily/rules'

export const homeOptions = {
  overview: '当日摘要',
  tasks: '今日事项',
  agenda: '今日日程',
  focus: '关键目标与核心任务',
  money: '今日收支',
  activity: '时间去向',
  habits: '习惯打卡',
  family: '家庭资产',
  closing: '每日收尾与日记',
  spaces: '工作区入口',
  tomorrow: '明日预览',
}
type Slot = keyof typeof homeOptions
const keys = Object.keys(homeOptions) as Slot[]
// The sidebar already lists every active workspace. Keep the extra tile opt-in.
const defaultSlots = keys.filter((slot) => slot !== 'spaces')
const tiles: Slot[] = ['tasks', 'agenda', 'money', 'activity']
function order(settings: Settings) {
  // Before 1.4, the four tiles shared one switch. Only expand it where it was enabled.
  const list = settings.homeCards
    ?.flatMap((k) => (k === 'schedule' ? tiles : [k]))
    .filter((k): k is Slot => keys.includes(k as Slot))
  return list?.length ? [...new Set(list)] : defaultSlots
}

// A pinned task always has a single home, even after the user rearranges the tiles.
export function hasTaskPriorities(settings: Settings) {
  const slots = order(settings)
  return slots.includes('tasks') && slots.includes('focus')
}
export function CardLayout({ parts }: { parts: Partial<Record<Slot, ReactNode>> }) {
  const { settings, records, navigate, date, setDate, items } = useLife()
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
        <h2>我的工作区</h2>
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
  const all = { ...extra, ...parts }
  const slots = order(settings).filter((k) => all[k])
  if (!slots.length)
    return (
      <section className="card stack">
        <h2>还没有启用的工作区</h2>
        <p className="muted">可以启用一个工作区，或从上方“布局”勾选其他卡片。</p>
        <div>
          <button className="btn" onClick={() => navigate('spaces')}>
            选择工作区
          </button>
        </div>
      </section>
    )
  const rows: Slot[][] = []
  // Only the contiguous daily plan is laid out as a two-column spread.
  const taskIndex = slots.indexOf('tasks')
  const grouped = slots[taskIndex + 1] === 'agenda' && slots[taskIndex + 2] === 'focus'
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]
    if (slot === 'tasks' && grouped) {
      rows.push(['tasks', 'agenda', 'focus'])
      i += 2
      continue
    }
    const last = rows.at(-1)
    if (last?.length === 1 && tiles.includes(last[0]) && tiles.includes(slot)) last.push(slot)
    else rows.push([slot])
  }
  const card = (k: Slot) => (
    <div className={'slot-' + k} key={k}>
      {all[k]}
      <CardMenu slot={k} />
    </div>
  )
  return (
    <div className="stack home-parts">
      {rows.map((row) =>
        row.length === 1 ? (
          card(row[0])
        ) : (
          <div key={row.join('-')} className={row.length === 3 ? 'day-plan' : 'home-grid'}>
            {row.map(card)}
          </div>
        ),
      )}
    </div>
  )
}
export function OverviewTools() {
  const { settings, save, notify, hide } = useLife()
  const [list, setList] = useState<Slot[]>()
  const { run, busy, error } = useAction()
  const current = order(settings)
  const birthday = settings.profile?.birthday
  const nowDay = today()
  const lived = birthday ? Math.floor((Date.parse(nowDay) - Date.parse(birthday)) / 86400000) : 0
  const left = (Date.parse(nowDay.slice(0, 4) + '-12-31') - Date.parse(nowDay)) / 86400000
  return (
    <div className="home-actions row">
      <DesktopButton />
      <button className="icon-btn" title="工作台布局" aria-label="布局" onClick={() => setList(current)}>
        <SlidersHorizontal />
      </button>
      {list && (
        <Modal title="工作台布局" onClose={() => setList(undefined)}>
          <div className="stack">
            <p className="muted">勾选要显示的内容，用箭头排序。核心任务会置顶在今日事项中。</p>
            <div className="home-layout-items">
              {[...list, ...keys.filter((k) => !list.includes(k))].map((k, i) => (
                <div key={k} className="between">
                  <label className="checkline">
                    <input
                      type="checkbox"
                      checked={list.includes(k)}
                      onChange={(e) => setList(e.target.checked ? [...list, k] : list.filter((v) => v !== k))}
                    />
                    {homeOptions[k]}
                  </label>
                  {list.includes(k) && (
                    <div className="row">
                      {[-1, 1].map((step) => (
                        <button
                          key={step}
                          className="icon-btn"
                          aria-label={(step > 0 ? '下移' : '上移') + homeOptions[k]}
                          disabled={i + step < 0 || i + step >= list.length}
                          onClick={() => {
                            const c = list.slice()
                            c.splice(i, 1)
                            c.splice(i + step, 0, k)
                            setList(c)
                          }}
                        >
                          {step > 0 ? <ArrowDown /> : <ArrowUp />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <small className="muted">
              {settings.profile?.name && settings.profile.name + ' · '}
              {birthday && lived >= 0
                ? '已生活 ' + lived.toLocaleString('zh-CN') + ' 天 · '
                : ''}今年还剩 {left} 天
            </small>
            {error}
            <div className="between">
              <button className="link" onClick={() => setList(defaultSlots)}>
                恢复默认布局
              </button>
              <button
                className="btn primary"
                disabled={busy || !list.length}
                onClick={() =>
                  run(async () => {
                    await save({ ...settings, updated_at: now(), homeCards: list })
                    if (!list.includes('family')) hide()
                    setList(undefined)
                    notify('工作台布局已保存')
                  })
                }
              >
                保存布局
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
