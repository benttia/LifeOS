import { invoke, isTauri } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'
import { demoRecords } from './system/demo'
import { patch, type Entry, type Snapshot } from './model'

export const desktop = isTauri()
export type Mode = 'local' | 'resume' | 'select' | 'demo' | 'return'
export const reason = (e: unknown) => (e instanceof Error ? e.message : String(e))

// The browser preview cannot access files. A desktop install always uses Rust.
export async function command<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (desktop) return invoke<T>(cmd, args)
  throw Error('请在 LifeOS 桌面应用中使用这项功能。')
}

type FieldChange = { id: string; key: string; local: unknown; external: unknown; preferExternal?: boolean }
export type Conflict = {
  message: string
  external: Snapshot
  edits: Entry[]
  fields: FieldChange[]
  finish: (externalOnly: boolean, keepExternal: Set<number>) => Promise<void>
}

// Older Markdown omits optional references that current editors clear to null.
// They both mean “unassigned”. Do not discard distinct values like zero or false.
const sameField = (a: unknown, b: unknown) =>
  (a == null && b == null) || JSON.stringify(a) === JSON.stringify(b)

export function compare(base: Entry[], external: Entry[], edits: Entry[]) {
  const fields: FieldChange[] = []
  const prior = new Map(base.map((r) => [r.id, r]))
  const fresh = new Map(external.map((r) => [r.id, r]))
  for (const local of edits) {
    const original = prior.get(local.id)
    const current = fresh.get(local.id)
    if (JSON.stringify(original) === JSON.stringify(current)) continue
    const ext = current as unknown as Record<string, unknown> | undefined
    if (!ext) {
      fields.push({ id: local.id, key: '', local, external: null })
      continue
    }
    for (const key of Object.keys({ ...ext, ...local })) {
      const value = local[key as keyof Entry]
      if (!sameField(value, ext[key]) && key !== 'updated_at' && key !== 'revision')
        fields.push({
          id: local.id,
          key,
          local: value,
          external: ext[key],
          preferExternal: sameField(original?.[key as keyof Entry], value),
        })
    }
  }
  return fields
}

export function merge(external: Entry[], edits: Entry[], fields: FieldChange[], keep: Set<number>) {
  const result = edits.flatMap((e) => {
    const copy = { ...e } as unknown as Record<string, unknown>
    for (const i of keep) {
      const f = fields[i]
      if (f.id !== e.id) continue
      if (!f.key) return []
      if (f.external === undefined) delete copy[f.key]
      else copy[f.key] = f.external
    }
    if (e.kind === 'task') {
      const current = external.find((x) => x.id === e.id)
      if (current?.kind === 'task') copy.revision = Math.max((current.revision || 0) + 1, e.revision || 1)
    }
    return [copy as unknown as Entry]
  })
  return patch(external, result)
}

// The persisted order follows the Markdown files. Unchanged payloads can be
// reused locally, but the returned order and edited records are authoritative.
type EditReceipt = Omit<Snapshot, 'records'> & { records: (string | Entry)[] }

async function persist(snapshot: Snapshot, edits: Entry[]): Promise<Snapshot> {
  const expected = snapshot.revision
  if (snapshot.records.length >= 512 && edits.length && edits.length <= 64) {
    const unique = new Map(edits.map((entry) => [entry.id, entry]))
    const receipt = await command<EditReceipt | null>('save_edits', {
      expected,
      edits: [...unique.values()],
    })
    if (receipt !== null) {
      const prior = new Map(snapshot.records.map((entry) => [entry.id, entry]))
      const records: Entry[] = []
      for (const item of receipt.records) {
        const row = typeof item === 'string' ? prior.get(item) : item
        // A committed change must never be sent twice, even on a cache miss.
        if (!row) return command<Snapshot>('load', { rebuild: false })
        records.push(row)
      }
      return { ...receipt, records }
    }
    // Only an explicit null (no commit) falls back to the full conflict path.
  }
  return command<Snapshot>('save', { expected, records: patch(snapshot.records, edits) })
}

export function useLibrary() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [opening, setOpening] = useState(true)
  const [error, setError] = useState('')
  const [changed, setChanged] = useState(false)
  const [conflict, setConflict] = useState<Conflict>()
  const [busy, setBusy] = useState(false)
  const [demo, setDemo] = useState<{ canReturn: boolean }>()
  const lock = useRef(false)
  const latest = useRef<Snapshot | null>(null)
  function adopt(next: Snapshot) {
    latest.current = next
    setSnapshot(next)
    setChanged(false)
    setError('')
  }
  async function open(mode: Mode) {
    if (lock.current) return
    lock.current = true
    setOpening(true)
    setError('')
    try {
      if (!desktop) {
        if (mode === 'local') adopt({ root: '浏览器临时预览', revision: '0', records: [] })
        return
      }
      const next = await command<(Snapshot & { demo?: boolean; canReturn?: boolean }) | null>('open_vault', {
        mode,
      })
      if (next) {
        setDemo(next.demo ? { canReturn: !!next.canReturn } : undefined)
        adopt(next)
        if (mode === 'demo' && next.demo && !next.records.length)
          adopt(await command<Snapshot>('save', { expected: next.revision, records: demoRecords() }))
      }
    } catch (e) {
      setError(reason(e))
    } finally {
      lock.current = false
      setOpening(false)
    }
  }
  useEffect(() => {
    void open('resume')
  }, [])
  async function reload(rebuild = false) {
    if (!desktop || lock.current) return
    lock.current = true
    setBusy(true)
    try {
      adopt(await command<Snapshot>('load', { rebuild }))
    } catch (e) {
      setError(reason(e))
      throw e
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!desktop || !snapshot) return
    let active = true
    async function poll() {
      if (document.hidden || lock.current) return
      try {
        const dirty = await command<boolean>('changed')
        if (active && !lock.current && latest.current === snapshot) setChanged(dirty)
      } catch (e) {
        if (active) setError(reason(e))
      }
    }
    const timer = setInterval(poll, 5000)
    window.addEventListener('focus', poll)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', poll)
    }
  }, [snapshot])

  async function save(...edits: Entry[]) {
    if (!snapshot || lock.current) throw Error('正在更新资料库，请稍后再试。')
    if (snapshot !== latest.current) throw Error('当前数据已刷新，请重新打开记录。')
    lock.current = true
    setBusy(true)
    try {
      if (!desktop) {
        adopt({
          ...snapshot,
          records: patch(snapshot.records, edits),
          revision: String(+snapshot.revision + 1),
        })
        return
      }
      adopt(await persist(snapshot, edits))
    } catch (e) {
      if (!reason(e).startsWith('CONFLICT:')) throw e
      if (
        edits.some((e) => e.sealed || (e.kind === 'settings' && e.protection)) ||
        snapshot.records.some((e) => e.kind === 'settings' && e.protection)
      ) {
        setChanged(true)
        throw Error('受保护的资料库在外部发生改变，请先重新读取并核对后保存。')
      }
      const message = reason(e).slice('CONFLICT:'.length)
      let fresh: Snapshot
      try {
        fresh = await command<Snapshot>('load', { rebuild: false })
      } catch (err) {
        throw Error(message + '。请先修正外部文件。' + reason(err))
      }
      if (fresh.records.some((e) => e.kind === 'settings' && e.protection)) {
        setChanged(true)
        throw Error('隐私设置已改变，请重新读取资料库。')
      }
      // Two instances may create the first settings record or a calendar link
      // concurrently. Reconcile their stable identity before merging fields.
      edits = edits.map((edit) => {
        const prior = fresh.records.find(
          (e) =>
            !e.deleted_at &&
            ((edit.kind === 'settings' && e.kind === 'settings') ||
              (edit.kind === 'journal' &&
                e.kind === 'journal' &&
                !edit.note_file &&
                !e.note_file &&
                edit.date === e.date) ||
              (edit.kind === 'link' && e.kind === 'link' && e.event_id === edit.event_id)),
        )
        return prior && prior.id !== edit.id ? { ...edit, id: prior.id, created_at: prior.created_at } : edit
      })
      const fields = compare(snapshot.records, fresh.records, edits)
      await new Promise<void>((resolve, reject) => {
        setConflict({
          message,
          external: fresh,
          edits,
          fields,
          finish: async (only, keep) => {
            try {
              if (only) adopt(fresh)
              else {
                const result = merge(fresh.records, edits, fields, keep)
                adopt(await command<Snapshot>('save', { expected: fresh.revision, records: result }))
              }
              resolve()
            } catch (err) {
              setChanged(true)
              reject(Error(reason(err).replace('CONFLICT:', '')))
            } finally {
              setConflict(undefined)
            }
          },
        })
      })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { snapshot, open, opening, busy, save, reload, changed, error, conflict, demo }
}
export type Library = ReturnType<typeof useLibrary>
