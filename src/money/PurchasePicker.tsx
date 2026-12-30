import { useState } from 'react'
import { shanghai, type Settings, type Transaction } from '../model'
import { occurredDay, posted, yuan } from './finance'
import { displayAccount } from './household'
import { bookName } from './books'

// Build once for all refund rows on the same preview page, not once per select.
export function purchaseOptions(
  records: Transaction[],
  settings: Settings,
  paidBack: Map<string, number>,
  incoming?: Set<string>,
) {
  return records
    .filter((t) => t.type === 'expense' && posted(t))
    .map((t) => {
      const name = t.name || t.merchant || t.note || t.category_id
      const account = t.funding_book_id
        ? bookName(settings, t.funding_book_id) + '代付'
        : t.account_id
          ? displayAccount(settings, t.account_id)
          : '待选账户'
      const origin = incoming ? (incoming.has(t.id) ? '本次第 ' + t.imported!.row + ' 行' : '已入账') : ''
      const time = Date.parse(t.occurred_at)
      const date = occurredDay(t)
      const stamp = Number.isFinite(time) ? shanghai(time).slice(0, 16).replace('T', ' ') : date
      const label = [origin, stamp, name, account, yuan(t.amount_minor)].filter(Boolean).join(' · ')
      const text = [
        label,
        (t.amount_minor / 100).toFixed(2),
        t.merchant,
        t.channel_id,
        t.note,
        t.category_id,
        t.project_id,
      ]
        .join(' ')
        .toLowerCase()
      return {
        id: t.id,
        date,
        time,
        label,
        account,
        text,
        available: t.amount_minor - (paidBack.get(t.id) ?? 0),
      }
    })
    .sort((a, b) => b.time - a.time)
}

type Props = {
  options: ReturnType<typeof purchaseOptions>
  day: string
  source: string
  select: (id: string) => void
  prefix?: string
  invalid?: boolean
  // Imported refunds already selected in the preview reserve part of the balance.
  reserved?: number
  required?: number
}

const limit = 30
export function PurchasePicker({
  options,
  day,
  source,
  select,
  prefix = '',
  invalid,
  reserved = 0,
  required = 1,
}: Props) {
  const [query, search] = useState('')
  const [expanded, expand] = useState(false)
  const showSearch = options.length > limit || !!query
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  const remaining = (entry: Props['options'][number]) =>
    entry.available + (entry.id === source ? reserved : 0)
  const eligible = (entry: Props['options'][number]) =>
    (!day || entry.date <= day) && remaining(entry) >= required
  const matches = options.filter(
    (entry) => eligible(entry) && terms.every((term) => entry.text.includes(term)),
  )
  const shown = matches.slice(0, expanded ? undefined : limit)
  const chosen = source && options.find((t) => t.id === source)
  // Neither a search nor truncating a long list may silently change an explicit link.
  if (chosen && !shown.includes(chosen)) shown.unshift(chosen)
  const missing = !!source && (!chosen || !eligible(chosen))
  return (
    <div className="m-purchase-picker m-inline m-both">
      {!prefix && <span>关联原消费</span>}
      {showSearch && (
        <input
          type="search"
          aria-label={prefix + '搜索可退款支出'}
          placeholder="搜原消费，空格组合年月、名称、金额"
          value={query}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
          onChange={(e) => {
            search(e.target.value)
            expand(false)
          }}
        />
      )}
      <select
        aria-label={prefix ? prefix + '原消费' : '关联原消费'}
        aria-invalid={invalid}
        value={source}
        title={chosen ? chosen.label : undefined}
        onChange={(e) => {
          select(e.target.value)
          search('')
          expand(false)
        }}
      >
        <option value="">
          {!matches.length
            ? terms.length
              ? '没有匹配的原消费'
              : '暂无可退款的支出'
            : prefix
              ? '选择原消费或跳过'
              : '选择一笔可退款的支出'}
        </option>
        {source && !chosen && (
          <option value={source} disabled>
            原消费未选中，请重新选择
          </option>
        )}
        {shown.map((entry) => (
          <option key={entry.id} value={entry.id} disabled={!eligible(entry)}>
            {entry.label} · 可退 {yuan(remaining(entry))}
          </option>
        ))}
      </select>
      {missing && <small className="danger">请检查消费日期、可退余额或选择其他原消费。</small>}
      {(showSearch || (prefix && chosen)) && (
        <div className="between wrap">
          <small>
            {prefix && chosen && !terms.length
              ? chosen.account + ' · 可退 ' + yuan(remaining(chosen))
              : (terms.length ? '匹配 ' + matches.length + ' 笔' : matches.length + ' 笔可选') +
                (matches.length > limit && !expanded ? ' · 先列最近 ' + limit + ' 笔' : '')}
            {chosen && terms.length && !matches.includes(chosen) ? ' · 仍保留原选择' : ''}
          </small>
          {matches.length > limit && (
            <button type="button" className="link" onClick={() => expand(!expanded)}>
              {expanded ? '收起选项' : '显示全部选项'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
