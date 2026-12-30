import { active, now, type Settings, type Entry } from './model'
import { bookOf } from './money/books'

export type Folder = { id: string; title: string; parent?: string }
export const folders = (s: Settings): Folder[] =>
  s.notebooks ?? [
    { id: 'daily', title: '日记' },
    { id: 'life', title: '手账' },
    { id: 'general', title: '随笔' },
  ]
type Box = { iv: string; data: string }
type Sealed = Box & { keys: string[] }
export type Protection = {
  salt: string
  proof: Box
  idle: number
  locks: string[]
  configs: Record<string, Box>
}
declare module './model' {
  interface Settings {
    protection?: Protection
    notebooks?: Folder[]
  }
  interface Base {
    sealed?: Sealed
    report_book_id?: string
  }
}
declare module './daily/types' {
  interface Journal {
    note_file?: boolean
    folder_id?: string
    favorite?: boolean
    pinned?: boolean
    project_id?: string | null
    task_id?: string | null
    versions?: { at: string; title: string; body: string }[]
  }
}
const enc = new TextEncoder()
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
function base64(array: Uint8Array) {
  let s = ''
  for (let i = 0; i < array.length; i += 16384) s += String.fromCharCode(...array.subarray(i, i + 16384))
  return btoa(s)
}
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
async function derive(pass: string, salt: string) {
  if (!crypto.subtle) throw Error('此设备不支持安全存储，请在桌面客户端中打开。')
  const secret = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations: 600000 },
    secret,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
async function seal(key: CryptoKey, id: string, data: unknown): Promise<Box> {
  const iv = random(12)
  const value = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(id) },
    key,
    enc.encode(JSON.stringify(data)),
  )
  return { iv: base64(iv), data: base64(new Uint8Array(value)) }
}
async function read(key: CryptoKey, id: string, box: Box) {
  const data = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(box.iv), additionalData: enc.encode(id) },
    key,
    bytes(box.data),
  )
  return JSON.parse(new TextDecoder().decode(data))
}
export async function provision(pass: string, old?: Protection) {
  if (pass.trim().length < 8 || pass.length > 128) throw Error('请设置 8 至 128 位二级密码。')
  const salt = base64(random(16)),
    key = await derive(pass, salt)
  const protection: Protection = {
    salt,
    proof: await seal(key, 'LifeOS/v2', 'verified'),
    idle: old?.idle ?? 5,
    locks: old?.locks || [],
    configs: {},
  }
  return { key, protection }
}
export async function verify(pass: string, p: Protection) {
  const key = await derive(pass, p.salt)
  try {
    await read(key, 'LifeOS/v2', p.proof)
  } catch {
    throw Error('二级密码不正确，或验证信息损坏。')
  }
  return key
}
export function ancestors(s: Settings, id: string) {
  const seen = new Set<string>()
  while (id && !seen.has(id)) {
    seen.add(id)
    id = folders(s).find((f) => f.id === id)?.parent || ''
  }
  return [...seen].map((k) => 'folder:' + k)
}
export function keysFor(row: Entry, s: Settings) {
  const locks = s.protection?.locks || []
  if (!locks.length) return []
  const books = row.report_book_id ? ['book:' + row.report_book_id] : []
  const keys =
    row.kind === 'transaction'
      ? ['book:' + bookOf(row)]
      : row.kind === 'journal'
        ? ['note:' + row.id, ...ancestors(s, row.folder_id || 'daily'), ...books]
        : row.kind === 'report'
          ? books.length
            ? books
            : ['book:personal']
          : []
  return keys.filter((k) => locks.includes(k))
}
const aad = (r: Entry, keys: string[]) => JSON.stringify([r.kind, r.id, ...keys])
export type Opened = Map<string, { iv: string; row: Entry }>
export async function decode(rows: Entry[], key: CryptoKey, allowed: Set<string>) {
  const unlocked: Opened = new Map()
  for (const row of rows) {
    const box = row.sealed
    if (box && box.keys.every((k) => allowed.has(k))) {
      const clear = await read(key, aad(row, box.keys), box)
      if (clear.id !== row.id || clear.kind !== row.kind) throw Error('加密记录标识不一致。')
      unlocked.set(row.id, { iv: box.iv, row: clear })
    }
    if (row.kind === 'settings' && row.protection) {
      for (const [id, b] of Object.entries(row.protection.configs)) {
        if (allowed.has(id)) unlocked.set(id, { iv: b.iv, row: await read(key, 'config/' + id, b) })
      }
    }
  }
  return unlocked
}
export function visibleRows(rows: Entry[], opened: Opened) {
  const settings = active(rows, 'settings')[0]
  if (!settings?.protection && !rows.some((e) => e.sealed)) return rows
  const output: Entry[] = []
  for (const r of rows) {
    if (r.sealed) {
      const saved = opened.get(r.id)
      if (saved?.iv === r.sealed.iv) output.push({ ...saved.row, deleted_at: r.deleted_at })
    } else if (r.kind === 'settings' && r.protection) {
      const merged = { ...r, bookFinances: { ...r.bookFinances } }
      for (const [id, b] of Object.entries(r.protection.configs)) {
        const saved = opened.get(id)
        if (saved?.iv === b.iv) {
          const payload = saved.row as Settings
          if (id === 'book:personal') Object.assign(merged, payload)
          else if (payload.finance) merged.bookFinances[id.slice(5)] = payload.finance
        }
      }
      output.push(merged)
    } else output.push(r)
  }
  return output
}
export async function encode(edits: Entry[], s: Settings, key: CryptoKey | undefined, allowed: Set<string>) {
  const out: Entry[] = [],
    cache: Opened = new Map()
  for (const r of edits) {
    if (r.sealed) throw Error('不能直接编辑受保护的原始记录。')
    if (r.kind === 'settings' && s.protection) {
      const p = { ...s.protection, configs: { ...s.protection.configs } }
      const next: Settings = { ...r, protection: p, bookFinances: { ...r.bookFinances } }
      for (const name of Object.keys(p.configs)) if (!p.locks.includes(name)) delete p.configs[name]
      for (const id of p.locks.filter((k) => k.startsWith('book:'))) {
        const book = id.slice(5),
          personal = book === 'personal'
        const value = personal
          ? { finance: r.finance, accounts: r.accounts, reviewedLedgerDates: r.reviewedLedgerDates }
          : { finance: r.bookFinances?.[book] }
        if (personal) {
          delete next.finance
          next.accounts = []
          delete next.reviewedLedgerDates
        } else delete next.bookFinances![book]
        if (allowed.has(id) && key) {
          const box = await seal(key, 'config/' + id, value)
          p.configs[id] = box
          cache.set(id, { iv: box.iv, row: value as Settings })
        } else if (!p.configs[id] || value.finance) throw Error('请先解锁账本。')
      }
      out.push(next)
      continue
    }
    const keys = keysFor(r, s)
    if (!keys.length) {
      out.push(r)
      continue
    }
    if (!key || !keys.every((k) => allowed.has(k))) throw Error('请先解锁受保护的内容。')
    const box = await seal(key, aad(r, keys), r)
    const meta = {
      kind: r.kind,
      id: r.id,
      created_at: r.created_at,
      updated_at: r.updated_at,
      deleted_at: r.deleted_at,
      sealed: { ...box, keys },
    }
    const stub =
      r.kind === 'transaction'
        ? { occurred_at: r.occurred_at.slice(0, 7) + '-01T00:00:00+08:00' }
        : r.kind === 'journal'
          ? {
              note_file: r.note_file,
              folder_id: r.folder_id,
              date: r.date,
              tags: [],
              body: '',
              title: '加密笔记',
            }
          : r.kind === 'report'
            ? { date: r.date, title: '受保护的报告', body: '' }
            : {}
    out.push({ ...meta, ...stub } as Entry)
    cache.set(r.id, { iv: box.iv, row: r })
  }
  return { out, cache }
}
export async function rewrite(
  rows: Entry[],
  s: Settings,
  prior: CryptoKey | undefined,
  next: CryptoKey,
  protection: Protection,
) {
  const clear = prior ? visibleRows(rows, await decode(rows, prior, new Set(s.protection!.locks))) : rows
  if (clear.length !== rows.length) throw Error('无法完整读取全部记录，已停止修改。')
  const settings = { ...(active(clear, 'settings')[0] || s), protection, updated_at: now() }
  const edits = clear.filter(
    (r, i) => r.kind !== 'settings' && (rows[i].sealed || keysFor(r, settings).length),
  )
  return (await encode([settings, ...edits], settings, next, new Set(protection.locks))).out
}
