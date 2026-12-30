import { useMemo, useRef, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  ChartNoAxesColumn,
  ChartPie,
  ChevronLeft,
  ChevronRight,
  CalendarCheck,
  Copy,
  Download,
  FileUp,
  Plus,
  Repeat2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Wallet,
  X,
} from 'lucide-react'
import { active, now, shanghai, today, type Settings, type Transaction } from '../model'
import { exportText, useLife } from '../life'
import { PageToolbar } from '../PageLayout'
import { useAction } from '../ui'
import { MoneyEditor, type MoneyProps } from './editor'
import { displayAccount, paymentRevision, templateFrom } from './household'
import { csvLedger } from './bills'
import { ledgerTerm, matchesLedgerAmount } from './ledgerSearch'
import type { Template } from './types'
import { ImportBill } from './ImportBill'
import { MonthAudit } from './MonthAudit'
import { calendarYear, LedgerDates, type DateFilter } from './LedgerDates'
import { BudgetPanel, Defaults, StatementCheck, Templates } from './Tools'
import {
  amountText,
  transactionLabel,
  billFor,
  categories,
  categoryShare,
  inRange,
  occurredDay,
  periodFor,
  posted,
  refunded,
  repayment,
  shiftPeriod,
  spending,
  totals,
  types,
  yuan,
  type Flow,
  type Period,
  type Range,
} from './finance'
import { BookView, MoveDialog, useBookRoot } from './BookScope'
import { bookOf, currentBook, bookName, fundingBook } from './books'
import { MoneyDashboard, readJump } from './Dashboard'
import './money.css'
import './books.css'

export { MoneyEditor } from './editor'
export { FamilyCard } from './Family'

const periods = { week: '周', month: '月', bill: '账期' } as const
const ledgers = {
  all: '全部类型',
  net: '净支出',
  expense: '支出',
  refund: '退款',
  income: '收入',
  transfer: '转账',
  repayment: '信用卡还款',
  pending: '待报销',
  done: '已报销',
  wechat: '微信导入',
  alipay: '支付宝导入',
  voided: '已作废',
}
type Filter = keyof typeof ledgers
const icons = { expense: ArrowUpRight, income: ArrowDownLeft, transfer: ArrowRightLeft, refund: RotateCcw }

function md(date: string) {
  return Number(date.slice(5, 7)) + '月' + Number(date.slice(8)) + '日'
}
function ym(date: string) {
  return date.slice(0, 4) + '年' + Number(date.slice(5, 7)) + '月'
}
function interval(start: string, end: string, showYear = false) {
  const first = start.slice(0, 4)
  const last = end.slice(0, 4)
  if (first !== last) return first + '年' + md(start) + ' – ' + last + '年' + md(end)
  return (showYear ? first + '年 · ' : '') + md(start) + ' – ' + md(end)
}

function accountText(r: Transaction, settings: Settings) {
  if (r.type === 'transfer' && r.target_account_id)
    return displayAccount(settings, r.account_id) + ' → ' + displayAccount(settings, r.target_account_id)
  const account =
    fundingBook(r) === bookOf(r)
      ? displayAccount(settings, r.account_id)
      : bookName(settings, fundingBook(r)) + '代付'
  return [account, r.channel_id].filter(Boolean).join(' · ')
}

function transactionTime(r: Transaction) {
  const t = Date.parse(r.occurred_at)
  return Number.isFinite(t) ? shanghai(t).slice(0, 16).replace('T', ' ') : occurredDay(r)
}

export function MoneySummary({ date, records, onEdit, onMore, settings }: MoneyProps) {
  const life = useLife()
  const id = currentBook(settings)
  const key = 'book:' + id
  const locked = life.isLocked(key)
  const name = bookName(settings, id)
  const rows = records.filter((r) => bookOf(r) === id)
  if (locked)
    return (
      <section className="card money-summary">
        <header className="m-head">
          <h2>
            <Wallet />
            {name}
          </h2>
          <button className="link" onClick={onMore}>
            切换账本
          </button>
        </header>
        <div className="m-empty">
          <span>账本已锁定</span>
          <button className="btn" onClick={() => life.unlockItem(key)}>
            解锁账本
          </button>
        </div>
      </section>
    )
  const day = totals(inRange(rows, { start: date, end: date }))
  const month = totals(inRange(rows, periodFor(date, 'month', settings)))
  return (
    <section className="card money-summary">
      <header className="m-head">
        <h2>
          <Wallet size={17} />
          {date === today() ? '今日收支' : '当日收支'}
        </h2>
        <button className="m-text" onClick={onMore}>
          {name}
          <ChevronRight size={14} />
        </button>
      </header>
      <div className="m-day">
        <div>
          <span>净支出</span>
          <strong>{day.count ? yuan(day.net) : '未记账'}</strong>
        </div>
        <div>
          <span>收入</span>
          <strong>{day.count ? yuan(day.income) : '—'}</strong>
        </div>
      </div>
      <div className="m-foot">
        <span>
          {Number(date.slice(5, 7))} 月净支出　{month.count ? yuan(month.net) : '未记账'}
        </span>
        <button className="link" onClick={() => onEdit()}>
          <Plus size={15} />
          记一笔
        </button>
      </div>
    </section>
  )
}

function rowMatches(r: Transaction, filter: Filter) {
  if (filter === 'voided') return !r.deleted_at && r.status === 'voided'
  if (!posted(r)) return false
  if (filter === 'net') return spending(r)
  if (filter === 'repayment') return repayment(r)
  if (filter === 'wechat' || filter === 'alipay')
    return r.imported?.channel === (filter === 'wechat' ? '微信' : '支付宝')
  if (filter === 'pending' || filter === 'done') return r.reimbursement === filter
  return filter === 'all' || filter === r.type
}

function Entry({
  entry: r,
  onEdit,
  remaining,
  copy,
}: {
  entry: Transaction
  onEdit: MoneyProps['onEdit']
  remaining: number
  copy: (t: Template) => void
}) {
  const { settings } = useLife()
  const Icon = icons[r.type]
  const main = transactionLabel(r)
  const detail = [
    types[r.type],
    bookOf(r) !== currentBook(settings) ? '归入' + bookName(settings, bookOf(r)) : null,
    r.merchant,
    r.category_id,
    accountText(r, settings),
    r.imported ? '导入' : null,
    r.project_id,
    r.payer,
    r.reimbursement && ledgers[r.reimbursement],
    r.note,
  ]
    .filter((value) => value && value !== main)
    .join(' · ')
  return (
    <div className={'m-row m-' + r.type + (posted(r) ? '' : ' m-void')}>
      <button className="m-open" onClick={() => onEdit(r)} title={'编辑 · ' + main + ' · ' + detail}>
        <span className="m-icon">
          <Icon size={16} />
        </span>
        <span className="m-row-copy">
          <b>{main}</b>
          <small>
            {transactionTime(r)}　{detail}
          </small>
        </span>
        <strong>{amountText(r)}</strong>
        <ChevronRight size={15} />
      </button>
      {posted(r) && r.type !== 'refund' && (
        <button
          className="icon-btn"
          aria-label={'复制一笔 · ' + main}
          title="复制一笔"
          onClick={() => copy(templateFrom(r, main, 'none'))}
        >
          <Copy size={15} />
        </button>
      )}
      {r.type === 'expense' &&
        posted(r) &&
        (remaining > 0 ? (
          <button className="m-text" onClick={() => onEdit(r, true)} title={'可退 ' + yuan(remaining)}>
            退款
          </button>
        ) : (
          <small>已全退</small>
        ))}
    </div>
  )
}

const pageSize = 15
type PageProps = MoneyProps & {
  ledger?: boolean
  initialAudit?: boolean
  initialPeriod?: 'week' | 'month'
  initialAuditRange?: Range
}
export function MoneyPage(props: PageProps) {
  return (
    <BookView>
      {(scope, id) => {
        const scoped = {
          ...props,
          settings: scope.settings,
          records: props.records.filter((r) => bookOf(r) === id),
        }
        return props.ledger ? <LedgerPage {...scoped} /> : <MoneyDashboard {...scoped} />
      }}
    </BookView>
  )
}

function LedgerPage(props: PageProps) {
  const { records, date, settings, onDate, onEdit } = props
  const { notify, save, spaceId, focusId } = useLife()
  const [jump] = useState(() => readJump(focusId, currentBook(settings)))
  const root = useBookRoot()
  const book = currentBook(settings)
  const funded = useMemo(
    () =>
      spaceId
        ? records.filter((r) => fundingBook(r) === book)
        : active(root.records, 'transaction').filter((r) => fundingBook(r) === book),
    [spaceId, records, book, root.records],
  )
  const [panel, setPanel] = useState<'import' | 'defaults' | 'templates' | 'budget' | 'check' | 'move'>()
  const [template, setTemplate] = useState<Template>()
  const action = useAction()
  const close = () => setPanel(undefined)
  const dueCount = settings.finance?.templates?.filter(
    (t) => (!spaceId || t.fields.space_id === spaceId) && t.next && t.next <= today(),
  ).length
  const [period, setPeriod] = useState<Period>(props.initialPeriod || 'month')
  const [audit, setAudit] = useState(!!props.initialAudit)
  const [auditRange, setAuditRange] = useState(props.initialAuditRange)
  const [returnDay, returnTo] = useState('')
  const [auditYear, limitToYear] = useState('')
  const [changesOnly, limitToChanges] = useState(false)
  // Month ends are not reversible when stepping from the clamped February date.
  const [journey, setJourney] = useState<{ anchor: string; offset: number; last: string }>()
  const [selectedFlow, setFlow] = useState<Flow>(jump?.filter === 'income' ? 'income' : 'expense')
  const [history, setHistory] = useState(!!jump)
  const [dates, setDates] = useState<DateFilter | undefined>(jump?.range)
  const [lastImport, setLastImport] = useState<Set<string>>()
  const [importOnly, setImportOnly] = useState(false)
  const [filter, setFilter] = useState<Filter>(jump?.filter || 'all')
  const [category, setCategory] = useState<{ names: string[]; direction?: 'income' | 'net' } | undefined>(
    () => (jump?.categories?.length ? { names: jump.categories } : undefined),
  )
  const [account, setAccount] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState<number | { day: string }>(1)
  const ledger = useRef<HTMLElement>(null)
  const reports = useRef<HTMLElement>(null)
  const bill = billFor(date, settings)
  const statement = settings.finance?.statements?.find((s) => s.end === bill.end)
  const range = periodFor(date, period, settings)
  const showBill = period === 'bill'
  const title =
    period === 'week' ? interval(range.start, range.end, true) : ym(range.end) + (showBill ? '账期' : '')
  const current = useMemo(
    () => inRange(showBill ? funded : records, range, showBill),
    [records, funded, range.start, range.end, showBill],
  )
  const summary = totals(current)
  const card = totals(inRange(funded, bill, true))
  const paidBack = useMemo(() => refunded(active(root.records, 'transaction')), [root.records])
  const dateError =
    dates &&
    (!dates.start || !dates.end
      ? '请填写完整的日期范围'
      : dates.end < dates.start
        ? '结束日期不能早于开始日期'
        : '')
  const dateLabel =
    dates && !dateError ? (dates.year ? dates.year + ' 年' : dates.start + ' 至 ' + dates.end) : ''
  const typedYear = history && !dates && /^[1-9]\d{3}$/.test(search.trim()) ? search.trim() : ''
  const list = useMemo(() => {
    if (dateError) return []
    const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean).map(ledgerTerm)
    const source = history ? (dates ? inRange(records, dates) : records) : current
    return source
      .filter((r) => {
        if (importOnly && !lastImport?.has(r.id)) return false
        if (!rowMatches(r, filter)) return false
        if (category && !category.names.includes(r.category_id || '待分类')) return false
        if (category?.direction && !rowMatches(r, category.direction)) return false
        if (
          account &&
          (fundingBook(r) !== book || (r.account_id !== account && r.target_account_id !== account))
        )
          return false
        if (!terms.length) return true
        const text = [
          r.name,
          r.project_id,
          r.payer,
          r.imported?.filename,
          r.merchant,
          r.note,
          r.category_id,
          accountText(r, settings),
          r.reimbursement && ledgers[r.reimbursement],
          (r.amount_minor / 100).toFixed(2),
          transactionTime(r),
          types[r.type],
          transactionLabel(r),
        ]
          .join(' ')
          .toLowerCase()
        return terms.every(({ term, amount, sign }) =>
          amount == null ? text.includes(term) : matchesLedgerAmount(r, amount, sign),
        )
      })
      .sort(
        (a, b) =>
          Date.parse(b.occurred_at) - Date.parse(a.occurred_at) ||
          (b.created_at || b.id).localeCompare(a.created_at || a.id),
      )
  }, [
    current,
    history,
    dates,
    dateError,
    records,
    filter,
    account,
    category,
    search,
    settings,
    importOnly,
    lastImport,
    book,
  ])
  const flow = showBill && !history ? 'expense' : selectedFlow
  const groups = categories(list, flow)
  const max = Math.max(1, ...groups.map((row) => Math.abs(row.amount)))
  const pages = Math.max(1, Math.ceil(list.length / pageSize))
  // Resolve an audit jump against the destination month's filtered order.
  // A day hidden by the current filters falls back to the first page.
  const pageNo =
    typeof page === 'number'
      ? Math.min(page, pages)
      : 1 +
        Math.floor(
          Math.max(
            0,
            list.findIndex((r) => occurredDay(r) === page.day),
          ) / pageSize,
        )
  const result = totals(list)
  const generated = useMemo(() => now().slice(0, 16).replace('T', ' '), [records, period, date, settings])
  const hasFilters = !!(filter !== 'all' || account || search || category || dates)
  function clearFilters() {
    setDates(undefined)
    setSearch('')
    setCategory(undefined)
    setAccount('')
    setFilter('all')
    setPage(1)
  }
  function scope(allDates: boolean, onlyImported = false) {
    if (!allDates) setDates(undefined)
    setHistory(allDates)
    setImportOnly(onlyImported)
    setPage(1)
  }
  function turnPage(next: number) {
    setPage(next)
    requestAnimationFrame(() => ledger.current?.scrollIntoView({ block: 'start' }))
  }
  function change(nextPeriod: Period, nextDate: string) {
    setJourney(undefined)
    if (nextPeriod !== 'month') {
      setAuditRange(undefined)
      limitToChanges(false)
    }
    if (nextPeriod !== 'month' || !nextDate.startsWith(auditYear)) limitToYear('')
    returnTo('')
    scope(false)
    setPeriod(nextPeriod)
    setFlow(filter === 'income' || category?.direction === 'income' ? 'income' : 'expense')
    if (date !== nextDate) onDate(nextDate)
  }
  function step(delta: number) {
    const prior = journey?.last === date ? journey : { anchor: date, offset: 0 }
    const offset = prior.offset + delta
    const shifted = offset ? shiftPeriod(prior.anchor, period, offset, settings) : prior.anchor
    const last = auditRange ? [shifted, auditRange.start, auditRange.end].sort()[1] : shifted
    change(period, last)
    setJourney({ anchor: prior.anchor, offset, last })
  }
  function selectAuditDay(day: string) {
    if (!history) setPage({ day })
    onDate(day)
  }
  function jumpAudit(day: string, from: string) {
    setJourney(undefined)
    if (!day.startsWith(auditYear)) limitToYear('')
    returnTo(returnDay === day ? '' : returnDay || from)
    selectAuditDay(day)
  }
  function drill(next: Filter, group = '', toBill = false) {
    if (group && (next === 'income' || next === 'net')) {
      // The bars already reflect the active filters. Drilling into one must
      // narrow that result, including when a channel contains both directions.
      setCategory({ names: [group], direction: next })
      setPage(1)
    } else {
      clearFilters()
      scope(false)
      setFilter(next)
      setFlow(next === 'income' ? 'income' : 'expense')
    }
    if (toBill) {
      setJourney(undefined)
      setAuditRange(undefined)
      returnTo('')
      limitToChanges(false)
      limitToYear('')
      setPeriod('bill')
    }
    requestAnimationFrame(() => {
      ledger.current?.focus({ preventScroll: true })
      ledger.current?.scrollIntoView({ block: 'start' })
    })
  }

  function stat(name: string, value: number, next: Filter, toBill = false) {
    const hasRecords = toBill ? card.count : summary.count
    return (
      <button className="m-stat" onClick={() => drill(next, '', toBill)}>
        <span>
          {name}
          <ChevronRight size={14} />
        </span>
        <strong className={hasRecords ? undefined : 'm-unrecorded'} title={hasRecords ? undefined : '未记账'}>
          {hasRecords ? yuan(value) : next === 'net' && !toBill ? '未记账' : '—'}
        </strong>
      </button>
    )
  }
  return (
    <div className="money-page">
      <PageToolbar
        className="m-toolbar"
        start={
          <>
            <div className="seg" aria-label="统计范围">
              {(Object.keys(periods) as Period[]).map((key) => (
                <button key={key} aria-pressed={period === key} onClick={() => change(key, date)}>
                  {key === 'bill' ? '信用卡账期' : periods[key]}
                </button>
              ))}
            </div>
            <div className="period-picker m-period">
              <button
                className="icon-btn"
                aria-label={'上一' + periods[period]}
                disabled={!!auditRange && range.start <= auditRange.start}
                onClick={() => step(-1)}
              >
                <ChevronLeft size={17} />
              </button>
              <span>{title}</span>
              <button
                className="icon-btn"
                aria-label={'下一' + periods[period]}
                disabled={!!auditRange && range.end >= auditRange.end}
                onClick={() => step(1)}
              >
                <ChevronRight size={17} />
              </button>
              <button
                className="link"
                disabled={!!auditRange && (today() < auditRange.start || today() > auditRange.end)}
                onClick={() => change(period, today())}
              >
                本{period === 'bill' ? '期' : periods[period]}
              </button>
            </div>
          </>
        }
        end={
          <div className="row wrap m-tools">
            <button
              className="link m-report-jump"
              onClick={() => {
                reports.current?.focus({ preventScroll: true })
                reports.current?.scrollIntoView({ block: 'start' })
              }}
            >
              <ChartNoAxesColumn />
              分析与工具{dueCount ? ' · ' + dueCount + ' 待确认' : ''}
            </button>
            {!spaceId && period === 'month' && (
              <button
                className="btn"
                aria-expanded={audit}
                onClick={() => {
                  returnTo('')
                  limitToYear('')
                  limitToChanges(false)
                  setAuditRange(undefined)
                  setAudit(!audit)
                }}
              >
                <CalendarCheck />
                {audit ? '收起对账' : '月末对账'}
              </button>
            )}
            <button className="btn" onClick={() => setPanel('import')}>
              <FileUp />
              导入账单
            </button>
            <button className="btn primary" onClick={() => onEdit()}>
              <Plus size={16} />
              记一笔
            </button>
          </div>
        }
      />
      {!spaceId && period === 'month' && audit && (
        <MonthAudit
          key={range.start}
          money={{ ...props, onDate: selectAuditDay }}
          current={current}
          range={range}
          auditRange={auditRange}
          clearRange={() => setAuditRange(undefined)}
          jump={jumpAudit}
          returnDay={returnDay}
          yearOnly={auditYear === range.start.slice(0, 4)}
          limitToYear={limitToYear}
          changesOnly={changesOnly}
          limitToChanges={limitToChanges}
        />
      )}
      {!history && (
        <div className="summary-strip m-stats">
          {showBill ? (
            <>
              {stat('信用卡支出', summary.expense, 'expense')}
              {stat('入账退款', summary.refund, 'refund')}
              {stat('账期净消费', summary.net, 'net')}
              {stat('期间还款', summary.repaid, 'repayment')}
            </>
          ) : (
            <>
              {stat('收入', summary.income, 'income')}
              {stat('净支出', summary.net, 'net')}
              {stat('结余', summary.balance, 'all')}
              {stat(
                (bill.end.slice(0, 4) === date.slice(0, 4)
                  ? Number(bill.end.slice(5, 7)) + ' 月'
                  : ym(bill.end)) + '账期净消费',
                card.net,
                'net',
                true,
              )}
            </>
          )}
        </div>
      )}
      <div className="m-columns">
        <section ref={ledger} className="card m-ledger" aria-label="收支流水" tabIndex={-1}>
          <header className="m-head">
            <h2>
              {importOnly ? '本次导入' : history ? '全部流水' : '期间流水'}
              <small>{list.length} 笔</small>
            </h2>
            <div className="row wrap m-ledger-actions">
              {history && lastImport && (
                <button className="m-text" aria-pressed={importOnly} onClick={() => scope(true, !importOnly)}>
                  {importOnly ? '返回全部流水' : '仅看本次导入'}
                </button>
              )}
              {(!showBill || history) && list.some(spending) && (
                <button className="link" onClick={() => setPanel('move')}>
                  调整所属账本
                </button>
              )}
              <button
                className="link m-export"
                disabled={!list.length || action.busy}
                onClick={() =>
                  action.run(async () => {
                    const scope = dateLabel ? dateLabel.replaceAll(' ', '') + '-' : ''
                    if (
                      await exportText('LifeOS-流水-' + scope + today() + '.csv', csvLedger(list, settings))
                    )
                      notify('已导出 ' + list.length + ' 笔流水')
                  })
                }
              >
                <Download />
                导出筛选结果
              </button>
              <button className="m-text" onClick={() => scope(!history)}>
                {history ? '返回所选时段' : '查看全部流水'}
                <ChevronRight size={14} />
              </button>
            </div>
          </header>
          {action.error}
          <div className="m-filters">
            <label>
              <Search size={15} />
              <input
                type="search"
                placeholder="搜名称、商户、金额或日期"
                title="用空格组合多个关键词"
                aria-label="搜索流水"
                value={search}
                onChange={(e) => {
                  setPage(1)
                  setSearch(e.target.value)
                }}
              />
            </label>
            <select
              value={filter}
              aria-label="流水类型"
              onChange={(e) => {
                setPage(1)
                setCategory(undefined)
                const next = e.target.value as Filter
                setFilter(next)
                if (next === 'income') setFlow('income')
                if (['expense', 'net', 'refund', 'pending', 'done'].includes(next)) setFlow('expense')
              }}
            >
              {(Object.keys(ledgers) as Filter[]).map((key) => (
                <option value={key} key={key}>
                  {ledgers[key]}
                </option>
              ))}
            </select>
            <select
              value={account}
              aria-label="筛选账户"
              onChange={(e) => {
                setPage(1)
                setAccount(e.target.value)
              }}
            >
              <option value="">全部账户</option>
              {Array.from(
                new Set([
                  ...settings.accounts,
                  ...(showBill && !history ? funded : records)
                    .filter((t) => fundingBook(t) === book)
                    .flatMap((t) =>
                      t.target_account_id ? [t.account_id, t.target_account_id] : [t.account_id],
                    ),
                ]),
              ).map((key) => (
                <option value={key} key={key}>
                  {displayAccount(settings, key)}
                </option>
              ))}
            </select>
            {hasFilters && (
              <button className="m-text" onClick={clearFilters}>
                重置筛选
              </button>
            )}
            {(history || category) && (
              <div className="row wrap m-refinements">
                {history && (
                  <LedgerDates
                    value={dates}
                    records={records}
                    period={range}
                    onChange={(next) => {
                      setDates(next)
                      setPage(1)
                    }}
                  />
                )}
                {category && (
                  <button
                    className="m-chip"
                    title={'取消筛选 · ' + category.names.join('、')}
                    onClick={() => {
                      setPage(1)
                      setCategory(undefined)
                    }}
                  >
                    {category.direction &&
                      category.direction !== filter &&
                      ledgers[category.direction] + ' · '}
                    {category.names.length === 1
                      ? category.names[0]
                      : '其余 ' + category.names.length + ' 类'}
                    <X size={13} />
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="m-result">
            <span>
              {history ? dateLabel || (dateError ? '自定义日期' : '全部日期') : title}
              {hasFilters && ' · 已筛选'}
              {history && ' · ' + list.length + ' 笔'}
            </span>
            {filter !== 'voided' && result.count > 0 && (
              <span className="row wrap m-result-figures">
                {[
                  result.income > 0 && '收入 ' + yuan(result.income),
                  result.refund > 0 && '支出 ' + yuan(result.expense),
                  result.refund > 0 && '退款 ' + yuan(result.refund),
                  '净支出 ' + yuan(result.net),
                  dates && result.income > 0 && '结余 ' + yuan(result.balance),
                  result.transferred > 0 && '转账 ' + yuan(result.transferred),
                  result.repaid > 0 && '还款 ' + yuan(result.repaid),
                ]
                  .filter(Boolean)
                  .map((figure, i) => (
                    <span key={i}>{figure}</span>
                  ))}
              </span>
            )}
          </div>
          {typedYear && (
            <div className="m-result">
              <span>关键词也会匹配文件名、金额和备注。</span>
              <button
                className="m-text"
                onClick={() => {
                  setPage(1)
                  setSearch('')
                  setDates(calendarYear(typedYear))
                }}
              >
                只看 {typedYear} 年发生的流水
              </button>
            </div>
          )}
          {dateError ? (
            <p className="m-warning" role="alert">
              {dateError}
            </p>
          ) : list.length === 0 ? (
            <div className="m-empty">
              <span>{hasFilters ? '没有符合条件的流水' : '暂无记账记录'}</span>
              {hasFilters && !history && (
                <button className="m-text" onClick={() => scope(true)}>
                  保留条件，搜索全部日期
                </button>
              )}
            </div>
          ) : (
            list
              .slice((pageNo - 1) * pageSize, pageNo * pageSize)
              .map((r) => (
                <Entry
                  entry={r}
                  key={r.id}
                  onEdit={onEdit}
                  copy={setTemplate}
                  remaining={r.amount_minor - (paidBack.get(r.id) ?? 0)}
                />
              ))
          )}
          {pages > 1 && (
            <div className="m-pager">
              <button className="btn" disabled={pageNo === 1} onClick={() => turnPage(pageNo - 1)}>
                上一页
              </button>
              {pages > 3 ? (
                <select
                  aria-label="按日期跳转流水页"
                  value={pageNo}
                  onChange={(e) => turnPage(Number(e.target.value))}
                >
                  {Array.from({ length: pages }, (_, index) => {
                    const newest = occurredDay(list[index * pageSize])
                    const oldest = occurredDay(list[Math.min((index + 1) * pageSize, list.length) - 1])
                    return (
                      <option key={index} value={index + 1}>
                        {index + 1} / {pages} ·{' '}
                        {oldest === newest ? oldest : interval(oldest, newest, history)}
                      </option>
                    )
                  })}
                </select>
              ) : (
                <span>
                  {pageNo} / {pages}
                </span>
              )}
              <button className="btn" disabled={pageNo === pages} onClick={() => turnPage(pageNo + 1)}>
                下一页
              </button>
            </div>
          )}
        </section>
        <aside aria-label="分析与工具" className="m-reports" ref={reports} tabIndex={-1}>
          <div className="card m-toolbox">
            {!spaceId && (
              <button onClick={() => setPanel('budget')}>
                <ChartPie />
                预算与变化
              </button>
            )}
            <button
              aria-label={dueCount ? '模板与周期 · ' + dueCount + ' 待确认' : undefined}
              onClick={() => setPanel('templates')}
            >
              <Repeat2 />
              模板与周期
              {!!dueCount && <small>{dueCount} 待确认</small>}
            </button>
            <button onClick={() => setPanel('defaults')}>
              <SlidersHorizontal />
              记账默认值
            </button>
          </div>
          <section className="card m-breakdown">
            <header className="m-head">
              <h2>{flow === 'expense' ? '支出去向' : '收入来源'}</h2>
              {(!showBill || history) && (
                <div className="m-segments">
                  {(['expense', 'income'] as Flow[]).map((key) => (
                    <button key={key} aria-pressed={flow === key} onClick={() => setFlow(key)}>
                      {types[key]}
                    </button>
                  ))}
                </div>
              )}
            </header>
            {groups.length ? (
              <div className="m-bars">
                {groups.map(({ name, amount, share }) => (
                  <button
                    key={name}
                    className="m-bar"
                    onClick={() => drill(flow === 'expense' ? 'net' : 'income', name)}
                  >
                    <span title={name}>{name}</span>
                    <span className="m-track">
                      <i
                        style={{
                          width: (Math.abs(amount) * 100) / max + '%',
                        }}
                      />
                    </span>
                    <small>{categoryShare(share)}</small>
                    <b>{yuan(amount)}</b>
                  </button>
                ))}
              </div>
            ) : (
              <div className="m-empty">
                <span>暂无{flow === 'expense' ? '支出或退款' : '收入'}记录</span>
              </div>
            )}
            {groups.length > 0 && (
              <footer>
                {flow === 'expense'
                  ? '净支出已扣退款，不含转账和还款。'
                  : '仅统计已入账的收入，退款归回原消费分类。'}
                {groups.some((g) => g.share === null) && ' 净额为零或含负数时不计算占比。'}
              </footer>
            )}
          </section>
          {!history && (
            <section className="card m-credit">
              <header className="m-head">
                <h2>信用卡</h2>
                <button className="m-text" onClick={() => drill('all', '', true)}>
                  账期流水
                  <ChevronRight size={14} />
                </button>
              </header>
              <button className="m-plastic" onClick={() => drill('net', '', true)}>
                <span>{ym(bill.end)}账期净消费</span>
                <b>{card.count ? yuan(card.net) : '—'}</b>
                <small>{interval(bill.start, bill.end)}</small>
              </button>
              <div className="m-card-meta">
                <div>
                  <small>还款日</small>
                  <b>{bill.due ? md(bill.due) : '待核对账单'}</b>
                </div>
                <button onClick={() => drill('repayment', '', true)}>
                  <small>
                    期间还款
                    <ChevronRight size={13} />
                  </small>
                  <b>{card.count ? yuan(card.repaid) : '—'}</b>
                </button>
              </div>
              <footer>
                {!spaceId && (
                  <div className="between wrap">
                    <small>
                      {statement
                        ? '账单应还 ' +
                          yuan(statement.due) +
                          (statement.checked &&
                          statement.verified === paymentRevision(funded, statement.payments)
                            ? ' · 已核对'
                            : ' · 待核对')
                        : '尚未关联还款'}
                    </small>
                    <button className="m-text" onClick={() => setPanel('check')}>
                      核对还款
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
                {(card.count > 0 || statement) && '按还款入账日统计，应还以银行账单为准。'}
              </footer>
            </section>
          )}
        </aside>
      </div>
      {!history && (
        <div className="m-stamp">
          {range.end < generated.slice(0, 10) && '统计生成于 ' + generated + ' · '}
          数据截至 {range.end < generated.slice(0, 10) ? range.end + ' 23:59' : generated}（上海时间）
        </div>
      )}
      {panel === 'move' && <MoveDialog filtered={list} close={close} />}
      {panel === 'import' && (
        <ImportBill
          close={close}
          done={(ids, importedId) => {
            if (importedId !== currentBook(settings)) {
              close()
              return
            }
            close()
            // History shows every imported month without moving the user's workday
            // or the default opening-balance date in the household statement.
            clearFilters()
            change('month', date)
            setLastImport(ids)
            setHistory(true)
            requestAnimationFrame(() => ledger.current?.scrollIntoView({ block: 'start' }))
          }}
        />
      )}
      {panel === 'budget' && <BudgetPanel close={close} date={date} />}
      {panel === 'defaults' && <Defaults close={close} />}
      {panel === 'check' && <StatementCheck close={close} date={date} records={records} />}
      {panel === 'templates' && (
        <Templates
          close={close}
          open={(t) => {
            close()
            setTemplate(t)
          }}
        />
      )}
      {template && (
        <MoneyEditor {...props} template={template} onSave={save} onClose={() => setTemplate(undefined)} />
      )}
    </div>
  )
}
