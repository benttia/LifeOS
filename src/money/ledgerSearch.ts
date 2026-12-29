import type { Transaction } from '../model'
import { toMinor } from './finance'

export function ledgerTerm(term: string) {
  // Preserve literal keywords and dates. A currency sign, direction or
  // thousands separator makes the term an explicit amount search.
  const value = term.normalize('NFKC').replace(/^−/, '-')
  const match = /^([+-]?)¥?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$/.exec(value)
  if (!match || !/[¥,+-]/.test(value)) return { term }
  const amount = toMinor(match[2].replaceAll(',', ''))
  return { term, amount, sign: match[1] }
}

export function matchesLedgerAmount(r: Transaction, amount: number, sign?: string) {
  if (amount !== r.amount_minor) return false
  if (sign === '-') return r.type === 'expense'
  if (sign === '+') return r.type === 'refund' || r.type === 'income'
  return true
}
