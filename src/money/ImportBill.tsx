import { useEffect, useMemo, useRef, useState } from 'react'
import { FileSpreadsheet, FileUp } from 'lucide-react'
import { useLife } from '../life'
import { active, type Transaction } from '../model'
import { Modal, useAction } from '../ui'
import { assignAccounts, ImportIssue, paymentGroups, prepareImport, readBill, type ImportRow } from './bills'
import { occurredDay, refunded, totals, types, yuan } from './finance'
import { PurchasePicker, purchaseOptions } from './PurchasePicker'
import { displayAccount, enabled } from './household'
import type { Channel } from './types'
import { BookPicker, useBookRoot, useBookScope } from './BookScope'
import { currentBook, bookName } from './books'

const pageSize = 12
export function ImportBill({
  close,
  done,
}: {
  close: () => void
  done: (ids: Set<string>, book: string) => void
}) {
  const life = useLife()
  const root = useBookRoot()
  const [book, chooseBook] = useState(() => currentBook(life.settings))
  const [changeTo, askChange] = useState('')
  const { settings, records, save, notify, spaceId } = useBookScope(book)
  const existing = useMemo(() => active(records, 'transaction'), [records])
  const accounts = enabled(settings)
  const defaultAccount = settings.finance?.defaultAccount
  const initialAccount =
    defaultAccount && accounts.includes(defaultAccount) ? defaultAccount : accounts[0] || ''
  const [channel, setChannel] = useState<Channel>('微信')
  const [filename, setFilename] = useState('')
  const [rows, replaceRows] = useState<ImportRow[]>([])
  const [issue, setIssue] = useState<ImportIssue>()
  const [override, setOverride] = useState<{ account: string; source?: string; count: number }>()
  const previewTable = useRef<HTMLDivElement>(null)
  function setRows(next: ImportRow[]) {
    setIssue(undefined)
    setOverride(undefined)
    replaceRows(next)
  }
  function assign(account: string, source?: string, force = false) {
    const { next, preserved } = assignAccounts(rows, account, source, force)
    setRows(next)
    if (preserved) setOverride({ account, source, count: preserved })
  }
  const [page, setPage] = useState(0)
  const action = useAction()
  useEffect(() => {
    if (!issue || action.busy) return
    const field = previewTable.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    field?.focus({ preventScroll: true })
    field?.scrollIntoView({ block: 'center' })
  }, [issue, action.busy])
  const selected = useMemo(() => rows.filter((r) => r.selected && !r.error).map((r) => r.tx), [rows])
  const pending = rows.filter((r) => r.selected && !r.error && r.tx.type !== 'refund' && !r.tx.account_id)
  const missingMethods = new Set(pending.map((r) => r.source))
  const groups = useMemo(() => [...paymentGroups(rows)], [rows])
  const common = groups[0]?.[1].account || ''
  const uniform = groups.every(([, g]) => g.account === common) ? common : ''
  const purchases = useMemo(() => {
    if (!rows.slice(page * pageSize, (page + 1) * pageSize).some((r) => r.tx.type === 'refund' && !r.error))
      return []
    const list = [...selected, ...existing]
    return purchaseOptions(list, settings, refunded(list), new Set(selected.map((t) => t.id)))
  }, [existing, settings, selected, rows, page])
  const summary = totals(selected)
  const invalid = rows.filter((r) => r.error).length
  const channels: Channel[] = ['微信', '支付宝']
  const pages = Math.ceil(rows.length / pageSize)
  const accountOptions = accounts.map((id) => (
    <option key={id} value={id}>
      {displayAccount(settings, id)}
    </option>
  ))
  async function preview(file: File) {
    setRows([])
    setPage(0)
    setFilename(file.name)
    const parsed = await readBill(file, channel, settings, initialAccount)
    setRows(parsed)
  }
  async function commit() {
    let incoming: Transaction[]
    try {
      incoming = prepareImport(rows, existing, spaceId)
    } catch (error) {
      if (!(error instanceof ImportIssue)) throw error
      const index = rows.findIndex((r) => r.tx.id === error.tx.id)
      setPage(Math.floor(index / pageSize))
      setIssue(error)
      return
    }
    if (!incoming.length) throw Error('请先选择要导入的流水。')
    await save(...incoming)
    done(new Set(incoming.map((t) => t.id)), book)
    notify(
      bookName(settings, book) +
        '已写入 ' +
        incoming.length +
        ' 笔，跳过 ' +
        (rows.length - incoming.length) +
        ' 笔',
    )
  }

  function update(row: ImportRow, patch: Partial<Transaction>, selected = row.selected) {
    setRows(
      rows.map((r) =>
        r === row
          ? {
              ...r,
              selected,
              manualAccount: r.manualAccount || patch.account_id !== undefined,
              tx: { ...r.tx, ...patch },
            }
          : r,
      ),
    )
  }
  if (root.isLocked('book:' + book))
    return (
      <Modal title="账本已锁定" onClose={close}>
        <button className="btn" onClick={close}>
          关闭导入
        </button>
      </Modal>
    )
  return (
    <Modal
      title="导入账单"
      onClose={() => {
        if (!action.busy) close()
      }}
    >
      <div className="stack m-import">
        <BookPicker
          label="导入账本"
          id={book}
          disabled={action.busy}
          select={(id) => {
            if (book === id) return
            if (rows.length) {
              askChange(id)
              return
            }
            chooseBook(id)
            setRows([])
            setFilename('')
          }}
        />
        {changeTo && (
          <Modal title="更改导入账本" onClose={() => askChange('')}>
            <div className="stack">
              <p>切换到{bookName(settings, changeTo)}会清空预览和修改，需要重新选择账单文件。</p>
              <div className="m-form-actions">
                <button className="btn" onClick={() => askChange('')}>
                  保留预览
                </button>
                <button
                  className="btn primary"
                  onClick={() => {
                    chooseBook(changeTo)
                    askChange('')
                    setRows([])
                    setFilename('')
                  }}
                >
                  切换账本
                </button>
              </div>
            </div>
          </Modal>
        )}
        <div className="m-toolbar">
          <div className="m-segments">
            {channels.map((c) => (
              <button
                key={c}
                aria-pressed={channel === c}
                disabled={action.busy}
                onClick={() => {
                  if (c !== channel) {
                    setRows([])
                    setChannel(c)
                    setFilename('')
                  }
                }}
              >
                {c === '微信' ? '微信支付' : c}
              </button>
            ))}
          </div>
          <label className="btn m-file">
            <FileUp />
            {filename ? '更换文件' : '选择账单文件'}
            <input
              type="file"
              accept=".csv,.xlsx"
              disabled={action.busy}
              aria-label="选择账单文件"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void action.run(() => preview(file))
                e.target.value = ''
              }}
            />
          </label>
        </div>
        {!rows.length ? (
          <div className="m-import-intro">
            <FileSpreadsheet size={36} />
            <h3>从{channel === '微信' ? '微信支付' : '支付宝'}导入明细</h3>
            <p>请先在本机解压，再选择原始 CSV 或 XLSX 文件。支持 UTF-8 和 GBK 编码。所有解析均在本机完成。</p>
            <small>只导入勾选的记录，不检查重复。多次导入同一份文件会再次记账。</small>
          </div>
        ) : (
          <>
            <div className="m-between m-inline m-toolbar">
              <span className="ellipsis" title={filename}>
                {filename} · {rows.length} 行
              </span>
              {groups.length > 0 && (
                <label>
                  统一付款账户{' '}
                  <select disabled={action.busy} value={uniform} onChange={(e) => assign(e.target.value)}>
                    <option value="" disabled>
                      {pending.length ? '请选择账户' : '分别设置'}
                    </option>
                    {accountOptions}
                  </select>
                </label>
              )}
            </div>
            {groups.length > 1 && (
              <section className="m-methods m-inline" aria-label="按原支付方式分配账户">
                <div className="between wrap">
                  <b>按原支付方式分配账户</b>
                  <small>
                    {pending.length ? '还有 ' + pending.length + ' 笔待分配' : '仅导入勾选的记录'}
                  </small>
                </div>
                <div className="m-method-list">
                  {groups.map(([source, group]) => (
                    <label key={source}>
                      <span className="ellipsis" title={source}>
                        {source || '未注明'}
                      </span>
                      <small>{group.count} 笔</small>
                      <select
                        aria-label={(source || '未注明') + '的实际账户'}
                        disabled={action.busy}
                        value={group.account}
                        onChange={(e) => assign(e.target.value, source)}
                      >
                        <option value="" disabled>
                          {missingMethods.has(source) ? '请选择账户' : '分别设置'}
                        </option>
                        {accountOptions}
                      </select>
                    </label>
                  ))}
                </div>
              </section>
            )}
            {override && (
              <div className="m-protected row wrap" role="status">
                <span>
                  已保留 {override.count} 笔手动设置
                  {override.source !== undefined && '（' + (override.source || '未注明') + '）'}
                </span>
                <button
                  className="link"
                  disabled={action.busy}
                  onClick={() => assign(override.account, override.source, true)}
                >
                  覆盖这 {override.count} 笔，改为{displayAccount(settings, override.account)}
                </button>
              </div>
            )}
            <small className="muted">
              {!override && '批量设置会保留手动选择的账户。'}
              {rows.some((r) => r.tx.type === 'refund') && '退款须选择原消费，沿用其账户、分类和工作区。'}
              {invalid > 0 ? '有 ' + invalid + ' 行无法入账，已标明原因。' : ''}重复导入将再次记账。
            </small>
            <div className="m-toolbar">
              <div className="row wrap">
                <button
                  className="link"
                  disabled={action.busy}
                  onClick={() => setRows(rows.map((r) => ({ ...r, selected: !r.error })))}
                >
                  全选可读行
                </button>
                <button
                  className="link"
                  disabled={action.busy}
                  onClick={() => setRows(rows.map((r) => ({ ...r, selected: false })))}
                >
                  全不选
                </button>
                {rows.length > 3 && <small>可滚动查看明细</small>}
              </div>
              {pages > 1 && (
                <div className="row">
                  <button className="link" disabled={page === 0} onClick={() => setPage(page - 1)}>
                    上一页
                  </button>
                  <small>
                    {page + 1} / {pages}
                  </small>
                  <button className="link" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                    下一页
                  </button>
                </div>
              )}
            </div>
            <div className="m-preview" key={page} ref={previewTable}>
              <div className="m-import-row m-heading" aria-hidden="true">
                <span>入账</span>
                <span>金额与时间</span>
                <span>名称与交易对方</span>
                <span>分类</span>
                <span>实际账户</span>
              </div>
              {rows.slice(page * pageSize, (page + 1) * pageSize).map((row) => {
                const t = row.tx
                const prefix = '第 ' + t.imported!.row + ' 行'
                const invalidField = issue?.tx.id === t.id ? issue.field : undefined
                const refund = t.type === 'refund'
                const categories =
                  t.type === 'income' ? settings.incomeCategories : settings.expenseCategories
                return (
                  <fieldset
                    key={t.id}
                    disabled={action.busy || !!row.error}
                    className={'m-import-row m-inline ' + (row.selected ? '' : 'm-skip')}
                  >
                    <label>
                      <input
                        type="checkbox"
                        aria-label={prefix + '入账'}
                        checked={row.selected}
                        onChange={(e) => update(row, {}, e.target.checked)}
                      />
                      <small>{prefix}</small>
                    </label>
                    <span>
                      <strong>
                        {types[t.type]} · {t.amount_minor ? yuan(t.amount_minor) : '—'}
                      </strong>
                      <small>{t.occurred_at.slice(0, 19).replace('T', ' ')}</small>
                    </span>
                    <span>
                      <input
                        aria-label={prefix + '名称'}
                        aria-invalid={invalidField === '名称'}
                        value={t.name || ''}
                        placeholder={t.type === 'expense' ? '请补充支出名称' : '名称'}
                        onChange={(e) => update(row, { name: e.target.value })}
                      />
                      <small>{[t.merchant, row.source, t.channel_id].filter(Boolean).join(' · ')}</small>
                    </span>
                    {row.error ? (
                      <small className="danger m-both">{row.error}</small>
                    ) : refund ? (
                      <PurchasePicker
                        prefix={prefix}
                        options={purchases}
                        day={occurredDay(t)}
                        required={t.amount_minor}
                        reserved={row.selected ? t.amount_minor : 0}
                        invalid={invalidField === '原消费'}
                        source={t.linked_transaction_id || ''}
                        select={(id) => update(row, { linked_transaction_id: id || null }, !!id)}
                      />
                    ) : (
                      <>
                        <select
                          aria-label={prefix + '分类'}
                          aria-invalid={invalidField === '分类'}
                          value={t.category_id || ''}
                          onChange={(e) => update(row, { category_id: e.target.value })}
                        >
                          {categories.map((g) => (
                            <option key={g}>{g}</option>
                          ))}
                        </select>
                        <span className="m-row-account">
                          <select
                            aria-label={prefix + '账户'}
                            aria-invalid={invalidField === '账户'}
                            value={t.account_id}
                            onChange={(e) => update(row, { account_id: e.target.value })}
                          >
                            {!t.account_id && (
                              <option value="" disabled>
                                请选择账户
                              </option>
                            )}
                            {accountOptions}
                          </select>
                          {row.manualAccount && <small>手动选择</small>}
                        </span>
                      </>
                    )}
                    {invalidField && (
                      <span className="m-import-error" role="alert">
                        {issue?.message}
                      </span>
                    )}
                  </fieldset>
                )
              })}
            </div>
            <div className="m-result">
              <span>
                选中 {selected.length} 笔 · 跳过 {rows.length - selected.length} 笔
              </span>
              <span>
                收入 {yuan(summary.income)}　支出 {yuan(summary.expense)}　退款 {yuan(summary.refund)}　净支出{' '}
                {yuan(summary.net)}
              </span>
            </div>
          </>
        )}
        {action.error}
        <div className="m-form-actions">
          <button className="btn" disabled={action.busy} onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={action.busy || !selected.length}
            onClick={() => action.run(commit)}
          >
            {action.busy ? '处理中…' : '确认导入'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
