import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BookOpen, LockKeyhole, Plus, Settings2, ShieldCheck } from 'lucide-react'
import { Life, useLife, type Context } from '../life'
import { base, now, type Transaction } from '../model'
import { Modal, useAction } from '../ui'
import { occurredDay, yuan } from './finance'
import {
  bookEdits,
  bookName,
  bookOf,
  currentBook,
  listBooks,
  moveExpenses,
  moveGroup,
  settingsForBook,
} from './books'

const Root = createContext<Context | null>(null)
export function useBookRoot() {
  const root = useContext(Root)
  const life = useLife()
  return root || life
}

export function useBookScope(id: string): Context {
  const root = useBookRoot()
  const records = useMemo(
    () => root.records.filter((r) => r.kind !== 'transaction' || bookOf(r) === id),
    [root.records, id],
  )
  const settings = useMemo(() => settingsForBook(root.settings, id), [root.settings, id])
  return {
    ...root,
    settings,
    records,
    save: async (...edits) => {
      if (root.isLocked('book:' + id)) throw Error('账本已锁定，请重新解锁。')
      await root.save(...bookEdits(root.settings, edits, id))
    },
  }
}

export function BookPicker({
  id,
  select,
  disabled,
  label = '所属账本',
}: {
  id: string
  select: (value: string) => void
  disabled?: boolean
  label?: string
}) {
  const { settings, isLocked, unlockItem } = useBookRoot()
  const [pending, setPending] = useState('')
  useEffect(() => {
    if (pending && !isLocked('book:' + pending)) {
      setPending('')
      select(pending)
    }
  }, [pending, select, isLocked])
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={id}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value
          if (isLocked('book:' + next)) unlockItem('book:' + next, () => setPending(next))
          else select(next)
        }}
      >
        {listBooks(settings).map((b) => (
          <option key={b.id} value={b.id}>
            {b.title}
            {isLocked('book:' + b.id) ? ' · 已锁定' : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

export function BookView({ children }: { children: (book: Context, id: string) => ReactNode }) {
  const root = useLife()
  const { settings, save, isLocked, hasLock, unlockItem, lockItem, toggleProtection, notify } = root
  const [edit, setEdit] = useState<'new' | 'edit'>()
  const [name, setName] = useState('')
  const [pending, setPending] = useState('')
  const id = currentBook(settings)
  const scope = useBookScope(id)
  const books = listBooks(settings)
  const key = 'book:' + id
  const locked = isLocked(key)
  const action = useAction()
  const modal = useAction()
  // Unlocking replaces the live settings. Switch only once those settings
  // are available, so a stale encrypted snapshot cannot overwrite them.
  useEffect(() => {
    if (!pending || root.busy || isLocked('book:' + pending)) return
    setPending('')
    if (pending !== id) void action.run(() => save({ ...settings, activeBookId: pending, updated_at: now() }))
  }, [pending, settings, root.busy, isLocked, id])
  function beforeSwitch(resume: () => void) {
    if (window.dispatchEvent(new CustomEvent('lifeos:leave', { cancelable: true, detail: resume }))) resume()
  }
  const choose = (next: string) => {
    if (isLocked('book:' + next)) unlockItem('book:' + next, () => setPending(next))
    else setPending(next)
  }
  async function submit() {
    const title = name.trim()
    if (!title) throw Error('请填写账本名称。')
    if (books.some((b) => (edit === 'new' || b.id !== id) && b.title === title)) throw Error('已有同名账本。')
    const activeBookId = edit === 'new' ? base('transaction').id.replace('transaction_', 'book_') : id
    const next =
      edit === 'new'
        ? [...books, { id: activeBookId, title }]
        : books.map((b) => (b.id === id ? { ...b, title } : b))
    await save({ ...settings, books: next, activeBookId, updated_at: now() })
    setEdit(undefined)
    notify(edit === 'new' ? '已切换到' + title : '账本名称已更新')
  }
  return (
    <div className="money-page m-book-view">
      <header className="m-book-bar" aria-label="账本切换">
        <div className="m-book-list">
          {books.map((book) => (
            <button
              key={book.id}
              aria-pressed={book.id === id}
              disabled={action.busy || root.busy}
              onClick={() => (book.id === id ? choose(id) : beforeSwitch(() => choose(book.id)))}
            >
              {isLocked('book:' + book.id) ? (
                <LockKeyhole size={15} />
              ) : hasLock('book:' + book.id) ? (
                <ShieldCheck size={15} />
              ) : (
                <BookOpen size={15} />
              )}
              {book.title}
            </button>
          ))}
          <button
            onClick={() =>
              beforeSwitch(() => {
                setName('')
                setEdit('new')
              })
            }
          >
            <Plus size={15} />
            新增账本
          </button>
        </div>
        <div className="row">
          {hasLock(key) && !locked && (
            <button className="link" onClick={() => beforeSwitch(() => lockItem(key))}>
              立即锁定
            </button>
          )}
          {!locked && (
            <button
              className="icon-btn"
              title="账本设置"
              aria-label="账本设置"
              onClick={() => {
                setName(bookName(settings, id))
                setEdit('edit')
              }}
            >
              <Settings2 size={16} />
            </button>
          )}
        </div>
      </header>
      {action.error}
      {locked ? (
        <section className="card m-locked">
          <LockKeyhole size={30} />
          <h2>{bookName(settings, id)}已锁定</h2>
          <button className="btn primary" onClick={() => unlockItem(key)}>
            解锁账本
          </button>
        </section>
      ) : (
        <Root.Provider value={root}>
          <Life.Provider value={scope} key={id}>
            {children(scope, id)}
          </Life.Provider>
        </Root.Provider>
      )}
      {(edit === 'new' || (edit === 'edit' && !locked)) && (
        <Modal title={edit === 'new' ? '新增账本' : '账本设置'} onClose={() => setEdit(undefined)}>
          <form
            className="fields"
            onSubmit={(e) => {
              e.preventDefault()
              void modal.run(submit)
            }}
          >
            <label>
              账本名称
              <input
                data-focus
                maxLength={32}
                value={name}
                placeholder="例如旅行账本"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {edit === 'edit' && (
              <div className="between">
                <span>二级密码保护</span>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setEdit(undefined)
                    toggleProtection(key)
                  }}
                >
                  {hasLock(key) ? '关闭保护' : '开启保护'}
                </button>
              </div>
            )}
            <small className="muted">每个账本单独管理收支、账户、预算、对账记录和看板布局。</small>
            {edit === 'edit' && id === 'personal' && (
              <small className="muted">
                旧版本的流水和资产保留在此账本。可在「记账与流水」中批量调整历史支出归属。
              </small>
            )}
            {modal.error}
            <div className="m-form-actions">
              <button type="button" className="btn" onClick={() => setEdit(undefined)}>
                取消
              </button>
              <button className="btn primary" disabled={modal.busy}>
                {edit === 'new' ? '创建账本' : '保存设置'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}

export function MoveDialog({ filtered, close }: { filtered: Transaction[]; close: () => void }) {
  const root = useBookRoot()
  const id = currentBook(root.settings)
  const [target, setTarget] = useState(listBooks(root.settings).find((b) => b.id !== id)!.id)
  const [selection, setSelection] = useState<Set<string>>(new Set())
  const [page, setPage] = useState(0)
  const rows = filtered.filter((t) => t.type === 'expense' || t.type === 'refund')
  const selected = new Set(rows.filter((r) => selection.has(r.id)).map((r) => r.id))
  const source = root.records.filter((r): r is Transaction => r.kind === 'transaction' && bookOf(r) === id)
  const changes = moveGroup(source, selected)
  const action = useAction()
  const locked = root.isLocked('book:' + target)
  const submit = async () => {
    if (locked || !changes.length || id === target) return
    await root.save(...moveExpenses(changes, target))
    close()
    root.notify('已归入' + bookName(root.settings, target) + ' · ' + changes.length + ' 笔')
  }
  return (
    <Modal title="调整所属账本" onClose={close}>
      <div className="fields">
        <BookPicker id={target} select={setTarget} label="目标账本" />
        <small className="muted">
          只调整支出归属，原付款账户的余额不变。关联的消费和退款会一同转移，包含其他月份的记录。
        </small>
        {root.hasLock('book:' + id) && !root.hasLock('book:' + target) && (
          <strong className="warning">目标账本未加密，转移的流水将不再受二级密码保护。</strong>
        )}
        <div className="between">
          <button
            className="link"
            onClick={() =>
              setSelection(selected.size === rows.length ? new Set() : new Set(rows.map((r) => r.id)))
            }
          >
            {selected.size === rows.length ? '清空选择' : '全选筛选结果'} · {rows.length} 笔
          </button>
          <div className="row">
            <button className="link" disabled={page === 0} onClick={() => setPage(page - 1)}>
              上一页
            </button>
            <button
              className="link"
              disabled={(page + 1) * 8 >= rows.length}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </button>
          </div>
        </div>
        <div className="m-payments m-checks">
          {rows.slice(page * 8, page * 8 + 8).map((r) => (
            <label key={r.id}>
              <input
                type="checkbox"
                checked={selected.has(r.id)}
                onChange={() => {
                  const next = new Set(selection)
                  if (next.has(r.id)) next.delete(r.id)
                  else next.add(r.id)
                  setSelection(next)
                }}
              />
              {occurredDay(r)} · {r.name || r.merchant || r.category_id} ·{' '}
              {r.type === 'refund' ? '退款' : '支出'} {yuan(r.amount_minor)}
            </label>
          ))}
        </div>
        {locked && (
          <button className="link" onClick={() => root.unlockItem('book:' + target)}>
            解锁目标账本
          </button>
        )}
        {action.error}
        <div className="m-form-actions">
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={locked || id === target || !changes.length || action.busy}
            onClick={() => action.run(submit)}
          >
            确认转移 {changes.length} 笔
          </button>
        </div>
      </div>
    </Modal>
  )
}
