import { useId, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  CircleDashed,
  Ellipsis,
  Leaf,
  Pencil,
  Plus,
  Sprout,
} from 'lucide-react'
import { useLife } from '../life'
import { PageToolbar } from '../PageLayout'
import { active, addDays, hm, md, now, period, shanghai, today, type Entry } from '../model'
import { occurredDay, posted } from '../money/finance'
import { days } from '../time'
import { DateNav, useAction } from '../ui'
import {
  blankHabit,
  goalProgress,
  goalStatus,
  habitCount,
  habitLabels,
  habitState,
  logHabit,
  pauseHabit,
  scopeToSpace,
  spaceVisible,
} from './rules'
import { DailyEmpty, DailyForm, SearchBox, SpaceField, useLocate, useRevealCreated } from './shared'
import type { Goal, Habit } from './types'

const scheduleNames = { daily: '每天', weekdays: '指定星期', weekly: '每周目标' }
const weekdays = ['日', '一', '二', '三', '四', '五', '六']
function HabitForm({ habit, close }: { habit: Habit; close: () => void }) {
  const [draft, setDraft] = useState(habit)
  const { save, records, notify } = useLife()
  const create = !records.some((r) => r.id === habit.id)
  const change = (values: Partial<Habit>) => setDraft({ ...draft, ...values })
  async function submit() {
    if (!draft.title.trim()) throw Error('请填写习惯名称。')
    if (draft.schedule === 'weekdays' && !draft.weekdays.length) throw Error('请至少选一天。')
    await save({ ...draft, title: draft.title.trim(), group: draft.group.trim(), updated_at: now() })
    notify(create ? '已添加习惯' : '已更新习惯')
  }
  return (
    <DailyForm title={create ? '新建习惯' : '编辑习惯'} close={close} submit={submit}>
      <label>
        习惯名称
        <input
          data-focus
          required
          maxLength={80}
          placeholder="例如 睡前阅读"
          value={draft.title}
          onChange={(e) => change({ title: e.target.value })}
        />
      </label>
      <div className="form-grid">
        <label>
          习惯分组
          <input
            maxLength={30}
            placeholder="例如 学习"
            list="dy-groups"
            value={draft.group}
            onChange={(e) => change({ group: e.target.value })}
          />
        </label>
        <datalist id="dy-groups">
          {[...new Set(active(records, 'habit').map((h) => h.group))].filter(Boolean).map((g) => (
            <option key={g}>{g}</option>
          ))}
        </datalist>
        <SpaceField module="habits" value={draft.space_id} onChange={(space_id) => change({ space_id })} />
        <label>
          频率
          <select
            value={draft.schedule}
            onChange={(e) => change({ schedule: e.target.value as Habit['schedule'] })}
          >
            {Object.entries(scheduleNames).map(([id, name]) => (
              <option value={id} key={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          每天达标次数
          <input
            required
            type="number"
            min={1}
            max={9999}
            value={draft.target}
            onChange={(e) => change({ target: Number(e.target.value) })}
          />
        </label>
        {draft.schedule === 'weekly' && (
          <label>
            每周目标天数
            <input
              required
              type="number"
              min={1}
              max={7}
              value={draft.weeklyTarget}
              onChange={(e) => change({ weeklyTarget: Number(e.target.value) })}
            />
          </label>
        )}
        <label>
          提醒时间
          <input type="time" value={draft.reminder} onChange={(e) => change({ reminder: e.target.value })} />
        </label>
        <label>
          关联提醒
          <select
            value={draft.promptAfter || 'none'}
            onChange={(e) => change({ promptAfter: e.target.value as Habit['promptAfter'] })}
          >
            <option value="none">不关联</option>
            {spaceVisible(records, draft.space_id, 'tasks') && <option value="task">完成任务后</option>}
            {spaceVisible(records, draft.space_id, 'money') && <option value="ledger">记账后</option>}
          </select>
        </label>
        {draft.promptAfter === 'task' && (
          <label>
            任务标题包含
            <input
              maxLength={60}
              value={draft.taskKeyword || ''}
              placeholder="不填则匹配任何任务"
              onChange={(e) => change({ taskKeyword: e.target.value })}
            />
          </label>
        )}
      </div>
      {draft.schedule === 'weekdays' && (
        <div className="row wrap">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <label className="dy-checkbox" key={d}>
              <input
                type="checkbox"
                checked={draft.weekdays.includes(d)}
                onChange={(e) =>
                  change({
                    weekdays: e.target.checked
                      ? [...draft.weekdays, d]
                      : draft.weekdays.filter((v) => v !== d),
                  })
                }
              />
              周{weekdays[d]}
            </label>
          ))}
        </div>
      )}
      <small className="muted">
        到点或完成关联动作后，工作台和习惯页将提示你手动打卡。每天达到指定次数后，累计增加一天。
      </small>
    </DailyForm>
  )
}
function HabitsHistory({
  habit: h,
  date,
  select,
}: {
  habit: Habit
  date: string
  select?: (d: string) => void
}) {
  const recent = days({ start: addDays(date, -29), end: addDays(date, 1) })
  // Treat the 30 editable days as one stop on the way to the check-in button.
  const [cursor, setCursor] = useState('')
  const current = today()
  const end = recent.filter((day) => day <= current).length - 1
  const tabDay = cursor <= current && recent.includes(cursor) ? cursor : recent[end]
  return (
    <div
      className="dy-heat"
      role={select ? 'toolbar' : undefined}
      aria-label={'截至 ' + date + ' 的 30 天习惯记录'}
      aria-description={select ? '左右方向键选择日期，回车补录或撤销' : undefined}
    >
      {recent.map((d, i) => {
        const state = habitState(h, d)
        const title = md(d) + ' · ' + habitLabels[state] + (h.logs[d] ? ' · ' + h.logs[d].value + ' 次' : '')
        return select ? (
          <button
            key={d}
            data-state={state}
            disabled={d > current}
            tabIndex={d === tabDay ? 0 : -1}
            onFocus={() => setCursor(d)}
            onKeyDown={(event) => {
              const keys: Record<string, number> = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: end }
              if (!(event.key in keys)) return
              event.preventDefault()
              const next = keys[event.key]
              if (next >= 0 && next <= end) {
                const buttons = event.currentTarget.parentElement?.querySelectorAll('button')
                buttons?.[next]?.focus()
              }
            }}
            aria-label={title}
            title={title}
            onClick={() => select(d)}
          />
        ) : (
          <i data-state={state} key={d} title={title} />
        )
      })}
    </div>
  )
}
function LogForm({ habit: h, selected, close }: { habit: Habit; selected: string; close: () => void }) {
  const { save, notify } = useLife()
  const [date, setDate] = useState(selected)
  const [count, setCount] = useState<number | ''>(h.logs[selected]?.value ?? h.target)
  const [undo, setUndo] = useState(false)
  function update(d: string) {
    if (!d) return
    setDate(d)
    setCount(h.logs[d]?.value ?? h.target)
    setUndo(false)
  }
  async function submit() {
    const value = undo ? null : count
    if (value === '') throw Error('请填写实际次数，未完成请填 0。')
    await save(logHabit(h, date, value))
    notify(undo ? '已撤销当天打卡' : '已保存打卡记录')
  }
  const log = h.logs[date]
  return (
    <DailyForm
      title={'记录 · ' + h.title}
      close={close}
      submit={submit}
      submitLabel={undo ? '确认撤销' : '保存记录'}
    >
      <label>
        打卡日期
        <input type="date" value={date} required max={today()} onChange={(e) => update(e.target.value)} />
      </label>
      {log && (
        <small className="muted">
          原记录为{habitLabels[log.result]} · {log.value} 次，上次录入于 {log.at.slice(0, 10)} {hm(log.at)}
        </small>
      )}
      {!undo && (
        <>
          <label>
            实际次数
            <input
              type="number"
              min={0}
              max={9999}
              required
              value={count}
              onChange={(e) => setCount(e.target.value === '' ? '' : e.target.valueAsNumber)}
            />
          </label>
          <small className="muted">填 0 表示确认未完成。累计按完成日期计算，同日重复记录只增加次数。</small>
        </>
      )}
      {log && (
        <button className="link danger" type="button" onClick={() => setUndo(!undo)}>
          {undo ? '保留记录' : '撤销这天的打卡'}
        </button>
      )}
    </DailyForm>
  )
}
function weeklyProgress(h: Habit, date: string) {
  const week = period(date, 'week')
  const count = habitCount(h, week.start, week.end)
  const met = count >= h.weeklyTarget
  const label = '本周 ' + count + ' / ' + h.weeklyTarget + ' 天' + (met ? ' · 已达标' : '')
  return { met, label }
}
function Tick({ habit: h, date }: { habit: Habit; date: string }) {
  const { save, busy } = useLife()
  const { run, error } = useAction()
  const state = habitState(h, date)
  const count = h.logs[date]?.value || 0
  const done = state === 'completed'
  const paused = h.pauses.some((p) => p.start <= date && (!p.end || date < p.end))
  return (
    <>
      <button
        className={'dy-tick ' + (done ? 'checked' : '')}
        disabled={date > today() || paused || busy || h.archived}
        aria-label={'打卡 · ' + h.title}
        onClick={() => run(() => save(logHabit(h, date, count + 1)))}
      >
        {done ? <Check /> : <Plus />}
        {done
          ? count === 1
            ? '已打卡'
            : count + ' 次'
          : paused
            ? '暂停'
            : date > today()
              ? '未到'
              : state === 'off'
                ? '额外打卡'
                : h.target > 1
                  ? count + ' / ' + h.target
                  : '打卡'}
      </button>
      {error}
    </>
  )
}
function HabitTile({ habit: h, edit }: { habit: Habit; edit: () => void }) {
  const { date, save, busy, clock, records, navigate, spaceId } = useLife()
  const { error, run } = useAction()
  const [selected, setSelected] = useState('')
  const locate = useLocate(h.id)
  const paused = h.pauses.some((p) => !p.end)
  const step = habitState(h, date)
  const prompt = habitPrompt(h, date, clock, records)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [showActions, setShowActions] = useState(false)
  const controlsId = useId()
  const more = useRef<HTMLButtonElement>(null)
  function closeActions() {
    setShowActions(false)
    more.current?.focus()
  }
  const inPeriod = (g: Goal) =>
    Boolean(g.habit_link && g.habit_link.start <= date && (!g.deadline || date <= g.deadline))
  const goals = active(records, 'goal')
    .filter((g) => g.habit_link?.habit_id === h.id && spaceVisible(records, g.space_id, 'goals'))
    .sort(
      (a, b) =>
        Number(inPeriod(b)) - Number(inPeriod(a)) || b.habit_link!.start.localeCompare(a.habit_link!.start),
    )
  const schedule =
    h.schedule === 'daily'
      ? '每天'
      : h.schedule === 'weekly'
        ? weeklyProgress(h, date).label
        : '周' +
          [1, 2, 3, 4, 5, 6, 0]
            .filter((d) => h.weekdays.includes(d))
            .map((d) => weekdays[d])
            .join('、')
  return (
    <section {...locate} className="dy-tile">
      <div className="dy-habit-row">
        <header>
          <div className="row wrap">
            <h2>{h.title}</h2>
            <small className="muted">
              {[h.group, h.archived ? '已归档' : paused ? '已暂停' : schedule].filter(Boolean).join(' · ')}
            </small>
          </div>
          <small className={prompt ? 'danger' : 'muted'}>
            {habitLabels[step]}
            {prompt ? ' · ' + prompt : h.reminder ? ' · ' + h.reminder + ' 提醒' : ''}
          </small>
        </header>
        <div className="dy-habit-range">
          <HabitsHistory habit={h} date={date} select={h.archived ? undefined : setSelected} />
          <div className="between wrap">
            <small className="muted">
              近 30 天达标 {habitCount(h, addDays(date, -29), addDays(date, 1))} 天
            </small>
            <small className="muted">
              累计 <strong className="dy-count">{habitCount(h)}</strong> 天
            </small>
          </div>
        </div>
        <div className="row dy-habit-controls">
          {!h.archived && <Tick habit={h} date={date} />}
          <button
            className="icon-btn"
            title="更多操作"
            ref={more}
            aria-label={'更多操作 · ' + h.title}
            aria-expanded={showActions}
            aria-controls={showActions ? controlsId : undefined}
            onClick={() => setShowActions(!showActions)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && showActions) closeActions()
            }}
          >
            <Ellipsis />
          </button>
        </div>
      </div>
      <div className="dy-bottom row wrap">
        {showActions && (
          <div
            className="row wrap dy-actions"
            id={controlsId}
            role="group"
            aria-label={h.title + '的操作'}
            onKeyDown={(event) => {
              if (event.key === 'Escape') closeActions()
            }}
          >
            <button className="link" onClick={edit}>
              <Pencil />
              编辑习惯
            </button>
            {!h.archived && (
              <>
                <button className="link" onClick={() => setSelected(date > today() ? today() : date)}>
                  补录或撤销
                </button>
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => run(() => save(pauseHabit(h, today())))}
                >
                  {paused ? '恢复打卡' : '从今日暂停'}
                </button>
              </>
            )}
            <button
              className="link"
              disabled={busy}
              onClick={() => run(() => save({ ...h, archived: !h.archived, updated_at: now() }))}
            >
              {h.archived ? '取消归档' : '归档'}
            </button>
          </div>
        )}
        {goals.length > 0 && (
          <details className="dy-goal-history" onToggle={(e) => setHistoryOpen(e.currentTarget.open)}>
            <summary>关联目标 · {goals.length}</summary>
            {historyOpen && (
              <div className="dy-linked-goals" key={date}>
                {goals.map((g) => (
                  <button
                    className="between"
                    key={g.id}
                    onClick={() => navigate('goals', g.space_id === spaceId ? spaceId : '', g.id)}
                  >
                    <span>
                      <span className="ellipsis" title={g.title}>
                        {g.title} · {goalProgress(g, records).label}
                      </span>
                      <small>
                        {g.habit_link?.start} 至 {g.deadline} · {goalStatus[g.status]}
                      </small>
                    </span>
                    <ArrowRight size={15} />
                  </button>
                ))}
              </div>
            )}
          </details>
        )}
      </div>
      {selected && <LogForm habit={h} selected={selected} close={() => setSelected('')} />}
      {error}
    </section>
  )
}
export function habitPrompt(h: Habit, date: string, clock: string, records: Entry[]) {
  if (
    h.archived ||
    date !== clock.slice(0, 10) ||
    !['missing', 'partial'].includes(habitState(h, date)) ||
    // A backfill may meet the weekly goal while today's entry is still partial.
    (h.logs[date] && h.schedule === 'weekly' && weeklyProgress(h, date).met) ||
    !spaceVisible(records, h.space_id, 'habits')
  )
    return ''
  if (h.promptAfter === 'task' && spaceVisible(records, h.space_id, 'tasks')) {
    const query = h.taskKeyword?.trim().toLocaleLowerCase() || ''
    const inScope = scopeToSpace(records, h.space_id)
    if (
      active(records, 'task').some(
        (t) =>
          t.status === 'completed' &&
          t.completed_at &&
          Number.isFinite(Date.parse(t.completed_at)) &&
          shanghai(Date.parse(t.completed_at)).slice(0, 10) === date &&
          t.title.toLocaleLowerCase().includes(query) &&
          inScope(t),
      )
    )
      return '任务已完成，待打卡'
  }
  if (h.promptAfter === 'ledger' && spaceVisible(records, h.space_id, 'money')) {
    const inScope = scopeToSpace(records, h.space_id)
    if (active(records, 'transaction').some((t) => posted(t) && occurredDay(t) === date && inScope(t)))
      return '今天已记账，待打卡'
  }
  return h.reminder && hm(clock) >= h.reminder ? '待打卡' : ''
}
export function HabitsPage() {
  const { records, spaceId, date, setDate, focusId } = useLife()
  const trackCreated = useRevealCreated('habits')
  const [editing, setEditing] = useState<Habit>()
  const [archived, setArchived] = useState(() =>
    active(records, 'habit').some((h) => h.id === focusId && h.archived),
  )
  const [query, setQuery] = useState('')
  const habits = active(records, 'habit')
    .filter(
      (h) =>
        (!spaceId || h.space_id === spaceId) &&
        h.archived === archived &&
        (h.title + ' ' + h.group).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
    )
    .sort((a, b) => a.group.localeCompare(b.group))
  return (
    <div className="dy stack dy-page-layout">
      <PageToolbar
        start={
          <>
            <DateNav date={date} setDate={setDate} />
            <div className="seg">
              <button aria-pressed={!archived} onClick={() => setArchived(false)}>
                我的习惯
              </button>
              <button aria-pressed={archived} onClick={() => setArchived(true)}>
                已归档
              </button>
            </div>
          </>
        }
        end={
          <>
            <SearchBox value={query} change={setQuery} hint="搜索习惯或分组" />
            <button className="btn primary" onClick={() => setEditing(trackCreated(blankHabit(spaceId)))}>
              <Plus />
              新建习惯
            </button>
          </>
        }
      />
      {habits.length ? (
        <>
          <div className="card dy-grid">
            {habits.map((h) => (
              <HabitTile key={h.id} habit={h} edit={() => setEditing(h)} />
            ))}
          </div>
          <div className="between wrap dy-key">
            <span>
              {md(addDays(date, -29))} 至 {md(date)}
              {!archived && ' · 点击方格可补录或撤销'}
            </span>
            <div className="row wrap">
              {Object.entries(habitLabels).map(([state, label]) => (
                <span key={state}>
                  <i data-state={state} />
                  {label}
                </span>
              ))}
            </div>
          </div>
        </>
      ) : (
        <DailyEmpty
          icon={<Leaf />}
          reset={
            archived || query.trim()
              ? () => {
                  setQuery('')
                  setArchived(false)
                }
              : undefined
          }
        >
          {query.trim()
            ? '没有匹配的习惯'
            : archived
              ? '暂无已归档的习惯'
              : '想养成什么习惯？每天的坚持都会计入累计天数。'}
        </DailyEmpty>
      )}
      {editing && <HabitForm habit={editing} close={() => setEditing(undefined)} />}
    </div>
  )
}

export function HabitCard() {
  const { records, navigate, date, clock } = useLife()
  const activeHabits = active(records, 'habit').filter(
    (h) => !h.archived && spaceVisible(records, h.space_id, 'habits'),
  )
  const prompts = new Map(activeHabits.map((h) => [h.id, habitPrompt(h, date, clock, records)]))
  const habits = activeHabits.sort(
    (a, b) => Number(!!prompts.get(b.id)) - Number(!!prompts.get(a.id)) || a.group.localeCompare(b.group),
  )
  const [detail, setDetail] = useState('')
  const h = habits.find((r) => r.id === detail)
  return (
    <section className="card dy">
      <header className="between">
        <h2>
          <Sprout />
          习惯足迹
        </h2>
        <button className="link" onClick={() => navigate('habits')}>
          查看习惯
          <ArrowRight />
        </button>
      </header>
      {!habits.length ? (
        <button className="dy-empty" onClick={() => navigate('habits')}>
          <CircleDashed size={15} />
          添加第一个习惯
        </button>
      ) : (
        <div className="dy-habits">
          {habits.map((h) => (
            <div key={h.id} className="row">
              <button className="dy-habit-link" title={h.title} onClick={() => navigate('habits', '', h.id)}>
                <div className="between">
                  <b className="ellipsis">{h.title}</b>
                  <small className="muted">累计 {habitCount(h)} 天</small>
                </div>
                <HabitsHistory habit={h} date={date} />
                {h.schedule === 'weekly' && <small className="muted">{weeklyProgress(h, date).label}</small>}
                {prompts.get(h.id) && (
                  <small className="danger">
                    {h.schedule === 'weekly' ? ' · ' : ''}
                    {prompts.get(h.id)}
                  </small>
                )}
              </button>
              <Tick habit={h} date={date} />
              <button
                className="icon-btn"
                title="补录或撤销"
                aria-label={'修改打卡 · ' + h.title}
                onClick={() => setDetail(h.id)}
              >
                <ChevronRight />
              </button>
            </div>
          ))}
        </div>
      )}
      {h && <LogForm habit={h} selected={date > today() ? today() : date} close={() => setDetail('')} />}
    </section>
  )
}
