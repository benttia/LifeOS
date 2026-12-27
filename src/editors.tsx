import { useState } from 'react'
import { useLife } from './life'
import { sortedSpaces } from './spaces/data'
import { CalendarDays, Check, Clock3, Timer, Trash2 } from 'lucide-react'
import {
  addDays,
  active,
  base,
  duration,
  hm,
  iso,
  md,
  minutes,
  now,
  revise,
  shanghai,
  today,
  type Entry,
  type Session,
  type Settings,
  type Task,
  type Save,
} from './model'
import { allDay, agendaIn, changeAgenda, isRunning, newTimer, type Agenda } from './time'
import { Modal, useAction } from './ui'
import { TaskDetails, taskExtras, validatedExtras } from './daily/tasks'
import { TaskPicker } from './daily/TaskPicker'

export type Editor =
  | { mode: 'task'; task: Task }
  | { mode: 'agenda'; item: Agenda }
  | {
      mode: 'time'
      type: 'plan' | 'exact' | 'approximate' | 'timer'
      task?: Task
      session?: Session
      item?: Agenda
      at?: string
    }
type Props = {
  edit: Editor
  open: (e: Editor) => void
  close: () => void
  save: Save
  date: string
  tasks: Task[]
  items: Agenda[]
  settings: Settings
  running?: Session
}

export function Area({
  areas,
  value,
  change,
}: {
  areas: string[]
  value: string
  change: (v: string) => void
}) {
  return (
    <label>
      生活领域
      <select value={value} onChange={(e) => change(e.target.value)}>
        <option value="">待分类</option>
        {[...new Set([...areas, value])].filter(Boolean).map((a) => (
          <option key={a}>{a}</option>
        ))}
      </select>
    </label>
  )
}

export function EditorDialog({ edit, open, close, save, date, tasks, items, settings, running }: Props) {
  const { run, busy, error } = useAction()
  const task = 'task' in edit ? edit.task : undefined
  const item = 'item' in edit ? edit.item : undefined
  const session = edit.mode === 'time' ? edit.session : undefined
  const isTask = edit.mode === 'task'
  const newItem = isTask && !tasks.some((t) => t.id === task?.id)
  const [taskFields, setTaskFields] = useState(() => taskExtras(task))
  const isAgenda = edit.mode === 'agenda'
  const apple = isAgenda && item?.kind === 'event'
  const { records, spaceId } = useLife()
  const [space, setSpace] = useState(
    session?.space_id || task?.space_id || (item?.kind === 'plan' && item.space_id) || spaceId || '',
  )
  const spaces = sortedSpaces(records).filter((s) => s.modules.includes(isTask ? 'tasks' : 'time'))
  const projects = active(records, 'project').filter((p) => !p.archived)
  const stopping = !!session && isRunning(session)
  const [mode, setMode] = useState(edit.mode === 'time' ? edit.type : 'plan')
  const isPlan = mode === 'plan'
  const [title, setTitle] = useState(session?.title || task?.title || item?.title || '')
  const [project, setProject] = useState(session?.project_id || task?.project_id || item?.project_id || '')
  const [area, setArea] = useState(session?.area_id || task?.area_id || item?.area_id || '')
  const [note, setNote] = useState(session?.note || (isTask ? task?.note : null) || '')
  const [taskId, setTaskId] = useState(session?.task_id || task?.id || item?.task_id || '')
  const [planId, setPlanId] = useState(session?.plan_id || item?.id || '')
  const [remove, setRemove] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [unlink, setUnlink] = useState<string[]>([])
  const fromStamp = session?.start_at || item?.start_at
  const toStamp = session?.end_at || item?.end_at
  const [openedAt] = useState(now)
  const start =
    mode === 'timer'
      ? openedAt
      : fromStamp
        ? shanghai(Date.parse(fromStamp))
        : edit.mode === 'time' && edit.at
          ? iso(date, edit.at)
          : mode === 'exact' && !session && date === today()
            ? shanghai(Date.parse(openedAt) - 1800_000)
            : iso(session?.date || date, date === today() ? hm(openedAt) : '09:00')
  const end = toStamp
    ? shanghai(Date.parse(toStamp))
    : stopping
      ? now()
      : shanghai(Date.parse(start) + 1800_000)
  const [day, setDay] = useState(isTask ? task?.planned_date || '' : start.slice(0, 10))
  const [finish, setFinish] = useState(end.slice(0, 10))
  const [from, setFrom] = useState(hm(start))
  const [until, setUntil] = useState(hm(end))
  const [amount, setAmount] = useState(String(session?.duration_minutes || ''))
  const available = day ? agendaIn(items, { start: day, end: addDays(day, 1) }) : []
  const plans = items.filter(
    (a) => a.id === planId || (available.includes(a) && (!isTask || !a.task_id || a.task_id === task?.id)),
  )
  const selected = items.find((a) => a.id === planId)
  const candidates =
    !isPlan && !session && mode !== 'timer' && selected?.task_id && selected.task_id === taskId
      ? active(records, 'session').filter(
          (s) =>
            s.task_id === taskId &&
            !s.plan_id &&
            s.date === day &&
            !isRunning(s) &&
            !(s.capture_mode === 'timer' && s.start_at && s.end_at && minutes(s.start_at, s.end_at) > 720),
        )
      : []
  const linkable = plans.filter((a) => a.task_id !== task?.id)
  const linked = items.filter((a) => a.task_id === task?.id)
  const exact = !apple && !isTask && (mode === 'exact' || isPlan)
  const editing = !!session || isTask || isAgenda
  const titleText = isTask
    ? newItem
      ? '新建任务'
      : '编辑事项'
    : apple
      ? '日历安排'
      : isAgenda
        ? '编辑计划'
        : stopping
          ? '确认实际结束时间'
          : session
            ? '编辑时间'
            : isPlan
              ? '添加计划'
              : mode === 'timer'
                ? '开始计时'
                : '补记时间'
  function updateDay(next: string) {
    if (day === finish || next > finish) setFinish(next)
    if (isTask) setPlanId('')
    setDay(next)
  }
  function chooseTask(id: string) {
    setTaskId(id)
    const t = tasks.find((t) => t.id === id)
    if (t) {
      if (!title) setTitle(t.title)
      if (!area) setArea(t.area_id || '')
      if (!project) setProject(t.project_id || '')
      if (!space && t.space_id && spaces.some((s) => s.id === t.space_id)) setSpace(t.space_id)
    }
  }
  function choosePlan(id: string) {
    setPlanId(id)
    const p = items.find((i) => i.id === id)
    if (p && !isTask) {
      if (p.task_id) setTaskId(p.task_id)
      if (!title) setTitle(p.title)
      if (!area) setArea(p.area_id || '')
      if (!project) setProject(p.project_id || '')
      if (!space && p.kind === 'plan' && p.space_id) setSpace(p.space_id)
    }
  }
  async function submit() {
    const stamp = now()
    const common = {
      title: title.trim(),
      space_id: space || null,
      project_id: project.trim() || null,
      area_id: area || null,
      updated_at: stamp,
    }
    const assoc = { task_id: taskId || null, project_id: common.project_id, area_id: common.area_id }
    if (!common.title) throw Error('请输入标题')
    const changes: Entry[] = []
    if (remove) {
      const old = isTask ? task : (session ?? (item?.kind === 'plan' ? item : undefined))
      if (!old) return
      changes.push({ ...old, deleted_at: stamp, updated_at: stamp })
    } else if (isTask && task) {
      changes.push(
        revise(task, {
          ...common,
          ...validatedExtras(task, taskFields, day, records, space),
          note: note.trim() || null,
          planned_date: day || null,
          status:
            task.status === 'completed'
              ? 'completed'
              : !day
                ? 'inbox'
                : task.status === 'inbox'
                  ? 'planned'
                  : task.status,
        }),
      )
      if (selected) changes.push(changeAgenda(selected, { task_id: task.id }))
      for (const a of linked) if (unlink.includes(a.id)) changes.push(changeAgenda(a, { task_id: null }))
    } else if (apple && item) {
      changes.push(changeAgenda(item, assoc))
    } else if (mode === 'timer') {
      if (running) throw Error('请先结束当前计时')
      changes.push({
        ...newTimer(common.title, common.area_id, common.project_id, assoc.task_id, planId || null),
        space_id: common.space_id,
        note: note.trim() || null,
      })
    } else {
      // Preserve the original offset and any seconds when only a label changes.
      const a = fromStamp && day === start.slice(0, 10) && from === hm(start) ? fromStamp : iso(day, from)
      const b = toStamp && finish === end.slice(0, 10) && until === hm(end) ? toStamp : iso(finish, until)
      const m = exact ? minutes(a, b) : Number(amount)
      if (stopping && m === 0) throw Error('起止时间在同一分钟。请稍后更新结束时间，或移除本次计时。')
      if (!Number.isSafeInteger(m) || m <= 0)
        throw Error(exact ? '结束时间须晚于开始时间，跨夜时请选择次日。' : '请输入正整数分钟数。')
      if (isPlan) {
        const old = isAgenda && item?.kind === 'plan' ? item : { ...base('plan'), status: 'planned' as const }
        changes.push({ ...old, ...common, ...assoc, start_at: a, end_at: b })
      } else {
        if (exact && Date.parse(b) > Date.now())
          throw Error('实际结束时间不能晚于当前时间。未来的安排请添加计划。')
        if (!exact && day > today()) throw Error('估算耗时不能记在未来日期。')
        if (session?.capture_mode === 'timer' && m > 720)
          throw Error('计时超过 12 小时，请核对起止时间后分段补记。')
        changes.push({
          ...(session || base('session')),
          ...common,
          ...assoc,
          start_at: exact ? a : null,
          end_at: exact ? b : null,
          date: day,
          plan_id: planId || null,
          duration_minutes: m,
          precision: exact ? 'exact' : 'approximate',
          capture_mode: session?.capture_mode === 'timer' ? 'timer' : exact ? 'manual' : 'backfill',
          note: note.trim() || null,
        })
      }
    }
    await save(...changes)
    close()
  }
  return (
    <Modal
      title={titleText}
      onClose={() => {
        if (!busy) {
          if (dirty) setDiscard(true)
          else close()
        }
      }}
    >
      {discard && (
        <Modal title="放弃未保存的更改？" closeLabel="返回编辑" onClose={() => setDiscard(false)}>
          <div className="between">
            <button className="btn" onClick={() => setDiscard(false)}>
              继续编辑
            </button>
            <button className="btn destructive" onClick={close}>
              放弃更改
            </button>
          </div>
        </Modal>
      )}
      <form
        className="fields"
        aria-busy={busy}
        inert={busy}
        onChange={() => setDirty(true)}
        onSubmit={(e) => {
          e.preventDefault()
          void run(submit)
        }}
      >
        {apple && (
          <div className="hint">
            苹果日历 ·{' '}
            {allDay(item) ? '全天' : md(item.start_at) + ' ' + hm(item.start_at) + ' – ' + hm(item.end_at)}
            <br />
            仅保存本地分类和关联，不会改动日历。
          </div>
        )}
        {!!candidates.length && (
          <div className="hint">
            <p>这项任务已有实际耗时。可直接关联下列记录，或继续补记其他时段。</p>
            {candidates.map((s) => (
              <div key={s.id}>
                <button
                  type="button"
                  disabled={busy}
                  className="link"
                  onClick={() =>
                    void run(async () => {
                      await save({ ...s, plan_id: planId, updated_at: now() })
                      close()
                    })
                  }
                >
                  关联原记录 · {s.title} ·{' '}
                  {duration(
                    s.start_at && s.end_at ? minutes(s.start_at, s.end_at) : (s.duration_minutes ?? 0),
                  )}
                </button>
              </div>
            ))}
          </div>
        )}
        {!isPlan && mode !== 'timer' && session?.capture_mode !== 'timer' && (
          <div className="seg">
            <button type="button" aria-pressed={mode === 'exact'} onClick={() => setMode('exact')}>
              起止时间
            </button>
            <button
              type="button"
              aria-pressed={mode === 'approximate'}
              onClick={() => setMode('approximate')}
            >
              只记时长
            </button>
          </div>
        )}
        <label>
          标题
          <input
            data-focus
            required
            maxLength={120}
            readOnly={apple}
            placeholder="记录一件事"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        {stopping && <div className="hint">计时会跨重启保留。请核实实际结束时间，未确认前不计入统计。</div>}
        {exact ? (
          <div className="form-grid">
            <label>
              开始日期
              <input type="date" required value={day} onChange={(e) => updateDay(e.target.value)} />
            </label>
            <label>
              开始时间
              <input type="time" required value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              结束日期
              <input
                type="date"
                required
                min={day}
                value={finish}
                onChange={(e) => setFinish(e.target.value)}
              />
            </label>
            <label>
              结束时间
              <input type="time" required value={until} onChange={(e) => setUntil(e.target.value)} />
            </label>
          </div>
        ) : (
          !apple &&
          mode !== 'timer' && (
            <div className="form-grid">
              <label>
                {isTask ? '安排日期' : '记录日期'}
                <input
                  type="date"
                  required={!isTask}
                  value={day}
                  onChange={(e) => updateDay(e.target.value)}
                />
              </label>
              {isTask ? (
                <div className="row wrap">
                  <button type="button" className="btn" onClick={() => updateDay(today())}>
                    今天
                  </button>
                  <button type="button" className="btn" onClick={() => updateDay(addDays(today(), 1))}>
                    明天
                  </button>
                  <button type="button" className="link" disabled={!day} onClick={() => updateDay('')}>
                    收件箱
                  </button>
                </div>
              ) : (
                <label>
                  估算分钟
                  <input
                    type="number"
                    min={1}
                    required
                    step={1}
                    placeholder="例如 40"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
              )}
            </div>
          )
        )}
        <div className="form-grid">
          <Area areas={settings.areas} value={area} change={setArea} />
          <label>
            项目
            <input
              value={project}
              list="editor-projects"
              placeholder="可选"
              maxLength={60}
              onChange={(e) => {
                setProject(e.target.value)
                const related = projects.find((p) => p.title === e.target.value)?.space_id
                if (!space && related && spaces.some((s) => s.id === related)) setSpace(related)
              }}
            />
            <datalist id="editor-projects">
              {projects.map((p) => (
                <option key={p.id}>{p.title}</option>
              ))}
            </datalist>
          </label>
        </div>
        {!apple && (spaces.length > 0 || space) && (
          <label>
            所属工作区
            <select value={space} onChange={(e) => setSpace(e.target.value)}>
              <option value="">不指定</option>
              {space && !spaces.some((s) => s.id === space) && <option value={space}>保留原工作区</option>}
              {spaces.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {!isTask && <TaskPicker tasks={tasks} value={taskId} change={chooseTask} day={day} />}
        {!isPlan && !planId && taskId && plans.some((a) => a.task_id === taskId) && (
          <small className="hint">此事项当天有关联安排。请选择实际对应的日程，未选择时计为计划外投入。</small>
        )}
        {(!isPlan || isTask) && (
          <label>
            关联已有日程
            <select value={planId} onChange={(e) => choosePlan(e.target.value)}>
              <option value="">{isTask ? '可选 · 选择同一天的安排' : '不关联'}</option>
              {planId && !selected && <option value={planId}>保留原关联（日程暂不可见）</option>}
              {(isTask ? linkable : plans).map((p) => (
                <option key={p.id} value={p.id}>
                  {allDay(p) ? '全天' : hm(shanghai(Date.parse(p.start_at)))} · {p.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {isTask &&
          linked.map((a) => (
            <div className="between" key={a.id}>
              <span className="ellipsis">
                {unlink.includes(a.id) ? '待解除' : '已关联'} · {a.title}
              </span>
              <button
                type="button"
                className="link"
                onClick={() =>
                  setUnlink(unlink.includes(a.id) ? unlink.filter((id) => id !== a.id) : [...unlink, a.id])
                }
              >
                {unlink.includes(a.id) ? '撤销' : '解除关联'}
              </button>
            </div>
          ))}
        {isTask && <TaskDetails fields={taskFields} update={setTaskFields} day={day} />}
        {(isTask || !isPlan) && (
          <label>
            备注
            <input
              placeholder="可选"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        )}
        {isAgenda && !remove && (
          <button
            className="btn"
            type="button"
            onClick={() =>
              void run(async () => {
                await submit()
                open({
                  mode: 'time',
                  type: allDay(item!) ? 'approximate' : 'exact',
                  item: {
                    ...item!,
                    ...(item?.kind === 'plan' ? { space_id: space || null } : {}),
                    area_id: area || null,
                    project_id: project || null,
                    task_id: taskId || null,
                    title: title.trim(),
                    start_at: iso(day, from),
                    end_at: iso(finish, until),
                  },
                })
              })
            }
          >
            <Clock3 />
            {busy ? '正在保存…' : '保存并补记实际耗时'}
          </button>
        )}
        {mode === 'approximate' && <small className="muted">估算计入分类和总量，不占用时间轴。</small>}
        {remove && <div className="warning">确认从工作台移除这条记录？原记录会保留删除标记。</div>}
        {error}
        <div className="between">
          {editing && !apple && !newItem ? (
            <button type="button" className="link danger" onClick={() => setRemove(!remove)}>
              {remove ? (
                '取消移除'
              ) : (
                <>
                  <Trash2 />
                  移除
                </>
              )}
            </button>
          ) : (
            <span />
          )}
          <button type="submit" className={'btn ' + (remove ? 'destructive' : 'primary')} disabled={busy}>
            {mode === 'timer' ? <Timer /> : isPlan ? <CalendarDays /> : <Check />}
            {remove ? '确认移除' : stopping ? '结束并保存' : mode === 'timer' ? '开始计时' : '保存'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
