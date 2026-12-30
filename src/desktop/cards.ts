import { currentBook, bookOf, settingsForBook } from '../money/books'
import {
  active,
  addDays,
  duration,
  hm,
  md,
  minutes,
  newTask,
  period,
  shanghai,
  toggle,
  type Entry,
  type Settings,
  type Task,
} from '../model'
import type { Page } from '../life'
import { agendaIn, allDay, isRunning, timeReport, type Agenda } from '../time'
import { agendaVisible, moveTask, pinnedGoals, pinnedTasks, repeatNames } from '../daily/rules'
import { projectProgress, taskBoardRows } from '../daily/TaskBoard'
import { homeTaskOrder, taskGroups, taskViewFocus } from '../daily/taskViews'
import { posted, occurredDay } from '../money/finance'
import { ledgerKey } from '../daily/journal'
import { newNote, sortedSpaces, writeSpaceNote } from '../spaces/data'
import { advanceFocus, countdown, leftMs } from '../time-focus'
import { isStudio } from '../spaces/studio'
import { publicationStatus, needsCover, needsReview } from '../spaces/publishing/rules'

export const kinds = {
  tasks: '今日事项',
  deadlines: '截止提醒',
  agenda: '下一段日程',
  habits: '重复任务',
  goal: '项目进度',
  timer: '时间与专注',
  closing: '日末收尾',
  creator: '创作进度',
  quick: '随手记',
  tomorrow: '日期与明日',
}
export type Kind = keyof typeof kinds
export const sizes = { small: '小号', medium: '中号', large: '大号' }
export const layers = { normal: '普通窗口', top: '始终置顶', desktop: '贴在桌面' }
export const dimensions = { small: { w: 285, h: 219 }, medium: { w: 345, h: 312 }, large: { w: 388, h: 464 } }
export type Geometry = { x?: number; y?: number; w?: number; h?: number }
export type Config = {
  kind: Kind
  space: string
  studio: string
  size: keyof typeof sizes
  layer: keyof typeof layers
  details: boolean
  habits: string[]
  goal: string
  birthday: boolean
  lived: boolean
  shortcuts: string[]
}
export const defaultConfig = (kind: Kind): Config => ({
  kind,
  space: '',
  studio: '',
  size: 'medium',
  layer: 'normal',
  details: false,
  habits: [],
  goal: '',
  birthday: false,
  lived: false,
  shortcuts: ['task', 'idea', 'expense'],
})
export const studios = (rows: Entry[]) => sortedSpaces(rows).filter(isStudio)
export const moduleByKind: Partial<Record<Kind, string>> = {
  tasks: 'tasks',
  deadlines: 'tasks',
  agenda: 'time',
  habits: 'tasks',
  goal: 'projects',
  timer: 'time',
  quick: 'tasks',
}
export function scopeFor(records: Entry[], module: string, space = '') {
  const enabled = new Set(
    active(records, 'space')
      .filter((s) => s.enabled && s.modules.includes(module))
      .map((s) => s.id),
  )
  return (row: { space_id?: string | null }) =>
    (!space || row.space_id === space) && (!row.space_id || enabled.has(row.space_id))
}
export function todayRows(records: Entry[], tasks: Task[], day: string, space = '') {
  const visible = scopeFor(records, 'tasks', space)
  return tasks.filter(
    (t) => !t.deleted_at && t.status !== 'cancelled' && t.planned_date === day && visible(t),
  )
}
// The stored widget keys predate projects. Resolve old IDs in memory, so
// loading the desktop never rewrites a user's layout or their original logs.
export function projectChoices(records: Entry[], space: string) {
  const visible = scopeFor(records, 'projects', space)
  const pinned = pinnedGoals(records).find(visible)?.id
  return active(records, 'project')
    .filter((p) => !p.archived && visible(p))
    .sort(
      (a, b) =>
        Number(!!pinned && b.origin_id === pinned) - Number(!!pinned && a.origin_id === pinned) ||
        Number(a.id === 'project~daily') - Number(b.id === 'project~daily') ||
        b.updated_at.localeCompare(a.updated_at),
    )
}
export function repeatChoices(records: Entry[], space: string, day: string) {
  const visible = scopeFor(records, 'tasks', space)
  const tasks = active(records, 'task')
  const keys = new Map(tasks.flatMap((t) => (t.series?.key ? [[t.id, t.series.key] as const] : [])))
  const options = new Map<string, { id: string; alias?: string; title: string; task?: Task }>()
  for (const t of tasks) {
    if (
      !t.repeat ||
      t.repeat === 'none' ||
      !visible(t) ||
      t.status === 'cancelled' ||
      !t.planned_date ||
      t.planned_date < day
    )
      continue
    const id = keys.get(t.series_id || t.id) || t.series_id || t.id
    const prior = options.get(id)
    if (prior?.task || (prior && t.planned_date !== day)) continue
    const title = [t.title, t.project_id, repeatNames[t.repeat]].filter(Boolean).join(' · ')
    options.set(id, {
      id,
      alias: t.legacy_habit || undefined,
      title,
      task: t.planned_date === day ? t : undefined,
    })
  }
  return [...options.values()].sort((a, b) =>
    (a.task?.start_time || '99').localeCompare(b.task?.start_time || '99'),
  )
}
export type CardRow = {
  name: string
  detail?: string
  done?: boolean
  check?: string
  move?: string
  open?: string
  emphasis?: boolean
}
export type View = {
  kind: Kind
  size: Config['size']
  scope?: string
  day: string
  title: string
  summary: string
  empty?: string
  bars?: [number, number]
  rows: CardRow[]
  links: { name: string; action: string }[]
  forms: { action: string; title: string; placeholder: string }[]
}
export type Outcome =
  | { edits: Entry[] }
  | { page: Page; space: string; focus: string; day: string }
  | { money: true }
  | { pomodoro: true }
type Input = { records: Entry[]; settings: Settings; items: Agenda[]; clock: string }
export type Plan = { view: View; actions: Record<string, (text: string) => Outcome> }
export function makeCard(c: Config, { records, settings, items, clock }: Input): Plan {
  const day = clock.slice(0, 10)
  const tomorrow = addDays(day, 1)
  const { kind, size, space, details } = c
  const visible = scopeFor(records, moduleByKind[kind] || '', space)
  const enabled = sortedSpaces(records)
  const workspace = enabled.find((s) => s.id === space)
  const view: View = { kind, size, day, title: kinds[kind], summary: '', rows: [], links: [], forms: [] }
  const actions: Plan['actions'] = Object.create(null)
  const result = { view, actions }
  const go =
    (page: Page, focus = '', id = space, d = day) =>
    () => ({ page, focus, space: id, day: d })
  const edit = (...edits: Entry[]) => ({ edits })
  const link = (name: string, action: string, handler: Plan['actions'][string]) => {
    view.links.push({ action, name })
    actions[action] = handler
  }
  const form = (title: string, placeholder: string, action: string, run: (text: string) => Outcome) => {
    view.forms.push({ title, placeholder, action })
    actions[action] = (text) => {
      if (!text.trim() || text.trim().length > 120) throw Error('请填写 1 至 120 个字。')
      return run(text.trim())
    }
  }
  const limit = size === 'small' ? 1 : size === 'medium' ? 3 : 8
  const selectedStudio = studios(records).find((s) => s.id === c.studio)
  if ((space && (!workspace || !visible({ space_id: space }))) || (kind === 'creator' && !selectedStudio)) {
    view.summary = '工作区或功能未启用'
    actions.main = go('spaces', '', '')
    return result
  }
  if (details) view.scope = kind === 'creator' ? selectedStudio?.title : workspace?.title
  const add = () =>
    form('事项', '今天要做什么？', 'task', (text) => edit({ ...newTask(text, day), space_id: space || null }))
  switch (kind) {
    case 'tasks':
    case 'deadlines': {
      const tasks = active(records, 'task').filter(visible)
      const planned = todayRows(records, tasks, day, space).sort(homeTaskOrder)
      const core = pinnedTasks(records, day).filter(visible)
      const { due, late } = taskGroups(records, tasks, day, day)
      const done = planned.filter((t) => t.status === 'completed').length
      const deadlines = kind === 'deadlines'
      actions.main = go('tasks', deadlines ? taskViewFocus(due.length ? 'due' : 'late') : '@tasks:today')
      if (!deadlines) {
        view.summary = planned.length ? done + ' / ' + planned.length + ' 件已完成' : '今天还没有安排'
        if (planned.length) view.bars = [done, planned.length]
        if (done === planned.length && done) view.empty = '今天的安排已完成'
      } else
        view.summary =
          due.length + late.length ? '还有 ' + (due.length + late.length) + ' 件待处理' : '暂无截止提醒'
      if (due.length) link('今天截止 ' + due.length, 'due', go('tasks', taskViewFocus('due')))
      if (late.length) link('已逾期 ' + late.length, 'late', go('tasks', taskViewFocus('late')))
      if (details) {
        const source = deadlines
          ? [...due, ...late].sort(homeTaskOrder)
          : size === 'small'
            ? [...core, ...planned].filter((t) => t.status !== 'completed')
            : size === 'medium'
              ? core.length
                ? core
                : planned
              : [...core, ...late, ...due, ...planned]
        const unique = Array.from(new Map(source.map((t) => [t.id, t])).values())
        for (const t of unique.slice(0, limit)) {
          const done = t.status === 'completed',
            id = t.id
          const row: CardRow = { name: t.title, done, open: 'open' + id, check: 'set' + id }
          actions[row.open!] = go('tasks', id)
          actions[row.check!] = () => edit(toggle(t))
          const tags = [
            core.includes(t) ? '核心' : '',
            late.includes(t) ? '已逾期' : due.includes(t) ? '今天截止' : '',
            t.planned_date !== day ? '未计入今日' : size === 'small' && !core.includes(t) ? '普通事项' : '',
          ]
          row.detail = tags.filter(Boolean).join(' · ')
          if (
            !done &&
            (!t.due_date || t.due_date > day) &&
            !deadlines &&
            t.planned_date === day &&
            (!t.repeat || t.repeat === 'none') &&
            !records.some(
              (e) =>
                !e.deleted_at &&
                (e.kind === 'link' || (e.kind === 'plan' && e.status !== 'cancelled')) &&
                e.task_id === id,
            )
          ) {
            row.move = 'move' + id
            actions[row.move] = () => edit(moveTask(t, tomorrow))
          }
          view.rows.push(row)
        }
        const other =
          unique.length -
          view.rows.length +
          (size === 'medium' && !deadlines && core.length ? planned.length - core.length : 0)
        if (other > 0) link('还有 ' + other + ' 件', 'more', actions.main)
      } else if (planned.length && planned.length !== done && !deadlines)
        view.empty = '仅显示进度 · 点标题打开任务'
      if (!deadlines && size !== 'small') add()
      break
    }
    case 'habits': {
      const choices = repeatChoices(records, space, day)
      const selected = c.habits.length
        ? c.habits.map((id) => choices.find((row) => row.id === id || row.alias === id))
        : choices
      const tasks = [...new Set(selected.flatMap((row) => (row?.task ? [row.task] : [])))].slice(0, 4)
      const done = tasks.filter((t) => t.status === 'completed').length
      actions.main = go('tasks', '@tasks:today')
      view.summary = tasks.length ? done + ' / ' + tasks.length + ' 项完成' : '今天没有安排重复任务'
      if (tasks.length) view.bars = [done, tasks.length]
      if (details)
        for (const t of tasks) {
          const open = 'task' + t.id,
            check = 'log' + t.id
          view.rows.push({
            name: t.title,
            open,
            check,
            done: t.status === 'completed',
            detail: [t.start_time, t.project_id].filter(Boolean).join(' · '),
          })
          actions[open] = go('tasks', t.id)
          actions[check] = () => edit(toggle(t))
        }
      break
    }
    case 'goal': {
      const projects = projectChoices(records, space)
      const chosen = c.goal ? projects.find((p) => p.id === c.goal || p.origin_id === c.goal) : projects[0]
      actions.main = go('projects', chosen?.id)
      if (!chosen) {
        view.summary = c.goal ? '项目已归档或隐藏' : '请选择一个项目'
        break
      }
      const tasks = taskBoardRows(records, chosen.title).filter(scopeFor(records, 'tasks', space))
      const { done, total, value } = projectProgress(tasks, day)
      view.summary = total ? value + '% 已完成' : '尚未拆分任务'
      if (total) view.bars = [value, 100]
      if (details) {
        view.rows.push({ name: chosen.title, detail: done + ' / ' + total + ' 项任务完成', open: 'main' })
        if (chosen.deadline) {
          const left = (Date.parse(chosen.deadline) - Date.parse(day)) / 86400000
          view.rows.push({
            name: left < 0 ? '已到期' : left ? '还剩 ' + left + ' 天' : '今天到期',
            detail: chosen.deadline,
          })
        }
      }
      break
    }
    case 'agenda': {
      const next = agendaIn(items, period(day, 'day')).filter(
        (a) =>
          !allDay(a) &&
          (a.kind === 'plan' ? a.status === 'planned' && visible(a) : !space) &&
          agendaVisible(a, records) &&
          Date.parse(a.end_at) > Date.parse(clock),
      )
      actions.main = go('time')
      const first = next[0]
      view.summary = !first
        ? '今日暂无后续日程'
        : Date.parse(first.start_at) <= Date.parse(clock)
          ? '当前忙碌'
          : '空闲 ' + duration(Math.max(0, minutes(clock, first.start_at)))
      for (const a of next.slice(0, Math.min(limit, 3))) {
        view.rows.push({
          name: details ? a.title : '已安排',
          detail: hm(shanghai(Date.parse(a.start_at))) + ' – ' + hm(shanghai(Date.parse(a.end_at))),
          open: 'main',
        })
      }
      break
    }
    case 'timer': {
      const sessions = active(records, 'session')
      const current = sessions.find((s) => s.focusClock) || sessions.find(isRunning)
      const dayMinutes = timeReport(sessions.filter(visible), [], period(day, 'day')).actual
      view.summary = '今日已记 ' + duration(dayMinutes)
      actions.main = () => ({ pomodoro: true })
      if (current && !visible(current)) {
        view.empty = '其他工作区正在专注'
        break
      }
      if (current?.focusClock) {
        const c = current.focusClock
        const label = { work: '专注中', paused: '已暂停', rest: '休息中', ready: '休息结束' }[c.phase]
        view.summary = label + ' · ' + countdown(leftMs(c, Date.parse(clock)))
        view.rows.push({
          name: details ? current.title : '第 ' + c.round + ' 轮',
          detail: '今日已记 ' + duration(dayMinutes),
          open: 'main',
          emphasis: true,
        })
        if (c.phase === 'work')
          link('暂停', 'pause', () => edit(...advanceFocus(current, 'pause', Date.now())))
        else if (c.phase === 'paused')
          link('继续', 'resume', () => edit(...advanceFocus(current, 'resume', Date.now())))
        else link('下一轮', 'next', () => edit(...advanceFocus(current, 'next', Date.now())))
        link('结束专注', 'stop', () => edit(...advanceFocus(current, 'stop', Date.now())))
      } else
        link(current ? '确认旧计时' : settings.pausedTimer ? '恢复专注' : '开始专注', 'start', actions.main)
      break
    }
    case 'closing': {
      const report = timeReport(active(records, 'session'), items, period(day, 'day'))
      const book = currentBook(settings)
      const privateBook = settings.protection?.locks.includes('book:' + book)
      const transactions = active(records, 'transaction').filter(
        (t) => bookOf(t) === book && posted(t) && occurredDay(t) === day,
      )
      const reviewed = settingsForBook(settings, book).reviewedLedgerDates?.[day] === ledgerKey(transactions)
      const count = transactions.length
      const drafts = active(records, 'journal')
        .filter(scopeFor(records, 'journal'))
        .filter((j) => j.date === day && j.status === 'draft')
      view.summary = md(day) + ' · 收尾清单'
      view.rows = [
        { name: '实际投入', detail: duration(report.actual), open: 'time' },
        {
          name: '账目核对',
          detail: privateBook ? '受保护' : reviewed ? '已确认' : count ? count + ' 笔待核对' : '尚未记账',
          open: 'money',
        },
        { name: '日记草稿', detail: drafts.length + ' 篇', open: 'journal' },
      ]
      actions.main = go('home')
      actions.time = go('time')
      actions.money = go('money')
      actions.journal = go('journal', drafts[0]?.id)
      link('明日预览', 'tomorrow', go('home', '', '', tomorrow))
      break
    }
    case 'quick': {
      actions.main = go('home', '', '')
      view.summary = md(day) + ' · 随手记录'
      if (c.shortcuts.includes('task')) add()
      if (c.shortcuts.includes('idea')) {
        if (selectedStudio) {
          form('灵感', '刚才想到什么？', 'idea', (text) =>
            edit(writeSpaceNote(selectedStudio, { ...newNote('灵感', day), title: text, body: text })),
          )
          if (details) view.rows.push({ name: '灵感存到 ' + selectedStudio.title, open: 'studio' })
          actions.studio = go('space', '', selectedStudio.id)
        } else if (!c.studio) link('启用创作室', 'spaces', go('spaces', '', ''))
        else view.empty = '所选创作室已停用'
      }
      if (c.shortcuts.includes('expense')) link('快速记账', 'expense', () => ({ money: true }))
      break
    }
    case 'creator': {
      const s = selectedStudio!
      actions.main = go('space', '', s.id)
      const notes = (s.entries || [])
        .filter((n) => !n.deleted_at && ['稿件', '作品', '待发布'].includes(n.type))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      const upcoming = notes
        .flatMap((n) =>
          (n.posts || []).filter((p) => publicationStatus(n, p) === 'planned').map((p) => ({ n, p })),
        )
        .sort((a, b) => a.p.date.localeCompare(b.p.date))
      let covers = 0,
        reviews = 0
      for (const n of notes)
        for (const p of n.posts || []) {
          if (needsCover(n, p)) covers++
          if (needsReview(n, p)) reviews++
        }
      view.summary = upcoming.length + ' 次待发布'
      if (details) {
        const recent = notes.find((n) => n.type === '稿件' || n.drafts?.length)
        if (recent) {
          view.rows.push({ name: recent.title, detail: '继续写', open: 'draft' })
          actions.draft = go('space', 'draft:' + recent.id, s.id)
          for (const d of (recent.drafts || []).slice(0, 2)) {
            const key = 'draft' + d.id
            view.rows.push({ name: d.title || recent.title, detail: d.channel, open: key })
            actions[key] = go('space', 'draft:' + recent.id + ':' + d.id, s.id)
          }
        }
        if (upcoming.length) {
          const { n, p } = upcoming[0]
          view.rows.push({ name: n.title, detail: md(p.date) + ' · ' + p.channel, open: 'post' })
          actions.post = go('space', n.id, s.id)
        }
      }
      view.rows.push({ name: '待补封面 ' + covers + ' · 待复盘 ' + reviews, open: 'main' })
      link('记灵感', 'idea', go('space', 'new:灵感', s.id))
      break
    }
    case 'tomorrow': {
      const left = (Date.parse(day.slice(0, 4) + '-12-31') - Date.parse(day)) / 86400000
      const tasks = todayRows(records, active(records, 'task'), tomorrow)
        .filter((t) => t.status !== 'completed')
        .sort(homeTaskOrder)
      const plans = agendaIn(items, period(tomorrow, 'day')).filter(
        (a) => (a.kind !== 'plan' || a.status === 'planned') && agendaVisible(a, records),
      )
      view.summary = md(day) + ' · 今年还剩 ' + left + ' 天'
      actions.main = go('home', '', '', tomorrow)
      const birthday = settings.profile?.birthday
      if (birthday && birthday <= day) {
        const lived = (Date.parse(day) - Date.parse(birthday)) / 86400000
        if (c.birthday) view.rows.push({ name: '生日', detail: md(birthday) })
        if (c.lived) view.rows.push({ name: '已生活', detail: lived.toLocaleString('zh-CN') + ' 天' })
      }
      view.rows.push({
        name: '明天',
        detail: plans.length + ' 项安排 · ' + tasks.length + ' 件待办',
        open: 'main',
      })
      const first = plans[0] || tasks[0]
      if (details && first) view.rows.push({ name: first.title, open: 'main' })
      break
    }
  }
  return result
}
