import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Fingerprint, LockKeyhole, ShieldCheck } from 'lucide-react'
import { command, desktop, reason } from '../library'
import { Modal, useAction } from '../ui'

type LockState = { enabled: boolean; idle: number; biometric: boolean }
type Action = 'create' | 'change' | 'unlock' | 'reveal' | 'reset'
type Access = {
  locked: boolean
  state: LockState
  lock: () => void
  configure: () => void
  revealed: boolean
  reveal: () => void
  hide: () => void
}
const AccessContext = createContext<Access | null>(null)
export const useAccess = () => useContext(AccessContext)!
const access = (action: string, parameters = {}) => command<LockState>('app_access', { action, parameters })
const labels = {
  create: '设置应用密码',
  change: '管理应用密码',
  unlock: '解锁 LifeOS',
  reveal: '查看家庭资产',
  reset: '重设应用密码',
}

function AccessForm({
  action,
  state,
  finish,
  cancel,
  reset,
  working,
}: {
  working: (busy: boolean) => void
  action: Action
  state: LockState
  finish: (s: LockState) => void
  cancel?: () => void
  reset: () => void
}) {
  const [password, setPassword] = useState('')
  const [next, setNext] = useState('')
  const [again, confirm] = useState('')
  const [idle, setIdle] = useState(state.idle)
  const [biometric, setBiometric] = useState(state.biometric)
  const [remove, setRemove] = useState(false)
  const { run, busy, error } = useAction()
  const enter = action === 'reveal' || action === 'unlock'
  const check = (button: 'submit' | 'touch') =>
    run(async () => {
      const op = button === 'touch' ? 'biometric' : enter ? 'verify' : remove ? 'remove' : action
      if (!enter && !remove && next !== again) throw Error('两次输入的新密码不一致')
      working(true)
      try {
        finish(await access(op, { password, next, idle, biometric }))
      } finally {
        working(false)
      }
    })
  return (
    <form
      className="fields gate-form"
      onSubmit={(e) => {
        e.preventDefault()
        void check('submit')
      }}
    >
      <div className="gate-symbol">
        <LockKeyhole size={23} />
      </div>
      {action === 'reveal' && <p>使用 LifeOS 应用密码查看家庭金额。离开此页或切换窗口后自动隐藏。</p>}
      {action === 'reset' && <div className="hint">通过这台 Mac 的系统身份验证后可重设应用密码。</div>}
      {(enter || action === 'change') && (
        <label>
          应用密码
          <input
            aria-label="应用密码"
            data-focus
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      )}
      {!enter && !remove && (
        <>
          <label>
            新应用密码
            <input
              aria-label="新应用密码"
              type="password"
              required
              autoComplete="new-password"
              minLength={6}
              maxLength={128}
              placeholder="至少 6 位"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </label>
          <label>
            确认应用密码
            <input
              aria-label="确认应用密码"
              type="password"
              required
              autoComplete="new-password"
              value={again}
              onChange={(e) => confirm(e.target.value)}
            />
          </label>
          <label>
            闲置后自动锁定
            <select value={idle} onChange={(e) => setIdle(+e.target.value)}>
              {[1, 5, 15, 30, 60, 0].map((n) => (
                <option key={n} value={n}>
                  {n ? n + ' 分钟' : '不自动锁定'}
                </option>
              ))}
            </select>
          </label>
          <label className="checkline">
            <input type="checkbox" checked={biometric} onChange={(e) => setBiometric(e.target.checked)} />
            允许使用这台 Mac 的 Touch ID 解锁
          </label>
          <small className="muted">
            应用锁仅控制 LifeOS 界面。资料库、备份和导出的文件保持明文，仍可从访达或 Obsidian 打开。
          </small>
        </>
      )}
      {action === 'change' && (
        <label className="checkline">
          <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} />
          关闭应用锁，家庭金额将保持隐藏
        </label>
      )}
      {error}
      <button className={'btn ' + (remove ? 'destructive' : 'primary')} disabled={busy}>
        {busy ? '验证中…' : enter ? '解锁' : remove ? '确认关闭应用锁' : '保存密码并解锁'}
      </button>
      {enter && state.biometric && (
        <button type="button" className="btn" disabled={busy} onClick={() => void check('touch')}>
          <Fingerprint />
          使用 Touch ID
        </button>
      )}
      <div className="between">
        {action === 'unlock' && (
          <button type="button" className="link" disabled={busy} onClick={reset}>
            忘记密码，使用 Mac 验证
          </button>
        )}
        {cancel && (
          <button type="button" className="link" disabled={busy} onClick={cancel}>
            取消
          </button>
        )}
      </div>
    </form>
  )
}
export function AppGate({ children }: { children: ReactNode }) {
  const [state, set] = useState<LockState>()
  const [ready, setReady] = useState(false)
  const [failed, setFailure] = useState('')
  const [action, show] = useState<Action>()
  const [revealed, unmask] = useState(false)
  const [reasonText, notify] = useState('')
  const intent = useRef(false)
  const last = useRef(Date.now())
  const token = useRef(0)
  const working = useRef(false)
  const hide = () => unmask(false)
  function lock() {
    if (!state?.enabled) return
    token.current++
    intent.current = false
    hide()
    show('unlock')
    window.dispatchEvent(new Event('lifeos:lock'))
  }
  useEffect(() => {
    if (!desktop) {
      set({ enabled: false, idle: 0, biometric: false })
      setReady(true)
      return
    }
    access('state')
      .then((s) => {
        set(s)
        if (s.enabled) show('unlock')
        else setReady(true)
      })
      .catch((e) => setFailure(reason(e)))
  }, [])
  useEffect(() => {
    if (!state?.enabled) return
    const canLock = action !== 'unlock' && action !== 'reset'
    const check = () => {
      if (state.idle && canLock && Date.now() - last.current >= state.idle * 60_000) lock()
    }
    const touch = () => {
      check()
      last.current = Date.now()
    }
    const sleep = () => {
      if (document.hidden) {
        hide()
        if (canLock) lock()
      }
    }
    const timer = setInterval(check, 5000)
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'lifeos:desktop-active']
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }))
    window.addEventListener('blur', hide)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', sleep)
    return () => {
      clearInterval(timer)
      events.forEach((e) => window.removeEventListener(e, touch))
      window.removeEventListener('blur', hide)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', sleep)
    }
  }, [state, action])
  if (failed)
    return (
      <div className="loading">
        <LockKeyhole />
        <p role="alert">{failed}</p>
        <button className="btn" onClick={() => location.reload()}>
          重试
        </button>
      </div>
    )
  if (!state) return <div className="loading">正在打开 LifeOS…</div>
  const locked = action === 'unlock' || action === 'reset'
  const request = (finance: boolean) => {
    if (!desktop) {
      notify('应用锁与家庭金额仅在桌面版可用。')
      return
    }
    intent.current = finance
    show(state.enabled ? (finance ? 'reveal' : 'change') : 'create')
  }
  const serial = token.current
  const finish = (s: LockState) => {
    if (serial !== token.current) {
      // The app may have locked during a pending password change. Never let
      // a stale verification expose the previous screen.
      if (action === 'change') {
        set(s)
        if (!s.enabled) show(undefined)
      }
      return
    }
    last.current = Date.now()
    set(s)
    if (s.enabled && document.hidden) {
      show('unlock')
      intent.current = false
      return
    }
    show(undefined)
    setReady(true)
    unmask(s.enabled && intent.current && document.hasFocus())
    intent.current = false
  }
  const cancel = () => {
    if (working.current || action === 'unlock') return
    token.current++
    if (action === 'reset') {
      show('unlock')
      return
    }
    if (!locked) {
      intent.current = false
      show(undefined)
    }
  }
  return (
    <AccessContext.Provider
      value={{
        state,
        locked,
        lock,
        configure: () => request(false),
        revealed,
        reveal: () => request(true),
        hide,
      }}
    >
      {ready && (
        <div className={locked ? 'gate-closed' : undefined} inert={locked}>
          {children}
        </div>
      )}
      {action && (
        <Modal key={action} title={labels[action]} onClose={cancel} closeLabel={locked ? '保持锁定' : '关闭'}>
          <AccessForm
            working={(v) => {
              working.current = v
            }}
            action={action}
            state={state}
            cancel={action === 'unlock' ? undefined : cancel}
            reset={() => show('reset')}
            finish={finish}
          />
        </Modal>
      )}
      {reasonText && (
        <Modal title="桌面功能" onClose={() => notify('')}>
          {reasonText}
        </Modal>
      )}
    </AccessContext.Provider>
  )
}
export function LockControls() {
  const { state, configure, lock } = useAccess()
  return (
    <section className="card stack">
      <h2>
        <ShieldCheck />
        应用锁与隐私
      </h2>
      <p>
        家庭净资产默认隐藏，查看时验证应用密码。应用锁不会加密本地资料。
        {state.enabled
          ? state.idle
            ? '闲置 ' + state.idle + ' 分钟自动锁定。'
            : '已关闭闲置锁定。'
          : '当前未设置密码。'}
      </p>
      <div className="row wrap">
        <button className="btn" onClick={configure}>
          {state.enabled ? '管理应用密码' : '设置应用密码'}
        </button>
        {state.enabled && (
          <button className="btn" onClick={lock}>
            立即锁定
          </button>
        )}
      </div>
    </section>
  )
}
