import { useEffect, useRef, useState } from 'react'
import { AlarmClock, X } from 'lucide-react'
import { active, iso, toggle, type Task } from '../model'
import { useLife } from '../life'
import { command, desktop } from '../library'
import { spaceVisible } from './rules'
import { useAction } from '../ui'
import './project.css'

export function reminderTime(t: Task) {
  if (t.status === 'completed' || t.status === 'cancelled' || t.deleted_at || !t.remind) return
  const base =
    t.remind.anchor === 'due'
      ? t.due_date && iso(t.due_date, '09:00')
      : t.planned_date && t.start_time && iso(t.planned_date, t.start_time)
  if (!base) return
  return Date.parse(base) - t.remind.minutes * 60000
}

type Alarm = { id: string; key: string }
export function TaskReminders() {
  const { records, clock, settings, startFocus, save, notify, items } = useLife()
  const [queue, set] = useState<Alarm[]>([])
  const past = useRef(new Set<string>())
  const later = useRef(new Map<string, number>())
  const lastScan = useRef(Date.parse(clock) - 60000)
  const { run, error, busy } = useAction()
  useEffect(() => {
    const current = Date.parse(clock)
    const wait: Alarm[] = []
    const archived = new Set(
      active(records, 'project')
        .filter((p) => p.archived)
        .map((p) => p.title),
    )
    for (const task of active(records, 'task')) {
      const time = reminderTime(task)
      if (!time || !spaceVisible(records, task.space_id, 'tasks') || archived.has(task.project_id || ''))
        continue
      const key = task.id + '@' + time
      const snooze = later.current.get(key)
      if (
        snooze === undefined &&
        (past.current.has(key) || time > current || time < Math.min(lastScan.current, current - 60000))
      )
        continue
      if (snooze !== undefined && current < snooze) continue
      past.current.add(key)
      later.current.delete(key)
      wait.push({ id: task.id, key })
      if (desktop && settings.profile?.reminderPush !== false)
        void command('remind', {
          title: task.remind?.anchor === 'due' ? '今日截止' : '任务提醒',
          body: task.title,
        }).catch(() => notify('无法发送系统通知，请检查系统设置。'))
    }
    lastScan.current = current
    if (wait.length) set((prev) => [...prev, ...wait])
  }, [records, clock, settings.profile?.reminderPush, notify])
  const activeTasks = active(records, 'task')
  const alarm = queue.find((x) =>
    activeTasks.some((t) => x.id === t.id && x.key === t.id + '@' + reminderTime(t)),
  )
  const task = activeTasks.find((t) => alarm?.id === t.id)
  if (!alarm || !task) return null
  const dismiss = () => set((prev) => prev.filter((i) => i.key !== alarm.key))
  return (
    <aside className="card v2-remind stack" role="alert" aria-label="任务提醒">
      <div className="between">
        <div className="row">
          <AlarmClock size={17} />
          <b>{task.remind?.anchor === 'due' ? '今日截止' : task.start_time + ' · 任务提醒'}</b>
        </div>
        <button className="icon-btn" aria-label="忽略提醒" onClick={dismiss}>
          <X />
        </button>
      </div>
      <div>
        <strong>{task.title}</strong>
        <p className="muted">
          {task.project_id}
          {task.planned_minutes && ' · 预计 ' + task.planned_minutes + ' 分钟'}
        </p>
      </div>
      <div className="between wrap">
        <button
          className="btn primary"
          onClick={() => {
            dismiss()
            startFocus(
              task,
              items.find((p) => p.kind === 'plan' && p.task_id === task.id) as
                import('../model').Plan | undefined,
            )
          }}
        >
          开始专注
        </button>
        <button
          className="link"
          title="10 分钟后提醒"
          onClick={() => {
            later.current.set(alarm.key, Date.now() + 600000)
            dismiss()
          }}
        >
          稍后提醒
        </button>
        <button
          disabled={busy}
          className="link"
          onClick={() =>
            run(async () => {
              await save(toggle(task))
              dismiss()
            })
          }
        >
          完成
        </button>
      </div>
      {error}
    </aside>
  )
}
