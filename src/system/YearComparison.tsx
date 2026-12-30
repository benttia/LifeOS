import { projectSchedule, virtualRecord } from '../daily/schedule'
import { bookName, currentBook } from '../money/books'
import { useMemo } from 'react'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { useAction } from '../ui'
import { exportText, useLife } from '../life'
import { now, type Report, type Entry, type Settings } from '../model'
import { compareNote, compareYears, comparisonText, measures, type CompareChoice } from './yearCompare'
import './yearCompare.css'

type Props = {
  records: Entry[]
  settings: Settings
  years: string[]
  choice: CompareChoice
  reports: Report[]
  change: (next: CompareChoice) => void
  back: () => void
  go: (unit: 'month' | 'year', day: string) => void
  audit: (day: string, endDay: string) => void
}
export function YearComparison({
  records,
  settings,
  years,
  choice,
  reports,
  change,
  back,
  go,
  audit,
}: Props) {
  const { clock } = useLife()
  const ledger = bookName(settings, currentBook(settings))
  const today = clock.slice(0, 10)
  const { year, base, metric = 'net' } = choice
  const { busy, error, run } = useAction()
  const pair = useMemo(() => {
    const actual = records.filter((r) => !virtualRecord(r))
    const yearRows = (y: string) =>
      projectSchedule(actual, y + '-01-01', { start: y + '-01-01', end: Number(y) + 1 + '-01-01' })
    const selected = new Map([...yearRows(base), ...yearRows(year)].map((r) => [r.id, r]))
    return compareYears([...selected.values()], reports, settings.reviewedLedgerDates, today, year, base)
  }, [records, reports, settings.reviewedLedgerDates, today, year, base])
  const { older, newer, totals, partial } = pair
  const options = (years: string[]) =>
    years.map((y) => (
      <option key={y} value={y}>
        {y} 年
      </option>
    ))
  const headers = (
    <>
      <th>{base} 年</th>
      <th>{year} 年</th>
      <th>变化</th>
    </>
  )
  const monthly = pair.months(metric)
  const peak = Math.max(...monthly.map((m) => m.magnitude ?? 0))
  const largest = peak > 0 ? monthly.filter((m) => m.magnitude === peak) : []
  const detailLink = (date: string, value: string) => (
    <button
      className="link"
      aria-label={'查看 ' + date.slice(0, 7) + ' 月报'}
      onClick={() => go('month', date)}
    >
      {value}
    </button>
  )
  return (
    <section className="sys-page stack year-compare" aria-label="年度对比">
      <div className="between wrap">
        <button className="link" onClick={back}>
          <ChevronLeft />
          返回年报
        </button>
        <span className="badge">财务范围 · {ledger}</span>
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await exportText(
                'LifeOS-年度对比-' + year + '-' + base + '.md',
                '账本 · ' + ledger + '\n\n' + comparisonText(pair, now()),
              )
            })
          }
        >
          <Download />
          导出年度对比
        </button>
      </div>
      {error}
      <div className="card compare-head stack">
        <div className="between wrap">
          <h2>{partial ? '年初至今 · 同期对比' : '年度对比'}</h2>
          <div className="row wrap">
            <select
              aria-label="对比年份"
              value={year}
              onChange={(e) => {
                const next = e.target.value
                change({ ...choice, year: next, base: base < next ? base : years.find((y) => y < next)! })
              }}
            >
              {options(years.slice(0, -1))}
            </select>
            <small>对比</small>
            <select
              aria-label="参照年份"
              value={base}
              onChange={(e) => change({ ...choice, base: e.target.value })}
            >
              {options(years.filter((y) => y < year))}
            </select>
          </div>
        </div>
        <div className="compare-years">
          {[older, newer].map((y) => (
            <div key={y.year}>
              <div className="between wrap">
                <button
                  className="link"
                  aria-label={'查看 ' + y.year + ' 年报'}
                  onClick={() => go('year', y.year + '-01-01')}
                >
                  {y.days}
                  <ChevronRight size={14} />
                </button>
                {y.audit.first ? (
                  <button
                    className="link period-warn"
                    aria-label={'核对 ' + y.year + ' 年账目'}
                    onClick={() => audit(y.audit.first!, y.endDay)}
                  >
                    {y.audit.auditLabel}
                  </button>
                ) : (
                  <small>{y.audit.auditLabel}</small>
                )}
              </div>
              {y.archived && <small>{y.archived}</small>}
            </div>
          ))}
        </div>
      </div>
      <div className="compare-columns">
        <div className="card">
          <h2>整体变化</h2>
          <table aria-label="年度指标">
            <thead>
              <tr>
                <th>指标</th>
                {headers}
              </tr>
            </thead>
            <tbody>
              {totals.map((m) => (
                <tr key={m.key} data-selected={m.key === metric}>
                  <th scope="row">
                    <button
                      className="link"
                      aria-pressed={m.key === metric}
                      onClick={() => change({ ...choice, metric: m.key })}
                    >
                      {measures[m.key]}
                      <ChevronRight size={13} />
                    </button>
                  </th>
                  <td>{m.left}</td>
                  <td>{m.right}</td>
                  <td>{m.diff}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {largest.length === 1 && (
            <button className="link compare-peak" onClick={() => go('month', largest[0].rightDate)}>
              差额最大 · {largest[0].label}，{measures[metric]}
              {largest[0].diff}
              <ChevronRight size={14} />
            </button>
          )}
          <small>点指标看各月变化。{compareNote}</small>
        </div>
        <div className="card">
          <h2>{measures[metric]} · 逐月对比</h2>
          <table aria-label="逐月对比">
            <thead>
              <tr>
                <th>月份</th>
                {headers}
              </tr>
            </thead>
            <tbody>
              {monthly.map((m) => (
                <tr key={m.label} data-selected={largest.length === 1 && largest[0] === m}>
                  <th scope="row">{m.label}</th>
                  <td>{detailLink(m.leftDate, m.left)}</td>
                  <td>{detailLink(m.rightDate, m.right)}</td>
                  <td>{m.diff}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <small>点任一月份的数值查看完整月报。{partial ? '对比截至上方日期，月报含整月安排。' : ''}</small>
        </div>
      </div>
    </section>
  )
}
