import { ChevronRight, CalendarDays } from 'lucide-react'
import { moveMonth, type Report } from '../model'
import { FollowUp } from './MonthReview'
import { changes, latestQuarter, latestYear, savedPlan } from './reportArchive'
import type { Digest } from './insights'
import { quarterName, type ReviewPeriods } from './reviewPeriods'

interface Props {
  yearActions?: React.ReactNode
  parts: ReviewPeriods
  rows: Report[]
  current: Digest
  latest?: Report
  incomplete: boolean
  go: (unit: 'month' | 'quarter', day: string, filter?: string) => void
  audit: (day: string) => void
  select: (id: string) => void
}
export function PeriodReview({
  yearActions,
  parts,
  rows,
  current,
  latest,
  incomplete,
  go,
  audit,
  select,
}: Props) {
  const annual = parts.length === 4
  const start = current.range.start
  const previous = savedPlan(
    annual ? latestYear(rows, moveMonth(start, -12)) : latestQuarter(rows, moveMonth(start, -3)),
  )
  const unit = annual ? '年' : '季'
  const detail = annual ? 'quarter' : 'month'
  const delta = changes(latest, current.ledger)
  const pending = parts.reduce((total, m) => total + m.count, 0)
  return (
    <section className={'card quarter-review' + (annual ? ' year-review' : '')} aria-label={unit + '度概览'}>
      <header className="between wrap">
        <h2>
          <CalendarDays />
          {annual ? start.slice(0, 4) + ' 年度回顾' : quarterName(start)}
        </h2>
        <div className="row wrap">
          {pending > 0 && <small className="period-warn">账目待核对 {pending} 天</small>}
          <small>有效流水 {current.ledger.count} 笔</small>
          {yearActions}
          {annual && (
            <select
              className="year-month"
              value=""
              aria-label="直达月报"
              onChange={(e) => {
                if (e.target.value) go('month', e.target.value)
              }}
            >
              <option value="">直达月报</option>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={moveMonth(start, i)}>
                  {i + 1} 月
                </option>
              ))}
            </select>
          )}
          {latest && (
            <button className="link" onClick={() => select(latest.id)}>
              查看已存{unit}报
            </button>
          )}
        </div>
      </header>
      {delta.length > 0 && (
        <small className="period-warn">
          比已存{unit}报{delta.join(' · ')}
        </small>
      )}
      <div className="quarter-table">
        <div>
          <small>{annual ? '季度' : '月份'}</small>
          <small>实际投入</small>
          <small>完成事项</small>
          <small>日记完成</small>
          <small>净支出</small>
          <small>账目</small>
        </div>
        {parts.map((m) => (
          <div key={m.key}>
            <button
              aria-label={'查看 ' + m.key + (annual ? ' 季报' : ' 月报')}
              className="link"
              onClick={() => go(detail, m.start)}
            >
              {m.label}
              <ChevronRight size={14} />
            </button>
            <span>{m.time}</span>
            {m.pendingTasks ? (
              <button
                className="link"
                aria-label={m.key + ' 未完成事项 ' + m.pendingTasks + ' 件'}
                onClick={() => go('month', m.firstTask || m.start, '事项未完')}
              >
                {m.tasks}
              </button>
            ) : (
              <span>{m.tasks}</span>
            )}
            <span>
              {m.view.written} 篇
              {m.drafts > 0 && (
                <button
                  className="link"
                  aria-label={m.key + ' 日记草稿 ' + m.drafts + ' 篇'}
                  onClick={() => go('month', m.firstDraft || m.start, '日记草稿')}
                >
                  草稿 {m.drafts}
                </button>
              )}
            </span>
            <span>{m.net}</span>
            {m.first ? (
              <button
                className="link period-warn"
                aria-label={'核对 ' + m.key + ' 账目'}
                onClick={() => audit(m.first)}
              >
                {m.auditLabel}
              </button>
            ) : (
              <span>{m.auditLabel}</span>
            )}
            {m.differences.length > 0 && (
              <button className="link quarter-delta" onClick={() => go(detail, m.start)}>
                比已存{annual ? '季' : '月'}报{m.differences.join(' · ')}
                <ChevronRight size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
      {annual && <small>点季度查看季报。点未完成事项或草稿可定位到最早待处理的月份。</small>}
      {incomplete && (
        <small>
          本{unit}度尚未结束，统计包含已录入的本{unit}安排，暂不与完整上{unit}比较。
        </small>
      )}
      {previous && <FollowUp plan={previous} label={annual ? '上年计划' : '上季计划'} />}
    </section>
  )
}
