import { useState } from 'react'
import { CalendarClock, ChevronRight, PiggyBank, Repeat, SlidersHorizontal } from 'lucide-react'
import { useLife } from '../life'
import { active, moveMonth, today, type Transaction } from '../model'
import { Modal, useAction } from '../ui'
import {
  billFor,
  inRange,
  occurredDay,
  periodFor,
  posted,
  repayment,
  spending,
  toMinor,
  totals,
  types,
  yuan,
} from './finance'
import { displayAccount, enabled, nextDate, parseBalance, paymentRevision, withFinance } from './household'
import type { Template } from './types'

export function Defaults({ close }: { close: () => void }) {
  const { settings, save, notify } = useLife()
  const prefs = settings.finance
  const accounts = enabled(settings)
  const [account, setAccount] = useState(
    prefs?.defaultAccount && accounts.includes(prefs.defaultAccount)
      ? prefs.defaultAccount
      : accounts[0] || '',
  )
  const [category, setCategory] = useState(
    prefs?.defaultCategory && settings.expenseCategories.includes(prefs.defaultCategory)
      ? prefs.defaultCategory
      : settings.expenseCategories[0] || '',
  )
  const [channel, setChannel] = useState(prefs?.defaultChannel || '')
  const [billingEnd, setBillingEnd] = useState(settings.billingEnd)
  const [dueDay, setDueDay] = useState(settings.dueDay)
  const action = useAction()
  return (
    <Modal title="记账默认值" onClose={close}>
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault()
          void action.run(async () => {
            await save(
              withFinance(
                { ...settings, billingEnd, dueDay },
                {
                  defaultAccount: account,
                  defaultCategory: category,
                  defaultChannel: channel,
                },
              ),
            )
            close()
            notify('默认值已保存')
          })
        }}
      >
        <label>
          默认账户
          <select value={account} onChange={(e) => setAccount(e.target.value)}>
            {accounts.map((a) => (
              <option value={a} key={a}>
                {displayAccount(settings, a)}
              </option>
            ))}
          </select>
        </label>
        <label>
          默认支出分类
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {settings.expenseCategories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          默认支付渠道
          <select value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">不指定</option>
            <option>微信</option>
            <option>支付宝</option>
          </select>
        </label>
        <div className="m-form-grid">
          <label>
            信用卡账单日
            <select value={billingEnd} onChange={(e) => setBillingEnd(Number(e.target.value))}>
              {Array.from({ length: 28 }, (_, i) => (
                <option value={i + 1} key={i}>
                  {i + 1} 日
                </option>
              ))}
            </select>
          </label>
          <label>
            信用卡还款日
            <select value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))}>
              {Array.from({ length: 31 }, (_, i) => (
                <option value={i + 1} key={i}>
                  {i + 1} 日
                </option>
              ))}
            </select>
          </label>
        </div>
        {action.error}
        <div className="m-form-actions">
          <button className="btn" type="button" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={action.busy}>
            <SlidersHorizontal />
            保存默认值
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function Templates({ close, open }: { close: () => void; open: (t: Template) => void }) {
  const { settings, save, spaceId } = useLife()
  const templates = settings.finance?.templates || []
  const visible = templates.filter((t) => !spaceId || t.fields.space_id === spaceId)
  const [confirm, setConfirm] = useState('')
  const action = useAction()
  function change(templates: Template[]) {
    void action.run(async () => {
      await save(withFinance(settings, { templates }))
      setConfirm('')
    })
  }
  return (
    <Modal title="模板与周期" onClose={close}>
      <div className="stack">
        <small className="muted">
          编辑流水时展开“项目、工作区、付款人”即可另存模板或设置周期。每期由你确认，跳过本期不会产生流水。
        </small>
        {!visible.length && (
          <div className="m-empty">
            <Repeat />
            尚未设置记账模板
          </div>
        )}
        {visible.map((t) => (
          <div className="m-template stack" key={t.id}>
            <div className="between wrap">
              <b>{t.title}</b>
              <b>
                {types[t.fields.type]} · {yuan(t.fields.amount_minor)}
              </b>
            </div>
            <small className={t.next && t.next <= today() ? 'danger' : 'muted'}>
              {displayAccount(settings, t.fields.account_id)} ·{' '}
              {{ none: '常用模板', month: '每月', year: '每年', week: '每周' }[t.cycle]}
              {t.next && ' · 下一期 ' + t.next}
              {t.next && t.next <= today() && ' · 待确认'}
            </small>
            {confirm === t.id ? (
              <div className="between wrap">
                <small>移除模板会保留历史流水。</small>
                <button className="link" onClick={() => setConfirm('')}>
                  返回
                </button>
                <button
                  className="btn destructive"
                  disabled={action.busy}
                  onClick={() => change(templates.filter((o) => o.id !== t.id))}
                >
                  确认移除
                </button>
              </div>
            ) : (
              <div className="m-form-actions">
                <button className="link m-danger" onClick={() => setConfirm(t.id)}>
                  移除
                </button>
                {t.next && (
                  <button
                    className="link"
                    disabled={action.busy}
                    onClick={() =>
                      change(
                        templates.map((o) =>
                          o.id === t.id ? { ...t, next: nextDate(t.next, t.cycle, t.day) } : o,
                        ),
                      )
                    }
                  >
                    跳过本期
                  </button>
                )}
                <button className="btn" disabled={action.busy} onClick={() => open(t)}>
                  {t.next ? '核对本期' : '使用模板'}
                  <ChevronRight />
                </button>
              </div>
            )}
          </div>
        ))}
        {action.error}
      </div>
    </Modal>
  )
}

export function BudgetPanel({ close, date }: { close: () => void; date: string }) {
  const { settings, records, save, notify } = useLife()
  const action = useAction()
  const [month, setMonth] = useState(date.slice(0, 7))
  const [category, setCategory] = useState('')
  const [amount, setAmount] = useState('')
  const budgets = settings.finance?.budgets || []
  const selected = budgets.filter((b) => b.month === month)
  const previousMonth = moveMonth(month + '-01', -1)
  const all = active(records, 'transaction')
  const current = inRange(all, periodFor(month + '-01', 'month', settings))
  const previous = inRange(all, periodFor(previousMonth, 'month', settings))
  const now = totals(current)
  const then = totals(previous)
  const projects = Array.from(
    new Set(current.filter((t) => spending(t) && posted(t) && !!t.project_id).map((t) => t.project_id!)),
  )
  const remove = (key: string) => budgets.filter((b) => b.month !== month || b.category !== key)
  async function apply() {
    const value = toMinor(amount)
    if (!value) throw Error('请输入大于零的预算金额，最多两位小数。')
    await save(withFinance(settings, { budgets: [...remove(category), { month, category, amount: value }] }))
    setAmount('')
    notify('月预算已保存')
  }
  const delta = (n: number) => (!then.count || !now.count ? '—' : (n > 0 ? '+' : '') + yuan(n))
  return (
    <Modal title="预算与月度变化" onClose={close}>
      <div className="stack m-inline">
        <div className="between wrap">
          <label>
            自然月{' '}
            <input
              type="month"
              min="1001-01"
              max="9998-12"
              value={month}
              onChange={(e) => {
                if (e.target.value && e.target.validity.valid) {
                  setMonth(e.target.value)
                  setAmount('')
                }
              }}
            />
          </label>
          <small className="muted">对比 {previousMonth.slice(0, 7)}</small>
        </div>
        <div className="m-card-meta">
          <span className="m-reference">
            收入变化<b>{delta(now.income - then.income)}</b>
          </span>
          <span className="m-reference">
            净支出变化<b>{delta(now.net - then.net)}</b>
          </span>
        </div>
        <form
          className="fields"
          onSubmit={(e) => {
            e.preventDefault()
            void action.run(apply)
          }}
        >
          <div className="m-form-grid">
            <label>
              预算范围
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value)
                  const old = selected.find((b) => b.category === e.target.value)
                  setAmount(old ? (old.amount / 100).toFixed(2) : '')
                }}
              >
                <option value="">每月总预算</option>
                {settings.expenseCategories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              预算金额（元）
              <input
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
          </div>
          <button className="btn primary" disabled={action.busy}>
            <PiggyBank />
            保存预算
          </button>
        </form>
        {action.error}
        {selected.map((b) => {
          const used = totals(b.category ? current.filter((t) => t.category_id === b.category) : current).net
          const left = b.amount - used
          return (
            <div className="m-budget" key={b.category}>
              <div className="between wrap">
                <b>{b.category || '每月总预算'}</b>
                <small>
                  已用 {yuan(used)} / {yuan(b.amount)}
                </small>
                <button
                  className="link"
                  onClick={() => {
                    setAmount((b.amount / 100).toFixed(2))
                    setCategory(b.category)
                  }}
                >
                  修改
                </button>
                <button
                  className="link"
                  disabled={action.busy}
                  onClick={() =>
                    action.run(() => save(withFinance(settings, { budgets: remove(b.category) })))
                  }
                >
                  移除
                </button>
              </div>
              <div className="m-track">
                <i
                  style={{
                    background: left < 0 ? 'var(--rose)' : 'var(--sage)',
                    width: Math.min(100, Math.max(0, (used * 100) / b.amount)) + '%',
                  }}
                />
              </div>
              <small className={left < 0 ? 'danger' : 'muted'}>
                {left < 0 ? '已超出 ' : '还可用 '}
                {yuan(Math.abs(left))}
              </small>
            </div>
          )
        })}
        <h3>项目净支出</h3>
        {!projects.length && <small className="muted">本月暂无关联项目的支出。</small>}
        {projects.map((p) => (
          <div className="between wrap" key={p}>
            <span>{p}</span>
            <b>{yuan(totals(current.filter((t) => t.project_id === p)).net)}</b>
          </div>
        ))}
      </div>
    </Modal>
  )
}

export function StatementCheck({
  close,
  date,
  records,
}: {
  close: () => void
  date: string
  records: Transaction[]
}) {
  const { settings, save, notify } = useLife()
  const action = useAction()
  const bill = billFor(date, settings)
  const statements = settings.finance?.statements || []
  const current = statements.find((s) => s.end === bill.end)
  const [due, setDue] = useState(current ? (current.due / 100).toFixed(2) : '')
  const [payments, setPayments] = useState(current?.payments || [])
  const stale = !!current && current.verified !== paymentRevision(records, current.payments)
  const [checked, setChecked] = useState(!stale && !!current?.checked)
  const taken = new Set(statements.filter((s) => s.end !== bill.end).flatMap((s) => s.payments))
  const candidates = records
    .filter((r) => posted(r) && repayment(r) && !taken.has(r.id))
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
  const matched = candidates.filter((r) => payments.includes(r.id))
  const paid = totals(matched).repaid
  const amount = parseBalance(due)
  const diff = amount === null ? null : amount - paid
  async function commit() {
    if (amount === null) throw Error('请按银行账单填写应还金额。')
    const statement = {
      end: bill.end,
      due: amount,
      payments: matched.map((t) => t.id),
      checked,
      verified: paymentRevision(matched, payments),
    }
    await save(
      withFinance(settings, { statements: [...statements.filter((s) => s.end !== bill.end), statement] }),
    )
    notify('账期核对已保存')
    close()
  }
  return (
    <Modal title="核对信用卡还款" onClose={close}>
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault()
          void action.run(commit)
        }}
      >
        <p>
          {bill.start} 至 {bill.end}
        </p>
        <small className="muted">
          还款日 {bill.due || '请核对银行账单'}
          。按账单勾选相关还款，可跨账期选择，已归入其他账单的流水不再列出。
        </small>
        <label>
          账单应还（元）
          <input
            placeholder="按银行账单填写"
            inputMode="decimal"
            value={due}
            onChange={(e) => {
              setDue(e.target.value)
              setChecked(false)
            }}
          />
        </label>
        {stale && <small className="warning">有已关联的还款被作废或修改，请重新核对并保存。</small>}
        <div className="m-payments m-checks">
          {candidates.map((t) => (
            <label key={t.id}>
              <input
                type="checkbox"
                checked={payments.includes(t.id)}
                onChange={(e) => {
                  setChecked(false)
                  setPayments(e.target.checked ? [...payments, t.id] : payments.filter((id) => id !== t.id))
                }}
              />
              {occurredDay(t)} · {displayAccount(settings, t.account_id)} → 信用卡 · {yuan(t.amount_minor)}
            </label>
          ))}
          {!candidates.length && <small>暂无可选还款。请先记录转入信用卡的流水。</small>}
        </div>
        <div className="m-hint between wrap">
          <span>已选择 {yuan(paid)}</span>
          {diff !== null && (
            <b>
              {diff < 0 ? '超出 ' : '待还 '}
              {yuan(Math.abs(diff))}
            </b>
          )}
        </div>
        <div className="m-checks">
          <label>
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            已经与银行账单核对
          </label>
        </div>
        {action.error}
        <div className="m-form-actions">
          <button className="btn primary" disabled={action.busy}>
            <CalendarClock />
            保存核对
          </button>
        </div>
      </form>
    </Modal>
  )
}
