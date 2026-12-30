import { useMemo, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  Check,
  Flag,
  Folder,
  Pencil,
  Pin,
  Plus,
  Target,
  X,
} from 'lucide-react'
import { Area } from '../editors'
import { useLife } from '../life'
import { PageToolbar } from '../PageLayout'
import { active, addDays, duration, newTask, now, period, toggle } from '../model'
import { posted, totals, yuan } from '../money/finance'
import { Modal, useAction } from '../ui'
import {
  availableRank,
  blankGoal,
  blankProject,
  goalProgress,
  goalStatus,
  linkedHabit,
  nextHabitPeriod,
  pinnedGoals,
  pinnedTasks,
  projectRenameEdits,
  spaceVisible,
} from './rules'
import {
  Checklist,
  DailyEmpty,
  DailyForm,
  Deadline,
  Progress,
  SearchBox,
  SpaceField,
  useLocate,
  useRevealCreated,
} from './shared'
import { accumulated } from './tasks'
import { LinkedRecords, RecordList } from './LinkedRecords'
import { taskBoardRows, TaskDeck, executionOrder, projectProgress } from './TaskBoard'
import { scopeToSpace, tagList } from './rules'
import type { Goal, GoalStage, Project } from './types'

const defaultStage = (): GoalStage => ({ title: '', target: null, current: 0, weight: 1 })
function GoalForm({ goal, close }: { goal: Goal; close: () => void }) {
  const { settings, records, save, notify, date, clock } = useLife()
  const [draft, setDraft] = useState(goal)
  const [current, setCurrent] = useState(() => goalProgress(goal, records).current)
  const [manual, rememberManual] = useState<Pick<Goal, 'deadline' | 'target'>>()
  const [review, setReview] = useState('')
  const change = (patch: Partial<Goal>) => setDraft({ ...draft, ...patch })
  const stages = draft.stages
  const isNew = !records.some((r) => r.id === goal.id)
  const renewal = !isNew && nextHabitPeriod(goal, records, clock.slice(0, 10))
  const goalRanks = pinnedGoals(records)
    .filter((g) => g.id !== goal.id)
    .map((g) => g.home_rank)
  const [pin, setPin] = useState(!!draft.home_rank || (isNew && !!availableRank(goalRanks, 4)))
  const update = (index: number, v: Partial<GoalStage>) =>
    change({ stages: stages.map((s, i) => (index === i ? { ...s, ...v } : s)) })
  const numeric = draft.type === 'numeric'
  const link = numeric ? draft.habit_link : null
  const habit = linkedHabit(draft, records)
  const habits = active(records, 'habit').filter(
    (h) => h.id === goal.habit_link?.habit_id || (!h.archived && spaceVisible(records, h.space_id, 'habits')),
  )
  const allowLink =
    numeric &&
    (!!link ||
      (habits.length > 0 &&
        ['', '天', '日'].includes(draft.unit?.trim() || '') &&
        !goal.events.some((e) => e.source) &&
        !active(records, 'space').some((s) =>
          s.entries?.some((n) => !n.deleted_at && n.goal_id === goal.id),
        )))
  function selectHabit(id: string) {
    if (!id) {
      change({ ...manual, habit_link: null })
      return
    }
    if (!link) rememberManual({ deadline: draft.deadline, target: draft.target })
    const month = period(draft.deadline && draft.deadline < date ? draft.deadline : date, 'month')
    const deadline = draft.deadline || addDays(month.end, -1)
    change({
      habit_link: { habit_id: id, start: link?.start ?? month.start },
      deadline,
      target:
        isNew && !link && !draft.deadline && draft.target === goal.target
          ? Number(deadline.slice(-2))
          : draft.target,
    })
  }
  async function submit() {
    if (!draft.title.trim()) throw Error('请填写目标名称。')
    if (link) {
      if (!habit) throw Error('请重新选择习惯或切换为手动填写。')
      if (!link.start || !draft.deadline || link.start > draft.deadline)
        throw Error('统计开始日应早于或等于截止日期。')
      const days = 1 + (Date.parse(draft.deadline) - Date.parse(link.start)) / 86400000
      if (!Number.isInteger(draft.target) || draft.target < 1 || draft.target > days)
        throw Error('统计期间共 ' + days + ' 天，请设置范围内的整数目标。')
    }
    if (numeric && !link && ![draft.start, draft.target, current].every(Number.isFinite))
      throw Error('请填写起点、目标值和当前值。')
    if (!numeric && stages.some((s) => !Number.isFinite(s.current) || !Number.isFinite(s.weight)))
      throw Error('请填写里程碑的已完成数量和权重。')
    if (numeric && !link && draft.target === draft.start) throw Error('请设置不同的起点和目标值。')
    if (!numeric && (!stages.length || stages.some((s) => !s.title.trim())))
      throw Error('请至少填写一个完整的里程碑。')
    const keepPin = goal.home_rank && draft.space_id === goal.space_id
    if (!keepPin && pin && draft.status === 'active' && !spaceVisible(records, draft.space_id, 'goals'))
      throw Error('请先启用所属工作区的目标功能。')
    const rank =
      pin && draft.status === 'active'
        ? keepPin
          ? goal.home_rank
          : availableRank(goalRanks, 4, goal.home_rank)
        : null
    if (pin && draft.status === 'active' && !rank)
      throw Error('工作台已置顶 4 个目标，请先取消其他目标的置顶。')
    const at = now(),
      events = [...goal.events]
    const changed = goal.status !== draft.status ? '状态改为' + goalStatus[draft.status] : ''
    const source =
      link &&
      (goal.habit_link?.habit_id !== link.habit_id ||
        goal.habit_link.start !== link.start ||
        goal.deadline !== draft.deadline)
        ? '按「' + habit?.title + '」达标天数统计，' + link.start + ' 至 ' + draft.deadline
        : !link && goal.habit_link
          ? '改为手动填写'
          : ''
    const note = [changed, source, review.trim()].filter(Boolean).join(' · ')
    if (
      numeric &&
      !link &&
      (isNew ||
        goal.habit_link ||
        current !== goalProgress(goal, records).current ||
        goal.start !== draft.start)
    )
      events.push({ mode: 'set', value: current, at, note })
    else if (!numeric && JSON.stringify(stages) !== JSON.stringify(goal.stages))
      events.push({
        mode: 'review',
        at,
        note: [
          stages.map((s) => s.title + ' ' + s.current + (s.target ? '/' + s.target : '')).join('，'),
          note,
        ]
          .filter(Boolean)
          .join(' · '),
      })
    else if (note) events.push({ mode: 'review', at, note })
    // Switching goal types during creation can leave incomplete numbers in the hidden form.
    const fields = numeric
      ? { stages: goal.stages, ...(link ? { start: 0, unit: '天' } : {}) }
      : { start: goal.start, target: goal.target, habit_link: null }
    await save({ ...draft, ...fields, title: draft.title.trim(), home_rank: rank, events, updated_at: at })
    notify(isNew ? '目标已建立' : '目标已更新')
  }
  return (
    <DailyForm title={isNew ? '新建目标' : '更新目标'} close={close} submit={submit}>
      <label>
        目标名称
        <input
          required
          data-focus
          value={draft.title}
          maxLength={100}
          placeholder="例如 发布 12 篇文章"
          onChange={(e) => change({ title: e.target.value })}
        />
      </label>
      {isNew && (
        <div className="seg">
          <button type="button" aria-pressed={numeric} onClick={() => change({ type: 'numeric' })}>
            数值目标
          </button>
          <button
            type="button"
            aria-pressed={!numeric}
            onClick={() => change({ type: 'staged', stages: stages.length ? stages : [defaultStage()] })}
          >
            阶段目标
          </button>
        </div>
      )}
      {allowLink && (
        <label>
          关联习惯
          <select value={link?.habit_id || ''} onChange={(e) => selectHabit(e.target.value)}>
            <option value="">不关联，手动填写进度</option>
            {habits.map((h) => (
              <option key={h.id} value={h.id}>
                {h.title}
                {h.group ? ' · ' + h.group : ''}
                {h.archived ? '（已归档）' : ''}
              </option>
            ))}
            {link && !habit && <option value={link.habit_id}>原习惯已移除，请重新选择</option>}
          </select>
        </label>
      )}
      {link ? (
        <>
          <div className="form-grid">
            <label>
              统计开始日
              <input
                type="date"
                required
                value={link.start}
                onChange={(e) => change({ habit_link: { ...link, start: e.target.value } })}
              />
            </label>
            <label>
              截止日期
              <input
                type="date"
                required
                value={draft.deadline || ''}
                onChange={(e) => change({ deadline: e.target.value || null })}
              />
            </label>
            <label>
              目标值（天）
              <input
                type="number"
                min={1}
                required
                value={Number.isFinite(draft.target) ? draft.target : ''}
                onChange={(e) => change({ target: e.target.valueAsNumber })}
              />
            </label>
            <label>
              当前达标天数
              <input
                readOnly
                value={
                  habit && draft.deadline && link.start && link.start <= draft.deadline
                    ? goalProgress(draft, records).current
                    : '—'
                }
              />
            </label>
          </div>
          {!isNew &&
          goal.habit_link &&
          (goal.habit_link.start !== link.start || goal.deadline !== draft.deadline) ? (
            <small className="warning">
              改日期会重算原目标和历史月份的统计。
              {renewal && '如需保留上期进度，请取消修改并选择「' + renewal.action + '」。'}
            </small>
          ) : (
            <small className="muted">
              含起止两天，每个达标日只计一次。补签和撤销会同步更新，手动进度保留在历史中。
            </small>
          )}
        </>
      ) : numeric ? (
        <div className="form-grid">
          <label>
            起点
            <input
              type="number"
              step="any"
              required
              value={Number.isFinite(draft.start) ? draft.start : ''}
              onChange={(e) => {
                const start = e.target.valueAsNumber
                if (isNew && Object.is(current, draft.start)) setCurrent(start)
                change({ start })
              }}
            />
          </label>
          <label>
            目标值
            <input
              type="number"
              step="any"
              required
              value={Number.isFinite(draft.target) ? draft.target : ''}
              onChange={(e) => change({ target: e.target.valueAsNumber })}
            />
          </label>
          <label>
            当前值
            <input
              type="number"
              step="any"
              required
              value={Number.isFinite(current) ? current : ''}
              onChange={(e) => setCurrent(e.target.valueAsNumber)}
            />
          </label>
          <label>
            单位
            <input
              maxLength={12}
              value={draft.unit}
              placeholder="篇、次、千克"
              onChange={(e) => change({ unit: e.target.value })}
            />
          </label>
        </div>
      ) : (
        <div className="stack">
          {stages.map((s, i) => (
            <div className="dy-stage" key={i}>
              <div className="row">
                <input
                  required
                  placeholder="里程碑名称"
                  aria-label={'里程碑名称' + (i + 1)}
                  maxLength={60}
                  value={s.title}
                  onChange={(e) => update(i, { title: e.target.value })}
                />
                <button
                  className="icon-btn"
                  type="button"
                  aria-label={'删除里程碑' + (i + 1)}
                  onClick={() => change({ stages: stages.filter((_, j) => i !== j) })}
                >
                  <X />
                </button>
              </div>
              <div className="dy-triple">
                <label>
                  已完成
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={Number.isFinite(s.current) ? s.current : ''}
                    onChange={(e) => update(i, { current: e.target.valueAsNumber })}
                  />
                </label>
                <label>
                  总量
                  <input
                    type="number"
                    min={1}
                    step="any"
                    placeholder="未知"
                    value={s.target ?? ''}
                    onChange={(e) => update(i, { target: e.target.value ? e.target.valueAsNumber : null })}
                  />
                </label>
                <label>
                  权重
                  <input
                    type="number"
                    min={0.001}
                    step="any"
                    required
                    value={Number.isFinite(s.weight) ? s.weight : ''}
                    onChange={(e) => update(i, { weight: e.target.valueAsNumber })}
                  />
                </label>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="link"
            onClick={() => change({ stages: [...stages, defaultStage()] })}
          >
            <Plus />
            添加里程碑
          </button>
          <small className="muted">总量可以留空。各项总量明确后，按权重计算进度。</small>
        </div>
      )}
      <div className="form-grid">
        <Area
          areas={settings.areas}
          value={draft.area_id || ''}
          change={(a) => change({ area_id: a || null })}
        />
        {!link && (
          <label>
            截止日期
            <input
              type="date"
              value={draft.deadline || ''}
              onChange={(e) => change({ deadline: e.target.value || null })}
            />
          </label>
        )}
        <label>
          目标状态
          <select value={draft.status} onChange={(e) => change({ status: e.target.value as Goal['status'] })}>
            {Object.entries(goalStatus).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <SpaceField module="goals" value={draft.space_id} onChange={(space_id) => change({ space_id })} />
      </div>
      {draft.status === 'active' && (
        <label className="dy-checkbox">
          <input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} />
          置顶到工作台（最多 4 个）
        </label>
      )}
      <label>
        进展与复盘
        <textarea
          rows={3}
          value={review}
          placeholder="这次有哪些变化？"
          onChange={(e) => setReview(e.target.value)}
        />
      </label>
    </DailyForm>
  )
}
function RenewGoal({
  goal,
  next,
  close,
}: {
  goal: Goal
  next: NonNullable<ReturnType<typeof nextHabitPeriod>>
  close: () => void
}) {
  const { records, save, notify, clock } = useLife()
  const label = next.start.slice(0, next.annual ? 4 : 7)
  const [title, setTitle] = useState(() =>
    (label + ' · ' + goal.title.replace(/^\d{4}(?:-\d{2})? · /, '')).slice(0, 100),
  )
  const [target, setTarget] = useState(next.target)
  const progress = goalProgress(goal, records)
  const [status, setStatus] = useState<Goal['status']>(
    goal.status === 'completed' || progress.percent === 100 ? 'completed' : 'paused',
  )
  async function submit() {
    if (!title.trim()) throw Error('请填写新目标名称。')
    if (!Number.isInteger(target) || target < 1 || target > next.days)
      throw Error('新目标应在 1 至 ' + next.days + ' 天之间。')
    const source = active(records, 'goal').find((g) => g.id === goal.id)
    if (
      !source ||
      source.updated_at !== goal.updated_at ||
      !nextHabitPeriod(source, records, clock.slice(0, 10))
    )
      throw Error('目标或习惯已变化，请关闭后重新检查。')
    const at = now()
    const original: Goal = {
      ...source,
      status,
      home_rank: null,
      updated_at: at,
      events: [
        ...source.events,
        { mode: 'review', at, note: '续建至 ' + label + ' · 原目标' + goalStatus[status] },
      ],
    }
    const renewed: Goal = {
      ...blankGoal(source.space_id || ''),
      title: title.trim(),
      target,
      unit: '天',
      deadline: next.deadline,
      area_id: source.area_id,
      home_rank: source.home_rank,
      habit_link: { habit_id: next.habit.id, start: next.start },
      events: [
        {
          mode: 'review',
          at,
          note: '按「' + next.habit.title + '」达标天数统计，' + next.start + ' 至 ' + next.deadline,
        },
      ],
    }
    await save(original, renewed)
    notify('已建立 ' + label + ' 的目标，上期记录已保留')
  }
  return (
    <DailyForm title={next.action} close={close} submit={submit} submitLabel="确认续建">
      <small>
        「{goal.title}」{progress.label}，保留原统计期间和历史。
        {goal.home_rank ? '新目标将接替原目标的工作台位置。' : ''}
      </small>
      <label>
        新目标名称
        <input required maxLength={100} data-focus value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="form-grid">
        <label>
          目标值（天）
          <input
            required
            type="number"
            min={1}
            max={next.days}
            value={Number.isFinite(target) ? target : ''}
            onChange={(e) => setTarget(e.target.valueAsNumber)}
          />
        </label>
        <label>
          原目标状态
          <select value={status} onChange={(e) => setStatus(e.target.value as Goal['status'])}>
            {(['completed', 'paused', 'active'] as const).map((s) => (
              <option key={s} value={s}>
                {goalStatus[s]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <small className="muted">
        关联「{next.habit.title}」 · {next.start} 至 {next.deadline}
        {goal.target > next.days &&
          (next.annual ? '。该年只有 ' : '。该月只有 ') + next.days + ' 天，已调低建议值。'}
      </small>
    </DailyForm>
  )
}

function GoalValue({ goal, compact = false }: { goal: Goal; compact?: boolean }) {
  const { records } = useLife()
  const { label, percent } = goalProgress(goal, records)
  return (
    <div className="dy-goal-value">
      <div className="between">
        <span className={compact ? 'ellipsis' : ''} title={label}>
          {label}
        </span>
        {percent !== null && <small>{percent}%</small>}
      </div>
      <Progress percent={percent} />
    </div>
  )
}

function GoalTile({
  g,
  edit,
  createProject,
  minutes,
}: {
  g: Goal
  edit: () => void
  createProject: () => void
  minutes: ReturnType<typeof accumulated>
}) {
  const { records, open, date, save, notify, busy, navigate, spaceId, clock } = useLife()
  const [renewing, renew] = useState(false)
  const next = nextHabitPeriod(g, records, clock.slice(0, 10))
  const enabled = (module: string) => spaceVisible(records, spaceId, module)
  const locate = useLocate(g.id)
  const habit = linkedHabit(g, records)
  const habitEnabled = habit && spaceVisible(records, habit.space_id, 'habits')
  const projects = active(records, 'project').filter((p) => p.goal_id === g.id && enabled('projects'))
  const names = new Set(projects.map((p) => p.title))
  const tasks = enabled('tasks')
    ? active(records, 'task').filter((t) => t.goal_id === g.id || names.has(t.project_id || ''))
    : []
  const ids = new Set(tasks.map((t) => t.id))
  const total = minutes.segments.reduce(
    (n, row) => n + (names.has(row.project || '') || ids.has(row.taskId || '') ? row.minutes : 0),
    0,
  )
  const expenses = active(records, 'transaction').filter((t) => posted(t) && names.has(t.project_id || ''))
  const { run, error } = useAction()
  function togglePin() {
    if (!g.home_rank && !spaceVisible(records, g.space_id, 'goals'))
      return notify('请先启用所属工作区的目标功能。')
    const ranks = pinnedGoals(records).map((v) => v.home_rank)
    const home_rank = g.home_rank ? null : availableRank(ranks, 4)
    if (!g.home_rank && !home_rank) return notify('已经有 4 个置顶目标。')
    void run(() => save({ ...g, home_rank, updated_at: now() }))
  }
  return (
    <section {...locate} className="dy-tile">
      <header className="dy-record-row">
        <div className="dy-name">
          <h2>{g.title}</h2>
          <div className="row wrap">
            <small className="muted">{[g.area_id, goalStatus[g.status]].filter(Boolean).join(' · ')}</small>
            {g.status === 'active' && <Deadline value={g.deadline} />}
          </div>
          {habit && g.habit_link && (
            <div className="row wrap">
              {habitEnabled ? (
                <button
                  className="link dy-habit-source"
                  onClick={() => navigate('habits', habit.space_id === spaceId ? spaceId : '', habit.id)}
                >
                  <span className="ellipsis" title={habit.title}>
                    {habit.title}
                    {habit.archived ? '（已归档）' : ''}
                  </span>
                  <ArrowRight />
                </button>
              ) : (
                <small className="muted">关联习惯已停用</small>
              )}
              <small className="muted">
                {g.habit_link.start} 至 {g.deadline}
              </small>
              {next && (
                <button className="link" disabled={busy} onClick={() => renew(true)}>
                  {next.action}
                </button>
              )}
              {next && renewing && <RenewGoal key={g.id} goal={g} next={next} close={() => renew(false)} />}
            </div>
          )}
        </div>
        <div className="dy-progress">
          <GoalValue goal={g} />
          <div className="dy-stats">
            {tasks.length > 0 && (
              <span>
                关联任务 <b>{tasks.length} 件</b>
              </span>
            )}
            {enabled('time') && total > 0 && (
              <span>
                投入 <b>{duration(total)}</b>
              </span>
            )}
            {enabled('money') && expenses.length > 0 && (
              <span>
                项目净支出 <b>{yuan(totals(expenses).net)}</b>
              </span>
            )}
          </div>
          {g.type === 'staged' && (
            <div className="dy-line-list">
              {g.stages.map((s, i) => (
                <div className="between" key={i}>
                  <span>{s.title}</span>
                  <span>
                    {s.current} / {s.target ?? '总量未定'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="dy-record-controls">
          <div className="row">
            {g.status === 'active' && (
              <button
                className="icon-btn"
                disabled={busy}
                title={g.home_rank ? '取消置顶' : '置顶到工作台'}
                aria-label={(g.home_rank ? '取消置顶 · ' : '置顶 · ') + g.title}
                onClick={togglePin}
              >
                <Pin fill={g.home_rank ? 'currentColor' : 'none'} />
              </button>
            )}
            <button className="link" onClick={edit}>
              <Pencil />
              更新进展
            </button>
          </div>
          <div className="row wrap dy-actions">
            {enabled('projects') && (
              <button className="link" onClick={createProject}>
                <Plus />
                关联新项目
              </button>
            )}
            {enabled('tasks') && (
              <button
                className="link"
                onClick={() =>
                  open({ mode: 'task', task: { ...newTask('', date), goal_id: g.id, space_id: g.space_id } })
                }
              >
                <Plus />
                拆成任务
              </button>
            )}
          </div>
        </div>
      </header>
      <div className="dy-bottom row wrap">
        {(projects.length > 0 || tasks.length > 0) && <LinkedRecords projects={projects} tasks={tasks} />}
        {g.events.length > 0 && (
          <details>
            <summary>进度历史与复盘 · {g.events.length}</summary>
            <ol className="dy-history">
              {[...g.events].reverse().map((e, i) => (
                <li key={i}>
                  <small>
                    {e.at.slice(0, 10)} {e.at.slice(11, 16)}
                  </small>{' '}
                  <b>
                    {e.mode === 'set'
                      ? e.value + g.unit
                      : e.mode === 'increment'
                        ? '+' + e.value + g.unit
                        : ''}
                  </b>{' '}
                  {e.note}
                </li>
              ))}
            </ol>
          </details>
        )}
        {error}
      </div>
    </section>
  )
}
export function GoalsPage() {
  const { records, spaceId, items, focusId } = useLife()
  const trackCreated = useRevealCreated('goals')
  const [editing, setEditing] = useState<Goal>()
  const [project, setProject] = useState<Project>()
  const [filter, setFilter] = useState('全部')
  const [query, setQuery] = useState('')
  const minutes = useMemo(() => accumulated(records, items), [records, items])
  const goals = active(records, 'goal')
    .filter(
      (g) =>
        (!spaceId || g.space_id === spaceId) &&
        (filter === '全部' || goalStatus[g.status] === filter) &&
        g.title.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(b.id === focusId) - Number(a.id === focusId) ||
        (a.home_rank ?? 99) - (b.home_rank ?? 99) ||
        Number(b.status === 'active') - Number(a.status === 'active'),
    )
  return (
    <div className="dy stack dy-page-layout">
      <PageToolbar
        start={
          <div className="seg wrap">
            {['全部', ...Object.values(goalStatus)].map((s) => (
              <button key={s} aria-pressed={filter === s} onClick={() => setFilter(s)}>
                {s}
              </button>
            ))}
          </div>
        }
        end={
          <>
            <SearchBox hint="搜索目标" value={query} change={setQuery} />
            <button className="btn primary" onClick={() => setEditing(trackCreated(blankGoal(spaceId)))}>
              <Plus />
              新建目标
            </button>
          </>
        }
      />
      {goals.length ? (
        <div className="card dy-grid">
          {goals.map((g) => (
            <GoalTile
              g={g}
              key={g.id}
              edit={() => setEditing(g)}
              minutes={minutes}
              createProject={() =>
                setProject({ ...blankProject(g.space_id || ''), goal_id: g.id, area_id: g.area_id })
              }
            />
          ))}
        </div>
      ) : (
        <DailyEmpty
          icon={<Target />}
          reset={
            filter !== '全部' || query.trim()
              ? () => {
                  setQuery('')
                  setFilter('全部')
                }
              : undefined
          }
        >
          {query.trim()
            ? '没有匹配的目标'
            : filter !== '全部'
              ? '暂无状态为“' + filter + '”的目标'
              : '想达成什么结果？从一个数值或一组里程碑开始。'}
        </DailyEmpty>
      )}
      {editing && <GoalForm goal={editing} close={() => setEditing(undefined)} />}
      {project && <ProjectForm project={project} close={() => setProject(undefined)} />}
    </div>
  )
}

function ProjectForm({
  project,
  close,
  afterSave,
}: {
  project: Project
  close: () => void
  afterSave?: (id: string) => void
}) {
  const { settings, records, save, notify } = useLife()
  const [draft, setDraft] = useState(project)
  const [tags, tag] = useState(project.tags?.join(' ') || '')
  const change = (patch: Partial<Project>) => setDraft({ ...draft, ...patch })
  const isNew = !records.some((r) => r.id === project.id)
  async function submit() {
    const title = draft.title.trim()
    if (!title) throw Error('请填写项目名称。')
    if (draft.milestones.some((m) => !m.title.trim())) throw Error('请填写里程碑名称。')
    if (
      active(records, 'project').some(
        (p) => p.id !== project.id && (p.title === title || p.formerTitles?.includes(title)),
      )
    )
      throw Error('已存在同名项目，请换个名称。')
    if (!isNew && title !== project.title && records.some((e) => 'project_id' in e && e.project_id === title))
      throw Error('已有同名的历史项目记录。请使用其他名称以免合并。')
    const changes = isNew ? [] : projectRenameEdits(records, project.title, title)
    // Locked journals and books cannot be rewritten on rename. Keep former
    // references resolvable once their owner unlocks them again.
    const names = new Set(draft.formerTitles || [])
    if (!isNew && project.title !== title) names.add(project.title)
    names.delete(title)
    await save(
      { ...draft, title, formerTitles: [...names], tags: tagList(tags), updated_at: now() },
      ...changes,
    )
    afterSave?.(project.id)
    notify(isNew ? '已建立项目' : '项目已更新')
  }
  return (
    <DailyForm title={isNew ? '新建项目' : '编辑项目'} close={close} submit={submit} projectForm>
      <label>
        项目名称
        <input
          required
          data-focus
          maxLength={60}
          value={draft.title}
          placeholder="例如 家庭装修"
          readOnly={project.id === 'project~daily'}
          onChange={(e) => change({ title: e.target.value })}
        />
      </label>
      {!isNew && project.title !== draft.title.trim() && (
        <div className="hint">更名将同步更新已有任务、时间和费用等项目关联。</div>
      )}
      {isNew &&
        draft.title.trim() &&
        records.some((e) => 'project_id' in e && e.project_id === draft.title.trim()) && (
          <div className="hint">已找到这个项目名称的历史记录，将一并纳入统计。</div>
        )}
      <div className="form-grid">
        <Area
          areas={settings.areas}
          value={draft.area_id || ''}
          change={(a) => change({ area_id: a || null })}
        />
        <label>
          截止日期
          <input
            type="date"
            value={draft.deadline || ''}
            onChange={(e) => change({ deadline: e.target.value || null })}
          />
        </label>
        <label>
          标签
          <input
            value={tags}
            maxLength={200}
            placeholder="用空格分隔，如 学习 阅读"
            onChange={(e) => tag(e.target.value)}
          />
        </label>
        <SpaceField module="projects" value={draft.space_id} onChange={(space_id) => change({ space_id })} />
      </div>
      <Checklist name="里程碑" rows={draft.milestones} onChange={(milestones) => change({ milestones })} />
      <label>
        项目说明
        <textarea value={draft.note} rows={3} onChange={(e) => change({ note: e.target.value })} />
      </label>
    </DailyForm>
  )
}
function ProjectTile({
  p,
  legacy,
  edit,
  minutes,
}: {
  p: Project
  legacy: boolean
  edit: () => void
  minutes: ReturnType<typeof accumulated>
}) {
  const { records, open, save, busy, date, navigate, spaceId } = useLife()
  const { run, error } = useAction()
  const [view, show] = useState('任务列表')
  const enabled = (module: string) => spaceVisible(records, spaceId, module)
  const tasks = enabled('tasks') ? taskBoardRows(records, p.title).filter(scopeToSpace(records, spaceId)) : []
  const sessions = enabled('time') ? minutes.projectSessions.get(p.title) || [] : []
  const costs = enabled('money')
    ? active(records, 'transaction').filter((t) => posted(t) && t.project_id === p.title)
    : []
  const taskIds = new Set(tasks.map((t) => t.id))
  const notes = active(records, 'journal').filter(
    (n) => n.project_id === p.title || (!!n.task_id && taskIds.has(n.task_id)),
  )
  const goal = active(records, 'goal').find((g) => g.id === p.goal_id)
  const oldHabit = active(records, 'habit').find((h) => h.id === p.origin_id)
  const { done, total, value } = projectProgress(tasks, date)
  const update = (patch: Partial<Project>) => run(() => save({ ...p, ...patch, updated_at: now() }))
  const grouped = new Set<string>()
  const representatives = tasks
    .filter((t) => t.status !== 'completed' && t.status !== 'cancelled')
    .sort((a, b) => {
      const rank = (t: typeof a) => (t.planned_date && t.planned_date >= date ? 0 : !t.planned_date ? 1 : 2)
      return rank(a) - rank(b) || executionOrder(a, b)
    })
    .filter((t) => {
      if (!t.series_id) return true
      if (grouped.has(t.series_id)) return false
      grouped.add(t.series_id)
      return true
    })
  const history = tasks
    .filter(
      (t) =>
        t.status === 'completed' || t.status === 'cancelled' || (t.planned_date && t.planned_date < date),
    )
    .sort((a, b) => (b.planned_date || '').localeCompare(a.planned_date || ''))
  const views = [
    '任务列表',
    '执行记录',
    ...(enabled('time') ? ['时间投入'] : []),
    ...(enabled('money') ? ['相关费用'] : []),
    '关联笔记',
  ]
  return (
    <section className="card project-main" id={'daily-' + p.id}>
      <div className="project-heading">
        <div className="project-name">
          <h2 title={p.title}>{p.title}</h2>
          <div className="row wrap">
            <small className="muted">{p.archived ? '已归档' : p.area_id || '进行中'}</small>
            {p.tags?.map((tag) => (
              <small className="badge" key={tag}>
                {tag}
              </small>
            ))}
            <Deadline value={p.deadline} />
          </div>
        </div>
        <div className="row project-actions">
          <button
            className="btn"
            title={legacy ? '补全项目信息' : '编辑项目'}
            aria-label={legacy ? '补全项目信息' : '编辑项目'}
            onClick={edit}
          >
            <Pencil />
            <span>{legacy ? '补全项目信息' : '编辑项目'}</span>
          </button>
          {!legacy && p.id !== 'project~daily' && (
            <button
              className="btn"
              aria-label={p.archived ? '恢复项目' : '归档项目'}
              title={p.archived ? '恢复项目' : '归档项目'}
              disabled={busy}
              onClick={() => update({ archived: !p.archived })}
            >
              {p.archived ? <ArchiveRestore /> : <Archive />}
              <span>{p.archived ? '恢复项目' : '归档项目'}</span>
            </button>
          )}
        </div>
      </div>
      {p.note && <p className="muted">{p.note}</p>}
      <div className="project-metrics">
        <div className="between">
          <b>任务进度</b>
          <b>{total ? value + '%' : '待拆分'}</b>
        </div>
        <progress aria-label="任务进度" max={100} value={value} />
        <div className="dy-stats">
          <span>
            完成{' '}
            <b>
              {done} / {total}
            </b>
          </span>
          {enabled('time') && (
            <span>
              累计投入 <b>{duration(minutes.byProject.get(p.title) || 0)}</b>
            </span>
          )}
          {enabled('money') && (
            <span>
              净支出 <b>{yuan(totals(costs).net)}</b>
            </span>
          )}
        </div>
      </div>
      {goal && (
        <details>
          <summary>
            历史进度 · {goal.title} · {goalProgress(goal, records).label}
          </summary>
          {goal.events.map((event, i) => (
            <p className="muted" key={i}>
              {event.at.slice(0, 10)}　{event.note}　{event.value} {goal.unit}
            </p>
          ))}
          {goal.stages.map((stage, i) => (
            <p className="muted" key={i}>
              {stage.title}　{stage.current} / {stage.target || '—'}
            </p>
          ))}
        </details>
      )}
      {oldHabit && (
        <details>
          <summary>历史记录 · 已打卡 {Object.keys(oldHabit.logs).length} 天</summary>
          <div className="project-logs">
            {Object.entries(oldHabit.logs)
              .sort(([a], [b]) => b.localeCompare(a))
              .map(([stamp, log]) => (
                <small key={stamp}>
                  {stamp}　{log.value} / {oldHabit.target}
                </small>
              ))}
          </div>
        </details>
      )}
      {p.milestones.length > 0 && (
        <details>
          <summary>
            里程碑 · {p.milestones.filter((m) => m.done).length} / {p.milestones.length}
          </summary>
          {p.milestones.map((m, i) => (
            <label className="dy-checkbox" key={i}>
              <input
                type="checkbox"
                checked={m.done}
                disabled={busy || p.archived}
                onChange={() =>
                  update({ milestones: p.milestones.map((s, j) => (j === i ? { ...s, done: !s.done } : s)) })
                }
              />
              {m.title}
            </label>
          ))}
        </details>
      )}
      <div className="between wrap project-views">
        <div className="seg wrap" role="group" aria-label="项目明细">
          {views.map((name) => (
            <button key={name} aria-pressed={view === name} onClick={() => show(name)}>
              {name}
            </button>
          ))}
        </div>
        {!p.archived && enabled('tasks') && (
          <button
            className="btn primary"
            onClick={() => {
              show('任务列表')
              open({
                mode: 'task',
                task: {
                  ...newTask('', date),
                  project_id: p.title,
                  project_ref: legacy ? undefined : p.id,
                  goal_id: p.goal_id,
                  area_id: p.area_id,
                  space_id: p.space_id || spaceId || null,
                },
              })
            }}
          >
            <Plus />
            添加任务
          </button>
        )}
      </div>
      {view === '任务列表' && (
        <>
          <TaskDeck
            rows={representatives}
            project
            empty={
              done
                ? '当前任务均已处理，可在执行记录中回看。'
                : '从一项具体任务开始，设置执行时间后会自动加入日历。'
            }
          />
          {representatives.some((t) => t.series_id) && (
            <small className="muted">重复任务仅显示最近一次待办。完整排期可在时间安排中查看。</small>
          )}
        </>
      )}
      {view === '执行记录' && <TaskDeck rows={history} project empty="暂时没有执行记录。" />}
      {view === '时间投入' && <RecordList tasks={[]} sessions={sessions} />}
      {view === '相关费用' && <RecordList tasks={[]} costs={costs} />}
      {view === '关联笔记' && (
        <div className="stack project-notes">
          {!notes.length && <p className="muted">在记事本中选择此项目，即可在这里查看笔记。</p>}
          {notes.map((n) => (
            <button key={n.id} className="link" onClick={() => navigate('journal', '', n.id)}>
              {n.title} · {n.date}
            </button>
          ))}
          <button className="link" onClick={() => navigate('journal')}>
            打开记事本 <ArrowRight />
          </button>
        </div>
      )}
      {error}
    </section>
  )
}

export function ProjectsPage() {
  const { records, items, spaceId, focusId } = useLife()
  const [edit, setEdit] = useState<Project>()
  const [selected, select] = useState(focusId)
  const [query, search] = useState('')
  const [filter, setFilter] = useState(focusId ? '全部' : '进行中')
  const [tag, pick] = useState('')
  const minutes = useMemo(() => accumulated(records, items), [records, items])
  const projects = active(records, 'project')
  const known = new Set(projects.map((p) => p.title))
  const prior = new Set(
    records.flatMap((r) => {
      if (!('project_id' in r) || !r.project_id || r.deleted_at || known.has(r.project_id)) return []
      const module = r.kind === 'transaction' ? 'money' : r.kind === 'task' ? 'tasks' : 'time'
      if (
        spaceId &&
        (!('space_id' in r) || r.space_id !== spaceId || !spaceVisible(records, spaceId, module))
      )
        return []
      return [r.project_id]
    }),
  )
  const all = [
    ...projects,
    ...Array.from(prior).map((title) => ({ ...blankProject(spaceId), id: 'prior-' + title, title })),
  ].filter((p) => !spaceId || p.space_id === spaceId)
  const tags = Array.from(new Set(all.flatMap((p) => p.tags || [])))
  const visible = all
    .filter(
      (p) =>
        (filter === '全部' || p.archived === (filter === '已归档')) &&
        (!tag || p.tags?.includes(tag)) &&
        [p.title, p.area_id, p.note, ...(p.tags || [])]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(a.id === 'project~daily') - Number(b.id === 'project~daily') ||
        Number(a.archived) - Number(b.archived) ||
        b.updated_at.localeCompare(a.updated_at),
    )
  const chosen = visible.find((p) => p.id === selected || p.origin_id === selected) || visible[0]
  const counts = new Map<string, number>()
  const knownSeries = new Set<string>()
  for (const task of active(records, 'task')) {
    const key = task.project_id
    if (
      !key ||
      task.status === 'completed' ||
      task.status === 'cancelled' ||
      (task.series_id && knownSeries.has(task.series_id))
    )
      continue
    if (task.series_id) knownSeries.add(task.series_id)
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const reset = () => {
    search('')
    pick('')
    setFilter('全部')
  }
  return (
    <div className="dy stack dy-page-layout">
      <PageToolbar
        className="project-toolbar"
        start={
          <>
            <div className="seg">
              {['全部', '进行中', '已归档'].map((v) => (
                <button key={v} aria-pressed={filter === v} onClick={() => setFilter(v)}>
                  {v}
                </button>
              ))}
            </div>
            {tags.length > 0 && (
              <select
                className="dy-input"
                aria-label="项目标签"
                title={tag || '全部标签'}
                value={tag}
                onChange={(e) => pick(e.target.value)}
              >
                <option value="">全部标签</option>
                {tags.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            )}
          </>
        }
        end={
          <>
            <SearchBox value={query} change={search} hint="搜索项目、标签或领域" />
            <button className="btn primary" onClick={() => setEdit(blankProject(spaceId))}>
              <Plus />
              新建项目
            </button>
          </>
        }
      />
      {chosen ? (
        <div className="project-layout">
          <nav className="card project-list" aria-label="我的项目">
            <div className="between">
              <b>我的项目</b>
              <small className="muted">{visible.length} 个</small>
            </div>
            {visible.map((p) => (
              <button
                key={p.id}
                title={p.title}
                aria-pressed={chosen.id === p.id}
                onClick={() => select(p.id)}
              >
                <Folder size={17} />
                <span>{p.title}</span>
                <small>{counts.get(p.title) || ''}</small>
              </button>
            ))}
          </nav>
          <ProjectTile
            p={chosen}
            key={chosen.id}
            legacy={prior.has(chosen.title)}
            minutes={minutes}
            edit={() =>
              setEdit(prior.has(chosen.title) ? { ...blankProject(spaceId), title: chosen.title } : chosen)
            }
          />
        </div>
      ) : (
        <DailyEmpty icon={<Folder />} reset={query || tag || filter !== '全部' ? reset : undefined}>
          没有符合条件的项目。
        </DailyEmpty>
      )}
      {edit && (
        <ProjectForm
          project={edit}
          close={() => setEdit(undefined)}
          afterSave={(id) => {
            reset()
            select(id)
          }}
        />
      )}
    </div>
  )
}
function ChooseFocusGoal() {
  const { records, save, busy } = useLife()
  const { run, error } = useAction()
  const [choosing, choose] = useState(false)
  const [creating, create] = useState<Goal>()
  const choices = active(records, 'goal').filter(
    (g) => g.status === 'active' && !g.home_rank && spaceVisible(records, g.space_id, 'goals'),
  )
  if (creating) return <GoalForm goal={creating} close={() => create(undefined)} />
  if (choosing)
    return (
      <Modal title="选择关键目标" onClose={() => choose(false)}>
        <div className="stack">
          {choices.map((g) => (
            <button
              key={g.id}
              className="between focus-choice"
              disabled={busy}
              aria-label={'置顶 · ' + g.title}
              onClick={() =>
                void run(async () => {
                  const rank = availableRank(
                    pinnedGoals(records).map((v) => v.home_rank),
                    4,
                  )
                  if (!rank) throw Error('已经有 4 个置顶目标。')
                  await save({ ...g, home_rank: rank, updated_at: now() })
                  choose(false)
                })
              }
            >
              <span className="ellipsis">{g.title}</span>
              <span className="row">
                <small>{goalProgress(g, records).label}</small>
                <Pin size={15} />
              </span>
            </button>
          ))}
          {error}
        </div>
      </Modal>
    )
  return (
    <button className="dy-empty" onClick={() => (choices.length ? choose(true) : create(blankGoal()))}>
      <Plus size={15} />
      {choices.length ? '选择关键目标 · ' + choices.length + ' 个可选' : '新建目标'}
    </button>
  )
}

export function FocusCard({ goalsOnly = false }: { goalsOnly?: boolean }) {
  const { records, date, clock, open, save, busy, navigate } = useLife()
  const { run, error } = useAction()
  const goals = pinnedGoals(records)
  const tasks = goalsOnly ? [] : pinnedTasks(records, date)
  const current = date === clock.slice(0, 10)
  const horizon = addDays(date, 7)
  // An upcoming deadline can fill an empty card without changing anyone's pins.
  const upcoming =
    current && !goals.length
      ? active(records, 'goal')
          .filter(
            (g) =>
              g.status === 'active' &&
              g.deadline &&
              g.deadline >= date &&
              g.deadline <= horizon &&
              spaceVisible(records, g.space_id, 'goals'),
          )
          .sort(
            (a, b) => a.deadline!.localeCompare(b.deadline!) || b.updated_at.localeCompare(a.updated_at),
          )[0]
      : undefined
  const shown = upcoming ? [upcoming] : goals
  const linked =
    current && shown.length === 1
      ? active(records, 'project')
          .filter(
            (p) => !p.archived && p.goal_id === shown[0].id && spaceVisible(records, p.space_id, 'projects'),
          )
          .sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'))[0]
      : undefined
  return (
    <section className={goalsOnly ? 'card dy dy-focus dy-goals-only' : 'card dy dy-focus'}>
      <div>
        <div className="between">
          <h2>
            <Target />
            关键目标
          </h2>
          <button className="link" onClick={() => navigate('goals')}>
            管理目标
            <ArrowRight />
          </button>
        </div>
        {shown.length > 0 && (
          <div className="dy-pin-grid">
            {shown.map((g) => (
              <button
                key={g.id}
                className={upcoming ? 'focus-upcoming' : 'dy-pinned'}
                onClick={() => navigate('goals', '', g.id)}
              >
                <div className="between focus-title">
                  <b className="ellipsis" title={g.title}>
                    {g.title}
                  </b>
                  {current && g.deadline && g.deadline <= horizon && !(g.habit_link && date > g.deadline) && (
                    <Deadline value={g.deadline} />
                  )}
                </div>
                <GoalValue compact goal={g} />
                {g.habit_link && g.deadline && date > g.deadline && (
                  <small className="muted">统计已结束 · {g.deadline}</small>
                )}
                {g.habit_link && date < g.habit_link.start && (
                  <small className="muted">{g.habit_link.start} 开始统计</small>
                )}
              </button>
            ))}
          </div>
        )}
        <div className="focus-actions">
          {linked && (
            <button className="link" title={linked.title} onClick={() => navigate('projects', '', linked.id)}>
              <Folder />
              <span className="ellipsis">关联项目 · {linked.title}</span>
            </button>
          )}
          {!goals.length && <ChooseFocusGoal />}
        </div>
      </div>
      {!goalsOnly && (
        <div>
          <div className="between">
            <h2>
              <Flag />
              核心任务
            </h2>
            <button className="link" onClick={() => navigate('tasks')}>
              管理任务
              <ArrowRight />
            </button>
          </div>
          {tasks.length ? (
            <div className="dy-pinned-tasks">
              {tasks.map((t) => (
                <div className="row" key={t.id}>
                  <button
                    className="check"
                    aria-label={'核心任务 · ' + t.title}
                    aria-pressed={t.status === 'completed'}
                    disabled={busy}
                    onClick={() => run(() => save(toggle(t)))}
                  >
                    {t.status === 'completed' && <Check />}
                  </button>
                  <button
                    className={'ellipsis ' + (t.status === 'completed' ? 'dy-done' : '')}
                    title={t.title}
                    disabled={busy}
                    onClick={() => open({ mode: 'task', task: t })}
                  >
                    {t.title}
                  </button>
                  <Deadline value={t.due_date} />
                </div>
              ))}
            </div>
          ) : (
            <button className="dy-empty" onClick={() => navigate('tasks')}>
              <Plus size={15} />
              为这一天选出最重要的 3 件事
            </button>
          )}
          {error}
        </div>
      )}
    </section>
  )
}
