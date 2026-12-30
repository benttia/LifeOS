import { useMemo, useState, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, CircleArrowRight, Landmark, Plus } from 'lucide-react'
import { Board, type BoardCard } from '../Board'
import { useLife } from '../life'
import { active, addDays, moveMonth, today, type Transaction } from '../model'
import { Modal } from '../ui'
import { useBookRoot } from './BookScope'
import { bookName, currentBook, fundingBook, listBooks } from './books'
import type { MoneyProps } from './editor'
import { StatementPage } from './Family'
import {
  billFor,
  categories,
  categoryShare,
  inRange,
  occurredDay,
  posted,
  totals,
  types,
  yuan,
  type Range,
} from './finance'
import { balanceSheet } from './household'
import { BudgetPanel, StatementCheck } from './Tools'

type Scale = 'month' | 'quarter' | 'year'
const scales = { month: '月', quarter: '季', year: '年' }
const span = { month: 1, quarter: 3, year: 12 }
const palette = ['var(--sage)', '#c88454', '#7086ae', '#b49856', '#889a83', '#b38694', '#999d9a']

function Amount({ value }: { value: number }) {
  const label = yuan(value)
  return <strong style={{ '--digits': label.length } as CSSProperties}>{label}</strong>
}

export function boardRange(day: string, unit: Scale) {
  const month = Number(day.slice(5, 7))
  const start = moveMonth(day, -((month - 1) % span[unit]))
  const end = addDays(moveMonth(start, span[unit]), -1)
  const title =
    day.slice(0, 4) +
    '年' +
    (unit === 'year' ? '' : unit === 'quarter' ? '第' + Math.ceil(month / 3) + '季度' : month + '月')
  return { start, end, title }
}

export type LedgerJump = {
  range: Range
  book: string
  filter: 'all' | 'income' | 'net' | 'expense'
  category?: string
}
export function readJump(focus: string, id: string): LedgerJump | undefined {
  if (!focus.startsWith('ledger?')) return
  try {
    const item: LedgerJump = JSON.parse(focus.slice(7))
    if (item.book === id && item.range?.start && item.range?.end) return item
  } catch {
    return
  }
}

function Trend({
  range,
  scale,
  records,
  open,
}: {
  range: Range
  scale: Scale
  records: Transaction[]
  open: (value: Range) => void
}) {
  const rows = useMemo(() => {
    const points = []
    for (let start = range.start; start <= range.end;) {
      const next = scale === 'month' ? addDays(start, 7) : moveMonth(start, 1)
      const end = next > range.end ? range.end : addDays(next, -1)
      const label = scale === 'month' ? Number(start.slice(8)) + '日' : Number(start.slice(5, 7)) + '月'
      points.push({ start, end, label, ...totals(inRange(records, { start, end })) })
      start = next
    }
    return points
  }, [range.start, range.end, scale, records])
  const max = Math.max(1, ...rows.flatMap((r) => [r.income, Math.abs(r.net)]))
  return (
    <div className="m-chart">
      <div className="m-trend-legend">
        <span>收入</span>
        <span>净支出</span>
      </div>
      <div className="m-trend-groups">
        {rows.map((r) => (
          <button
            key={r.start}
            onClick={() => open(r)}
            title={r.start + ' 至 ' + r.end + ' · 收入 ' + yuan(r.income) + ' · 净支出 ' + yuan(r.net)}
            aria-label={'查看 ' + r.start + ' 至 ' + r.end + ' 的流水'}
          >
            <div>
              <i style={{ height: (100 * r.income) / max + '%' }} />
              <i style={{ height: (100 * Math.abs(r.net)) / max + '%' }} />
            </div>
            <small>{r.label}</small>
          </button>
        ))}
      </div>
      <small className="muted">
        点击时间段查看流水。{rows.some((r) => r.net < 0) ? '退款超过支出时按差额绝对值展示。' : ''}
      </small>
    </div>
  )
}

export function MoneyDashboard({ records, settings, onEdit, date, onDate }: MoneyProps) {
  const { navigate, spaceId } = useLife()
  const root = useBookRoot()
  const book = currentBook(settings)
  const [panel, open] = useState<'budget' | 'statement' | 'check'>()
  const [scale, setScale] = useState<Scale>('month')
  const range = boardRange(date, scale)
  const current = useMemo(() => inRange(records, range), [records, range.start, range.end])
  const summary = totals(current)
  const budgets = (settings.finance?.budgets || []).filter(
    (b) => b.month >= range.start.slice(0, 7) && b.month <= range.end.slice(0, 7),
  )
  const grouped = new Map<string, { amount: number; months: Set<string>; spent: number }>()
  for (const b of budgets) {
    const group = grouped.get(b.category) || { amount: 0, months: new Set<string>(), spent: 0 }
    group.amount += b.amount
    group.months.add(b.month)
    grouped.set(b.category, group)
  }
  // An annual view may include child budgets for only a few months.
  // Compare each budget with expenses in the months it actually covers.
  const projects = new Map<string, number>()
  for (const r of current) {
    if (!posted(r) || (r.type !== 'expense' && r.type !== 'refund')) continue
    const amount = (r.type === 'expense' ? 1 : -1) * r.amount_minor
    const month = occurredDay(r).slice(0, 7)
    const total = grouped.get('')
    const category = r.category_id && grouped.get(r.category_id)
    if (total?.months.has(month)) total.spent += amount
    if (category && category.months.has(month)) category.spent += amount
    if (r.project_id) projects.set(r.project_id, (projects.get(r.project_id) || 0) + amount)
  }
  const budget = grouped.get('')
  const byCategory = categories(current, 'expense')
  const groups = byCategory.slice(0, 6)
  if (byCategory.length > 6) {
    const rest = byCategory.slice(6)
    groups.push({
      name: '其余 ' + rest.length + ' 类',
      amount: rest.reduce((s, r) => s + r.amount, 0),
      share: rest.some((r) => r.share === null) ? null : rest.reduce((s, r) => s + (r.share || 0), 0),
    })
  }
  const percentages = groups.every((g) => g.share !== null)
  let base = 0
  const stops = groups.map((g, i) => {
    const start = base
    base += 100 * (g.share || 0)
    return palette[i] + ' ' + start + '% ' + base + '%'
  })
  const cutoff = today() < range.start ? range.start : today() > range.end ? range.end : today()
  const accountRows = useMemo(
    () => active(root.records, 'transaction').filter((r) => fundingBook(r) === book),
    [root.records, book],
  )
  const sheet = balanceSheet(settings, accountRows, cutoff)
  const otherLocked = listBooks(root.settings).some((b) => b.id !== book && root.isLocked('book:' + b.id))
  const bill = billFor(date, settings)
  const credit = totals(inRange(accountRows, bill, true))
  const due = settings.finance?.templates?.filter(
    (t) => (!spaceId || t.fields.space_id === spaceId) && t.next && t.next <= today(),
  )
  const jump = (filter: LedgerJump['filter'] = 'all', category?: string, period: Range = range) => {
    const target: LedgerJump = {
      book,
      filter,
      category,
      range: { start: period.start, end: period.end },
    }
    navigate('family', spaceId, 'ledger?' + JSON.stringify(target))
  }
  const move = (months: number) => {
    const dest = moveMonth(range.start, months)
    onDate(
      dest.slice(0, 4) === today().slice(0, 4) && boardRange(today(), scale).start === dest ? today() : dest,
    )
  }
  const stat = (
    key: string,
    title: string,
    value: number,
    filter: LedgerJump['filter'],
    accent = false,
  ): BoardCard => ({
    id: key,
    title,
    w: 1,
    content: (
      <button
        className={'m-v2-stat' + (accent ? ' emphasis' : '')}
        onClick={() => jump(filter)}
        aria-label={'查看' + title + '流水'}
      >
        {summary.count ? <Amount value={value} /> : <strong>—</strong>}
        <ChevronRight size={16} />
      </button>
    ),
  })
  const cards: BoardCard[] = [
    stat('income', '收入', summary.income, 'income'),
    stat('expense', '净支出', summary.net, 'net'),
    stat('balance', '结余', summary.balance, 'all', true),
    spaceId
      ? {
          id: 'count',
          title: '入账笔数',
          w: 1,
          content: (
            <button className="m-v2-stat" onClick={() => jump()}>
              <strong>{summary.count} 笔</strong>
              <ChevronRight size={16} />
            </button>
          ),
        }
      : {
          id: 'remaining',
          title: '预算剩余',
          w: 1,
          content: (
            <button className="m-v2-stat" onClick={() => open('budget')}>
              {budget ? (
                <Amount value={budget.amount - budget.spent} />
              ) : (
                <span className="link">设置月预算</span>
              )}
              <ChevronRight size={16} />
            </button>
          ),
        },
    {
      id: 'trend',
      title: '收支趋势',
      content: <Trend scale={scale} records={current} range={range} open={(t) => jump('all', '', t)} />,
    },
    {
      id: 'categories',
      title: '支出分类',
      content: !groups.length ? (
        <div className="m-empty">
          <span>本期还没有支出</span>
        </div>
      ) : (
        <div className="m-pie-panel">
          {percentages && (
            <div
              className="m-pie"
              aria-hidden
              style={{ background: 'conic-gradient(' + stops.join(',') + ')' }}
            >
              <span>{byCategory.length} 类</span>
            </div>
          )}
          <div className="m-legend">
            {groups.map((g, i) => (
              <button
                key={i}
                onClick={() => jump('net', i < 6 ? g.name : '')}
                title={g.name + ' · ' + yuan(g.amount)}
              >
                <i style={{ background: palette[i] }} />
                <span className="ellipsis">{g.name}</span>
                <small>{categoryShare(g.share)}</small>
                <b>{yuan(g.amount)}</b>
              </button>
            ))}
          </div>
        </div>
      ),
    },
    {
      id: 'recent',
      title: '近期流水',
      hidden: !spaceId,
      content: (
        <div className="m-dashboard-list">
          {!summary.count && <small className="muted">暂无流水</small>}
          {current
            .filter(posted)
            .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
            .slice(0, 5)
            .map((t) => (
              <button
                key={t.id}
                onClick={() => onEdit(t)}
                title={t.name || t.merchant || t.category_id || types[t.type]}
              >
                <small>{occurredDay(t).slice(5)}</small>
                <span className="ellipsis">{t.name || t.merchant || t.category_id || types[t.type]}</span>
                <b>
                  {types[t.type]} {yuan(t.amount_minor)}
                </b>
              </button>
            ))}
          <button className="link" onClick={() => jump()}>
            查看本期流水
            <CircleArrowRight size={14} />
          </button>
        </div>
      ),
    },
    {
      id: 'projects',
      title: '项目支出',
      hidden: true,
      content: (
        <div className="m-dashboard-list">
          {[...projects.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([p, net]) => (
              <div className="between" key={p}>
                <span>{p}</span>
                <b>{yuan(net)}</b>
              </div>
            ))}
          {!projects.size && <small className="muted">本期还没有关联项目的支出</small>}
        </div>
      ),
    },
  ]
  if (!spaceId)
    cards.push(
      {
        id: 'assets',
        title: '资产负债',
        content: (
          <div className="m-dashboard-list">
            <div className="between wrap">
              <small className="muted">截至 {cutoff}</small>
              <button className="link" onClick={() => open('statement')}>
                <Landmark size={15} />
                账户与快照
              </button>
            </div>
            {[
              ['总资产', sheet.assets],
              ['总负债', sheet.liabilities],
              ['净资产', sheet.net],
            ].map(([title, value]) => (
              <div key={title} className="between">
                <span>{title}</span>
                <b>{sheet.net === null ? '—' : yuan(value as number)}</b>
              </div>
            ))}
            {sheet.net === null ? (
              <button className="link" onClick={() => open('statement')}>
                设置账户期初余额
              </button>
            ) : (
              <small className="muted">
                资产负债率 {sheet.ratio === null ? '—' : (sheet.ratio * 100).toFixed(1) + '%'}
              </small>
            )}
            {otherLocked && <small className="muted">已锁定账本中的代付流水未计入。</small>}
          </div>
        ),
      },
      {
        id: 'budget',
        title: '预算执行',
        content: (
          <div className="m-dashboard-list">
            {!grouped.size && <small className="muted">可按月设置总预算和分类预算</small>}
            {[...grouped.entries()].map(([category, { amount, spent: net, months }]) => {
              return (
                <div key={category} className="m-budget">
                  <div className="between wrap">
                    <b>
                      {category || '总预算'}
                      {scale !== 'month' && ' · 已设预算 ' + months.size + ' 个月'}
                    </b>
                    <small>
                      {yuan(net)} / {yuan(amount)}
                    </small>
                  </div>
                  <div className="m-track">
                    <i
                      style={{
                        background: net > amount ? 'var(--rose)' : 'var(--sage)',
                        width: Math.min(100, Math.max(0, (net / amount) * 100)) + '%',
                      }}
                    />
                  </div>
                </div>
              )
            })}
            <button className="link" onClick={() => open('budget')}>
              预算与变化
              <ChevronRight size={15} />
            </button>
          </div>
        ),
      },
      {
        id: 'credit',
        title: '信用卡账期',
        hidden: true,
        content: (
          <div className="m-dashboard-list">
            <small className="muted">
              {bill.start} 至 {bill.end}
            </small>
            <div className="between">
              <span>账期净消费</span>
              <b>{yuan(credit.net)}</b>
            </div>
            <div className="between">
              <span>已还款</span>
              <b>{yuan(credit.repaid)}</b>
            </div>
            <button className="link" onClick={() => open('check')}>
              核对还款
            </button>
          </div>
        ),
      },
    )
  return (
    <>
      <Board id={'money:' + book + (spaceId ? ':' + spaceId : '')} cards={cards}>
        <div className="page-toolbar m-board-tools">
          <div className="page-tools-start">
            <div className="seg" aria-label="看板范围">
              {(Object.keys(scales) as Scale[]).map((k) => (
                <button key={k} aria-pressed={k === scale} onClick={() => setScale(k)}>
                  {scales[k]}
                </button>
              ))}
            </div>
            <div className="period-picker m-period">
              <button
                className="icon-btn"
                aria-label={'上一' + scales[scale]}
                onClick={() => move(-span[scale])}
              >
                <ChevronLeft />
              </button>
              <span>{range.title}</span>
              <button
                className="icon-btn"
                aria-label={'下一' + scales[scale]}
                onClick={() => move(span[scale])}
              >
                <ChevronRight />
              </button>
              <button className="link" onClick={() => onDate(today())}>
                本{scales[scale]}
              </button>
            </div>
          </div>
          <div className="page-tools-end">
            {!spaceId && (
              <button className="btn" onClick={() => open('statement')}>
                <Landmark />
                资产负债表
              </button>
            )}
            <button className="btn primary" onClick={() => onEdit()}>
              <Plus />
              记一笔
            </button>
          </div>
        </div>
      </Board>
      {!!due?.length && (
        <button className="link" onClick={() => navigate('family', spaceId)}>
          有 {due.length} 笔周期账目待确认，前往流水
        </button>
      )}
      {panel === 'budget' && <BudgetPanel close={() => open(undefined)} date={date} />}
      {panel === 'statement' && (
        <Modal title={bookName(settings, book) + ' · 资产负债表'} onClose={() => open(undefined)}>
          <div className="m-assets-detail">
            <StatementPage initialDate={cutoff} />
          </div>
        </Modal>
      )}
      {panel === 'check' && <StatementCheck records={records} close={() => open(undefined)} date={date} />}
    </>
  )
}
