import { useEffect, useMemo, useRef, useState } from 'react'
import type { Library } from '../library'
import { active, now, type Settings, type Save } from '../model'
import { useLife } from '../life'
import { Modal, useAction } from '../ui'
import { listBooks } from '../money/books'
import {
  ancestors,
  decode,
  encode,
  folders,
  provision,
  rewrite,
  verify,
  visibleRows,
  type Opened,
} from '../privacy'

export const useAccess = () => ({ locked: false })
type Dialog = { action: 'create' | 'change' | 'unlock' | 'toggle'; id: string; done?: () => void }
type Unlocked = { key: CryptoKey; scope: Set<string>; opened: Opened; salt: string }
export function usePrivacy(lib: Library, def: Settings) {
  const raw = lib.snapshot!
  const prefs = active(raw.records, 'settings')[0] || def
  const policy = prefs.protection
  const [session, setSession] = useState<Unlocked>()
  // After an external reload or restore, stale cleartext cannot be used to
  // reconstruct an updated encrypted ledger configuration.
  const current = useMemo(() => {
    if (!session || !policy || session.salt !== policy.salt) return
    for (const id of session.scope) {
      if (!policy.locks.includes(id)) return
      if (
        id.startsWith('book:') &&
        (!policy.configs[id] || session.opened.get(id)?.iv !== policy.configs[id].iv)
      )
        return
    }
    for (const row of raw.records) {
      const box = row.sealed
      if (box && box.keys.every((k) => session.scope.has(k)) && session.opened.get(row.id)?.iv !== box.iv)
        return
    }
    return session
  }, [session, policy, raw])

  const [dialog, ask] = useState<Dialog>()
  const [epoch, reset] = useState(0)
  const [revealed, show] = useState(false)
  const [password, pass] = useState(''),
    [replacement, replace] = useState(''),
    [confirm, repeat] = useState('')
  const { busy, error, run } = useAction()
  const [failure, fail] = useState('')
  const saving = useRef(false)
  useEffect(() => {
    if (session && !current && !saving.current && !lib.busy) {
      setSession(undefined)
      reset((v) => v + 1)
      show(false)
      close()
      window.dispatchEvent(new Event('lifeos:lock'))
    }
  }, [session, current, lib.busy])
  const cache = current?.opened
  const snapshot = useMemo(
    () => ({ ...raw, records: visibleRows(raw.records, cache || new Map()) }),
    [raw, cache],
  )
  const hasLock = (id: string) => !!policy?.locks.includes(id)
  const isLocked = (id: string) => hasLock(id) && !current?.scope.has(id)
  const close = () => {
    ask(undefined)
    pass('')
    replace('')
    repeat('')
    fail('')
  }
  const unlockItem = (id: string, done?: () => void) => {
    if (!isLocked(id)) {
      done?.()
      return
    }
    ask({ id, action: 'unlock', done })
  }
  const lockItem = (_id?: string) => {
    if (!current || saving.current || lib.busy) return
    setSession(undefined)
    reset((v) => v + 1)
    show(false)
    close()
    window.dispatchEvent(new Event('lifeos:lock'))
  }
  useEffect(() => {
    if (!current || !policy) return
    let last = Date.now()
    const touch = () => {
      last = Date.now()
    }
    const tick = () => {
      if (Date.now() - last >= policy.idle * 60000) lockItem()
    }
    const check = () => {
      tick()
      touch()
    }
    const events = ['pointerdown', 'keydown', 'input', 'wheel']
    events.forEach((e) => document.addEventListener(e, check, true))
    const t = setInterval(tick, 1000)
    return () => {
      clearInterval(t)
      events.forEach((e) => document.removeEventListener(e, check, true))
    }
  }, [current, policy?.idle, lib.busy])
  const save: Save = async (...edits) => {
    if (!policy) return lib.save(...edits)
    if (saving.current) throw Error('上一项更改正在保存。')
    saving.current = true
    try {
      const settings = { ...(active(edits, 'settings')[0] || prefs), protection: policy }
      for (const edit of edits) {
        const old = raw.records.find((r) => r.id === edit.id)
        if (old?.sealed && !old.sealed.keys.every((k) => current?.scope.has(k)))
          throw Error('请先解锁再操作。')
      }
      const { out, cache } = await encode(edits, settings, current?.key, current?.scope || new Set())
      await lib.save(...out)
      if (current && cache.size) setSession({ ...current, opened: new Map([...current.opened, ...cache]) })
    } finally {
      saving.current = false
    }
  }
  async function submit(d: Dialog) {
    fail('')
    const prior = policy ? await verify(password, policy) : undefined
    if (d.action === 'unlock' && prior && policy) {
      const scope = new Set(current?.scope)
      scope.add(d.id)
      // A protected note can also inherit a folder or source ledger lock.
      // One password entry is sufficient for this selection.
      if (d.id.startsWith('note:')) {
        const row = raw.records.find((r) => r.id === d.id.slice(5))
        row?.sealed?.keys.forEach((k) => scope.add(k))
      }
      if (d.id.startsWith('folder:'))
        ancestors(prefs, d.id.slice(7))
          .filter(hasLock)
          .forEach((k) => scope.add(k))
      const opened = await decode(raw.records, prior, scope)
      setSession({ key: prior, scope, opened, salt: policy.salt })
      close()
      if (d.done) window.setTimeout(d.done, 0)
      return
    }
    const create = !policy || d.action === 'change'
    if (create && replacement !== confirm) throw Error('两次输入的二级密码不一致。')
    const { key, protection } = create
      ? await provision(replacement, policy)
      : { key: prior!, protection: { ...policy! } }
    if (d.id)
      protection.locks = hasLock(d.id)
        ? protection.locks.filter((k) => k !== d.id)
        : [...protection.locks, d.id]
    const out = await rewrite(raw.records, prefs, prior, key, protection)
    await lib.save(...out)
    setSession(undefined)
    reset((v) => v + 1)
    close()
  }
  const toggleProtection = (id: string) => ask({ id, action: 'toggle' })
  const setIdle = (idle: number) =>
    run(async () => {
      if (policy) await lib.save({ ...prefs, updated_at: now(), protection: { ...policy, idle } })
    })
  const lockableNotes = raw.records.flatMap((r) =>
    r.kind === 'journal' && !r.deleted_at
      ? [{ id: r.id, folder: r.folder_id || 'daily', date: r.date, gate: r.sealed?.keys.find(isLocked) }]
      : [],
  )
  const protectionControls = {
    hasLock,
    isLocked,
    unlockItem,
    lockItem,
    toggleProtection,
    lockableNotes,
    configurePassword: () => ask({ id: '', action: policy ? 'change' : 'create' }),
    setIdle,
    revealed,
    reveal: () => show(true),
    hide: () => show(false),
  }
  const editing = dialog && (!policy || dialog.action === 'change')
  const title = !policy
    ? '设置二级密码'
    : dialog?.action === 'unlock'
      ? '输入二级密码'
      : dialog?.action === 'change'
        ? '修改二级密码'
        : hasLock(dialog?.id || '')
          ? '取消保护'
          : '启用保护'
  return {
    library: { ...lib, snapshot, save },
    protectionControls,
    epoch,
    modal: dialog && (
      <Modal
        title={title}
        onClose={() => {
          if (!busy) close()
        }}
      >
        <form
          className="fields"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              try {
                await submit(dialog)
              } catch (e) {
                fail(e instanceof Error ? e.message : String(e))
              }
            })
          }}
        >
          {policy && (
            <label>
              当前二级密码
              <input
                data-focus
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => pass(e.target.value)}
              />
            </label>
          )}
          {editing && (
            <>
              <label>
                新二级密码
                <input
                  data-focus={!policy || undefined}
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={replacement}
                  onChange={(e) => replace(e.target.value)}
                />
              </label>
              <label>
                再次输入
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirm}
                  onChange={(e) => repeat(e.target.value)}
                />
              </label>
              <p className="hint">
                所有受保护内容共用此密码。请妥善保存，遗失后无法恢复加密内容。旧快照仍需原密码。
              </p>
            </>
          )}
          {dialog.action === 'toggle' && !hasLock(dialog.id) && (
            <p className="muted">
              加密当前内容及后续更改。原有备份及外部副本不变，请妥善保管。
              {dialog.id.startsWith('book:') ? '包含金额的综合报告也会受到保护。' : ''}
            </p>
          )}
          {failure && (
            <p role="alert" className="warning">
              {failure}
            </p>
          )}
          {error}
          <button className="btn primary" disabled={busy}>
            {busy ? '处理中…' : dialog.action === 'unlock' ? '解锁' : '确认'}
          </button>
        </form>
      </Modal>
    ),
  }
}
export type PrivacyControls = ReturnType<typeof usePrivacy>['protectionControls']

export function LockControls() {
  const {
    settings,
    records,
    hasLock,
    isLocked,
    unlockItem,
    lockItem,
    toggleProtection,
    configurePassword,
    setIdle,
    lockableNotes,
  } = useLife()
  const p = settings.protection
  const [q, search] = useState('')
  const notes = new Map(active(records, 'journal').map((n) => [n.id, n]))
  function line(id: string, title: string, parent?: string) {
    return (
      <div key={id} className="between privacy-item">
        <label className="checkline">
          <input
            type="checkbox"
            disabled={!!parent && !hasLock(id)}
            checked={hasLock(id) || !!parent}
            onChange={() => toggleProtection(id)}
          />
          {title}
          {parent && ' · 继承保护'}
        </label>
        {hasLock(id) && (
          <button className="link" onClick={() => (isLocked(id) ? unlockItem(id) : lockItem(id))}>
            {isLocked(id) ? '解锁' : '重新锁定'}
          </button>
        )}
      </div>
    )
  }
  return (
    <div className="stack">
      <div className="between">
        <strong>统一二级密码</strong>
        <button className="btn" onClick={configurePassword}>
          {p ? '修改密码' : '设置密码'}
        </button>
      </div>
      <p className="muted">LifeOS 打开时无需密码。勾选要保护的内容，锁定后不在搜索或工作台显示正文与金额。</p>
      {p && (
        <label className="between privacy-idle">
          无操作后自动锁定
          <select value={p.idle} onChange={(e) => setIdle(+e.target.value)}>
            {[1, 5, 15, 30, 60].map((v) => (
              <option value={v} key={v}>
                {v} 分钟
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="privacy-groups">
        <section>
          <h3>账本</h3>
          {listBooks(settings).map((b) => line('book:' + b.id, b.title))}
        </section>
        <section>
          <h3>笔记本</h3>
          {folders(settings).map((f) =>
            line('folder:' + f.id, f.title, ancestors(settings, f.id).slice(1).find(hasLock)),
          )}
        </section>
      </div>
      <section className="privacy-notes">
        <h3>单篇笔记</h3>
        <input
          aria-label="搜索笔记标题或日期"
          placeholder="搜索笔记标题或日期"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        {lockableNotes.map((n) => {
          const j = notes.get(n.id)
          const name = n.date + ' · ' + (j?.title || '加密笔记')
          return (
            name.includes(q) &&
            line(
              'note:' + n.id,
              name,
              ancestors(settings, n.folder).find(hasLock) ||
                (n.gate?.startsWith('book:') ? n.gate : undefined),
            )
          )
        })}
        <p className="muted">{q ? '没有匹配的笔记' : '还没有笔记'}</p>
      </section>
    </div>
  )
}
