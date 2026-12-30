import { useMemo, useState } from 'react'
import { AlarmClock, Check, ChevronRight, FolderPlus, PlayCircle, Plus, SkipForward } from 'lucide-react'
import { Board, type BoardCard } from '../Board'
import { useLife } from '../life'
import {
  active,
  addDays,
  duration,
  md,
  newTask,
  period,
  revise,
  toggle,
  type Entry,
  type Task,
} from '../model'
import { DateNav, useAction } from '../ui'
import { repeatNames, scopeToSpace, spaceVisible } from './rules'
import { accumulated } from './tasks'
import { defaultProject, virtualRecord } from './schedule'
import './project.css'

function useRows() {
  const { records, spaceId } = useLife()
  return useMemo(() => {
    const inScope = scopeToSpace(records, spaceId)
    const projects = active(records, 'project').filter(
      (p) =>
        !p.archived && (!spaceId || p.space_id === spaceId) && spaceVisible(records, p.space_id, 'tasks'),
    )
    const archived = new Set(
      active(records, 'project')
        .filter((p) => p.archived)
        .map((p) => p.title),
    )
    const tasks = active(records, 'task').filter(
      (t) =>
        inScope(t) &&
        spaceVisible(records, t.space_id, 'tasks') &&
        (t.status === 'completed' || !archived.has(t.project_id || '')),
    )
    const rows = tasks.filter((t) => t.status !== 'cancelled')
    return { tasks, rows, projects }
  }, [records, spaceId])
}
export function executionOrder(a: Task, b: Task) {
  return (
    Number(a.status === 'completed') - Number(b.status === 'completed') ||
    (a.planned_date || '9999').localeCompare(b.planned_date || '9999') ||
    (a.start_time || '99').localeCompare(b.start_time || '99') ||
    (a.core_rank || 4) - (b.core_rank || 4) ||
    a.title.localeCompare(b.title, 'zh-CN')
  )
}
export function TaskDeck({
  rows,
  project = false,
  limit = 6,
  empty = '暂无任务',
}: {
  rows: Task[]
  project?: boolean
  limit?: number
  empty?: string
}) {
  const { open, save, busy, startFocus, items } = useLife()
  const { run, error } = useAction()
  const [count, more] = useState(limit)
  return (
    <div className="task-deck">
      {!rows.length && <p className="muted task-deck-empty">{empty}</p>}
      {rows.slice(0, count).map((t) => {
        const done = t.status === 'completed',
          skipped = t.status === 'cancelled'
        const plan = items.find((i) => i.task_id === t.id && i.kind === 'plan')
        const detail = [
          skipped ? '已跳过' : null,
          t.planned_date ? md(t.planned_date) : '待安排',
          t.start_time,
          t.start_time && t.planned_minutes ? t.planned_minutes + ' 分钟' : null,
          t.repeat && t.repeat !== 'none' ? repeatNames[t.repeat] : null,
          project ? null : t.project_id,
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <div key={t.id} className="td-row">
            <button
              role="checkbox"
              aria-checked={done}
              aria-label={'完成 · ' + t.title}
              className="check"
              disabled={busy || skipped}
              onClick={() => run(() => save(toggle(t)))}
            >
              {done && <Check />}
            </button>
            <button
              className="td-title"
              aria-label={'编辑任务 · ' + t.title}
              title={t.title + '\n' + detail}
              onClick={() => open({ mode: 'task', task: t })}
            >
              <span className={done ? 'ellipsis td-done' : 'ellipsis'}>{t.title}</span>
              <small className="row">
                {t.remind && !done && !skipped && <AlarmClock size={14} aria-label="已设置提醒" />}
                <span className="ellipsis">{detail}</span>
              </small>
            </button>
            {!done && (
              <div className="row td-actions">
                {t.repeat &&
                  t.repeat !== 'none' &&
                  (skipped ? (
                    <button
                      className="link"
                      title={'撤销跳过 · ' + t.title}
                      disabled={busy}
                      onClick={() => run(() => save(revise(t, { status: 'planned' })))}
                    >
                      撤销跳过
                    </button>
                  ) : (
                    <button
                      className="icon-btn"
                      aria-label={'跳过本次 · ' + t.title}
                      disabled={busy}
                      title="跳过本次"
                      onClick={() => run(() => save(revise(t, { status: 'cancelled', completed_at: null })))}
                    >
                      <SkipForward />
                    </button>
                  ))}
                {!skipped && (
                  <button
                    className="icon-btn"
                    title="开始专注"
                    aria-label={'开始专注 · ' + t.title}
                    onClick={() => startFocus(t, plan?.kind === 'plan' ? plan : undefined)}
                  >
                    <PlayCircle />
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
      {rows.length > count && (
        <button className="link" onClick={() => more(count + limit)}>
          再看 {Math.min(limit, rows.length - count)} 项
        </button>
      )}
      {error}
    </div>
  )
}

function ratio(rows: Task[]) {
  const total = rows.length
  const done = rows.filter((t) => t.status === 'completed').length
  return { total, done, value: total ? Math.round((100 * done) / total) : 0 }
}
export function projectProgress(entries: Task[], date: string) {
  const scheduled = entries.filter((t) => !virtualRecord(t) || !t.planned_date || t.planned_date <= date)
  const stats = ratio(scheduled)
  // For finite plans we know the denominator even before future dates are rendered.
  for (const row of entries)
    if (row.series && !row.series.before) {
      const key = row.series.key || row.id
      const ids = new Set(entries.filter((t) => t.series && (t.series.key || t.id) === key).map((t) => t.id))
      const from = row.series.completionFrom || row.series.anchor
      const series = scheduled.filter((t) =>
        row.series!.stop === 'completed'
          ? ids.has(t.series_id || '') && (t.occurrence || '') >= from
          : t.series_id === row.id,
      )
      const { stop, count, repeat } = row.series
      if (stop === 'planned' || stop === 'completed' || (stop === 'days' && repeat === 'daily'))
        stats.total +=
          stop === 'completed'
            ? Math.max(count, series.filter((t) => t.status === 'completed').length) - series.length
            : Math.max(0, count - series.length)
    }
  return { ...stats, value: stats.total ? Math.round((stats.done * 100) / stats.total) : 0 }
}
export function ProjectSummary() {
  const { date, navigate, spaceId } = useLife()
  const { tasks, projects } = useRows()
  const groups = new Map<string, Task[]>()
  tasks.forEach((t) => {
    const key = t.project_id || defaultProject
    const group = groups.get(key) || []
    group.push(t)
    groups.set(key, group)
  })
  const relevant = projects.filter((p) => groups.has(p.title) || p.title !== defaultProject)
  return (
    <div className="v2-proj-stats">
      {!relevant.length && (
        <button className="link" onClick={() => navigate('projects', spaceId)}>
          <FolderPlus size={16} />
          去项目管理拆分任务
        </button>
      )}
      {relevant.slice(0, 8).map((p) => {
        const { total, done, value } = projectProgress(groups.get(p.title) || [], date)
        return (
          <button key={p.id} title={p.title} onClick={() => navigate('projects', spaceId, p.id)}>
            <span className="ellipsis">{p.title}</span>
            <progress value={value} max="100" />
            <small>{total ? done + ' / ' + total : '待拆分'}</small>
          </button>
        )
      })}
      {relevant.length > 8 && (
        <button className="link" onClick={() => navigate('projects', spaceId)}>
          全部项目 <ChevronRight size={14} />
        </button>
      )}
    </div>
  )
}
export function RepeatSummary() {
  const { tasks } = useRows()
  const { date, setDate } = useLife()
  const series = new Map<string, Task[]>()
  for (const t of tasks)
    if (t.series_id) {
      const bucket = series.get(t.series_id) || []
      bucket.push(t)
      series.set(t.series_id, bucket)
    }
  const dates = Array.from({ length: 14 }, (_, i) => addDays(date, i - 13))
  return (
    <div className="v2-repeat">
      {!series.size && <p className="muted">设置重复任务后，可在这里查看近两周的执行记录。</p>}
      {[...series.entries()].map(([id, rows]) => {
        const occurrences = new Map(rows.filter((t) => t.planned_date).map((t) => [t.planned_date!, t]))
        const history = rows
          .filter((t) => t.planned_date && t.planned_date <= date)
          .sort((a, b) => b.planned_date!.localeCompare(a.planned_date!))
        const firstGap = history.findIndex((t) => t.status !== 'completed')
        const streak = firstGap < 0 ? history.length : firstGap
        return (
          <div key={id}>
            <div className="between">
              <b className="ellipsis" title={rows[0].title}>
                {rows[0].title}
              </b>
              <small>连续完成 {streak} 次</small>
            </div>
            <div className="v2-heat" role="group" aria-label={rows[0].title}>
              {dates.map((d) => {
                const t = occurrences.get(d)
                const label =
                  md(d) +
                  ' · ' +
                  (!t
                    ? '无安排'
                    : t.status === 'completed'
                      ? '已完成'
                      : t.status === 'cancelled'
                        ? '已跳过'
                        : '未完成')
                return (
                  <button
                    key={d}
                    aria-label={label}
                    title={label}
                    data-state={t?.status}
                    onClick={() => setDate(d)}
                  />
                )
              })}
            </div>
          </div>
        )
      })}
      {series.size > 0 && <small className="muted">近 14 天 · 绿色已完成，橙色已跳过</small>}
    </div>
  )
}

function Week({ rows }: { rows: Task[] }) {
  const { date, setDate } = useLife()
  const { start } = period(date, 'week')
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(start, i)
    return { day, ...ratio(rows.filter((t) => t.planned_date === day)) }
  })
  const max = Math.max(...week.map((w) => w.total), 1)
  return (
    <div className="v2-week-wrap">
      <div className="v2-week">
        {week.map(({ day, total, done }, i) => (
          <button
            key={day}
            title={day + ' · 完成 ' + done + ' / ' + total}
            aria-pressed={day === date}
            onClick={() => setDate(day)}
          >
            <small className="ellipsis">{done + '/' + total}</small>
            <div>
              <span style={{ '--fill': (100 * total) / max + '%' } as React.CSSProperties}>
                <i style={{ '--fill': (100 * done) / Math.max(1, total) + '%' } as React.CSSProperties} />
              </span>
            </div>
            <b>周{'一二三四五六日'[i]}</b>
          </button>
        ))}
      </div>
      <small className="muted">本周完成 / 安排 · 选择日期查看明细</small>
    </div>
  )
}
function Hours() {
  const { records, items, spaceId } = useLife()
  const minutes = useMemo(() => accumulated(records, items).byProject, [records, items])
  const names = new Set(
    active(records, 'project')
      .filter((p) => !spaceId || p.space_id === spaceId)
      .map((p) => p.title),
  )
  const rows = [...minutes].filter(([name]) => names.has(name)).sort((a, b) => b[1] - a[1])
  if (!rows.length) return <p className="muted">还没有项目用时。</p>
  return (
    <div className="v2-proj-stats">
      {rows.map(([name, n]) => (
        <div className="between" key={name}>
          <b className="ellipsis">{name}</b>
          <span>{duration(n)}</span>
        </div>
      ))}
    </div>
  )
}
export function taskBoardRows(records: Entry[], project: string) {
  return active(records, 'task').filter((t) => t.project_id === project)
}
export function TaskBoard({ show }: { show: () => void }) {
  const { date, setDate, open, spaceId, navigate } = useLife()
  const { tasks, rows } = useRows()
  const selected = rows.filter((t) => t.planned_date === date).sort(executionOrder)
  const skipped = tasks.filter(
    (t) => t.planned_date === date && t.status === 'cancelled' && t.repeat && t.repeat !== 'none',
  )
  const { total, done, value } = ratio(selected)
  const pending = rows.filter((t) => t.status !== 'completed')
  const overdue = pending.filter((t) => t.due_date && t.due_date < date)
  const due = pending.filter((t) => t.due_date && t.due_date >= date && t.due_date < addDays(date, 7))
  const cards: BoardCard[] = [
    { id: 'todo', title: '当日待办', w: 1, content: <strong className="v2-kpi">{total - done}</strong> },
    { id: 'done', title: '已完成', w: 1, content: <strong className="v2-kpi">{done}</strong> },
    {
      id: 'overdue',
      title: '已过截止日',
      w: 1,
      content: <strong className={'v2-kpi' + (overdue.length ? ' danger' : '')}>{overdue.length}</strong>,
    },
    {
      id: 'rate',
      title: '当日完成率',
      w: 1,
      content: <strong className="v2-kpi">{total ? value + '%' : '—'}</strong>,
    },
    {
      id: 'today',
      title: '当日任务',
      content: <TaskDeck rows={[...selected, ...skipped]} empty="这一天还没有安排，去项目中添加任务。" />,
      h: 280,
    },
    { id: 'week', title: '本周任务分布', content: <Week rows={rows} /> },
    { id: 'projects', title: '项目进度', content: <ProjectSummary />, h: 245 },
    { id: 'repeat', title: '重复任务执行情况', content: <RepeatSummary />, h: 245 },
    {
      id: 'inbox',
      title: '待安排任务',
      hidden: true,
      content: <TaskDeck rows={pending.filter((t) => !t.planned_date)} />,
    },
    { id: 'late', title: '逾期任务', hidden: true, content: <TaskDeck rows={overdue} /> },
    { id: 'due', title: '未来七天截止', hidden: true, content: <TaskDeck rows={due} /> },
    { id: 'spent', title: '项目时间投入', hidden: true, content: <Hours /> },
    {
      id: 'calendar',
      title: '任务日历',
      hidden: true,
      content: (
        <button className="btn" onClick={() => navigate('time', spaceId)}>
          查看时间安排 <ChevronRight />
        </button>
      ),
    },
  ]
  return (
    <Board id={spaceId ? 'tasks:' + spaceId : 'tasks'} cards={cards}>
      <DateNav date={date} setDate={setDate} />
      <button className="btn" onClick={show}>
        任务清单
      </button>
      <button
        className="btn primary"
        onClick={() => open({ mode: 'task', task: { ...newTask('', date), space_id: spaceId || null } })}
      >
        <Plus />
        新建任务
      </button>
    </Board>
  )
}
