import { useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowRightLeft, Check, CircleAlert, ReceiptText, RotateCcw, Trash2 } from 'lucide-react'
import { active, base, iso, now, today, type Save, type Settings, type Transaction } from '../model'
import { useLife } from '../life'
import { BookPicker, useBookRoot, useBookScope } from './BookScope'
import { bookName, bookOf, currentBook, fundingBook, settingsForBook } from './books'
import { displayAccount, enabled, nextDate, templateFrom, withFinance } from './household'
import type { Template } from './types'
import { Modal } from '../ui'
import { PurchasePicker, purchaseOptions } from './PurchasePicker'
import { duplicate, occurredDay, posted, refunded, toMinor, types, validationError, yuan } from './finance'

export interface MoneyProps {
  records: Transaction[]
  date: string
  onDate: (day: string) => void
  onEdit: (record?: Transaction, refund?: boolean) => void
  onMore: () => void
  settings: Settings
}
interface EditorProps extends MoneyProps {
  initialDay?: string
  record?: Transaction
  template?: Template
  refund?: boolean
  onClose: () => void
  onSave: Save
}
type Kind = Transaction['type']
type PaymentChoice = { account: string; target: string; category: string; channel: string }
type Confirmation = 'duplicate' | 'void' | null
const options = (list: string[], fallback?: string | null) =>
  Array.from(new Set(fallback ? [...list, fallback] : list)).filter(Boolean)

export function MoneyEditor(props: EditorProps) {
  const root = useBookRoot()
  const [book, selectBook] = useState(() =>
    props.record
      ? bookOf(props.record)
      : props.template
        ? bookOf(props.template.fields)
        : currentBook(root.settings),
  )
  const life = useBookScope(book)
  const key = 'book:' + book
  const fixed = !!(props.record || props.template)
  if (root.isLocked(key))
    return (
      <Modal title="账本已锁定" onClose={props.onClose}>
        <div className="fields">
          <BookPicker id={book} select={selectBook} disabled={fixed} />
          <button className="btn primary" onClick={() => root.unlockItem(key)}>
            解锁账本
          </button>
        </div>
      </Modal>
    )
  return (
    <LedgerEditor
      {...props}
      settings={life.settings}
      records={active(life.records, 'transaction')}
      onSave={life.save}
      book={book}
      selectBook={selectBook}
      fixed={fixed}
    />
  )
}

function LedgerEditor({
  settings,
  record,
  refund,
  onDate,
  onClose,
  onSave,
  template,
  initialDay,
  records,
  book,
  selectBook,
  fixed,
}: EditorProps & { book: string; selectBook: (id: string) => void; fixed: boolean }) {
  const life = useLife()
  const root = useBookRoot()
  const current = refund ? undefined : record
  const preset = current || template?.fields
  const prefs = settings.finance
  const [type, setType] = useState<Kind>(refund ? 'refund' : (preset?.type ?? 'expense'))
  const [funding, setFunding] = useState(preset ? fundingBook(preset) : book)
  const sourceBook = type === 'expense' ? funding : book
  const sourceSettings = settingsForBook(root.settings, sourceBook)
  const fundingLocked = root.isLocked('book:' + sourceBook)
  const accounts = options(options(enabled(sourceSettings), current?.account_id), current?.target_account_id)
  const accountName = (id: string) => displayAccount(sourceSettings, id)
  const defaultAccount =
    sourceSettings.finance?.defaultAccount && accounts.includes(sourceSettings.finance.defaultAccount)
      ? sourceSettings.finance.defaultAccount
      : accounts[0] || ''
  const defaultCategory =
    prefs?.defaultCategory && settings.expenseCategories.includes(prefs.defaultCategory)
      ? prefs.defaultCategory
      : settings.expenseCategories[0] || ''
  const [seed] = useState(() => current ?? base('transaction'))
  const [day, setDay] = useState(current ? occurredDay(current) : template?.next || initialDay || today())
  const [name, setName] = useState(() => {
    // Legacy expenses can have only a merchant. Prefill new copies without rewriting the source.
    if (refund) {
      const title = record?.name?.trim() || record?.merchant?.trim()
      return title ? title.slice(0, 178) + '退款' : ''
    }
    if (template?.fields.type === 'expense' && !template.fields.name?.trim())
      return template.fields.merchant?.trim().slice(0, 180) || ''
    return preset?.name || ''
  })
  const [amount, setAmount] = useState(preset ? (preset.amount_minor / 100).toFixed(2) : '')
  const [account, setAccount] = useState(
    preset && accounts.includes(preset.account_id) ? preset.account_id : defaultAccount,
  )
  const [target, setTarget] = useState(
    preset?.target_account_id && accounts.includes(preset.target_account_id)
      ? preset.target_account_id
      : accounts.find((a) => a !== account) || '',
  )
  const [channel, setChannel] = useState(preset ? preset.channel_id || '' : prefs?.defaultChannel || '')
  const [category, setCategory] = useState(preset?.category_id || defaultCategory)
  const choices = useRef<Partial<Record<Kind, PaymentChoice>>>({})
  const [source, setSource] = useState((refund ? record?.id : current?.linked_transaction_id) || '')
  const [merchant, setMerchant] = useState(preset?.merchant || '')
  const [note, setNote] = useState(preset?.note || '')
  const [project, setProject] = useState(preset?.project_id || '')
  const [space, setSpace] = useState(preset ? preset.space_id || '' : life.spaceId || '')
  const [payer, setPayer] = useState(preset?.payer || '')
  const [reimbursement, setReimbursement] = useState(preset?.reimbursement || '')
  const [cycle, setCycle] = useState<Template['cycle']>('none')
  const [templateName, setTemplateName] = useState('')
  const spaces = active(life.records, 'space').filter(
    (s) => (s.enabled && s.modules.includes('money')) || s.id === space,
  )
  const projects = active(life.records, 'project').filter((p) => !p.archived || p.title === project)
  const [confirm, setConfirm] = useState<Confirmation>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [showReturns, expandReturns] = useState(false)
  const formValues = JSON.stringify([
    book,
    funding,
    type,
    day,
    name,
    amount,
    account,
    target,
    channel,
    category,
    source,
    merchant,
    note,
    project,
    space,
    payer,
    reimbursement,
    cycle,
    templateName,
  ])
  const initial = useRef(formValues)
  const lock = useRef(false)
  const voided = current?.status === 'voided'
  const isTransfer = type === 'transfer'
  const isRefund = type === 'refund'
  const groups = type === 'income' ? settings.incomeCategories : settings.expenseCategories
  const paidBack = useMemo(() => refunded(records, current?.id), [records, current?.id])
  const originals = useMemo(
    () =>
      isRefund
        ? purchaseOptions(
            records.filter((t) => t.id !== current?.id),
            settings,
            paidBack,
          )
        : [],
    [records, settings, paidBack, current?.id, isRefund],
  )
  const original =
    isRefund && source
      ? records.find((t) => t.id === source && posted(t) && t.type === 'expense' && t.id !== current?.id)
      : undefined
  const available = original ? original.amount_minor - (paidBack.get(original.id) ?? 0) : 0
  const originalRefunds = current ? (paidBack.get(current.id) ?? 0) : 0
  // Only an explicit reassignment of the purchase should change existing refunds.
  const returns =
    originalRefunds && current
      ? records
          .filter((r) => posted(r) && r.type === 'refund' && r.linked_transaction_id === current.id)
          .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
      : []
  const refundsToMove =
    current?.type === 'expense' &&
    type === 'expense' &&
    originalRefunds > 0 &&
    (project.trim() !== (current.project_id?.trim() || '') || space !== (current.space_id || ''))
      ? returns
      : []

  function requestClose() {
    if (lock.current) return
    if (formValues !== initial.current) setDiscard(true)
    else onClose()
  }

  function reset() {
    setConfirm(null)
    setError('')
  }

  function switchBook(id: string, onlyFunding = false) {
    const next = settingsForBook(root.settings, id)
    const available = enabled(next)
    const first = available.find((a) => a === next.finance?.defaultAccount) || available[0] || ''
    reset()
    choices.current = {}
    if (!onlyFunding) {
      selectBook(id)
      setSource('')
      setTarget(available.find((a) => a !== first) || '')
    }
    setFunding(id)
    setAccount(first)
  }
  function chooseType(next: Kind) {
    if (type === next) return
    reset()
    // Amount and description follow the entry. A transfer's accounts must not
    // silently replace the account selected for an expense or income.
    choices.current[type] = { account, target, category, channel }
    setType(next)
    if (funding !== book) {
      switchBook(book, true)
      setCategory(next === 'income' ? settings.incomeCategories[0] || '' : defaultCategory)
      setTarget(
        enabled(settings).find((a) => a !== (settings.finance?.defaultAccount || enabled(settings)[0])) || '',
      )
      return
    }
    const previous = choices.current[next]
    if (previous) {
      setAccount(previous.account)
      setTarget(previous.target)
      setCategory(previous.category)
      setChannel(previous.channel)
    } else if (next === 'transfer') {
      const from = accounts.includes('bank') ? 'bank' : accounts[0] || ''
      setAccount(from)
      setTarget(
        from !== 'credit' && accounts.includes('credit')
          ? 'credit'
          : accounts.find((id) => id !== from) || '',
      )
    } else if (next !== 'refund') {
      setCategory(next === 'expense' ? defaultCategory : settings.incomeCategories[0] || '')
      if (type === 'transfer' || type === 'refund') {
        setAccount(defaultAccount)
        setChannel(prefs?.defaultChannel || '')
      }
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (lock.current) return
    setError('')
    const stamp = now()
    let draft: Transaction
    if (current && confirm === 'void') {
      draft = { ...current, updated_at: stamp, status: 'voided' }
    } else {
      const minor = toMinor(amount)
      if (minor === null) return setError('请输入大于零的金额，最多两位小数。')
      if (type === 'expense' && !name.trim() && (current?.type !== 'expense' || current.name?.trim()))
        return setError('请填写支出名称，例如买菜。')
      if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return setError('请选择交易日期。')
      draft = {
        ...seed,
        book_id: book,
        funding_book_id: isRefund ? original?.funding_book_id : sourceBook === book ? undefined : sourceBook,
        type,
        currency: 'CNY',
        status: 'posted',
        amount_minor: minor,
        occurred_at:
          current && occurredDay(current) === day ? current.occurred_at : iso(day, stamp.slice(11, 16)),
        updated_at: stamp,
        name: name.trim() || undefined,
        project_id: isRefund ? original?.project_id || null : project.trim() || null,
        space_id: isRefund ? original?.space_id || null : space || null,
        payer: payer.trim() || undefined,
        reimbursement:
          type === 'expense' && (reimbursement === 'pending' || reimbursement === 'done')
            ? reimbursement
            : undefined,
        account_id: isRefund ? (original?.account_id ?? '') : account,
        target_account_id: isTransfer ? target : null,
        category_id: isTransfer ? null : isRefund ? (original?.category_id ?? null) : category,
        channel_id: isRefund ? (original?.channel_id ?? null) : channel || null,
        linked_transaction_id: isRefund ? source || null : null,
        merchant: merchant.trim() || (isRefund ? original?.merchant : null) || null,
        note: note.trim() || null,
      }
    }
    if (returns.length && fundingBook(draft) !== fundingBook(current!))
      return setError('已关联退款，无法更换付款账本。')
    if (root.isLocked('book:' + fundingBook(draft))) return setError('付款账本已锁定，请先解锁。')
    const issue = validationError(records, draft)
    if (issue) {
      setConfirm(null)
      return setError(issue)
    }
    if (!confirm && !current?.imported && duplicate(records, draft)) return setConfirm('duplicate')
    lock.current = true
    setSaving(true)
    try {
      const templates = prefs?.templates || []
      const edits: (Transaction | Settings)[] = [draft]
      for (const r of refundsToMove) {
        edits.push({ ...r, project_id: draft.project_id, space_id: draft.space_id, updated_at: stamp })
      }
      if (template?.next) {
        edits.push(
          withFinance(settings, {
            templates: templates.map((t) =>
              t.id === template.id ? { ...t, next: nextDate(t.next, t.cycle, t.day) } : t,
            ),
          }),
        )
      } else if (posted(draft) && !isRefund && (templateName.trim() || cycle !== 'none')) {
        const title = templateName.trim() || name.trim() || draft.category_id || types[draft.type]
        edits.push(withFinance(settings, { templates: [...templates, templateFrom(draft, title, cycle)] }))
      }
      await onSave(...edits)
      // Reviewing old entries must not move the workday or the household opening date.
      if (!current) onDate(occurredDay(draft))
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setConfirm(null)
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  return (
    <Modal
      title={
        voided
          ? '已作废的流水'
          : current
            ? '编辑流水'
            : refund
              ? '登记退款'
              : template?.next
                ? '确认周期记账'
                : '记一笔'
      }
      onClose={requestClose}
    >
      <form className="money-form" onSubmit={save} onChange={reset} noValidate>
        <fieldset disabled={saving || confirm === 'void'}>
          <BookPicker id={book} select={switchBook} disabled={fixed} />
          <div className="m-segments m-types" aria-label="交易类型">
            {(Object.keys(types) as Kind[]).map((key) => (
              <button key={key} type="button" aria-pressed={type === key} onClick={() => chooseType(key)}>
                {types[key]}
              </button>
            ))}
          </div>
          {initialDay && !current && day && day !== today() && (
            <div className="hint between">
              <span>这笔账将记在 {day}</span>
              <button
                type="button"
                className="link"
                onClick={() => {
                  reset()
                  setDay(today())
                }}
              >
                改为今天
              </button>
            </div>
          )}
          <div className="m-amount-field">
            <span aria-hidden="true">¥</span>
            <input
              aria-label="金额"
              placeholder="0.00"
              inputMode="decimal"
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              maxLength={16}
            />
            {isRefund && original && (
              <button
                type="button"
                className="m-text"
                onClick={() => {
                  reset()
                  setAmount((available / 100).toFixed(2))
                }}
              >
                全退
              </button>
            )}
          </div>
          {template?.next && (
            <p className="m-hint">
              {template.title} · 本期 {template.next}，确认保存后进入下一期。
            </p>
          )}
          <label className="m-name">
            {types[type]}名称
            <input
              maxLength={180}
              aria-label={types[type] + '名称'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                type === 'expense'
                  ? current?.type === 'expense' && !current.name
                    ? '旧流水可补填名称'
                    : '必填，例如买菜、买衣服'
                  : '选填'
              }
            />
          </label>
          {isRefund && (
            <>
              <PurchasePicker options={originals} day={day} source={source} select={setSource} />
              {original && (
                <div className="m-hint">
                  <ReceiptText size={15} />
                  {fundingBook(original) === book
                    ? accountName(original.account_id)
                    : bookName(root.settings, fundingBook(original)) + '代付'}{' '}
                  · {original.category_id || '待分类'}，还可退 {yuan(available)}
                </div>
              )}
            </>
          )}
          <div className="m-form-grid">
            {!isRefund && (
              <>
                {isTransfer ? (
                  <label>
                    转出账户
                    <select
                      value={account}
                      onChange={(e) => {
                        const id = e.target.value
                        if (id === target) setTarget(account)
                        setAccount(id)
                      }}
                    >
                      {accounts.map((id) => (
                        <option value={id} key={id}>
                          {accountName(id)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label>
                    分类
                    <select value={category} onChange={(e) => setCategory(e.target.value)}>
                      {options(groups, category).map((name) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  </label>
                )}
                {type === 'expense' && (
                  <BookPicker
                    id={funding}
                    select={(id) => switchBook(id, true)}
                    disabled={!!returns.length}
                    label="付款账本"
                  />
                )}
                <label>
                  {isTransfer ? '转入账户' : '账户'}
                  <select
                    value={isTransfer ? target : account}
                    disabled={fundingLocked}
                    onChange={(e) => (isTransfer ? setTarget : setAccount)(e.target.value)}
                  >
                    {accounts.map((id) => (
                      <option value={id} key={id} disabled={isTransfer && id === account}>
                        {fundingLocked ? '付款账本已锁定' : accountName(id)}
                      </option>
                    ))}
                  </select>
                </label>
                {fundingLocked && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => root.unlockItem('book:' + sourceBook)}
                  >
                    解锁付款账本
                  </button>
                )}
                <label>
                  支付渠道
                  <select value={channel} onChange={(e) => setChannel(e.target.value)}>
                    <option value="">不指定</option>
                    {options(['微信', '支付宝'], current?.channel_id).map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <label>
              交易日期
              <input
                type="date"
                min="1000-01-01"
                max="9999-12-31"
                value={day}
                onChange={(e) => setDay(e.target.value)}
              />
            </label>
            <label>
              商户或来源
              <input
                maxLength={100}
                placeholder={isRefund ? original?.merchant || '选填' : '选填'}
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
              />
            </label>
            <label>
              备注
              <input
                placeholder="选填"
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </div>
          {current?.imported && (
            <small className="muted">
              导入自 {current.imported.channel} · {current.imported.filename} · 第 {current.imported.row} 行
            </small>
          )}
          {!isRefund && (
            <details className="m-details">
              <summary>
                项目、工作区、付款人{type === 'expense' ? '、报销' : ''}
                {!template?.next ? '与模板' : ''}
              </summary>
              <div className="m-form-grid">
                <label>
                  关联项目
                  <input
                    list="money-projects"
                    value={project}
                    placeholder="选择或填写项目"
                    maxLength={100}
                    onChange={(e) => {
                      const title = e.target.value
                      setProject(title)
                      const id = projects.find((p) => p.title === title)?.space_id
                      if (id && spaces.some((s) => s.id === id)) setSpace(id)
                    }}
                  />
                  <datalist id="money-projects">
                    {projects.map((p) => (
                      <option key={p.id} value={p.title} />
                    ))}
                  </datalist>
                </label>
                <label>
                  所属工作区
                  <select value={space} onChange={(e) => setSpace(e.target.value)}>
                    <option value="">不关联</option>
                    {spaces.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                    {space && !spaces.some((s) => s.id === space) && (
                      <option value={space}>保留原工作区</option>
                    )}
                  </select>
                </label>
                <label>
                  付款人
                  <input
                    maxLength={40}
                    list="money-owners"
                    value={payer}
                    onChange={(e) => setPayer(e.target.value)}
                    placeholder="选填"
                  />
                  <datalist id="money-owners">
                    {Array.from(
                      new Set(['本人', '家庭共有', ...(prefs?.accounts || []).map((a) => a.owner)]),
                    ).map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </datalist>
                </label>
                {type === 'expense' && (
                  <label>
                    报销进度
                    <select value={reimbursement} onChange={(e) => setReimbursement(e.target.value)}>
                      <option value="">无需报销</option>
                      <option value="pending">待报销</option>
                      <option value="done">已报销</option>
                    </select>
                  </label>
                )}
                {!template?.next && (
                  <>
                    <label>
                      另存记账模板
                      <input
                        value={templateName}
                        onChange={(e) => setTemplateName(e.target.value)}
                        placeholder="填写模板名后保存"
                        maxLength={60}
                      />
                    </label>
                    <label>
                      周期记账
                      <select value={cycle} onChange={(e) => setCycle(e.target.value as Template['cycle'])}>
                        <option value="none">不重复</option>
                        <option value="week">每周</option>
                        <option value="month">每月</option>
                        <option value="year">每年</option>
                      </select>
                    </label>
                    {cycle !== 'none' && (
                      <small className="m-wide">
                        下一期可在“模板与周期”中确认入账，到期前后均不会自动扣款。
                      </small>
                    )}
                  </>
                )}
              </div>
            </details>
          )}
          {isTransfer && (
            <div className="m-hint">
              <ArrowRightLeft size={16} />
              {target === 'credit' ? '这笔转账会列为信用卡还款，不重复计算支出。' : '转账不计入收入或支出。'}
            </div>
          )}
          {originalRefunds > 0 && (
            <div className="m-hint">
              <RotateCcw size={15} />
              <div>
                <div className="m-return-history">
                  <button
                    type="button"
                    className="link"
                    aria-expanded={showReturns}
                    onClick={() => expandReturns(!showReturns)}
                  >
                    已退 {yuan(originalRefunds)} · {showReturns ? '收起' : '查看'} {returns.length} 笔退款
                  </button>
                  {showReturns &&
                    returns.map((r) => (
                      <div key={r.id}>
                        {occurredDay(r)} · {r.name || r.merchant || r.note || '退款'} · {yuan(r.amount_minor)}
                      </div>
                    ))}
                </div>
                {refundsToMove.length
                  ? `保存时将同步更新 ${refundsToMove.length} 笔关联退款的项目和工作区。`
                  : '如需变更类别或账户，请先处理对应退款。'}
              </div>
            </div>
          )}
        </fieldset>
        {(confirm || error) && (
          <div role="alert" className="m-warning">
            <CircleAlert size={16} />
            {error ||
              (confirm === 'duplicate'
                ? '已有同日、同账户、同金额的同类流水，请核对后再保存。'
                : '确定作废这笔流水？原始记录将保留，并从统计中排除。')}
          </div>
        )}
        <div className="m-form-actions">
          {current && !voided && !confirm && (
            <button
              type="button"
              className="m-text m-danger"
              disabled={saving}
              onClick={() => {
                setError('')
                setConfirm('void')
              }}
            >
              <Trash2 size={15} />
              作废
            </button>
          )}
          <button className="btn" type="button" disabled={saving} onClick={confirm ? reset : requestClose}>
            {confirm ? '返回修改' : '取消'}
          </button>
          <button className="btn primary" type="submit" disabled={saving}>
            <Check size={16} />
            {saving
              ? '保存中…'
              : confirm === 'duplicate'
                ? '仍然保存'
                : confirm === 'void'
                  ? '确认作废'
                  : voided
                    ? '恢复这笔流水'
                    : '保存记录'}
          </button>
        </div>
      </form>
      {discard && (
        <Modal title="这笔流水还没有保存" onClose={() => setDiscard(false)}>
          <p>关闭后，将丢失本次填写的内容。</p>
          <div className="m-form-actions" style={{ marginTop: 18 }}>
            <button className="btn" onClick={onClose}>
              放弃更改
            </button>
            <button className="btn primary" data-focus onClick={() => setDiscard(false)}>
              继续编辑
            </button>
          </div>
        </Modal>
      )}
    </Modal>
  )
}
