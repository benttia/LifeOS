import { useMemo, useState } from 'react'
import { Eye, EyeOff, Landmark, Plus, Settings2 } from 'lucide-react'
import { useLife } from '../life'
import { PageToolbar } from '../PageLayout'
import { active, addDays, base, moveMonth, now, today } from '../model'
import { Modal, useAction } from '../ui'
import { accountName, occurredDay, posted, types, yuan } from './finance'
import { balanceSheet, configured, parseBalance, withFinance } from './household'
import type { Account } from './types'
import { bookName, currentBook, fundingBook, listBooks, settingsForBook } from './books'
import { useBookRoot } from './BookScope'

export function FamilyCard() {
  const { date, settings, records, isLocked, unlockItem, navigate, save, notify } = useLife()
  const [show, setShow] = useState(false)
  const key = 'book:family'
  const locked = isLocked(key)
  const revealed = !locked && show
  const net = revealed
    ? balanceSheet(
        settingsForBook(settings, 'family'),
        active(records, 'transaction').filter((r) => fundingBook(r) === 'family'),
        date,
      ).net
    : null
  const open = async () => {
    try {
      if (currentBook(settings) !== 'family')
        await save({ ...settings, activeBookId: 'family', updated_at: now() })
      if (locked) unlockItem(key, () => navigate('money'))
      else navigate('money')
    } catch (e) {
      notify(String(e))
    }
  }
  return (
    <section className="card money-summary m-family-mini">
      <header className="m-head">
        <h2>
          <Landmark />
          {bookName(settings, 'family')} · 净资产
        </h2>
        <button className="m-text" onClick={() => void open()}>
          财务看板
        </button>
      </header>
      <div className="m-head">
        <strong className="m-home-net">
          {revealed ? (net === null ? '待补余额' : yuan(net)) : '••••••'}
        </strong>
        <button
          className="link"
          aria-label={revealed ? '隐藏家庭金额' : '查看家庭净资产'}
          onClick={() => (locked ? unlockItem(key, () => setShow(true)) : setShow(!revealed))}
        >
          {revealed ? <EyeOff /> : <Eye />}
          {revealed ? '隐藏' : locked ? '解锁' : '查看'}
        </button>
      </div>
      <small className="muted">{revealed ? '截至 ' + date : locked ? '已锁定' : '金额已隐藏'}</small>
    </section>
  )
}

export function StatementPage({ initialDate }: { initialDate: string }) {
  const { settings, save, notify, navigate } = useLife()
  const root = useBookRoot()
  const book = currentBook(settings)
  const { records } = root
  const accounts = configured(settings)
  const [cutoff, setCutoff] = useState(initialDate)
  const [owner, setOwner] = useState('')
  const [edit, setEdit] = useState<Account>()
  const [history, setHistory] = useState<Account>()
  const action = useAction()
  const txs = useMemo(
    () => active(records, 'transaction').filter((r) => fundingBook(r) === book),
    [records, book],
  )
  const sheet = balanceSheet(settings, txs, cutoff, owner)
  const owners = Array.from(new Set(accounts.map((a) => a.owner)))
  const snapshots = settings.finance?.snapshots || []
  const historyRows = snapshots
    .filter((s) => s.owner === owner && s.date <= cutoff)
    .sort((a, b) => b.date.localeCompare(a.date))
  const monthEnd = addDays(moveMonth(cutoff, 1), -1)
  const lastClose = monthEnd <= cutoff ? monthEnd : addDays(moveMonth(cutoff, 0), -1)
  const trend = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => {
        const end = i === 5 ? cutoff : addDays(moveMonth(cutoff, i - 4), -1)
        return { date: end, net: balanceSheet(settings, txs, end, owner).net }
      }),
    [cutoff, owner, settings, txs],
  )
  const max = Math.max(1, ...trend.map((t) => Math.abs(t.net ?? 0)))
  const fields = [
    { key: '资产合计', value: yuan(sheet.assets) },
    { key: '负债合计', value: yuan(sheet.liabilities) },
    { key: '净资产', value: sheet.net === null ? '待补余额' : yuan(sheet.net) },
    { key: '资产负债率', value: sheet.ratio === null ? '—' : (100 * sheet.ratio).toFixed(1) + '%' },
  ]
  const currentSnap = historyRows.find((s) => s.date === cutoff)
  const deltaAssets = currentSnap ? sheet.assets - currentSnap.assets : 0
  const deltaDebt = currentSnap ? sheet.liabilities - currentSnap.liabilities : 0
  const deltaNet = deltaAssets - deltaDebt
  async function snapshot() {
    if (sheet.net === null || currentSnap) return
    const snap = { date: cutoff, owner, assets: sheet.assets, liabilities: sheet.liabilities }
    await save(withFinance(settings, { snapshots: [...snapshots, snap] }))
    notify('报表快照已保存在本机')
  }
  return (
    <div className="money-page">
      <PageToolbar
        className="m-toolbar m-inline m-family-scope"
        start={
          <>
            <h2>资产负债表</h2>
            <select aria-label="报表范围" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">账本合计</option>
              {owners.map((o) => (
                <option value={o} key={o}>
                  {o}
                </option>
              ))}
            </select>
            <label>
              截至{' '}
              <input
                type="date"
                value={cutoff}
                max="9998-12-31"
                min="1001-01-01"
                onChange={(e) => {
                  if (e.target.value && e.target.validity.valid) setCutoff(e.target.value)
                }}
              />
            </label>
            <div className="seg">
              <button
                aria-pressed={cutoff === lastClose && cutoff !== today()}
                onClick={() => setCutoff(lastClose)}
              >
                最近月末
              </button>
              <button aria-pressed={cutoff === today()} onClick={() => setCutoff(today())}>
                今天
              </button>
            </div>
          </>
        }
      />
      {listBooks(settings).some((b) => b.id !== book && root.isLocked('book:' + b.id)) && (
        <small className="muted">其他账本已锁定，其代付流水未计入当前余额。解锁后再保存快照。</small>
      )}
      <div className="summary-strip m-stats">
        {fields.map((f, i) => (
          <div key={f.key} className="m-stat">
            <span>{f.key}</span>
            <strong className={i === 2 ? 'm-net-worth' : ''}>
              {sheet.net === null && i !== 2 ? '—' : f.value}
            </strong>
          </div>
        ))}
      </div>
      {sheet.net !== null && currentSnap && (deltaAssets !== 0 || deltaDebt !== 0) && (
        <details className="m-details m-snapshot-diff" key={owner + cutoff}>
          <summary>
            {deltaNet === 0
              ? '净资产与已存快照相同，资产和负债有变动'
              : '净资产比已存快照' + (deltaNet > 0 ? '多 ' : '少 ') + yuan(Math.abs(deltaNet))}
          </summary>
          {[
            { title: '资产', previous: currentSnap.assets, delta: deltaAssets },
            { title: '负债', previous: currentSnap.liabilities, delta: deltaDebt },
          ].map(({ title, previous, delta }) => (
            <div key={title} className="m-line">
              <b>{title}</b>
              <span>快照 {yuan(previous)}</span>
              <span>当前 {yuan(previous + delta)}</span>
              <b>{delta === 0 ? '无变化' : (delta > 0 ? '增加 ' : '减少 ') + yuan(Math.abs(delta))}</b>
            </div>
          ))}
        </details>
      )}
      {sheet.net === null && (
        <p className="m-warning">
          {sheet.rows.length
            ? '尚缺 ' +
              sheet.missing.map((a) => a.label).join('、') +
              ' 截止日前的余额。请设置期初余额，不使用的账户可取消纳入资产负债表。'
            : '该范围没有纳入报表的账户。'}
        </p>
      )}
      <div className="m-columns">
        <section className="card stack m-accounts">
          <header className="m-head">
            <h2>账户与余额</h2>
            <div className="row wrap">
              <button className="btn" onClick={() => navigate('family')}>
                收支账本
              </button>
              <button
                className="btn primary"
                onClick={() =>
                  setEdit({
                    id: '',
                    label: '',
                    owner: owner || '本人',
                    included: true,
                    disabled: false,
                    liability: false,
                    openings: [],
                  })
                }
              >
                <Plus />
                新增账户
              </button>
            </div>
          </header>
          <div>
            {accounts
              .filter((a) => !owner || owner === a.owner)
              .map((a) => {
                const row = sheet.rows.find((r) => r.id === a.id)
                const value = row?.balance
                const liability = value == null || value === 0 ? a.liability : value < 0
                return (
                  <div key={a.id} className="m-account">
                    <span className={liability ? 'danger' : 'muted'}>{liability ? '负债' : '资产'}</span>
                    <div>
                      <b>{a.label}</b>
                      <small>
                        {a.owner}
                        {a.disabled || !settings.accounts.includes(a.id) ? ' · 已停用' : ''}
                        {a.included ? '' : ' · 不纳入账本'}
                      </small>
                    </div>
                    <strong>{!row ? '未纳入' : value == null ? '缺少余额' : yuan(Math.abs(value))}</strong>
                    <div className="row">
                      <button className="link" onClick={() => setHistory(a)}>
                        历史
                      </button>
                      <button
                        className="icon-btn"
                        title={'设置' + a.label}
                        aria-label={'设置' + a.label}
                        onClick={() => setEdit(a)}
                      >
                        <Settings2 size={16} />
                      </button>
                    </div>
                  </div>
                )
              })}
          </div>
          <details className="m-details">
            <summary>哪些余额计入报表？</summary>
            <small className="muted">
              按归属人查看时，也包含未纳入账本合计的账户。透支计入负债，信用卡溢缴款计入资产。停用账户只影响后续记账。
            </small>
          </details>
        </section>
        <section className="card stack m-trend-panel">
          <header className="m-head">
            <h2>净资产变化</h2>
            <button
              className="btn"
              onClick={() => action.run(snapshot)}
              disabled={
                sheet.net === null ||
                !!currentSnap ||
                action.busy ||
                listBooks(settings).some((b) => b.id !== book && root.isLocked('book:' + b.id))
              }
            >
              {currentSnap ? '当日已存快照' : '保存报表快照'}
            </button>
          </header>
          {trend.some((t) => t.net !== null) ? (
            <>
              <div className="m-trend">
                {trend.map((t) => (
                  <div key={t.date}>
                    <small>{t.date}</small>
                    <div className="m-track">
                      <i
                        style={{
                          width: (Math.abs(t.net || 0) * 100) / max + '%',
                          background: (t.net ?? 0) < 0 ? 'var(--rose)' : 'var(--sage)',
                        }}
                      />
                    </div>
                    <b>{t.net === null ? '—' : yuan(t.net)}</b>
                  </div>
                ))}
              </div>
              <small className="muted">最近五个月末与截止日按有效流水计算。快照保留当时金额。</small>
            </>
          ) : (
            <p className="muted">补齐账户余额后可查看趋势并保存快照。</p>
          )}
          {action.error}
          {historyRows.length > 0 && (
            <details className="m-details">
              <summary>已存快照 · {historyRows.length} 份</summary>
              {historyRows.map((s) => (
                <div key={s.date} className="m-line m-snapshot">
                  <b>{s.date}</b>
                  <span>资产 {yuan(s.assets)}</span>
                  <span>负债 {yuan(s.liabilities)}</span>
                  <b>净资产 {yuan(s.assets - s.liabilities)}</b>
                </div>
              ))}
            </details>
          )}
        </section>
      </div>
      {edit && <AccountEditor account={edit} date={cutoff} close={() => setEdit(undefined)} />}
      {history && (
        <Modal title={history.label + ' · 账户历史'} onClose={() => setHistory(undefined)}>
          <div className="stack">
            <h3>余额基准</h3>
            {!history.openings.length && <p className="muted">暂无余额基准</p>}
            {history.openings.map((o) => (
              <div className="between" key={o.date}>
                <span>{o.date} 日初</span>
                <b>{yuan(o.amount)}</b>
              </div>
            ))}
            <h3>有效流水</h3>
            {txs
              .filter((t) => posted(t) && (t.account_id === history.id || t.target_account_id === history.id))
              .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
              .map((t) => (
                <div className="between" key={t.id}>
                  <span>
                    {occurredDay(t)} · {t.name || t.merchant || types[t.type]}
                  </span>
                  <b>
                    {t.type === 'expense' || (t.type === 'transfer' && t.account_id === history.id)
                      ? '−'
                      : '+'}
                    {yuan(t.amount_minor)}
                  </b>
                </div>
              ))}
          </div>
        </Modal>
      )}
    </div>
  )
}

function AccountEditor({ account, date, close }: { account: Account; date: string; close: () => void }) {
  const { settings, save, notify } = useLife()
  const options = configured(settings)
  const [label, setLabel] = useState(account.label)
  const [liability, setLiability] = useState(account.liability)
  const [included, setIncluded] = useState(account.included)
  const [owner, setOwner] = useState(account.owner)
  const [disabled, setDisabled] = useState(
    account.disabled || (!!account.id && !settings.accounts.includes(account.id)),
  )
  const [day, setDay] = useState(date)
  const at = (d: string) => account.openings.find((o) => o.date === d)
  const [balance, setBalance] = useState(at(date) ? (at(date)!.amount / 100).toFixed(2) : '')
  const action = useAction()
  async function submit() {
    if (!owner.trim() || !label.trim()) throw Error('请填写账户名称和归属人。')
    const id = account.id || base('transaction').id.replace('transaction_', 'account_')
    if (
      options.some(
        (a) =>
          a.id !== account.id &&
          (a.id === label.trim() || a.label === label.trim() || accountName(a.id) === label.trim()),
      )
    )
      throw Error('已有同名账户，请更换名称。')
    let openings = [...account.openings]
    if (balance.trim()) {
      const amount = parseBalance(balance)
      if (amount === null) throw Error('余额请填非负金额，最多两位小数。')
      if (!day) throw Error('请选择余额基准日期。')
      openings = [...openings.filter((o) => o.date !== day), { date: day, amount }].sort((a, b) =>
        b.date.localeCompare(a.date),
      )
    }
    const accounts = (settings.finance?.accounts || []).filter((a) => a.id !== id)
    const updated: Account = {
      id,
      label: label.trim(),
      liability,
      owner: owner.trim(),
      included,
      disabled,
      openings,
    }
    const next = withFinance(settings, { accounts: [...accounts, updated] })
    if (!settings.accounts.includes(id) && !disabled) next.accounts = [...settings.accounts, id]
    await save(next)
    notify('账户已保存')
    close()
  }
  return (
    <Modal title={account.id ? '账户与余额设置' : '新增账户'} onClose={close}>
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault()
          void action.run(submit)
        }}
      >
        <div className="m-form-grid">
          <label>
            账户名称
            <input
              required
              maxLength={40}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="例如家庭存款"
            />
          </label>
          <label>
            归属人
            <input
              maxLength={40}
              required
              list="m-owners"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
            />
          </label>
          <datalist id="m-owners">
            {Array.from(new Set(['本人', '家庭共有', ...options.map((a) => a.owner)])).map((v) => (
              <option key={v}>{v}</option>
            ))}
          </datalist>
          <label className="m-wide">
            账户类型
            <select
              disabled={!!account.openings.length || account.id === 'credit'}
              value={liability ? 'debt' : 'asset'}
              onChange={(e) => setLiability(e.target.value === 'debt')}
            >
              <option value="asset">资产 · 现金、存款或钱包余额</option>
              <option value="debt">负债 · 信用卡或贷款</option>
            </select>
          </label>
          <label>
            余额基准日期
            <input
              type="date"
              min="1001-01-01"
              max="9998-12-31"
              value={day}
              onChange={(e) => {
                const d = e.target.value
                setDay(d)
                setBalance(at(d) ? (at(d)!.amount / 100).toFixed(2) : at(day) ? '' : balance)
              }}
            />
          </label>
          <label>
            期初余额（元）
            <input
              value={balance}
              inputMode="decimal"
              placeholder={liability ? '日初欠款' : '日初余额'}
              onChange={(e) => setBalance(e.target.value)}
            />
          </label>
        </div>
        <small className="muted">
          基准为当日 00:00 的{liability ? '欠款' : '余额'}
          ，以正数或零填写。当天及之后的有效流水另计。填写新日期可校正余额，同一日将更新原值，留空则不修改。
        </small>
        {account.openings.length > 0 && (
          <div className="row wrap">
            <small>历史基准</small>
            {account.openings.map((o) => (
              <button
                key={o.date}
                className="badge"
                type="button"
                onClick={() => {
                  setDay(o.date)
                  setBalance((o.amount / 100).toFixed(2))
                }}
              >
                {o.date} · {yuan(o.amount)}
              </button>
            ))}
          </div>
        )}
        <div className="row wrap m-checks">
          <label>
            <input type="checkbox" checked={included} onChange={(e) => setIncluded(e.target.checked)} />
            纳入资产负债表
          </label>
          <label>
            <input type="checkbox" checked={disabled} onChange={(e) => setDisabled(e.target.checked)} />
            停用账户
          </label>
        </div>
        {action.error}
        <div className="m-form-actions">
          <button type="button" className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={action.busy}>
            保存账户
          </button>
        </div>
      </form>
    </Modal>
  )
}
