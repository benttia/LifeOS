import { useMemo, useState } from 'react'
import { FileText, ChevronRight } from 'lucide-react'
import { active, duration, moveMonth, period, type Report, type SavedPlan, type Entry } from '../model'
import { useLife } from '../life'
import { digest, reportPeriod, units, type Digest } from './insights'
import { yuan } from '../money/finance'
import { changes, latestMonth, savedFigures, savedPlan, snapshot } from './reportArchive'

type PickReport = (id: string) => void
export function SavedReports({ rows, select }: { rows: Report[]; select: PickReport }) {
  const [type, setType] = useState('')
  const [month, setMonth] = useState('')
  const quarterly = type === '季报'
  const annual = type === '年报'
  const scope = annual ? '年份' : quarterly ? '季度' : '月份'
  const matching = type ? rows.filter((r) => r.title.startsWith(type + ' · ')) : rows
  const periodKey = (r: Report) =>
    annual ? r.date.slice(0, 4) : quarterly ? reportPeriod(r.date, 'quarter').start : r.date.slice(0, 7)
  const months = [...new Set((quarterly || annual ? matching : rows).map(periodKey))].sort().reverse()
  const filtered = matching.filter((r) => !month || periodKey(r) === month)
  return (
    <details className="card saved-reports">
      <summary>
        <FileText size={16} /> 已保存的回顾 · {rows.length}
      </summary>
      <div className="row wrap review-filters">
        <select
          aria-label="已存报告类型"
          value={type}
          onChange={(e) => {
            setType(e.target.value)
            if (quarterly !== (e.target.value === '季报') || annual !== (e.target.value === '年报'))
              setMonth('')
          }}
        >
          <option value="">全部类型</option>
          {Object.values(units).map((u) => (
            <option key={u}>{u}报</option>
          ))}
        </select>
        <select aria-label={'已存报告' + scope} value={month} onChange={(e) => setMonth(e.target.value)}>
          <option value="">{'全部' + scope}</option>
          {months.map((m) => (
            <option key={m} value={m}>
              {quarterly ? m.slice(0, 4) + ' 年第 ' + Math.ceil(Number(m.slice(5, 7)) / 3) + ' 季度' : m}
            </option>
          ))}
        </select>
        <small>{filtered.length} 份 · 按报告所属日期筛选</small>
      </div>
      <div className="review-list" key={type + month}>
        {!filtered.length && <small>没有符合条件的报告</small>}
        {filtered.map((r) => (
          <button className="between sys-line" key={r.id} onClick={() => select(r.id)}>
            <b>{r.title}</b>
            <small>
              {snapshot(r) && '第 ' + snapshot(r)?.version + ' 份 · '}
              {r.updated_at.slice(0, 16).replace('T', ' ')}
            </small>
          </button>
        ))}
      </div>
    </details>
  )
}

type Props = {
  records: Entry[]
  current: Digest
  prev: Digest
  rows: Report[]
  select: PickReport
  go: (date: string) => void
}
export function MonthReview({ records, current, prev, rows, select, go }: Props) {
  const [expanded, expand] = useState(false)
  const latest = latestMonth(rows, current.range.start)
  const previousPlan = savedPlan(latestMonth(rows, prev.range.start))
  const delta = changes(latest, current.ledger)
  const earlier = useMemo(
    () => (expanded ? digest(records, period(moveMonth(current.range.start, -2), 'month')) : undefined),
    [expanded, records, current.range.start],
  )
  return (
    <section className="card month-review" aria-label="跨月复盘">
      <div className="between wrap">
        <button className="link" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          <ChevronRight size={15} />
          近三个月对比
        </button>
        {latest && (
          <div className="row wrap">
            {delta.length > 0 && <small className="period-warn">比已存月报{delta.join(' · ')}</small>}
            <button className="link" onClick={() => select(latest.id)}>
              查看已存月报
            </button>
          </div>
        )}
      </div>
      {previousPlan && <FollowUp plan={previousPlan} />}
      {earlier && (
        <>
          <div className="review-months" role="group" aria-label="近三个月对比">
            <div>
              <small>月份</small>
              <small>实际投入</small>
              <small>完成事项</small>
              <small>日记完成</small>
              <small>净支出</small>
              <small>对比已存月报</small>
            </div>
            {[earlier, prev, current].map((view) => {
              const key = view.range.start.slice(0, 7),
                saved = latestMonth(rows, view.range.start)
              const diff = changes(saved, view.ledger)
              return (
                <button
                  key={key}
                  aria-label={'查看 ' + key + ' 月报'}
                  aria-current={view === current ? 'date' : undefined}
                  disabled={view === current}
                  onClick={() => go(view.range.start)}
                >
                  <b>{key}</b>
                  <span>{view.time.rows.some((r) => !r.invalid) ? duration(view.time.actual) : '—'}</span>
                  <span>{view.task.length ? view.done + ' / ' + view.task.length : '—'}</span>
                  <span>{view.written} 篇</span>
                  <span>{view.ledger.count ? yuan(view.ledger.net) : '—'}</span>
                  <span className={diff.length ? 'period-warn' : ''}>
                    {diff.length
                      ? diff.map((item) => <span key={item}>{item}</span>)
                      : !saved
                        ? '未保存'
                        : savedFigures(saved)
                          ? '收支与笔数一致'
                          : '无可比数据'}
                  </span>
                </button>
              )
            })}
          </div>
          <small>按所选月和前两个月统计。点月份查看当月，差额与该月最近保存的报告比较。</small>
        </>
      )}
    </section>
  )
}

export function FollowUp({ plan: previousPlan, label = '上月计划' }: { plan: SavedPlan; label?: string }) {
  const { records, open } = useLife()
  const task = previousPlan?.task_id
    ? active(records, 'task').find((t) => t.id === previousPlan.task_id)
    : undefined
  const status = task
    ? task.status === 'completed'
      ? '已完成'
      : task.status === 'cancelled'
        ? '已取消'
        : task.planned_date
          ? '计划于 ' + task.planned_date
          : '在收件箱'
    : previousPlan?.task_id
      ? '任务已移除'
      : previousPlan?.day
        ? '原计划日 ' + previousPlan.day
        : ''
  return (
    <div className="review-follow">
      <small>{label}</small>
      {task ? (
        <button className="link" onClick={() => open({ mode: 'task', task })}>
          {task.title}
        </button>
      ) : (
        <span>{previousPlan.text}</span>
      )}
      <small>{status}</small>
    </div>
  )
}
