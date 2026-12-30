import { useState } from 'react'
import { Bell, ChevronRight, Trash2 } from 'lucide-react'
import { useLife } from '../life'
import { active, now, revise, type Entry, type Task } from '../model'
import { Area } from '../editors'
import { Checklist, DailyForm, SpaceField } from './shared'
import { blankProject, priorities, repeatNames, spaceVisible, taskRank } from './rules'
import { applyRule, defaultProject, newRule, virtualRecord, type EditRange } from './schedule'
import type { Repeat, SeriesRule, Stop } from './types'

const stops: Record<Stop, string> = {
  never: '永久重复',
  until: '指定结束日期',
  days: '持续指定天数',
  planned: '指定计划次数',
  completed: '达到完成次数',
}
const ranges: Record<EditRange, string> = { one: '仅本次', following: '本次及以后', all: '整个重复规则' }
const leads = [0, 5, 10, 15, 30, 60, 1440]
const labels = [
  '开始时',
  '提前 5 分钟',
  '提前 10 分钟',
  '提前 15 分钟',
  '提前 30 分钟',
  '提前 1 小时',
  '提前 1 天',
]

export function TaskEditor({ task, close }: { task: Task; close: () => void }) {
  const { save, records, settings, spaceId } = useLife()
  const existing = records.some((r) => r.id === task.id)
  const parent = records.find((t): t is Task => t.kind === 'task' && t.id === task.series_id && !!t.series)
  const projects = active(records, 'project').filter((p) => !p.archived || p.title === task.project_id)
  const daily = projects.find((p) => p.id === 'project~daily')?.title || defaultProject
  const [draft, set] = useState<Task>({
    ...task,
    project_id: task.project_id || daily,
    space_id: task.space_id || spaceId || null,
  })
  const [rule, change] = useState<SeriesRule>(() => parent?.series || newRule(task))
  const [scope, choose] = useState<EditRange>('one')
  const [remove, confirm] = useState(false)
  const [adding, add] = useState(false)
  const [projectName, name] = useState('')
  const [custom, customize] = useState(!!task.remind && !leads.includes(task.remind.minutes))
  const patch = (p: Partial<Task>) => set({ ...draft, ...p })
  const configure = (p: Partial<SeriesRule>) => change({ ...rule, ...p })
  const fixed = !!parent && scope === 'one'
  const repeat = rule.repeat !== 'none'
  const due = draft.remind?.anchor === 'due'
  async function submit() {
    if (remove) {
      if (!parent || scope === 'one') await save(revise(task, { deleted_at: now() }))
      else {
        const cutoff = scope === 'all' ? parent.series!.anchor : task.occurrence!
        const rows = active(records, 'task').filter(
          (t) =>
            t.series_id === parent.id &&
            (t.occurrence || '') >= cutoff &&
            !t.deleted_at &&
            !['completed', 'in_progress', 'cancelled'].includes(t.status),
        )
        const edits = rows
          .filter((t) => t.id !== parent.id && !virtualRecord(t))
          .map((t) => revise(t, { deleted_at: now() }))
        await save(
          revise(parent, {
            series: { ...parent.series!, before: cutoff },
            ...(rows.some((t) => t.id === parent.id) ? { deleted_at: now() } : {}),
          }),
          ...edits,
        )
      }
      return
    }
    const extras: Entry[] = []
    let project = draft.project_id || daily
    if (adding) {
      project = projectName.trim()
      if (!project) throw Error('请填写项目名称。')
      if (active(records, 'project').some((p) => p.title === project || p.formerTitles?.includes(project)))
        throw Error('已有同名项目，请选择原项目。')
      extras.push({ ...blankProject(draft.space_id || ''), title: project, area_id: draft.area_id })
    }
    if (!draft.title.trim()) throw Error('请填写任务名称。')
    if (draft.start_time && !draft.planned_date) throw Error('请先选择执行日期。')
    if (draft.remind && (due ? !draft.due_date : !draft.start_time || !draft.planned_date))
      throw Error(due ? '请选择截止日期。' : '开始提醒需要执行日期和时间。')
    if (draft.subtasks?.some((s) => !s.title.trim())) throw Error('请填写子任务名称。')
    const day = draft.planned_date
    if (day && draft.core_rank && !spaceVisible(records, draft.space_id, 'tasks'))
      throw Error('请先启用所属工作区的任务功能。')
    const core_rank = day && draft.core_rank ? taskRank(records, draft.id, day, draft.core_rank) : null
    if (day && draft.core_rank && !core_rank) throw Error('这一天已有 3 件核心任务。')
    const next = revise(draft, {
      planned_minutes: draft.start_time ? draft.planned_minutes || 30 : undefined,
      title: draft.title.trim(),
      project_id: project,
      core_rank,
      project_ref: projects.find((p) => p.title === project)?.id,
      status:
        draft.status === 'completed' || draft.status === 'cancelled'
          ? draft.status
          : !day
            ? 'inbox'
            : draft.status === 'inbox'
              ? 'planned'
              : draft.status,
      note: draft.note?.trim() || null,
    })
    await save(...extras, ...applyRule(records, task, next, rule, scope))
  }
  return (
    <DailyForm
      projectForm
      destructive={remove}
      title={existing ? '编辑任务' : '新建任务'}
      close={close}
      submit={submit}
      submitLabel={remove ? '确认移除' : '保存任务'}
    >
      {parent && (
        <label>
          修改范围
          <select value={scope} onChange={(e) => choose(e.target.value as EditRange)}>
            {Object.entries(ranges).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}
      {remove ? (
        <div className="warning project-form-delete">
          将移除「{task.title}」{parent ? ' · ' + ranges[scope] : ''}。已经记录的实际用时保留。
          <button type="button" className="link" onClick={() => confirm(false)}>
            取消移除
          </button>
        </div>
      ) : (
        <>
          <label>
            任务名称
            <input
              required
              data-focus
              value={draft.title}
              placeholder="这次具体做什么？"
              maxLength={120}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          <div className="form-grid">
            <label>
              所属项目
              <select
                title={adding ? '新建项目' : draft.project_id || daily}
                value={adding ? '#add' : draft.project_id || daily}
                onChange={(e) => {
                  const title = e.target.value
                  add(title === '#add')
                  if (title !== '#add') {
                    const p = projects.find((p) => p.title === title)
                    patch({
                      project_id: title,
                      project_ref: p?.id,
                      space_id: p?.space_id || spaceId || null,
                      area_id: p?.area_id || draft.area_id,
                      goal_id: p?.goal_id || null,
                    })
                  }
                }}
              >
                {[...new Set([daily, ...projects.map((p) => p.title), draft.project_id])]
                  .filter(Boolean)
                  .map((title) => (
                    <option key={title}>{title}</option>
                  ))}
                <option value="#add">＋ 新建项目</option>
              </select>
            </label>
            {adding ? (
              <label>
                项目名称
                <input required maxLength={60} value={projectName} onChange={(e) => name(e.target.value)} />
              </label>
            ) : (
              <label>
                优先级
                <select
                  value={draft.priority || 'normal'}
                  onChange={(e) => patch({ priority: e.target.value as Task['priority'] })}
                >
                  {Object.entries(priorities).map(([key, v]) => (
                    <option key={key} value={key}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              开始日期
              <input
                type="date"
                value={draft.planned_date || ''}
                onChange={(e) =>
                  patch({
                    planned_date: e.target.value || null,
                    ...(!e.target.value ? { start_time: null } : {}),
                  })
                }
              />
            </label>
            <label>
              截止日期
              <input
                type="date"
                value={draft.due_date || ''}
                onChange={(e) => patch({ due_date: e.target.value || null })}
              />
            </label>
            <label>
              执行时间
              <input
                type="time"
                value={draft.start_time || ''}
                onChange={(e) => patch({ start_time: e.target.value || null })}
              />
            </label>
            <label>
              预计时长（分钟）
              <input
                type="number"
                required={!!draft.start_time}
                min="1"
                max="1440"
                value={draft.planned_minutes ?? 30}
                onChange={(e) => patch({ planned_minutes: e.target.valueAsNumber || undefined })}
              />
            </label>
            <label>
              重复规则
              <select
                value={rule.repeat}
                disabled={fixed}
                onChange={(e) => configure({ repeat: e.target.value as Repeat })}
              >
                {Object.entries(repeatNames).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              提醒设置
              <select
                value={!draft.remind ? 'off' : due ? 'due' : custom ? 'custom' : draft.remind.minutes}
                onChange={(e) => {
                  const v = e.target.value
                  customize(v === 'custom')
                  patch({
                    remind:
                      v === 'off'
                        ? undefined
                        : {
                            anchor: v === 'due' ? 'due' : 'start',
                            minutes: v === 'custom' ? 20 : v === 'due' ? 0 : +v,
                          },
                  })
                }}
              >
                <option value="off">不提醒</option>
                {leads.map((n, i) => (
                  <option key={n} value={n}>
                    {labels[i]}
                  </option>
                ))}
                <option value="due">截止日期提醒</option>
                <option value="custom">自定义提前时间</option>
              </select>
            </label>
            {repeat && !fixed && (
              <>
                {rule.repeat === 'interval' && (
                  <label>
                    每隔几天
                    <input
                      type="number"
                      min="1"
                      max="9999"
                      required
                      value={rule.interval || ''}
                      onChange={(e) => configure({ interval: +e.target.value })}
                    />
                  </label>
                )}
                <label>
                  结束条件
                  <select value={rule.stop} onChange={(e) => configure({ stop: e.target.value as Stop })}>
                    {Object.entries(stops).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                {rule.stop === 'until' ? (
                  <label>
                    结束日期
                    <input
                      required
                      type="date"
                      min={draft.planned_date || ''}
                      value={rule.until || ''}
                      onChange={(e) => configure({ until: e.target.value })}
                    />
                  </label>
                ) : (
                  rule.stop !== 'never' && (
                    <label>
                      {rule.stop === 'days'
                        ? '持续天数'
                        : rule.stop === 'completed'
                          ? '完成次数'
                          : '计划次数'}
                      <input
                        type="number"
                        min="1"
                        max="100000"
                        required
                        value={rule.count || ''}
                        onChange={(e) => configure({ count: +e.target.value })}
                      />
                    </label>
                  )
                )}
              </>
            )}
            {custom && draft.remind && (
              <label>
                提前分钟数
                <input
                  type="number"
                  min="0"
                  max="10080"
                  required
                  value={draft.remind.minutes}
                  onChange={(e) => patch({ remind: { anchor: 'start', minutes: +e.target.value } })}
                />
              </label>
            )}
          </div>
          {rule.repeat === 'weekdays' && !fixed && (
            <div className="seg wrap task-weekdays" role="group" aria-label="选择重复的星期">
              {[1, 2, 3, 4, 5, 6, 0].map((n) => (
                <button
                  type="button"
                  key={n}
                  aria-pressed={rule.weekdays.includes(n)}
                  onClick={() =>
                    configure({
                      weekdays: rule.weekdays.includes(n)
                        ? rule.weekdays.filter((w) => w !== n)
                        : [...rule.weekdays, n],
                    })
                  }
                >
                  周{'日一二三四五六'[n]}
                </button>
              ))}
            </div>
          )}
          {draft.remind && (
            <small className="row muted">
              <Bell size={14} />
              {due ? '截止日当天 09:00 提醒' : '应用运行时按计划提醒'} · 系统通知可在全局设置中开启
            </small>
          )}
          <label className="dy-checkbox">
            <input
              type="checkbox"
              disabled={!draft.planned_date}
              checked={!!draft.planned_date && !!draft.core_rank}
              onChange={(e) => patch({ core_rank: e.target.checked ? 1 : null })}
            />
            设为当日核心任务
          </label>
          <label>
            备注
            <input
              type="text"
              maxLength={500}
              value={draft.note || ''}
              onChange={(e) => patch({ note: e.target.value })}
              placeholder="可选"
            />
          </label>
          <details className="task-extra" open={!!draft.subtasks?.length}>
            <summary className="link">
              <ChevronRight size={14} /> 子任务、领域与工作区
            </summary>
            <div className="form-grid">
              <Area
                areas={settings.areas}
                value={draft.area_id || ''}
                change={(v) => patch({ area_id: v || null })}
              />
              <SpaceField module="tasks" value={draft.space_id} onChange={(v) => patch({ space_id: v })} />
            </div>
            <Checklist
              name="子任务"
              rows={draft.subtasks || []}
              onChange={(subtasks) => patch({ subtasks })}
            />
          </details>
          {existing && (
            <button type="button" className="link danger" onClick={() => confirm(true)}>
              <Trash2 />
              移除任务
            </button>
          )}
        </>
      )}
    </DailyForm>
  )
}
