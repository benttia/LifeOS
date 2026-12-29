import { useState, type RefObject } from 'react'
import {
  BookOpen,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock3,
  List,
  Wallet,
} from 'lucide-react'
import { useLife } from '../life'
import { dayName, duration, md } from '../model'
import { reviewableAgenda } from '../daily/rules'
import type { MonthDay } from './insights'
import './week.css'

export type OverviewMode = { details: boolean; filter: string }
type OverviewProps = {
  mode?: OverviewMode
  onMode: (mode: OverviewMode) => void
  listRef: RefObject<HTMLDivElement | null>
  previousWeek?: { label: string; open: () => void }
  days: MonthDay[]
  selected: string
  show: (day: string) => void
  audit?: (date: string) => void
}

function describe(d: MonthDay, today: string, missing: number) {
  const future = d.date > today
  const time = d.minutes === null ? (future ? '—' : '未记时间') : duration(d.minutes)
  const progress = d.tasks ? d.done + '/' + d.tasks : '—'
  const entries = !d.count && future ? '—' : d.count + ' 笔'
  const journal = d.journal === 'completed' ? '已写' : d.journal ? '草稿' : future ? '—' : '未写'
  const extra = missing ? missing + ' 项计划待补记' : ''
  const reminder = () => {
    if (extra) return '待补时间'
    if (d.review === '有变更') return '账目有变更'
    if (!future && d.done < d.tasks) return '事项未完'
    if (d.journal === 'draft') return '日记草稿'
    if (d.review === '待核对') return '账目待核对'
    return ''
  }
  const description = [
    time,
    d.tasks ? '事项 ' + progress : '无事项',
    entries,
    d.review,
    journal === '未写' ? '未写日记' : journal === '—' ? '' : '日记' + journal,
    extra,
  ]
    .filter((v) => v && v !== '—' && v !== '未到期')
    .join(' · ')
  return {
    ...d,
    future,
    time,
    progress,
    entries,
    journalLabel: journal,
    extra,
    description,
    reminder: reminder(),
    weekday: dayName(d.date).replace('星期', '周'),
    unfinished: !future && d.done < d.tasks,
    draft: !future && d.journal === 'draft',
  }
}

export function PeriodOverview({
  days,
  selected,
  show,
  audit,
  mode,
  onMode,
  listRef,
  previousWeek,
}: OverviewProps) {
  const { clock, records } = useLife()
  const today = clock.slice(0, 10)
  const { filter, details } = mode ?? { filter: '', details: false }
  const setFilter = (filter: string) => onMode({ details, filter })
  const [hover, preview] = useState('')
  const [focus, focusDay] = useState('')
  const rows = days.map((d) =>
    describe(d, today, d.missing.filter((a) => reviewableAgenda(a, records, clock)).length),
  )
  const checked = rows.filter((d) => d.review === '已核对').length
  const changed = rows.filter((d) => d.review === '有变更').length
  const pending = rows.filter((d) => d.review === '有变更' || d.review === '待核对')
  const auditDay = pending.find((d) => d.review === '有变更')?.date ?? pending[0]?.date ?? selected
  const groups = [
    { label: '计划待补', icon: Clock3, days: rows.filter((d) => d.extra) },
    { label: '事项未完', icon: ClipboardList, days: rows.filter((d) => d.unfinished) },
    { label: '日记草稿', icon: BookOpen, days: rows.filter((d) => d.draft) },
    { label: '账目待核对', icon: Wallet, days: pending },
  ]
  const reminders = groups.filter((g) => g.days.length)
  const filters = [
    ...groups,
    { label: '未写日记', days: rows.filter((d) => d.date < today && !d.journal) },
    { label: '未记账', days: rows.filter((d) => d.date < today && d.review === '未记账') },
  ]
  const active = filters.find((g) => g.label === filter)
  const list = active?.days || rows
  const peek = list.find((d) => d.date === (hover || focus))
  const monthly = !!audit
  const label = monthly ? '月度概览' : '一周概览'
  return (
    <section
      className={'card period-overview ' + (monthly ? 'report-month' : 'report-week')}
      aria-label={label}
    >
      <header className="between wrap">
        <h2>
          <CalendarCheck />
          {label}
        </h2>
        <div className="row wrap">
          {previousWeek && !details && (
            <button className="link" onClick={previousWeek.open} title={previousWeek.label}>
              查看上周记录 <ChevronRight size={14} />
            </button>
          )}
          {details && (
            <select
              className="period-filter"
              aria-label="筛选逐日明细"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">全部日期</option>
              {filters
                .filter((g) => g.days.length || g.label === filter)
                .map((g) => (
                  <option key={g.label} value={g.label}>
                    {g.label} · {g.days.length} 天
                  </option>
                ))}
            </select>
          )}
          {details && audit && (
            <button className="link" onClick={() => audit(auditDay)}>
              月末对账
            </button>
          )}
          {active && (
            <button className="link" onClick={() => setFilter('')}>
              查看全部日期
            </button>
          )}
          <button
            className="link"
            aria-expanded={details}
            onClick={() => {
              onMode({ filter, details: !details })
              preview('')
              focusDay('')
            }}
          >
            {details ? <CalendarDays size={15} /> : <List size={15} />}
            {details ? '返回概览' : '逐日明细'}
          </button>
        </div>
      </header>
      {active && list.length === 0 ? (
        <p className="month-clear" role="status">
          <CheckCircle2 size={19} />「{filter}」已全部处理完
        </p>
      ) : details ? (
        <div className="period-list" ref={listRef} key={filter} role="group" aria-label="逐日明细">
          <div className="period-line period-labels">
            <span>日期</span>
            <span>实际投入</span>
            <span>事项完成</span>
            <span>流水</span>
            <span>核对状态</span>
            <span>日记</span>
          </div>
          {list.map((d) => (
            <button
              className="period-line"
              key={d.date}
              aria-label={'查看 ' + d.date + ' 日报'}
              aria-describedby={'summary-' + d.date}
              onClick={() => show(d.date)}
            >
              <b>
                {md(d.date)} {d.weekday}
              </b>
              <span>
                {d.minutes === null ? '—' : d.time}
                {d.extra && <em>{d.extra}</em>}
              </span>
              <span className={d.unfinished ? 'period-warn' : ''}>{d.progress}</span>
              <span>{d.entries}</span>
              <span className={d.review === '有变更' ? 'period-warn' : ''}>{d.review}</span>
              <span className={d.draft ? 'period-warn' : ''}>{d.journalLabel}</span>
              <span hidden id={'summary-' + d.date}>
                {d.description}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className={monthly ? 'month-layout' : 'week-layout'}>
          <div className="period-dates">
            <div className="period-grid">
              {monthly && ['一', '二', '三', '四', '五', '六', '日'].map((n) => <small key={n}>周{n}</small>)}
              {rows.map((d, i) => {
                const number = Number(d.date.slice(-2))
                const style =
                  monthly && i === 0 ? { gridColumnStart: new Date(d.date).getUTCDay() || 7 } : undefined
                if (active && !list.includes(d))
                  return (
                    <span className="period-skip" key={d.date} style={style} aria-hidden="true">
                      {number}
                    </span>
                  )
                return (
                  <button
                    key={d.date}
                    className="period-day"
                    aria-label={'查看 ' + d.date + ' 日报'}
                    aria-describedby={'summary-' + d.date}
                    data-selected={!monthly && d.date === selected}
                    data-future={d.future}
                    data-match={!!active}
                    aria-current={d.date === today ? 'date' : undefined}
                    style={style}
                    onMouseEnter={() => preview(d.date)}
                    onMouseLeave={() => preview('')}
                    onFocus={() => focusDay(d.date)}
                    onBlur={() => focusDay('')}
                    onClick={() => show(d.date)}
                  >
                    {monthly ? (
                      <b>{number}</b>
                    ) : (
                      <>
                        <b>{d.date === today ? '今天' : d.weekday}</b>
                        <span>{md(d.date)}</span>
                        <small className={d.reminder ? 'period-warn' : ''}>
                          {d.reminder || (d.minutes !== null ? d.time : '')}
                        </small>
                      </>
                    )}
                    <span id={'summary-' + d.date} hidden>
                      {d.description}
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="period-preview" aria-hidden="true">
              {peek ? (
                <>
                  <b>{md(peek.date)}</b>
                  {peek.description}
                </>
              ) : active ? (
                active.label + ' · 点击高亮日期查看日报'
              ) : (
                '点击日期查看日报'
              )}
            </p>
          </div>
          {audit && (
            <div className="month-actions">
              <div className="between">
                <h3>待处理</h3>
                {!!reminders.length && <small>选择一项定位日期</small>}
              </div>
              <div role="group" aria-label="按日期筛选">
                {reminders.map(({ label, icon: Icon, days }) => (
                  <button
                    key={label}
                    aria-label={label + ' ' + days.length + ' 天'}
                    aria-pressed={label === active?.label}
                    onClick={() => setFilter(label === active?.label ? '' : label)}
                  >
                    <Icon size={16} />
                    <span>{label}</span>
                    {label === '账目待核对' && changed > 0 && (
                      <small className="period-warn">含 {changed} 天变更</small>
                    )}
                    <b>{days.length} 天</b>
                    <ChevronRight size={15} />
                  </button>
                ))}
                {!reminders.length && (
                  <p className="month-clear">
                    <CheckCircle2 size={19} />
                    本月暂无待处理记录
                  </p>
                )}
              </div>
              <footer className="between">
                <small>已核对 {checked} 天</small>
                <button className="link" onClick={() => audit(auditDay)}>
                  月末对账
                  <ChevronRight size={15} />
                </button>
              </footer>
            </div>
          )}
        </div>
      )}
      {details && !!list.length && (
        <small>
          事项按计划日统计，点击一行查看日报。{active && '当前仅显示「' + active.label + '」日期。'}
        </small>
      )}
    </section>
  )
}
