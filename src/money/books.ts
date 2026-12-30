import { now, type Entry, type Settings, type Transaction } from '../model'
import type { Book, MoneyFields } from './types'

const builtins: Book[] = [
  { id: 'personal', title: '个人账本' },
  { id: 'family', title: '家庭账本' },
]

export function listBooks(settings: Settings) {
  const books = new Map(builtins.map((item) => [item.id, item]))
  for (const item of settings.books || []) if (item.id && item.title) books.set(item.id, item)
  return [...books.values()]
}

export const bookOf = (record: MoneyFields) => record.book_id || 'personal'
export const fundingBook = (record: MoneyFields) => record.funding_book_id || bookOf(record)

export function currentBook(settings: Settings): string {
  return listBooks(settings).find((item) => item.id === settings.activeBookId)?.id || 'personal'
}

export function bookName(settings: Settings, id: string) {
  return listBooks(settings).find((b) => b.id === id)?.title || '未知账本'
}

// The old root finance fields stay in place. Merely viewing another ledger never
// rewrites legacy transactions, account checkpoints or reconciliation markers.
export function settingsForBook(root: Settings, id: string): Settings {
  if (id === 'personal') return { ...root, activeBookId: id }
  const finance = root.bookFinances?.[id]
  return {
    ...root,
    activeBookId: id,
    finance,
    accounts: finance?.accountIds || ['cash', 'bank', 'credit'],
    reviewedLedgerDates: finance?.reviewedLedgerDates,
    billingEnd: finance?.billingEnd ?? root.billingEnd,
    dueDay: finance?.dueDay ?? root.dueDay,
  }
}

// The settings draft may include global changes (e.g. dashboard layout).
// Only finance fields from the virtual view are nested by ledger on save.
export function mergeBookSettings(root: Settings, draft: Settings, id: string): Settings {
  if (id === 'personal') return { ...draft, activeBookId: root.activeBookId }
  const { finance, accounts, reviewedLedgerDates, billingEnd, dueDay, ...changes } = draft
  return {
    ...root,
    ...changes,
    activeBookId: root.activeBookId,
    bookFinances: {
      ...root.bookFinances,
      [id]: { ...finance, accountIds: accounts, reviewedLedgerDates, billingEnd, dueDay },
    },
  }
}

export function bookEdits(root: Settings, edits: Entry[], id: string): Entry[] {
  return edits.map((edit) => {
    if (edit.kind === 'settings') return mergeBookSettings(root, edit, id)
    if (edit.kind === 'transaction') return { ...edit, book_id: id }
    return edit
  })
}

// Expenses and refunds move as one unit, including refunds in later months.
// Moving a transaction only reclassifies consumption. The funding account and
// balance changes stay in their original book.
export function moveGroup(rows: Transaction[], ids: Set<string>) {
  const group = new Set(ids)
  for (const row of rows)
    if (ids.has(row.id) && row.type === 'refund' && row.linked_transaction_id)
      group.add(row.linked_transaction_id)
  return rows.filter(
    (row) => group.has(row.id) || (row.linked_transaction_id && group.has(row.linked_transaction_id)),
  )
}

export function moveExpenses(rows: Transaction[], target: string): Transaction[] {
  if (rows.some((row) => row.type !== 'expense' && row.type !== 'refund'))
    throw Error('只能调整支出和退款所属账本。')
  const updated_at = now()
  return rows.map((row) => ({
    ...row,
    updated_at,
    book_id: target,
    funding_book_id: target === fundingBook(row) ? undefined : fundingBook(row),
  }))
}
