import { PageToolbar } from '../PageLayout'
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import {
  active,
  addDays,
  dayName,
  duration,
  md,
  moveMonth,
  now,
  period,
  shanghai,
  type Entry,
  type Plan,
  type Session,
} from '../model'
import { days, newTimer, timeReport, type Agenda } from '../time'
import { slotName } from '../time-layout'
import { reviewableAgenda } from '../daily/rules'
import { useLife } from '../life'
import { Modal, useAction } from '../ui'
import { applyTemplate, pauseSession, resumePaused, templateFromDay } from './scheduling'
import type { PlanTemplate } from './types'

export function TimerTools() {
  const { settings, save, records, running, notify } = useLife()
  const [switching, setSwitch] = useState(false)
  const [title, setTitle] = useState('')
  const [taskId, setTask] = useState('')
  const { run, busy, error } = useAction()
  const paused = settings.pausedTimer
  if (!running && !paused) return null
  const tasks = active(records, 'task').filter((t) => !['completed', 'cancelled'].includes(t.status))
  async function change(action: 'pause' | 'switch' | 'resume' | 'clear') {
    const edits: Entry[] = []
    let next = paused
    if (action === 'switch' || action === 'pause') {
      if (!running) throw Error('没有正在进行的计时。')
      const { stopped, pausedTimer } = pauseSession(running)
      edits.push(stopped)
      if (action === 'pause') {
        if (paused) throw Error('请先处理上次暂停的计时。')
        next = pausedTimer
      } else {
        if (!title.trim()) throw Error('请设置新计时的名称。')
        const task = tasks.find((t) => t.id === taskId)
        edits.push({
          ...newTimer(title.trim(), task?.area_id || null, task?.project_id || null, task?.id || null, null),
          space_id: task?.space_id ?? null,
        })
      }
    } else {
      if (action === 'resume' && paused) {
        if (running) throw Error('请先完成当前计时。')
        edits.push(resumePaused(paused))
      }
      next = null
    }
    if (paused !== next) edits.push({ ...settings, updated_at: now(), pausedTimer: next })
    await save(...edits)
    setSwitch(false)
    setTitle('')
    setTask('')
    notify(
      {
        pause: '已暂停，已用时间按整分钟保存',
        switch: '已切换计时',
        resume: '已恢复计时，暂停时段不计入',
        clear: '已结束暂停，保留之前的计时',
      }[action],
    )
  }
  return (
    <div className="sp-timer">
      {running && (
        <>
          {!paused && (
            <button className="link" disabled={busy} onClick={() => run(() => change('pause'))}>
              <Pause />
              暂停计时
            </button>
          )}
          <button className="link" disabled={busy} onClick={() => setSwitch(true)}>
            <ArrowLeftRight />
            切换计时
          </button>
        </>
      )}
      {paused && (
        <>
          <span className="ellipsis">已暂停 · {paused.title}</span>
          {!running && (
            <button className="link" disabled={busy} onClick={() => run(() => change('resume'))}>
              <Play />
              继续计时
            </button>
          )}
          <button className="link" disabled={busy} onClick={() => run(() => change('clear'))}>
            结束暂停
          </button>
        </>
      )}
      {!switching && error}
      {switching && running && (
        <Modal title="切换计时" onClose={() => setSwitch(false)}>
          <form
            className="fields"
            onSubmit={(e) => {
              e.preventDefault()
              void run(() => change('switch'))
            }}
          >
            <p>保存“{running.title}”已计时的整分钟，同时开启下一段计时。不足一分钟的片段不计入。</p>
            <label>
              下一件事
              <input
                required
                data-focus
                value={title}
                maxLength={120}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              关联任务
              <select
                value={taskId}
                onChange={(e) => {
                  setTask(e.target.value)
                  setTitle(tasks.find((t) => t.id === e.target.value)?.title ?? title)
                }}
              >
                <option value="">不关联</option>
                {tasks.map((t) => (
                  <option value={t.id} key={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            {error}
            <button className="btn primary" disabled={busy}>
              确认切换
            </button>
          </form>
        </Modal>
      )}
    </div>
  )
}

type ScheduleProps = { items: Agenda[]; sessions: Session[]; date: string; setDate: (d: string) => void }
type Mode = 'day' | 'week' | 'month'
export function ScheduleBar({
  calendarStatus,
  mode,
  setMode,
  items,
  date,
  setDate,
  sessions,
}: ScheduleProps & { calendarStatus?: ReactNode; mode: Mode; setMode: (m: Mode) => void }) {
  const [edit, setEdit] = useState<'template' | 'settings'>()
  const { open, settings } = useLife()
  const range = period(date, mode)
  const capacity = (settings.dailyCapacity ?? 8) * 60
  const schedule = useMemo(
    () =>
      mode === 'day'
        ? []
        : days(range).map((d) => {
            const { within, planned, calendar } = timeReport(sessions, items, period(d, 'day'))
            return { d, within, minutes: planned + calendar }
          }),
    [mode, range.start, range.end, sessions, items],
  )
  const selected = schedule.find((day) => day.d === date)
  const shift = (n: number) => setDate(mode === 'week' ? addDays(date, n * 7) : moveMonth(date, n))
  return (
    <>
      <PageToolbar
        start={
          <div className="seg">
            {(['day', 'week', 'month'] as const).map((key, i) => (
              <button aria-pressed={key === mode} key={key} onClick={() => setMode(key)}>
                {['日程', '周排程', '月排程'][i]}
              </button>
            ))}
          </div>
        }
        end={
          <div className="row wrap schedule-tools">
            {calendarStatus}
            <button className="link" onClick={() => setEdit('template')}>
              <CalendarDays />
              计划模板
            </button>
            <button className="link" onClick={() => setEdit('settings')}>
              <SlidersHorizontal />
              排程偏好
            </button>
          </div>
        }
      />
      {selected && (
        <section className="card stack sp-planner">
          <div className="between">
            <h2>
              {mode === 'month'
                ? date.slice(0, 4) + '年' + Number(date.slice(5, 7)) + '月'
                : md(range.start) + ' – ' + md(addDays(range.end, -1))}
            </h2>
            <div className="row">
              <button className="icon-btn" aria-label="上个周期" onClick={() => shift(-1)}>
                <ChevronLeft />
              </button>
              <button className="icon-btn" aria-label="下个周期" onClick={() => shift(1)}>
                <ChevronRight />
              </button>
            </div>
          </div>
          <div className={'t-planner ' + mode}>
            <div>
              <div aria-hidden="true" className="t-weekdays">
                {[...'一二三四五六日'].map((d) => (
                  <small key={d}>周{d}</small>
                ))}
              </div>
              <div
                className="t-dates"
                style={{ '--day-start': new Date(range.start).getUTCDay() || 7 } as CSSProperties}
              >
                {schedule.map(({ d, within, minutes }) => {
                  const over = minutes > capacity
                  const summary = within.length
                    ? within.length + ' 项 · ' + duration(minutes) + (over ? ' · 超量' : '')
                    : '暂无安排'
                  return (
                    <button
                      key={d}
                      className="sp-day"
                      aria-pressed={d === date}
                      aria-label={'查看 ' + d + ' ' + dayName(d) + ' · ' + summary}
                      title={summary}
                      data-over={over}
                      onClick={() => setDate(d)}
                    >
                      <span>{+d.slice(8)}</span>
                      {within.length === 1 && !over ? (
                        <i aria-hidden="true" />
                      ) : (
                        within.length > 0 && <small>{over ? '超量' : within.length + ' 项'}</small>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
            <section className="t-selected" aria-label="所选日期的安排">
              <div className="between wrap">
                <h3>
                  {md(date)} · {dayName(date)}
                </h3>
                <button
                  className="link"
                  aria-label={'在' + date + '新建计划'}
                  onClick={() => open({ mode: 'time', type: 'plan', at: '09:00' })}
                >
                  <Plus />
                  新建计划
                </button>
              </div>
              {selected.within.length > 0 ? (
                <>
                  <small
                    className={selected.minutes > capacity ? 'danger' : ''}
                    title="日历和本地计划的总时长，全天安排不计时"
                  >
                    {selected.within.length} 项 · {selected.minutes ? duration(selected.minutes) : '全天'}
                    {selected.minutes > capacity && ' · 超量 ' + duration(selected.minutes - capacity)}
                  </small>
                  <div className="t-slots" key={date}>
                    {selected.within.map((a) => (
                      <button
                        key={a.id}
                        className="sp-plan"
                        data-calendar={a.kind === 'event'}
                        onClick={() => open({ mode: 'agenda', item: a })}
                        title={slotName(a) + ' ' + a.title}
                      >
                        <small>{slotName(a)}</small>
                        <span className="ellipsis">{a.title}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="t-empty">这一天还没有安排</p>
              )}
            </section>
          </div>
        </section>
      )}
      {edit === 'settings' && <ScheduleSettings close={() => setEdit(undefined)} />}
      {edit === 'template' && <Templates date={date} items={items} close={() => setEdit(undefined)} />}
    </>
  )
}
function ScheduleSettings({ close }: { close: () => void }) {
  const { settings, calendarNames, save, notify } = useLife()
  const [step, snap] = useState(settings.timeSnap ?? 30)
  const [capacity, setCapacity] = useState(settings.dailyCapacity ?? 8)
  const [purposes, mark] = useState(settings.calendarPurposes ?? {})
  const { run, busy, error } = useAction()
  return (
    <Modal title="排程偏好" onClose={close}>
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await save({
              ...settings,
              timeSnap: step,
              dailyCapacity: capacity,
              calendarPurposes: purposes,
              updated_at: now(),
            })
            notify('排程偏好已更新')
            close()
          })
        }}
      >
        <label>
          计划吸附间隔
          <select value={step} onChange={(e) => snap(+e.target.value)}>
            {[5, 10, 15, 30, 60].map((m) => (
              <option key={m} value={m}>
                {m} 分钟
              </option>
            ))}
          </select>
        </label>
        <label>
          每日安排超过多少小时提醒
          <input
            type="number"
            step={0.5}
            min={0.5}
            max={24}
            value={capacity}
            required
            onChange={(e) => setCapacity(+e.target.value)}
          />
        </label>
        {!!settings.calendarIds.length && (
          <>
            <h3>苹果日历用途</h3>
            {settings.calendarIds.map((id) => (
              <label key={id}>
                {calendarNames[id] || id}
                <select
                  value={purposes[id] ?? '日程安排'}
                  onChange={(e) => mark({ ...purposes, [id]: e.target.value })}
                >
                  {['日程安排', '预定计划', '实际记录', '仅供参考'].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
            ))}
            <small>用途只作标注。仅供参考的日历无需补记，其他日历的实际时间由你确认后记录。</small>
          </>
        )}
        {error}
        <button className="btn primary" disabled={busy}>
          保存偏好
        </button>
      </form>
    </Modal>
  )
}
function Templates({ date, items, close }: { date: string; items: Agenda[]; close: () => void }) {
  const { spaceId, settings, save, notify, setDate } = useLife()
  const [name, setName] = useState('')
  const [target, setTarget] = useState(date)
  const { run, error, busy } = useAction()
  const all = settings.planTemplates ?? []
  const visible = all.filter((t) => (t.space_id ?? '') === spaceId)
  const write = (planTemplates: PlanTemplate[]) => save({ ...settings, updated_at: now(), planTemplates })
  function create() {
    return run(async () => {
      const template = templateFromDay(name, date, items, spaceId)
      if (visible.some((t) => t.title === template.title)) throw Error('请为模板设置其他名称。')
      await write([...all, template])
      setName('')
      setTarget(addDays(date, 1))
      notify('当天的本地计划已存为模板')
    })
  }
  return (
    <Modal title="计划模板" onClose={close}>
      <div className="stack">
        <p>保存 {date} 开始的所有本地计划。套用时保留时刻、时长、领域及项目，不复制事项或实际记录。</p>
        <form
          className="fields"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <label>
            模板名称
            <input
              required
              data-focus
              maxLength={60}
              value={name}
              placeholder="例如 自习日"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button className="btn" disabled={busy}>
            保存为模板
          </button>
        </form>
        {error}
        {visible.length > 0 && (
          <div className="fields">
            <label>
              套用到
              <input type="date" value={target} onChange={(e) => setTarget(e.target.value)} />
            </label>
            {visible.map((t) => (
              <div key={t.id} className="between">
                <div>
                  <b>{t.title}</b>
                  <p>
                    <small>{t.slots.map((s) => s.at + ' ' + s.title).join(' · ')}</small>
                  </p>
                </div>
                <div className="row">
                  <button
                    className="btn primary"
                    disabled={busy || !target}
                    onClick={() =>
                      run(async () => {
                        const edits = applyTemplate(t, target, items)
                        await save(...edits)
                        close()
                        setDate(target)
                        notify('已添加 ' + edits.length + ' 项计划')
                      })
                    }
                  >
                    套用
                  </button>
                  <button
                    className="icon-btn danger"
                    disabled={busy}
                    aria-label={'移除模板' + t.title}
                    onClick={() => run(() => write(all.filter((a) => a.id !== t.id)))}
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
export function VerifyTime({
  report,
  date,
  pending,
}: {
  report: ReturnType<typeof timeReport>
  date: string
  pending: Agenda[]
}) {
  const { records, save, spaceId, settings, notify, open, running, clock } = useLife()
  const due = new Set(pending.map((a) => a.id))
  const { run, error, busy } = useAction()
  const cancelled = active(records, 'plan').filter(
    (p) =>
      p.status === 'cancelled' &&
      (!spaceId || p.space_id === spaceId) &&
      shanghai(Date.parse(p.start_at)).slice(0, 10) === date,
  )
  const limit = (settings.dailyCapacity ?? 8) * 60
  const excess = report.planned + report.calendar - limit
  const linkTargets = report.progress.filter(
    ({ item }) => item.task_id && item.id !== running?.plan_id && reviewableAgenda(item, records, clock),
  )
  const suggestions = report.rows.filter(
    (r) =>
      !r.invalid &&
      !r.record.plan_id &&
      r.record.task_id &&
      linkTargets.some((p) => p.item.task_id === r.record.task_id),
  )
  function status(a: Agenda, spent: number, difference: number | null) {
    const timing = running?.plan_id === a.id
    if (difference === null) {
      if (timing) return '计时中'
      if (a.kind === 'event' && a.purpose === '仅供参考') return '仅供参考'
      return Date.parse(a.end_at) > Date.parse(clock) ? '尚未结束' : '未记录'
    }
    const delta =
      difference === 0 ? '相符' : (difference > 0 ? '多 ' : '少 ') + duration(Math.abs(difference))
    return (timing ? '计时中 · ' : '') + '实记 ' + duration(spent) + ' · ' + delta
  }
  function toggle(plan: Plan) {
    return run(() =>
      save({ ...plan, updated_at: now(), status: plan.status === 'cancelled' ? 'planned' : 'cancelled' }),
    )
  }
  if (!report.progress.length && !cancelled.length && !report.unplanned) return null
  return (
    <section className="card stack sp-verify">
      <div className="between wrap">
        <h2>逐项核对</h2>
        <small>计划外投入 {duration(report.unplanned)}</small>
      </div>
      {excess > 0 && <p className="warning">安排比每日上限多 {duration(excess)}，可考虑调整或改期。</p>}
      {suggestions.map(({ record: r, minutes }) => (
        <div key={r.id} className="hint">
          <p>
            “{r.title}”已有 {duration(minutes)}，目前只关联了事项。请选择对应日程，避免重复补记。
          </p>
          <div className="row wrap">
            {linkTargets
              .filter((p) => p.item.task_id === r.task_id)
              .map(({ item: a }) => (
                <button
                  className="link"
                  disabled={busy}
                  key={a.id}
                  onClick={() =>
                    run(async () => {
                      await save({ ...r, plan_id: a.id, updated_at: now() })
                      notify('已关联原有时间记录')
                    })
                  }
                >
                  关联 {slotName(a)} · {a.title}
                </button>
              ))}
          </div>
        </div>
      ))}
      {error}
      <div>
        {report.progress.map(({ item: a, target, spent, difference }) => (
          <div className="between wrap" key={a.id}>
            <button className="sp-check-label" onClick={() => open({ mode: 'agenda', item: a })}>
              <b>{a.title}</b>
              <small>
                {slotName(a)} · {a.kind === 'event' ? a.purpose || '日历安排' : '本地计划'} ·{' '}
                {duration(target)}
              </small>
            </button>
            <div className="row wrap">
              <span>{status(a, spent, difference)}</span>
              {due.has(a.id) && (
                <button className="link" onClick={() => open({ mode: 'time', type: 'exact', item: a })}>
                  录入实际
                </button>
              )}
              {a.kind === 'plan' && (
                <button
                  className="link danger"
                  disabled={busy}
                  aria-label={'取消计划 ' + a.title}
                  onClick={() => toggle(a)}
                >
                  取消计划
                </button>
              )}
            </div>
          </div>
        ))}
        {cancelled.map((p) => (
          <div key={p.id} className="between wrap">
            <span className="muted">{p.title} · 已取消</span>
            <button className="link" disabled={busy} onClick={() => toggle(p)}>
              恢复计划
            </button>
          </div>
        ))}
        {report.rows
          .filter((r) => !r.invalid && !r.record.plan_id)
          .map(({ record: s, minutes }) => (
            <div className="between wrap" key={s.id}>
              <span>
                计划外 · {s.title} · {duration(minutes)}
              </span>
              <button
                className="link"
                onClick={() =>
                  open({ mode: 'time', type: s.precision === 'exact' ? 'exact' : 'approximate', session: s })
                }
              >
                核对投入
              </button>
            </div>
          ))}
      </div>
    </section>
  )
}
