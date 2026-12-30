import { unzipSync } from 'fflate'
import { base, type Settings, type Transaction } from '../model'
import { occurredDay, posted, toMinor, types } from './finance'
import { displayAccount } from './household'
import { bookName } from './books'
import type { Channel } from './types'

const maxBytes = 16 * 1024 * 1024

export function readCSV(input: string) {
  // Both exports may have introductory lines, quoted newlines and commas in descriptions.
  const result: string[][] = []
  let fields: string[] = [],
    field = '',
    quoted = false
  const header = input.split(/\r?\n/).find((line) => /交易时间|交易创建时间/.test(line) && /金额/.test(line))
  const separator = header?.includes('\t') && !header.includes(',') ? '\t' : ','
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (input[i + 1] === '"') {
        field += c
        i++
      } else quoted = false
    } else if (c === '"' && !field.trim()) quoted = true
    else if (c === separator) {
      fields.push(field)
      field = ''
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && input[i + 1] === '\n') i++
      result.push([...fields, field])
      fields = []
      field = ''
    } else field += c
  }
  if (quoted) throw Error('CSV 中存在没有闭合的引号，请检查原文件。')
  if (field || fields.length) result.push([...fields, field])
  return result
}

export function csvFromBytes(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030', { fatal: true }).decode(bytes)
  }
}

function xml(data: Uint8Array) {
  const text = new TextDecoder().decode(data)
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('请使用原始 XLSX 账单。')
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw Error('未能解析 XLSX 账单，请检查文件是否完整。')
  return doc
}
function elements(el: Document | Element, tag: string) {
  return Array.from(el.getElementsByTagNameNS('*', tag))
}
function text(el: Element) {
  return elements(el, 't')
    .map((t) => t.textContent || '')
    .join('')
}

// Read only worksheet cells and the shared string table, never macros, links or formula code.
export function readXlsx(bytes: Uint8Array) {
  let expanded = 0
  const files = unzipSync(bytes, {
    filter: (item) => {
      if (!/^xl\/(sharedStrings\.xml|workbook\.xml|worksheets\/sheet\d+\.xml)$/.test(item.name)) return false
      expanded += item.originalSize
      if (expanded > 3 * maxBytes) throw Error('解压的表格过大，请缩短账单范围。')
      return true
    },
  })
  const shared = files['xl/sharedStrings.xml']
  const strings = shared ? elements(xml(shared), 'si').map(text) : []
  const book = files['xl/workbook.xml']
  const date1904 = book && elements(xml(book), 'workbookPr')[0]?.getAttribute('date1904')
  for (const [name, data] of Object.entries(files)) {
    if (!name.startsWith('xl/worksheets/')) continue
    const rows = elements(xml(data), 'row').map((row) => {
      const result: string[] = []
      for (const cell of elements(row, 'c')) {
        const ref = /^[A-Z]+/.exec(cell.getAttribute('r') || '')?.[0]
        const col = ref
          ? Array.from(ref).reduce((value, c) => value * 26 + c.charCodeAt(0) - 64, 0) - 1
          : result.length
        if (col < 0 || col > 120) continue
        const value = elements(cell, 'v')[0]?.textContent || ''
        const type = cell.getAttribute('t')
        result[col] = type === 's' ? strings[Number(value)] || '' : type === 'inlineStr' ? text(cell) : value
      }
      return result
    })
    const header = rows.findIndex(isHeader)
    if (header >= 0) {
      if (date1904 === '1' || date1904 === 'true') {
        const dateCol = rows[header].findIndex((cell) => /交易时间|交易创建时间/.test(cell))
        for (const row of rows.slice(header + 1)) {
          if (/^\d{5}(?:\.\d+)?$/.test(row[dateCol])) row[dateCol] = String(Number(row[dateCol]) + 1462)
        }
      }
      return rows
    }
  }
  throw Error('未找到可读取的交易明细工作表。请使用微信或支付宝导出的 XLSX 账单。')
}

function isHeader(row: string[]) {
  return (
    row.some((cell) => /^(交易时间|交易创建时间)$/.test(cell.trim())) && row.some((cell) => /金额/.test(cell))
  )
}

export function localTimestamp(value: string) {
  if (/^\d{5}(?:\.\d+)?$/.test(value)) {
    const seconds = Math.round((Number(value) - 25569) * 86400)
    return new Date(seconds * 1000).toISOString().slice(0, 19) + '+08:00'
  }
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(value)
  if (!match) return ''
  const [, year, month, day, h = '0', m = '0', s = '0'] = match
  const pad = (v: string) => v.padStart(2, '0')
  const date = [year, pad(month), pad(day)].join('-')
  if (
    +h > 23 ||
    +m > 59 ||
    +s > 59 ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    return ''
  return date + 'T' + [h, m, s].map(pad).join(':') + '+08:00'
}

export type ImportRow = {
  selected: boolean
  error: string
  tx: Transaction
  source: string
  // Preview-only choice. Never copy this or the payment source into the ledger.
  manualAccount?: boolean
}

const assignable = (row: ImportRow) => !row.error && row.tx.type !== 'refund'

export function paymentGroups(rows: ImportRow[]) {
  const groups = new Map<string, { count: number; account: string }>()
  for (const row of rows) {
    if (!assignable(row)) continue
    const group = groups.get(row.source)
    if (group) {
      group.count++
      if (group.account !== row.tx.account_id) group.account = ''
    } else groups.set(row.source, { count: 1, account: row.tx.account_id })
  }
  return groups
}

export function assignAccounts(rows: ImportRow[], account: string, source?: string, override = false) {
  let preserved = 0
  const next = rows.map((row) => {
    if (!assignable(row) || (source !== undefined && row.source !== source) || row.tx.account_id === account)
      return row
    if (row.manualAccount && !override) {
      preserved++
      return row
    }
    return { ...row, manualAccount: false, tx: { ...row.tx, account_id: account } }
  })
  return { next, preserved }
}

export function billRows(
  data: string[][],
  channel: Channel,
  filename: string,
  settings: Settings,
  account: string,
): ImportRow[] {
  const at = data.findIndex(isHeader)
  if (at < 0) throw Error('找不到交易表头。请选择微信支付或支付宝导出的明细文件。')
  const headers = data[at].map((h) => h.replace(/[\s()（）]/g, ''))
  const index = (...names: string[]) => headers.findIndex((h) => names.includes(h))
  const dateCol = index('交易时间', '交易创建时间')
  const amountCol = index('金额', '金额元', '交易金额', '交易金额元')
  const direction = index('收/支', '收支', '收支类型')
  if ([dateCol, amountCol, direction].some((i) => i < 0))
    throw Error('缺少交易时间、金额或收支方向，请核对导出文件。')
  if (
    channel === '微信'
      ? index('交易订单号', '收/付款方式', '对方账号') >= 0
      : index('微信单号', '商户单号', '当前状态') >= 0 && index('支付宝交易号') < 0
  )
    throw Error('账单格式和所选渠道不符，请切换渠道后重试。')
  const output: ImportRow[] = []
  for (let i = at + 1; i < data.length; i++) {
    const row = data[i]
    if (!row.some((v) => v.trim()) || /^-{3,}|^={3,}/.test(row[0]?.trim())) continue
    const get = (col: number) => row[col]?.trim() || ''
    const field = (...names: string[]) => get(index(...names))
    const paid = get(amountCol).replace(/^[￥¥]\s*/, '')
    const amount = toMinor(/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(paid) ? paid.replaceAll(',', '') : paid)
    const when = localTimestamp(get(dateCol))
    const status = field('当前状态', '交易状态')
    const group = field('交易分类', '交易类型')
    const merchant = field('交易对方')
    const source = field('支付方式', '收/付款方式', '付款方式')
    const note = field('备注')
    const name = field('商品', '商品说明', '商品名称', '商品描述')
    const flow = get(direction)
    const isRefund =
      flow === '退款' || /退款|退回/.test(group) || (/退款|退回/.test(status) && flow !== '支出')
    const type = isRefund ? 'refund' : flow === '收入' ? 'income' : 'expense'
    const categories = type === 'income' ? settings.incomeCategories : settings.expenseCategories
    const error = !when
      ? '交易时间无效'
      : !amount
        ? '金额无效'
        : /交易关闭|已关闭|失败|已撤销|已取消|待付款|待支付|未支付|对方未收|退款处理中|待确认|已作废|已过期/.test(
              status,
            )
          ? status
          : !isRefund && !['收入', '支出'].includes(flow)
            ? '未标明收入或支出'
            : ''
    output.push({
      selected: !error && !isRefund,
      error,
      source: source === '/' || source === '-' ? '' : source,
      tx: {
        ...base('transaction'),
        imported: { channel, filename, row: i + 1 },
        type,
        status: 'posted',
        currency: 'CNY',
        name: name && name !== '/' ? name : merchant && merchant !== '/' ? merchant : '',
        occurred_at: when,
        amount_minor: amount ?? 0,
        merchant: merchant || null,
        note: note && note !== '/' ? note : null,
        channel_id: channel,
        account_id: account,
        target_account_id: null,
        linked_transaction_id: null,
        category_id: categories.includes(group)
          ? group
          : categories.includes('其他')
            ? '其他'
            : categories[0] || '待分类',
      },
    })
  }
  if (!output.length) throw Error('账单里没有交易明细。')
  // Payment methods are channel labels, not LifeOS account IDs. Mixed files
  // require a choice rather than silently charging everything to the default.
  if (paymentGroups(output).size > 1) {
    for (const row of output) if (assignable(row)) row.tx.account_id = ''
  }
  return output
}

export async function readBill(file: File, channel: Channel, settings: Settings, account: string) {
  if (file.size > maxBytes) throw Error('请选择不超过 16 MB 的账单，可按时间段分开导出。')
  if (!/\.(csv|xlsx)$/i.test(file.name)) throw Error('支持解压后的 CSV 或 XLSX 文件。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let rows: string[][]
  try {
    rows = /\.xlsx$/i.test(file.name) ? readXlsx(bytes) : readCSV(csvFromBytes(bytes))
  } catch (e) {
    throw Error(
      '账单读取失败。请先在本机解压并解除文件密码，再选择原始明细。' + (e instanceof Error ? e.message : ''),
    )
  }
  return billRows(rows, channel, file.name, settings, account)
}

export class ImportIssue extends Error {
  constructor(
    readonly tx: Transaction,
    readonly field: '名称' | '原消费' | '账户' | '分类',
    message: string,
  ) {
    super('第 ' + tx.imported!.row + ' 行' + message)
  }
}

// Assign the workspace before resolving manual refund links, so that a refund
// follows the source expense even if both are on the same bill.
export function prepareImport(rows: ImportRow[], existing: Transaction[], spaceId?: string) {
  const selected = rows
    .filter((r) => r.selected && !r.error)
    .map(({ tx }) => (spaceId && tx.type !== 'refund' ? { ...tx, space_id: spaceId } : tx))
  const purchases = new Map<string, Transaction>()
  const available = new Map<string, number>()
  for (const tx of [...existing, ...selected]) {
    if (!posted(tx)) continue
    if (tx.type === 'expense') {
      purchases.set(tx.id, tx)
      available.set(tx.id, (available.get(tx.id) || 0) + tx.amount_minor)
    } else if (tx.type === 'refund' && tx.linked_transaction_id) {
      const id = tx.linked_transaction_id
      available.set(id, (available.get(id) || 0) - tx.amount_minor)
    }
  }
  return selected.map((tx) => {
    const name = tx.name?.trim()
    if (tx.type === 'expense' && !name) throw new ImportIssue(tx, '名称', '请填写支出名称。')
    if (tx.type === 'refund') {
      const ref = tx.linked_transaction_id || ''
      const source = purchases.get(ref)
      if (!source) throw new ImportIssue(tx, '原消费', '请选择有效的原消费或取消勾选退款。')
      if (occurredDay(source) > occurredDay(tx)) throw new ImportIssue(tx, '原消费', '退款日期早于原消费。')
      if ((available.get(ref) ?? 0) < 0) throw new ImportIssue(tx, '原消费', '累计退款超出原消费，请核对。')
      return {
        ...tx,
        name,
        account_id: source.account_id,
        ...(source.funding_book_id ? { funding_book_id: source.funding_book_id } : {}),
        category_id: source.category_id,
        project_id: source.project_id,
        space_id: source.space_id,
      }
    }
    if (!tx.account_id) throw new ImportIssue(tx, '账户', '请选择实际账户。')
    if (!tx.category_id) throw new ImportIssue(tx, '分类', '请选择分类。')
    return { ...tx, name }
  })
}

export function csvLedger(list: Transaction[], settings: Settings) {
  const rows = list.map((r) => [
    r.occurred_at,
    types[r.type],
    r.name,
    r.category_id,
    (r.amount_minor / 100).toFixed(2),
    r.funding_book_id
      ? bookName(settings, r.funding_book_id) + '代付'
      : displayAccount(settings, r.account_id),
    r.target_account_id && displayAccount(settings, r.target_account_id),
    r.channel_id,
    r.merchant,
    r.note,
    r.project_id,
    r.payer,
    r.reimbursement === 'pending' ? '待报销' : r.reimbursement === 'done' ? '已报销' : '',
    r.status === 'posted' ? '已入账' : '已作废',
    r.imported?.filename,
    r.imported?.row,
  ])
  rows.unshift([
    '时间',
    '方向',
    '名称',
    '分类',
    '金额（元）',
    '账户',
    '转入账户',
    '渠道',
    '商户',
    '备注',
    '项目',
    '付款人',
    '报销',
    '状态',
    '导入来源',
    '行号',
  ])
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((v) => {
            const raw = String(v ?? '')
            const value = /^\s*[=+@\-]/.test(raw) ? "'" + raw : raw
            return '"' + value.replaceAll('"', '""') + '"'
          })
          .join(','),
      )
      .join('\r\n')
  )
}
