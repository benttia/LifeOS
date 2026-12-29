import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, CalendarCheck, Check, ChevronRight, Circle, CircleAlert, Plus } from 'lucide-react'
import { ledgerKey } from '../daily/journal'
import { useLife } from '../life'
import { addDays, hm, md, now, shanghai, today, type Transaction } from '../model'
import { useAction } from '../ui'
import { MoneyEditor, type MoneyProps } from './editor'
import { occurredDay, posted, repayment, totals, types, yuan, type Range } from './finance'
import { displayAccount } from './household'
import { otherAuditMonths, reviewState } from './audit'
import './audit.css'

type Props = {
  money: MoneyProps
  current: Transaction[]
  range: Range
  auditRange?: Range
  clearRange: () => void
  returnDay?: string
  yearOnly: boolean
  limitToYear: (year: string) => void
  changesOnly: boolean
  limitToChanges: (value: boolean) => void
  jump: (day: string, from: string) => void
}

const monthName = (month: string) => month.slice(0, 4) + '年' + Number(month.slice(5, 7)) + '月'

function Mark({ state }: { state: ReturnType<typeof reviewState> }) {
  if (state === '未到期') return null
  const Icon = state === '已核对' ? Check : state === '有变更' ? CircleAlert : Circle
  return <Icon className="m-audit-mark" data-state={state} aria-hidden="true" />
}

export function MonthAudit({
  auditRange,
  clearRange,
  money,
  current,
  range,
  returnDay,
  jump,
  yearOnly,
  limitToYear,
  changesOnly,
  limitToChanges,
}: Props) {
  const { date, settings, onEdit, onDate: select } = money
  const { save, busy: saving } = useLife()
  const action = useAction()
  const busy = action.busy || saving
  const stamp = today()
  const since = auditRange?.start || ''
  const cutoff = auditRange && auditRange.end < stamp ? auditRange.end : stamp
  const inScope = (day: string) => day >= since && day <= cutoff
  const [expandedDay, expand] = useState('')
  const [advanceFrom, advanceAfterSave] = useState('')
  const [adding, add] = useState(false)
  const reviewed = settings.reviewedLedgerDates
  const year = range.start.slice(0, 4)
  const allOthers = useMemo(
    () => otherAuditMonths(money.records, reviewed, range.start.slice(0, 7), cutoff, since),
    [money.records, reviewed, range.start, cutoff, since],
  )
  const outside = allOthers.reduce((n, m) => (m.month.startsWith(year) ? n : n + m.count), 0)
  const scoped = yearOnly ? allOthers.filter((m) => m.month.startsWith(year)) : allOthers
  const others = changesOnly ? scoped.filter((m) => m.changed) : scoped
  const otherDays = scoped.reduce((total, item) => total + item.count, 0)
  const otherChanges = scoped.reduce((total, item) => total + item.changed, 0)
  const days = useMemo(() => {
    const byDay = new Map<string, Transaction[]>()
    for (const t of current) {
      const key = occurredDay(t)
      const rows = byDay.get(key)
      if (rows) rows.push(t)
      else byDay.set(key, [t])
    }
    const result = []
    for (let day = range.start; day <= range.end && result.length < 31; day = addDays(day, 1)) {
      const all = byDay.get(day) || []
      const rows = all.filter(posted).sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at))
      const state = reviewState(rows, reviewed, day, stamp)
      result.push({ day, rows, state, voided: all.length - rows.length } as const)
    }
    return result
  }, [current, range.start, range.end, reviewed, stamp])
  const currentDay = days.find((d) => d.day === date) || days[0]
  const { day, rows, state, voided } = currentDay
  const summary = totals(rows)
  const available = days.filter((d) => inScope(d.day))
  const checked = available.filter((d) => d.state === '已核对').length
  const changed = available.filter((d) => d.state === '有变更').length
  const blank = available.filter((d) => d.state === '未记账').length
  // Only recorded days and explicitly confirmed zero days enter the progress total.
  // A voided last entry can also need review, even though its day now has no rows.
  const tracked = available.length - blank
  const counts = { 待核对: tracked - checked - changed, 有变更: changed, 未记账: blank }
  const yearPending = tracked - checked + otherDays - (yearOnly ? 0 : outside)
  const changedDays = changed + otherChanges
  const pendingDays = counts.待核对 + otherDays - otherChanges
  const complete = tracked > 0 && checked === tracked
  const outstanding = available.filter(
    (d) => (d.state === '有变更' || (!changesOnly && d.state === '待核对')) && d.day !== day,
  )
  // Stay in this month until finished. Recheck changed dates before first-time reviews.
  const priority = outstanding.some((d) => d.state === '有变更') ? '有变更' : '待核对'
  const next =
    outstanding.find((d) => d.day > day && d.state === priority) ||
    outstanding.find((d) => d.state === priority)
  const following =
    next ?? (others[0] && { day: others[0].first, state: others[0].changed ? '有变更' : '待核对' })
  const canContinue =
    following &&
    inScope(day) &&
    rows.length > 0 &&
    (state === '有变更' || (!changesOnly && state === '待核对'))
  function toggleChanges() {
    limitToChanges(!changesOnly)
    if (changesOnly || state === '有变更') return
    // Each month's first date already prioritizes changed days. Jump without confirming anything.
    if (next?.state === '有变更') select(next.day)
    else {
      const target = scoped.find((m) => m.changed)
      if (target) jump(target.first, day)
    }
  }
  // A conflict can finish by accepting the external data instead of the confirmation.
  // Read back the status before moving, and never confirm the destination.
  useEffect(() => {
    if (!advanceFrom || busy) return
    advanceAfterSave('')
    if (advanceFrom !== day || state !== '已核对' || !following) return
    if (next) select(next.day)
    else jump(following.day, day)
  }, [advanceFrom, busy, day, state, following, next, select, jump])
  const first = (new Date(range.start).getUTCDay() + 6) % 7
  const toggle = (advance = false) =>
    action.run(async () => {
      if (!inScope(day)) return
      const dates = { ...reviewed }
      if (state === '已核对') delete dates[day]
      else dates[day] = ledgerKey(rows)
      await save({ ...settings, reviewedLedgerDates: dates, updated_at: now() })
      if (advance && canContinue) advanceAfterSave(day)
    })
  return (
    <section className="m-audit card" aria-label="月末对账">
      <header className="m-head">
        <div className="row wrap">
          <h2>
            <CalendarCheck /> {monthName(day)}对账 <small title="不受流水筛选影响">全部账户</small>
          </h2>
          <span className="m-audit-progress" role="status">
            {tracked > 0 ? (
              <>
                <Mark state="已核对" />
                已核对 {checked} / {tracked} 天
              </>
            ) : available.length ? (
              '本月暂无待核对账目'
            ) : (
              '本月尚未到期'
            )}
          </span>
        </div>
        <div className="row wrap">
          {returnDay && (
            <button className="link" disabled={busy} onClick={() => jump(returnDay, day)}>
              <ArrowLeft size={15} /> 返回{monthName(returnDay)}
            </button>
          )}
          {((outside > 0 && yearPending > 0) || yearOnly) && (
            <button className="btn" disabled={busy} onClick={() => limitToYear(yearOnly ? '' : year)}>
              {yearOnly ? '查看全部年份' : '只核对 ' + year + ' 年'}
            </button>
          )}
          {(changesOnly || changedDays > 0) && (
            <button className="btn" disabled={busy} onClick={toggleChanges}>
              {changesOnly ? '查看全部待核对日' : '只复核变更'}
            </button>
          )}
          {others.length > 0 && (
            <select
              className="m-audit-other"
              aria-label="其他月份待核对"
              disabled={busy}
              value=""
              onChange={(e) => {
                const item = others.find((m) => m.month === e.target.value)
                if (item) jump(item.first, day)
              }}
            >
              <option value="" disabled>
                其他月份 · {changesOnly ? otherChanges + ' 天变更' : otherDays + ' 天待核对'}
                {!changesOnly && otherChanges > 0 ? '（含 ' + otherChanges + ' 天变更）' : ''}
              </option>
              {others.map(({ month, count, changed }) => (
                <option key={month} value={month}>
                  {monthName(month)} · {changesOnly ? changed + ' 天变更' : '待核对 ' + count + ' 天'}
                  {!changesOnly && changed ? '（含 ' + changed + ' 天变更）' : ''}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>
      {auditRange && (
        <div className="m-audit-year muted row wrap">
          对比范围 {auditRange.start} 至 {auditRange.end}
          <button className="link" disabled={busy} onClick={clearRange}>
            解除范围限制
          </button>
        </div>
      )}
      {changesOnly ? (
        <div className="m-audit-year muted" role="status">
          {auditRange ? '对比范围内' : yearOnly ? year + ' 年' : '全部年份'} ·{' '}
          {changedDays ? '只复核变更，剩余 ' + changedDays + ' 天' : '变更已复核'}
          {pendingDays > 0 && ' · 另有 ' + pendingDays + ' 天待首次核对'}
          {yearOnly && outside > 0 && ' · 其他年份 ' + outside + ' 天待核对'}
        </div>
      ) : (
        yearOnly && (
          <div className="m-audit-year muted" role="status">
            {yearPending > 0
              ? '仅限 ' + year + ' 年 · ' + yearPending + ' 天待核对'
              : year + ' 年已入账日期均已核对'}
            {outside > 0 && ' · 其他年份 ' + outside + ' 天待核对'}
          </div>
        )
      )}
      <div className="m-audit-grid">
        <div>
          <div className="m-audit-calendar">
            {Array.from('一二三四五六日').map((d) => (
              <span key={d}>周{d}</span>
            ))}
            {days.map(({ day: date, state: status, rows }, i) => (
              <button
                key={date}
                style={!i ? { gridColumnStart: first + 1 } : undefined}
                aria-label={'查看 ' + date + ' 账目'}
                aria-describedby={'audit-' + date}
                aria-pressed={date === day}
                data-state={status}
                disabled={busy || !inScope(date)}
                title={date + ' · ' + rows.length + ' 笔 · ' + status}
                onClick={() => select(date)}
              >
                <b>{Number(date.slice(8))}</b>
                {inScope(date) && <Mark state={status} />}
                <span id={'audit-' + date} hidden>
                  {auditRange && !inScope(date) ? '对比范围外' : status + '，' + rows.length + ' 笔'}
                </span>
              </button>
            ))}
          </div>
          <div className="m-audit-counts">
            {complete ? (
              <span>
                {blank === 0 ? (
                  '已全部核对'
                ) : (
                  <>
                    {available.some((d) => d.rows.length) ? '已有流水均已核对' : '已确认零收支'}，另有 {blank}{' '}
                    天未记账
                  </>
                )}
              </span>
            ) : (
              (Object.keys(counts) as (keyof typeof counts)[]).map(
                (key) =>
                  tracked > 0 &&
                  counts[key] > 0 && (
                    <span key={key}>
                      <Mark state={key} />
                      {key} {counts[key]} 天
                    </span>
                  ),
              )
            )}
            {tracked === 0 && blank > 0 && <span>点击日期可补记或确认零收支</span>}
          </div>
        </div>
        <div className="m-audit-detail">
          <div className="between wrap">
            <div className="row wrap">
              <strong aria-live="polite" aria-atomic="true">
                {year}年{md(day)}{' '}
                <small className={state === '有变更' ? 'danger' : 'muted'}>
                  {' '}
                  · {state} · {rows.length} 笔
                </small>
              </strong>
              {rows.length > 4 && (
                <button
                  className="link"
                  aria-expanded={expandedDay === day}
                  onClick={() => expand(expandedDay === day ? '' : day)}
                >
                  {expandedDay === day ? '收起流水' : '展开全部流水'}
                </button>
              )}
            </div>
            <button className="link" onClick={() => add(true)} disabled={busy || !inScope(day)}>
              <Plus />
              补记当天
            </button>
          </div>
          {!!rows.length && (
            <details className="m-audit-totals">
              <summary>
                <b>净支出 {yuan(summary.net)}</b>
                <span>收入 {yuan(summary.income)}</span>
                <span>
                  明细
                  <ChevronRight size={14} />
                </span>
              </summary>
              <div>
                <span>支出 {yuan(summary.expense)}</span>
                <span>退款 {yuan(summary.refund)}</span>
                {!!summary.transferred && <span>转账 {yuan(summary.transferred)}</span>}
                {!!summary.repaid && <span>还款 {yuan(summary.repaid)}</span>}
              </div>
            </details>
          )}
          <div className="m-audit-items" data-expanded={expandedDay === day} key={day}>
            {rows.map((t) => {
              const title =
                t.name ||
                t.merchant ||
                t.note ||
                t.category_id ||
                (repayment(t) ? '信用卡还款' : types[t.type])
              const account =
                displayAccount(settings, t.account_id) +
                (t.target_account_id ? ' → ' + displayAccount(settings, t.target_account_id) : '')
              const payment = [hm(shanghai(Date.parse(t.occurred_at))), account, t.channel_id]
                .filter(Boolean)
                .join(' · ')
              const detail = [payment, t.category_id, t.merchant, t.project_id, t.note]
                .filter((v) => v && v !== title)
                .join(' · ')
              return (
                <button
                  key={t.id}
                  disabled={busy}
                  onClick={() => onEdit(t)}
                  title={'编辑 · ' + title + ' · ' + detail}
                >
                  <span className="ellipsis">
                    <b>{title}</b>
                    <small>{payment}</small>
                  </span>
                  <span>
                    {repayment(t) ? '还款' : types[t.type]} {yuan(t.amount_minor)}
                  </span>
                  <ChevronRight size={14} />
                </button>
              )
            })}
            {!rows.length && (
              <p className="muted">
                {state === '未到期'
                  ? '未来日期暂不核对'
                  : state === '已核对'
                    ? '已确认当天零收支'
                    : '当天没有有效流水'}
              </p>
            )}
          </div>
          {!!voided && <small className="muted">已作废 {voided} 笔，不计入合计</small>}
          {action.error}
          {canContinue && (
            <small className="m-audit-next muted" id="audit-next">
              下一项 {following.day} · {following.state}
              {!next && (following.day.startsWith(year) ? '（跨月）' : '（跨年）')}
            </small>
          )}
          <div className="between wrap m-audit-actions">
            <div className="row wrap">
              <button
                className={'btn' + (state === '已核对' || canContinue ? '' : ' primary')}
                disabled={busy || !inScope(day)}
                onClick={() => toggle()}
              >
                {state === '已核对' ? '撤销确认' : rows.length ? '确认账目' : '确认零收支'}
              </button>
              {canContinue && (
                <button
                  className="btn primary"
                  aria-describedby="audit-next"
                  disabled={busy}
                  onClick={(e) => {
                    if (e.detail <= 1) void toggle(true)
                  }}
                >
                  确认并继续
                </button>
              )}
            </div>
            <button
              className="link"
              disabled={busy || !following || (!changesOnly && !next && !canContinue)}
              onClick={() => (next ? select(next.day) : following && jump(following.day, day))}
            >
              {changesOnly ? '下个变更日' : '下一待核对日'}
              <ChevronRight />
            </button>
          </div>
        </div>
      </div>
      {adding && (
        <MoneyEditor
          {...money}
          initialDay={day}
          onDate={(d) => {
            if (d >= range.start && d <= range.end && (!auditRange || inScope(d))) select(d)
          }}
          onSave={save}
          onClose={() => add(false)}
        />
      )}
    </section>
  )
}
