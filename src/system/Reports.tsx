import { bookName, bookOf, currentBook, settingsForBook } from '../money/books'
import { projectSchedule, virtualRecord } from '../daily/schedule'
import { PageToolbar } from '../PageLayout'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BarChart3,
  BookOpen,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CircleDashed,
  Target,
  Download,
  Save,
  PencilLine,
  Wallet,
} from 'lucide-react'
import { active, addDays, base, dayName, duration, moveMonth, newTask, now } from '../model'
import { useLife, exportText } from '../life'
import { Board } from '../Board'
import { makeNote } from '../Notes'
import { yuan } from '../money/finance'
import { reviewState } from '../money/audit'
import { useAction, Modal } from '../ui'
import {
  digest,
  units,
  reportDate,
  reportPeriod,
  reportBody,
  rangeName,
  dailyDetails,
  type MonthDay,
  type Digest,
  type Unit,
} from './insights'
import { MonthReview, SavedReports } from './MonthReview'
import {
  latestMonth,
  latestQuarter,
  latestYear,
  nextVersion,
  planBody,
  savedPlan,
  snapshot,
} from './reportArchive'
import { YearComparison } from './YearComparison'
import { defaultYears, recordYears, type CompareChoice } from './yearCompare'
import { PeriodReview } from './PeriodReview'
import { reviewPeriods, reviewBody } from './reviewPeriods'
import { PeriodOverview, type OverviewMode } from './PeriodOverview'
import './habitReport.css'

function hasReportData(d: Digest) {
  return !!(
    d.time.rows.length ||
    d.time.within.length ||
    d.task.length ||
    d.journals.length ||
    d.ledger.count ||
    d.habits.length ||
    d.goals.length
  )
}
type BarLink = { id: string; note: string; latest: string; open: () => void }
function Bars({
  rows,
  format,
  restore,
}: {
  rows: [string, number, BarLink?][]
  format: (n: number) => string
  restore?: string
}) {
  const [expanded, expand] = useState(
    () => !!restore && rows.slice(5).some(([, , link]) => link?.id === restore),
  )
  const restored = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    restored.current?.focus({ preventScroll: true })
  }, [restore])
  const max = Math.max(1, ...rows.map(([, v]) => Math.abs(v)))
  if (!rows.length) return null
  return (
    <div className="stack">
      {(expanded ? rows : rows.slice(0, 5)).map(([k, v, link]) => {
        const bar = (
          <>
            <span className="insight-track">
              <i style={{ width: (Math.abs(v) * 100) / max + '%' }} />
            </span>
            <b>{format(v)}</b>
          </>
        )
        if (!link)
          return (
            <div className="insight-line" key={k}>
              <span className="ellipsis" title={k}>
                {k}
              </span>
              {bar}
            </div>
          )
        return (
          <button
            key={link.id}
            className="insight-line habit-report"
            ref={link.id === restore ? restored : undefined}
            type="button"
            title={[k, link.note, '查看 ' + link.latest + ' 的达标记录'].filter(Boolean).join(' · ')}
            aria-label={['查看习惯', k, link.note, format(v)].filter(Boolean).join(' · ')}
            onClick={link.open}
          >
            <span className="habit-label">
              <span className="ellipsis">
                {k}
                {link.note && <small className="ellipsis">{link.note}</small>}
              </span>
              <ChevronRight size={14} aria-hidden="true" />
            </span>
            {bar}
          </button>
        )
      })}
      {rows.length > 5 && (
        <button className="link" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          {expanded ? '收起' : '再看 ' + (rows.length - 5) + ' 项'}
        </button>
      )}
    </div>
  )
}
type ReportView = {
  unit: Unit
  anchor: string
  offset: number
  fromReport?: ReportView
  comparison?: CompareChoice
  mode?: OverviewMode
  habitId?: string
  scroll?: { page: number; list: number }
}
export type ReportVisit = { origin: ReportView; source: Unit; auditRange?: { start: string; end: string } }
type ReportDestination = 'journal' | 'money' | 'time' | 'goals' | 'habits'
export type ReviewPlan = { text: string; asTask: boolean; day: string; reflection?: string }

export function ReportsPage({
  initial,
  visitDetail,
  plans,
  onPlanChange,
}: {
  initial?: ReportView
  visitDetail: (destination: ReportDestination, day: string, visit: ReportVisit, focus?: string) => void
  plans: Record<string, ReviewPlan>
  onPlanChange: (month: string, plan?: ReviewPlan) => void
}) {
  const {
    records: input,
    settings: root,
    save,
    notify,
    date: workday,
    open,
    focusId,
    clock,
    navigate,
    isLocked,
    unlockItem,
  } = useLife()
  const ledger = currentBook(root)
  const settings = useMemo(() => settingsForBook(root, ledger), [root, ledger])
  const locked = isLocked('book:' + ledger)
  const [view, setView] = useState<ReportView>(initial ?? { unit: 'week', anchor: workday, offset: 0 })
  const { unit, anchor, offset, scroll } = view
  const date = reportDate(anchor, unit, offset)
  const listRef = useRef<HTMLDivElement>(null)
  // Store the original period, not the last day inspected in a different page.
  const remember = (habitId?: string): ReportView => ({
    ...view,
    habitId,
    scroll: { page: window.scrollY, list: listRef.current?.scrollTop ?? 0 },
  })
  useLayoutEffect(() => {
    if (!scroll) return
    if (listRef.current) listRef.current.scrollTop = scroll.list
    window.scrollTo(0, scroll.page)
  }, [scroll])
  const [parent, setParent] = useState<ReportView>()
  const origin = parent ?? { unit: 'week', anchor: date, offset: 0 }
  const choose = (next: Unit, anchor = date) => {
    if (next === 'day' && unit !== 'day') setParent(remember())
    setView({ unit: next, anchor, offset: 0, fromReport: next === unit ? view.fromReport : undefined })
  }
  const visit = (page: ReportDestination, day = date, focus?: string) => {
    const back = unit === 'day' ? origin : remember(page === 'habits' ? focus : undefined)
    visitDetail(page, day, { origin: back, source: unit }, focus)
  }
  const [byProject, group] = useState(false)
  const [selected, select] = useState(focusId)
  const { busy, run, error } = useAction()
  const range = reportPeriod(date, unit)
  const records = useMemo(() => {
    const raw = input
      .filter(
        (r) =>
          !virtualRecord(r) &&
          (r.kind !== 'transaction' || bookOf(r) === ledger) &&
          (r.kind !== 'report' || (r.report_book_id || 'personal') === ledger) &&
          (!r.report_book_id || r.report_book_id === ledger),
      )
      .map((r) => (r.kind === 'settings' ? settings : r))
    const previous = reportPeriod(addDays(range.start, -1), unit)
    return projectSchedule(raw, date, {
      start: unit === 'month' ? moveMonth(range.start, -2) : previous.start,
      end: range.end,
    })
  }, [input, settings, date, ledger, unit, range.start, range.end])
  const current = useMemo(() => digest(records, reportPeriod(date, unit)), [records, unit, date])
  const prev = useMemo(
    () => digest(records, reportPeriod(addDays(reportPeriod(date, unit).start, -1), unit)),
    [records, unit, date],
  )
  const rows = useMemo(
    () =>
      active(records, 'report').sort(
        (a, b) =>
          b.updated_at.localeCompare(a.updated_at) ||
          (snapshot(b)?.version ?? 0) - (snapshot(a)?.version ?? 0),
      ),
    [records],
  )
  // A global-search result from a different unlocked ledger is opened as
  // its saved snapshot, without changing which ledger is being reviewed.
  const pick =
    rows.find((r) => r.id === selected) ||
    (selected && selected === focusId ? active(input, 'report').find((r) => r.id === selected) : undefined)
  const title = units[unit] + '报 · ' + rangeName(range)
  const today = clock.slice(0, 10)
  const stamp = useMemo(() => now(), [current, today])
  const overview = useMemo(
    () =>
      unit === 'month' || unit === 'week'
        ? dailyDetails(current).map<MonthDay>((d) => ({
            ...d,
            review: reviewState(d.transactions, settings.reviewedLedgerDates, d.date, today),
          }))
        : undefined,
    [unit, current, settings.reviewedLedgerDates, today],
  )
  const hasTime = current.time.rows.some((r) => !r.invalid)
  const hasMoney = !!current.ledger.count
  const month = unit === 'month' ? overview : undefined
  const [planPanel, setPlanPanel] = useState<{ key: string; open: boolean }>()
  const annual = unit === 'year'
  const years = useMemo(
    () =>
      annual
        ? recordYears(
            records.filter(
              (r) => !virtualRecord(r) && !(r.kind === 'task' && r.legacy_habit && r.status !== 'completed'),
            ),
            today,
          )
        : [],
    [annual, records, today],
  )
  const longPeriod = annual || unit === 'quarter'
  const reviewUnit = longPeriod ? unit : 'month'
  const editable = longPeriod || unit === 'month'
  const incomplete = longPeriod && addDays(range.end, -1) > today
  const parts = useMemo(
    () =>
      longPeriod
        ? reviewPeriods(records, current.range.start, rows, settings.reviewedLedgerDates, today, annual)
        : undefined,
    [longPeriod, annual, records, current.range.start, rows, settings.reviewedLedgerDates, today],
  )
  const planKey = ledger + '/' + (longPeriod ? unit + '-' + range.start : range.start)
  const planLabel = annual ? '明年' : longPeriod ? '下季' : '下月'
  const firstDay = range.end
  const lastDay = addDays(moveMonth(firstDay, annual ? 12 : longPeriod ? 3 : 1), -1)
  const latest = editable
    ? { month: latestMonth, quarter: latestQuarter, year: latestYear }[reviewUnit](rows, range.start)
    : undefined
  const saved = savedPlan(latest)
  const draft = editable ? plans[planKey] : undefined
  const storedReflection = latest?.annual?.reflection ?? latest?.quarterly?.reflection
  const plan = draft ?? {
    text: saved?.text || '',
    reflection: typeof storedReflection === 'string' ? storedReflection : '',
    asTask: false,
    day: today > firstDay && today <= lastDay ? today : firstDay,
  }
  const note = editable ? plan.text.trim() : ''
  const reflection = longPeriod ? plan.reflection?.trim() || '' : ''
  const planVisible = planPanel?.key === planKey ? planPanel.open : !!draft
  const samePlan = !!saved && saved.text === note
  const hasTask = samePlan && !!saved.day
  const createTask = !hasTask && !!note && plan.asTask
  const updatePlan = (patch: Partial<ReviewPlan>) => onPlanChange(planKey, { ...plan, ...patch })
  const carried = samePlan ? saved : note ? { text: note } : undefined
  const body = (followUp = carried) =>
    '账本 · ' +
    bookName(settings, ledger) +
    '\n\n' +
    reportBody(
      current,
      stamp,
      month,
      parts ? reviewBody(parts, current, prev, today, reflection) : undefined,
    ) +
    planBody(followUp, reviewUnit)
  const diff = (v: number, w: number, f: (n: number) => string) =>
    !incomplete && v !== w && <small>{(v > w ? '较上期多 ' : '较上期少 ') + f(Math.abs(v - w))}</small>
  if (!locked && annual && view.comparison && years.length >= 2) {
    const { year, base } = view.comparison
    return (
      <YearComparison
        records={records}
        settings={settings}
        reports={rows}
        years={years}
        choice={
          years.includes(year) && years.includes(base)
            ? view.comparison
            : defaultYears(years, date.slice(0, 4), rows)
        }
        change={(comparison) => setView({ ...view, comparison, scroll: undefined })}
        back={() => setView(view.fromReport!)}
        go={(unit, day) => {
          setView({ unit, anchor: day, offset: 0, fromReport: remember() })
          window.scrollTo(0, 0)
        }}
        audit={(day, end) =>
          visitDetail('money', day, {
            origin: remember(),
            source: 'year',
            auditRange: { start: day.slice(0, 4) + '-01-01', end },
          })
        }
      />
    )
  }
  return (
    <div className="stack sys-page">
      <div className="row wrap">
        <button className="link" onClick={() => navigate('home')}>
          ‹ 今日工作台
        </button>
        <span className="badge">财务范围 · {bookName(settings, ledger)}</span>
        {locked ? (
          <button className="link" onClick={() => unlockItem('book:' + ledger)}>
            解锁账本以查看收支并保存完整复盘
          </button>
        ) : (
          <button className="link" onClick={() => navigate('money')}>
            切换账本
          </button>
        )}
      </div>
      <PageToolbar
        start={
          <>
            {view.fromReport && (
              <button className="link" onClick={() => setView(view.fromReport!)}>
                <ChevronLeft />
                {view.fromReport.comparison ? '返回年度对比' : '返回' + units[view.fromReport.unit] + '报'}
              </button>
            )}
            <div className="seg">
              {(Object.keys(units) as Unit[]).map((k) => (
                <button key={k} aria-pressed={unit === k} onClick={() => k !== unit && choose(k)}>
                  {units[k]}报
                </button>
              ))}
            </div>
            <div className="period-picker">
              <button
                className="icon-btn"
                aria-label="上一个时段"
                onClick={() => setView({ unit, anchor, fromReport: view.fromReport, offset: offset - 1 })}
              >
                <ChevronLeft />
              </button>
              <b>{unit === 'day' ? date + ' · ' + dayName(date) : rangeName(range)}</b>
              <button
                className="icon-btn"
                aria-label="下一个时段"
                onClick={() => setView({ unit, anchor, fromReport: view.fromReport, offset: offset + 1 })}
              >
                <ChevronRight />
              </button>
              {(today < range.start || today >= range.end) && (
                <button className="link" onClick={() => choose(unit, today)}>
                  {unit === 'day' ? '今天' : '本' + units[unit]}
                </button>
              )}
            </div>
          </>
        }
        end={
          <>
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (locked) throw Error('请先解锁账本再导出完整报告。')
                  await exportText('LifeOS-' + units[unit] + '报-' + range.start + '.md', body())
                })
              }
            >
              <Download />
              导出
            </button>
            <button
              className="btn"
              disabled={busy || locked}
              onClick={() =>
                run(async () => {
                  const n = { ...makeNote(date, '', 'general', title, body()), report_book_id: ledger }
                  await save(n)
                  navigate('journal', '', n.id)
                })
              }
            >
              生成复盘笔记
            </button>
            {editable && (
              <button
                className="link"
                disabled={busy}
                aria-expanded={planVisible}
                onClick={() => setPlanPanel({ key: planKey, open: !planVisible })}
              >
                <PencilLine size={15} />
                {longPeriod
                  ? planVisible
                    ? '收起复盘'
                    : saved || reflection
                      ? '查看小结与计划'
                      : '小结与计划'
                  : planVisible
                    ? '收起计划'
                    : draft?.text
                      ? '已填下月计划'
                      : saved
                        ? '查看下月计划'
                        : '下月计划'}
              </button>
            )}
            <button
              className="btn primary"
              disabled={busy || locked}
              onClick={() =>
                run(async () => {
                  if (createTask && (!plan.day || plan.day < firstDay || plan.day > lastDay)) {
                    setPlanPanel({ key: planKey, open: true })
                    throw Error(
                      annual
                        ? '请在明年选择任务日期。'
                        : longPeriod
                          ? '请在下个季度选择任务日期。'
                          : '请在下个月选择任务日期。',
                    )
                  }
                  const task = createTask ? newTask(note, plan.day) : undefined
                  const followUp = task ? { text: note, day: plan.day, task_id: task.id } : carried
                  const summary = editable
                    ? {
                        version: nextVersion(rows, range.start, reviewUnit),
                        net: current.ledger.net,
                        income: current.ledger.income,
                        count: current.ledger.count,
                        plan: followUp,
                      }
                    : undefined
                  const r = {
                    ...base('report'),
                    report_book_id: ledger,
                    title,
                    date,
                    body: body(followUp),
                    ...(summary
                      ? annual
                        ? { annual: { ...summary, reflection } }
                        : longPeriod
                          ? { quarterly: { ...summary, reflection } }
                          : { monthly: summary }
                      : {}),
                  }
                  await save(r, ...(task ? [task] : []))
                  if (summary) {
                    onPlanChange(planKey)
                    setPlanPanel(undefined)
                  }
                  notify(task ? '报告已保存，任务已安排到 ' + plan.day : '已保存至本地报告')
                  select(r.id)
                })
              }
            >
              <Save />
              {createTask ? '保存报告及任务' : '保存报告'}
            </button>
          </>
        }
      />
      {editable && planVisible && (
        <section
          className="card report-plan stack"
          aria-label={annual ? '年度小结与计划' : longPeriod ? '季度小结与计划' : '下月计划'}
        >
          {longPeriod && (
            <label>
              {annual ? '本年小结' : '本季小结'}
              <textarea
                aria-label={annual ? '本年小结' : '本季小结'}
                maxLength={800}
                value={plan.reflection ?? ''}
                disabled={busy}
                placeholder={annual ? '今年有哪些值得保留的改变？' : '这季有什么值得保留或调整？'}
                onChange={(e) => updatePlan({ reflection: e.target.value })}
              />
            </label>
          )}
          <label>
            {planLabel}想调整什么？
            <input
              aria-label={planLabel + '计划内容'}
              maxLength={120}
              value={plan.text}
              disabled={busy}
              placeholder={
                annual ? '写一句话，随年报保存' : longPeriod ? '写一句话，随季报保存' : '写一句话，随月报保存'
              }
              onChange={(e) =>
                updatePlan({ text: e.target.value, asTask: !!e.target.value.trim() && plan.asTask })
              }
            />
          </label>
          <div className="between wrap">
            <div className="row wrap">
              {hasTask ? (
                <small>已安排到 {saved.day}，再次保存不会重复建任务。</small>
              ) : (
                <label className="checkline">
                  <input
                    type="checkbox"
                    disabled={busy || !note}
                    checked={plan.asTask}
                    onChange={(e) => updatePlan({ asTask: e.target.checked })}
                  />
                  同时创建一件任务
                </label>
              )}
              {createTask && (
                <label className="row">
                  计划日期
                  <input
                    type="date"
                    value={plan.day}
                    min={firstDay}
                    max={lastDay}
                    disabled={busy}
                    onChange={(e) => updatePlan({ day: e.target.value })}
                  />
                </label>
              )}
            </div>
            <button
              className="link"
              disabled={busy}
              onClick={() => {
                onPlanChange(planKey)
                setPlanPanel(undefined)
              }}
            >
              {saved || longPeriod ? '取消修改' : note ? '清除计划' : '取消'}
            </button>
          </div>
        </section>
      )}
      {error}
      <Board
        id="review"
        cards={[
          {
            id: 'duration',
            title: '实际投入',
            w: 1,
            content: (
              <>
                <Clock3 />
                <strong>{hasTime ? duration(current.time.actual) : '未记录'}</strong>
                {hasTime &&
                  prev.time.rows.some((r) => !r.invalid) &&
                  diff(current.time.actual, prev.time.actual, duration)}
              </>
            ),
          },
          {
            id: 'done',
            title: '完成事项',
            w: 1,
            content: (
              <>
                <CalendarCheck />
                <strong>
                  {hasReportData(current) ? current.done + ' / ' + current.task.length : '未安排'}
                </strong>
                {prev.task.length > 0 &&
                  current.task.length > 0 &&
                  diff(current.done, prev.done, (n) => n + ' 件')}
              </>
            ),
          },
          {
            id: 'net',
            title: '净支出',
            w: 1,
            content: (
              <>
                <Wallet />
                <strong>{locked ? '已锁定' : hasMoney ? yuan(current.ledger.net) : '未记账'}</strong>
                {hasMoney && prev.ledger.count > 0 && diff(current.ledger.net, prev.ledger.net, yuan)}
              </>
            ),
          },
          {
            id: 'notes',
            title: '已完成笔记',
            w: 1,
            content: (
              <>
                <BookOpen />
                <strong>{current.written} 篇</strong>
                {current.drafts > 0 && <small>另有 {current.drafts} 篇草稿</small>}
              </>
            ),
          },
          {
            id: 'work',
            title: '按项目查看投入',
            hidden: true,
            content: <Bars rows={current.projects} format={duration} />,
          },
          {
            id: 'split',
            title: '按分类查看支出',
            hidden: true,
            content: <Bars rows={current.categories.map((c) => [c.name, c.amount])} format={yuan} />,
          },
        ]}
      />
      {parts && (
        <PeriodReview
          parts={parts}
          yearActions={
            annual && years.length > 0 ? (
              <>
                {!locked && years.length > 1 && (
                  <button
                    className="link"
                    onClick={() => {
                      setView({
                        unit: 'year',
                        anchor: date,
                        offset: 0,
                        comparison: defaultYears(years, date.slice(0, 4), rows),
                        fromReport: remember(),
                      })
                      window.scrollTo(0, 0)
                    }}
                  >
                    年度对比
                  </button>
                )}
                <select
                  className="year-month"
                  aria-label="直达年报"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) choose('year', e.target.value + '-01-01')
                  }}
                >
                  <option value="">直达年报</option>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y} 年
                    </option>
                  ))}
                </select>
              </>
            ) : null
          }
          rows={rows}
          current={current}
          latest={latest}
          select={select}
          incomplete={incomplete}
          go={(target, day, filter) => {
            setView({
              unit: target,
              anchor: day,
              offset: 0,
              fromReport: remember(),
              mode: filter ? { details: true, filter } : undefined,
            })
            window.scrollTo(0, 0)
          }}
          audit={(day) => visit('money', day)}
        />
      )}
      {overview && (
        <PeriodOverview
          key={unit + range.start}
          days={overview}
          previousWeek={
            unit === 'week' &&
            today >= range.start &&
            today < range.end &&
            !hasReportData(current) &&
            hasReportData(prev)
              ? {
                  label: rangeName(prev.range),
                  open: () => setView({ unit, anchor, offset: offset - 1, fromReport: view.fromReport }),
                }
              : undefined
          }
          selected={date}
          mode={view.mode}
          onMode={(mode) => setView({ ...view, mode, scroll: undefined })}
          listRef={listRef}
          audit={month ? (day) => visit('money', day) : undefined}
          show={(d) => {
            choose('day', d)
            window.scrollTo(0, 0)
          }}
        />
      )}
      {month && (
        <MonthReview
          records={records}
          current={current}
          prev={prev}
          rows={rows}
          select={select}
          go={(day) => {
            setView({ unit: 'month', anchor: day, offset: 0, fromReport: view.fromReport })
            window.scrollTo(0, 0)
          }}
        />
      )}
      {unit === 'day' && (
        <div className="between wrap">
          <button className="link" onClick={() => setView(origin)}>
            <ChevronLeft />
            {'返回' + units[origin.unit] + '报'}
          </button>
          <button className="btn" onClick={() => visit('journal')}>
            <BookOpen />
            {current.written
              ? '查看日记'
              : current.drafts
                ? '继续写日记'
                : date < today
                  ? '补写日记'
                  : '写日记'}
          </button>
        </div>
      )}
      <div className="sys-grid report-breakdown">
        <section className="card stack">
          <div className="between">
            <h2>
              <BarChart3 />
              时间分配
            </h2>
            {hasTime && (
              <button className="link" onClick={() => group(!byProject)}>
                按{byProject ? '领域' : '项目'}
              </button>
            )}
          </div>
          {(hasTime || current.time.planned > 0) && (
            <small>
              本地计划 {duration(current.time.planned)} · 计划外 {duration(current.time.unplanned)}
            </small>
          )}
          {!hasTime && !current.time.planned && <small>这段时间还没有计划或用时记录</small>}
          <Bars rows={byProject ? current.projects : current.areas} format={duration} />
          {unit !== 'quarter' && (
            <button className="link" onClick={() => visit('time')}>
              {annual ? '查看 ' + Number(date.slice(5, 7)) + ' 月时间记录' : '查看时间记录'}
            </button>
          )}
        </section>
        {(hasMoney || !month) && (
          <section className="card stack">
            <h2>
              <Wallet />
              分类净支出
            </h2>
            {hasMoney && (
              <small>
                收入 {yuan(current.ledger.income)} · 结余 {yuan(current.ledger.balance)}
              </small>
            )}
            {!hasMoney && <small>这段时间还没有收支记录</small>}
            <Bars rows={current.categories.map((c) => [c.name, c.amount])} format={yuan} />
            {unit === 'day' ? (
              <button className="link" onClick={() => visit('money')}>
                核对当天账目
              </button>
            ) : (
              !month &&
              unit !== 'quarter' && (
                <button className="link" onClick={() => visit('money')}>
                  {annual ? '查看 ' + Number(date.slice(5, 7)) + ' 月账本' : '查看账本'}
                </button>
              )
            )}
          </section>
        )}
        {(current.habits.length > 0 || current.goals.length > 0) && (
          <section className="card stack">
            <h2>
              <Target />
              目标与习惯
            </h2>
            {current.goals.map((g) => (
              <button className="between" key={g.id} onClick={() => visit('goals', date, g.id)}>
                {g.title}
                <b>{g.progress.label}</b>
              </button>
            ))}
            {!!current.habits.length && (
              <Bars
                key={unit + range.start}
                restore={view.habitId}
                rows={current.habits.map((h) => [
                  h.title,
                  h.count,
                  {
                    id: h.id,
                    latest: h.latest,
                    note: [h.group, h.archived && '已归档'].filter(Boolean).join(' · '),
                    open: () => visit('habits', h.latest, h.id),
                  },
                ])}
                format={(v) => v + ' 天'}
              />
            )}
          </section>
        )}
        {current.pending.length > 0 && (
          <section className="card stack">
            <h2>
              <CircleDashed />
              未完成事项 · {current.pending.length}
            </h2>
            <div className="review-list" key={range.start + unit}>
              {current.pending.map((t) => (
                <button
                  className="between sys-line"
                  key={t.id}
                  onClick={() => open({ mode: 'task', task: t })}
                >
                  <span className="ellipsis">{t.title}</span>
                  <small>{t.planned_date}</small>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
      <small className="muted row wrap report-stamp">
        <span>数据截止 {stamp.slice(0, 16).replace('T', ' ')}</span>
        {!incomplete && <span>对比 {rangeName(prev.range)}</span>}
        <span>记录按上海时间统计。</span>
      </small>
      {!!rows.length && <SavedReports rows={rows} select={select} />}
      {pick && (
        <Modal title={pick.title} onClose={() => select('')}>
          <div className="sys-page stack">
            <pre>{pick.body}</pre>
            {(pick.quarterly || pick.title.startsWith('年报 · ')) && (
              <button
                className="link"
                onClick={() => {
                  select('')
                  choose(pick.quarterly ? 'quarter' : 'year', pick.date)
                  window.scrollTo(0, 0)
                }}
              >
                {pick.quarterly ? '查看该季最新数据' : '查看该年最新数据'}
              </button>
            )}
            <button
              className="btn"
              onClick={() =>
                run(async () => {
                  await exportText('LifeOS-' + pick.date + '.md', pick.body)
                })
              }
            >
              导出此报告
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
