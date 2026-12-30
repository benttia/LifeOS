import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Coffee, Minus, Pause, Play, Timer } from 'lucide-react'
import { active, hm, md, now, today, toggle, type Entry, type Plan, type Session, type Task } from './model'
import { useLife } from './life'
import { command, desktop } from './library'
import { Modal, useAction } from './ui'
import { TaskPicker } from './daily/TaskPicker'
import { scopeToSpace } from './daily/rules'
import {
  advanceFocus,
  countdown,
  initialFocus,
  leftMs,
  restMinutes,
  startRound,
  type FocusAction,
  type FocusClock,
  type FocusOptions,
  type FocusSubject,
} from './time-focus'
import './Focus.css'

type Request = { task?: Task; plan?: Plan; start?: string }
const eventName = 'lifeos:focus'
export function startFocus(task?: Task, plan?: Plan, start?: string) {
  window.dispatchEvent(new CustomEvent<Request>(eventName, { detail: { task, plan, start } }))
}
const labels = { work: '专注中', paused: '已暂停', rest: '休息中', ready: '休息结束' }
function runningClock(records: Entry[]) {
  return records.find((r): r is Session => r.kind === 'session' && !r.deleted_at && !!r.focusClock)
}
function useCountdown(clock?: FocusClock | null) {
  const [at, tick] = useState(Date.now)
  useEffect(() => {
    if (!clock || clock.phase === 'paused' || clock.phase === 'ready') return
    function refresh() {
      tick(Date.now())
    }
    refresh()
    const timer = window.setInterval(refresh, 500)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [clock?.until, clock?.phase])
  return clock ? leftMs(clock, Math.max(at, Date.now())) : 0
}

export function FocusCard() {
  const { records } = useLife()
  const session = runningClock(records)
  const c = session?.focusClock
  const left = useCountdown(c)
  return (
    <div className="focus-card">
      <b>{c ? (c.phase === 'ready' ? '休息结束' : countdown(left)) : '25:00'}</b>
      <span className="ellipsis">{session?.title || '选择任务，或记录临时事项'}</span>
      <button className="btn" onClick={() => startFocus()}>
        <Timer size={14} />
        {c ? labels[c.phase] : '开始专注'}
      </button>
    </div>
  )
}

export function FocusControl() {
  const { records, save, notify, busy, open, running, settings } = useLife()
  const session = runningClock(records)
  const c = session?.focusClock
  const left = useCountdown(c)
  const [request, setRequest] = useState<Request>()
  const [lastOptions, setLast] = useState(initialFocus)
  const [problem, setProblem] = useState('')
  const [pending, setPending] = useState(false)
  const guard = useRef(false)
  const retry = useRef(0)
  const [retryAfter, wake] = useState(0)
  useEffect(() => {
    function show(e: Event) {
      if (running && !running.focusClock && !session) {
        open({ mode: 'time', type: 'exact', session: running })
        return
      }
      setProblem('')
      setRequest((e as CustomEvent<Request>).detail || {})
    }
    window.addEventListener(eventName, show)
    return () => window.removeEventListener(eventName, show)
  }, [running, session, open])
  useEffect(() => () => window.clearTimeout(retry.current), [])
  const task = session?.task_id ? active(records, 'task').find((t) => t.id === session.task_id) : undefined
  async function change(action: FocusAction, complete = false) {
    if (!session || !c || guard.current || busy) return
    guard.current = true
    setPending(true)
    setProblem('')
    try {
      const changes: Entry[] = advanceFocus(session, action, Date.now())
      if (complete && task && !['completed', 'cancelled'].includes(task.status)) changes.push(toggle(task))
      await save(...changes)
      if (action === 'stop') {
        notify(complete ? '已结束专注并完成任务' : '已结束专注，休息和暂停时间未计入')
        setRequest(undefined)
      }
      if (action === 'expire') {
        const ready = changes[0].kind === 'session' && changes[0].focusClock?.phase === 'ready'
        const body = ready
          ? '休息结束，可以开始下一轮专注了。'
          : '本轮专注已完成，开始休息 ' + restMinutes(c) + ' 分钟。'
        notify(body)
        setRequest({})
        if (desktop && settings.profile?.reminderPush !== false)
          void command('remind', { title: '番茄专注', body }).catch(() => notify(body + ' 系统通知未送达。'))
      }
    } catch (error) {
      setProblem(String(error instanceof Error ? error.message : error))
      setRequest({})
      if (action === 'expire') {
        wake(Date.now() + 5000)
        window.clearTimeout(retry.current)
        retry.current = window.setTimeout(() => wake(0), 5000)
      }
    } finally {
      setPending(false)
      guard.current = false
    }
  }
  useEffect(() => {
    if (c && (c.phase === 'work' || c.phase === 'rest') && !left && !busy && !pending && !retryAfter)
      void change('expire')
  }, [session, left, busy, pending, retryAfter])

  const disabled = busy || pending
  const label = c
    ? c.phase === 'ready'
      ? labels.ready
      : countdown(left)
    : running
      ? '结束旧计时'
      : settings.pausedTimer
        ? '恢复专注'
        : '开始专注'
  return (
    <>
      <button
        className={'btn focus-toggle' + (c ? ' active' : '')}
        aria-label={c ? labels[c.phase] + ' · ' + label : '番茄专注'}
        title={session?.title || label}
        onClick={() => startFocus()}
      >
        {c?.phase === 'rest' ? <Coffee size={16} /> : <Timer size={16} />} {label}
      </button>
      {request && (
        <Modal title="番茄专注" onClose={() => setRequest(undefined)}>
          {c && session ? (
            <div className="focus-live">
              <div className="between wrap">
                <strong title={session.title}>{session.title}</strong>
                <button
                  className="icon-btn"
                  title="最小化"
                  aria-label="最小化"
                  onClick={() => setRequest(undefined)}
                >
                  <Minus />
                </button>
              </div>
              <Dial
                ms={left}
                label={'第 ' + c.round + ' 轮 · ' + labels[c.phase]}
                rest={c.phase === 'rest' || c.phase === 'ready'}
                total={(c.phase === 'rest' ? restMinutes(c) : c.work) * 60000}
              />
              <small className="muted">
                <span title={session.project_id || undefined}>{session.project_id || '临时事项'}</span>专注{' '}
                {c.work} 分钟 · 本轮休息 {restMinutes(c)} 分钟
              </small>
              <div className="row wrap">
                {c.phase === 'paused' || c.phase === 'work' ? (
                  <button
                    className="btn primary"
                    disabled={disabled || left === 0}
                    onClick={() => change(c.phase === 'work' ? 'pause' : 'resume')}
                  >
                    {c.phase === 'work' ? <Pause /> : <Play />}
                    {c.phase === 'work' ? '暂停' : '继续'}
                  </button>
                ) : (
                  <button className="btn primary" disabled={disabled} onClick={() => change('next')}>
                    {c.phase === 'rest' ? '跳过休息，开始下一轮' : '开始下一轮'}
                  </button>
                )}
                <button className="btn" disabled={disabled} onClick={() => change('stop')}>
                  结束专注
                </button>
                {task && !['completed', 'cancelled'].includes(task.status) && (
                  <button className="link" disabled={disabled} onClick={() => change('stop', true)}>
                    完成任务
                  </button>
                )}
              </div>
              <small className="muted">关闭弹窗后，倒计时仍会继续。</small>
            </div>
          ) : (
            <FocusSetup
              request={request}
              options={lastOptions}
              onStart={(values) => {
                setLast(values)
                setRequest({})
              }}
            />
          )}
          {problem && (
            <div role="alert" className="warning">
              {problem}
            </div>
          )}
        </Modal>
      )}
    </>
  )
}

function Dial({
  ms,
  label,
  total,
  rest = false,
}: {
  ms: number
  label: string
  total: number
  rest?: boolean
}) {
  const percent = Math.min(100, (100 * ms) / Math.max(1, total))
  return (
    <div
      className={'focus-dial' + (rest ? ' rest' : '')}
      style={{ '--portion': percent + '%' } as CSSProperties}
    >
      <div>
        <span role="timer">{countdown(ms)}</span>
        <small>{label}</small>
      </div>
    </div>
  )
}

function FocusSetup({
  request,
  options,
  onStart,
}: {
  request: Request
  options: FocusOptions
  onStart: (options: FocusOptions) => void
}) {
  const { records, spaceId, save, settings, busy: locked } = useLife()
  const legacy = settings.pausedTimer
  const { task, plan, start } = request
  const [work, setWork] = useState(options.work)
  const [short, setShort] = useState(options.short)
  const [long, setLong] = useState(options.long)
  const tasks = useMemo(() => {
    const visible = scopeToSpace(records, spaceId)
    const enabled = new Set(
      active(records, 'space')
        .filter((s) => s.enabled && s.modules.includes('tasks'))
        .map((s) => s.id),
    )
    return active(records, 'task').filter(
      (t) =>
        t.status !== 'cancelled' &&
        (t.id === task?.id || (t.status !== 'completed' && visible(t))) &&
        (!t.space_id || enabled.has(t.space_id)),
    )
  }, [records, task?.id, spaceId])
  const [taskId, pick] = useState(task?.id || tasks.find((t) => t.planned_date === today())?.id || '')
  const [temporary, setTemporary] = useState(!task && (!tasks.length || !!plan))
  const [title, name] = useState(plan?.title || '')
  const [note, annotate] = useState('')
  const [started, setStarted] = useState(start)
  const [historical, resumeLegacy] = useState(false)
  const { run, busy, error } = useAction()
  async function begin() {
    if (![work, short, long].every((m) => Number.isInteger(m) && m >= 1 && m <= 180))
      throw Error('请设置 1–180 分钟的专注和休息时长。')
    const selected = temporary ? undefined : tasks.find((t) => t.id === taskId)
    if (!historical && !temporary && !selected) throw Error('请先选择任务，或切换至临时事项。')
    const linked = selected
      ? plan?.task_id === selected.id
        ? plan
        : active(records, 'plan').find(
            (p) =>
              p.task_id === selected.id &&
              p.status !== 'cancelled' &&
              p.start_at.startsWith(selected.planned_date || today()),
          )
      : undefined
    const subject: FocusSubject =
      historical && legacy
        ? legacy
        : {
            title: selected?.title || title.trim(),
            note: selected?.note ?? (note.trim() || null),
            task_id: selected?.id || null,
            plan_id: linked?.id ?? null,
            project_id: selected?.project_id ?? null,
            area_id: selected?.area_id ?? null,
            space_id: selected ? selected.space_id || null : spaceId || null,
          }
    if (!subject.title) throw Error('请填写事项名称。')
    const at = started ? Date.parse(started) : Date.now()
    if (at > Date.now()) throw Error('实际开始时间不能晚于现在。')
    if (at + work * 60000 <= Date.now()) throw Error('该轮专注已结束，请调整时长或从现在开始。')
    if (
      started &&
      active(records, 'session').some(
        (r) =>
          r.plan_id === subject.plan_id &&
          r.start_at &&
          r.end_at &&
          Date.parse(r.end_at) > at &&
          Date.parse(r.start_at) <= Date.now(),
      )
    )
      throw Error('这一时段已有关联记录，请在日历中查看或调整。')
    const options = { work, short, long }
    const changes: Entry[] = [startRound(subject, options, at)]
    if (historical) changes.push({ ...settings, pausedTimer: null, updated_at: now() })
    await save(...changes)
    onStart(options)
  }
  return (
    <form
      className="fields focus-setup"
      onSubmit={(e) => {
        e.preventDefault()
        void run(begin)
      }}
    >
      <div className="seg">
        <button
          type="button"
          aria-pressed={!historical && !temporary}
          onClick={() => {
            setTemporary(false)
            resumeLegacy(false)
            setStarted(undefined)
          }}
        >
          已有任务
        </button>
        <button
          type="button"
          aria-pressed={!historical && temporary}
          onClick={() => {
            setTemporary(true)
            resumeLegacy(false)
            setStarted(undefined)
          }}
        >
          临时事项
        </button>
      </div>
      {legacy && (
        <button
          type="button"
          className="link"
          onClick={() => {
            resumeLegacy(true)
            setStarted(undefined)
          }}
        >
          继续上次暂停的事项 · {legacy.title}
        </button>
      )}
      {historical ? (
        <p>沿用之前的任务归属和备注，重新开始一轮专注。</p>
      ) : temporary ? (
        <>
          <label>
            事项名称
            <input
              value={title}
              data-focus
              autoFocus
              placeholder="现在想做什么？"
              required
              maxLength={180}
              onChange={(e) => name(e.target.value)}
            />
          </label>
          <label>
            备注
            <input value={note} placeholder="可选" onChange={(e) => annotate(e.target.value)} />
          </label>
        </>
      ) : !tasks.length ? (
        <p className="muted">暂无可选任务，可以切换到「临时事项」直接开始。</p>
      ) : (
        <TaskPicker
          tasks={tasks}
          value={taskId}
          change={(id) => {
            pick(id)
            if (!id) setTemporary(true)
            setStarted(undefined)
          }}
          day={today()}
        />
      )}
      {started && (
        <div className="between">
          <small>
            从 {md(started)} {hm(started)} 开始计算
          </small>
          <button type="button" className="link" onClick={() => setStarted(undefined)}>
            从现在开始
          </button>
        </div>
      )}
      <div className="focus-timing">
        <Dial ms={work * 60000} total={work * 60000} label="准备专注" />
        <div className="focus-length">
          {[15, 25, 45].map((m) => (
            <button
              type="button"
              key={m}
              className="btn"
              aria-pressed={work === m}
              onClick={() => setWork(m)}
            >
              {m} 分钟
            </button>
          ))}
          <label>
            <input
              type="number"
              aria-label="自定义专注分钟"
              required
              min={1}
              max={180}
              value={work || ''}
              onChange={(e) => setWork(+e.target.value)}
            />
            分钟
          </label>
        </div>
        <details>
          <summary>
            短休息 {short} 分钟 · 每 4 轮长休息 {long} 分钟
          </summary>
          <div className="focus-breaks">
            <label>
              短休息（分钟）
              <input
                type="number"
                required
                min={1}
                max={180}
                value={short || ''}
                onChange={(e) => setShort(+e.target.value)}
              />
            </label>
            <label>
              长休息（分钟）
              <input
                type="number"
                required
                min={1}
                max={180}
                value={long || ''}
                onChange={(e) => setLong(+e.target.value)}
              />
            </label>
          </div>
        </details>
      </div>
      {error}
      <button className="btn primary" disabled={busy || locked || (!historical && !temporary && !taskId)}>
        <Play />
        开始专注
      </button>
    </form>
  )
}
