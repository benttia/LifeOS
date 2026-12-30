import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { listen } from '@tauri-apps/api/event'
import { ArrowRight, ArrowUpCircle, Download, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react'
import { command, desktop, reason } from '../library'
import { useDesktopHold } from '../desktop'
import { Modal, useAction } from '../ui'
import { compareVersion } from './discovery'
import { VERSION } from './Feedback'
import './updates.css'

type Release = { version: string; notes: string; date: string | null; size: number | null }
type Progress = {
  stage: 'prepare' | 'download' | 'backup' | 'install' | 'restart'
  downloaded: number
  total: number | null
}
const stages = {
  prepare: '正在准备更新',
  download: '正在下载更新',
  backup: '正在备份本地资料库',
  install: '正在安装更新',
  restart: '正在重启 LifeOS',
}
const interval = 6 * 3600000
const key = 'lifeos.updates.1'
type Preferences = {
  automatic: boolean
  skip?: string
  later?: { version: string; until: number }
  pending?: Release
}

function readPreferences(): Preferences {
  try {
    const prefs = JSON.parse(localStorage.getItem(key) || '{}')
    return {
      automatic: prefs.automatic !== false,
      skip: prefs.skip,
      later: prefs.later,
      pending:
        prefs.pending?.version === VERSION && typeof prefs.pending?.notes === 'string'
          ? prefs.pending
          : undefined,
    }
  } catch {
    return { automatic: true }
  }
}
function bytes(size: number) {
  if (size < 1024) return size + ' B'
  return size < 1024 * 1024 ? (size / 1024).toFixed(1) + ' KB' : (size / 1024 / 1024).toFixed(1) + ' MB'
}

// Preferences apply to this installation, independently of the selected library.
// Checks and installation never pass records, private paths or draft text to IPC.
function useController() {
  const [prefs, setPrefs] = useState(readPreferences)
  const [storageError, reportStorage] = useState(false)
  const current = useRef(prefs)
  const [release, setRelease] = useState<Release>()
  const [checked, setChecked] = useState(false)
  const [failure, warn] = useState('')
  const [checking, setChecking] = useState(false)
  const [dialog, show] = useState<'available' | 'installed' | undefined>(
    prefs.pending ? 'installed' : undefined,
  )
  const [progress, report] = useState<Progress>()
  const installing = useRef(false)
  const inflight = useRef(false)
  const nextCheck = useRef(0)
  const opened = useRef(false)
  const [at, tick] = useState(Date.now)

  function remember(change: Partial<Preferences>) {
    current.current = { ...current.current, ...change }
    setPrefs(current.current)
    try {
      localStorage.setItem(key, JSON.stringify(current.current))
      reportStorage(false)
    } catch {
      reportStorage(true)
    }
  }
  function open() {
    if (installing.current) return
    opened.current = true
    show('available')
  }
  function close() {
    if (installing.current) return
    opened.current = false
    if (dialog === 'installed') remember({ pending: undefined })
    show(undefined)
  }
  async function check(manual = false) {
    if (!desktop || inflight.current || installing.current || opened.current) return
    inflight.current = true
    nextCheck.current = Date.now() + interval
    setChecking(true)
    warn('')
    try {
      const found = await command<Release | null>('check_update')
      const newer = found && compareVersion(VERSION, found.version) ? found : undefined
      setRelease(newer)
      setChecked(true)
      tick(Date.now())
      if (newer && manual) open()
    } catch (error) {
      warn(
        typeof error === 'string' && /[一-龥]/.test(error)
          ? error
          : '暂时无法检查更新，请确认能访问 GitHub 后重试。',
      )
    } finally {
      inflight.current = false
      setChecking(false)
    }
  }
  useEffect(() => {
    if (!desktop || !prefs.automatic || checking || dialog === 'available') return
    let timer = 0
    const due = () => {
      const now = Date.now()
      tick(now)
      clearTimeout(timer)
      if (now >= nextCheck.current) void check()
      timer = window.setTimeout(due, Math.max(1000, Math.min(interval, nextCheck.current - now)))
    }
    due()
    window.addEventListener('focus', due)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', due)
    }
  }, [prefs.automatic, checking, dialog])
  useEffect(() => {
    if (!prefs.later) return
    const ms = prefs.later.until - Date.now()
    if (ms <= 0) return
    const timer = window.setTimeout(() => tick(Date.now()), ms)
    return () => clearTimeout(timer)
  }, [prefs.later])
  const skipped = !!release && prefs.skip === release.version
  const later = !!release && prefs.later?.version === release.version && prefs.later.until > at
  const advertised = release && !skipped && !later ? release : undefined
  return {
    prefs,
    remember,
    storageError,
    release,
    advertised,
    skipped,
    later,
    check,
    checking,
    checked,
    failure,
    dialog,
    open,
    close,
    progress,
    report,
    installing,
  }
}
const Updates = createContext<ReturnType<typeof useController> | null>(null)
export function UpdatesProvider({ children }: { children: ReactNode }) {
  const controller = useController()
  return <Updates.Provider value={controller}>{children}</Updates.Provider>
}
export function UpdateBadge() {
  const ui = useContext(Updates)!
  if (!ui.advertised) return null
  const title = '发现新版本 ' + ui.advertised.version
  return (
    <button
      className="btn update-badge"
      disabled={ui.checking}
      title={title}
      aria-label={title}
      aria-haspopup="dialog"
      onClick={ui.open}
    >
      有更新
    </button>
  )
}
export function UpdatePanel({ children }: { children: ReactNode }) {
  const ui = useContext(Updates)!
  const history = useAction()
  const status = ui.checking
    ? '正在检查更新…'
    : ui.failure ||
      (ui.release
        ? (ui.skipped ? '已跳过 ' : ui.later ? '稍后提醒 · ' : '发现新版本 ') + ui.release.version
        : ui.checked
          ? '已是最新版本'
          : '可随时手动检查更新')
  return (
    <section className="card stack update-panel">
      <div className="between wrap">
        <h2>
          <ShieldCheck />
          LifeOS {VERSION}
        </h2>
        {desktop && (
          <button
            className="link"
            disabled={history.busy}
            onClick={() => history.run(() => command<void>('open_releases'))}
          >
            历史版本
            <ExternalLink />
          </button>
        )}
      </div>
      {desktop && (
        <>
          {history.error}
          <div className="stack update-summary">
            <span role="status">{status}</span>
            <div className="row wrap">
              {ui.release && (
                <button className="btn primary" disabled={ui.checking} onClick={ui.open}>
                  <ArrowUpCircle />
                  查看更新
                </button>
              )}
              <button className="btn" disabled={ui.checking} onClick={() => void ui.check(true)}>
                <RefreshCw />
                检查更新
              </button>
            </div>
          </div>
          <div>
            <label className="checkline">
              <input
                type="checkbox"
                checked={ui.prefs.automatic}
                onChange={(e) => {
                  ui.remember({ automatic: e.target.checked })
                  if (e.target.checked) void ui.check()
                }}
              />
              自动检查更新
            </label>
            <small>启动时和每 6 小时检查一次。只获取版本信息，确认后才下载。</small>
          </div>
          {ui.storageError && <small role="alert">暂时无法保存偏好，设置仅在本次使用期间生效。</small>}
        </>
      )}
      {children}
    </section>
  )
}
function DownloadProgress({ progress, total }: { progress: Progress; total: number | null }) {
  const size = progress.total || total
  return (
    <div className="stack update-transfer" role="status">
      <div className="between">
        <strong>{stages[progress.stage]}</strong>
        {progress.stage === 'download' && (
          <small>
            {bytes(progress.downloaded)}
            {size ? ' / ' + bytes(size) : ''}
          </small>
        )}
      </div>
      {progress.stage === 'download' && size ? (
        <progress aria-label="下载进度" max={size} value={Math.min(size, progress.downloaded)} />
      ) : (
        <progress aria-label={stages[progress.stage]} />
      )}
      <small>请保持应用打开。完成后将自动重启。</small>
    </div>
  )
}
export function UpdateDialog({ blocked }: { blocked: string }) {
  const ui = useContext(Updates)!
  const hold = useDesktopHold()
  const gate = useRef(blocked)
  useLayoutEffect(() => {
    gate.current = blocked
  }, [blocked])
  const [problem, warn] = useState('')
  const installed = ui.dialog === 'installed'
  const r = installed ? ui.prefs.pending : ui.release
  if (!r || !ui.dialog) return null
  const release = r
  function close() {
    if (ui.installing.current) return
    warn('')
    ui.close()
  }
  function checkEditors() {
    if (gate.current) throw Error(gate.current)
    if (document.querySelectorAll('dialog[open]').length > 1) throw Error('请先完成当前编辑。')
    if (document.querySelector('.tag-section input[value]:not([value=""])'))
      throw Error('设置里还有未添加的选项，请先添加或清空输入。')
    if (document.querySelector('[data-update-pending]'))
      throw Error('请先处理 AI 账户与助手中未完成的输入或请求。')
    if (!window.dispatchEvent(new CustomEvent('lifeos:leave', { cancelable: true })))
      throw Error('请先确认笔记或看板调整已保存，再试一次。')
  }
  async function install() {
    if (ui.installing.current || ui.checking) return
    warn('')
    let releaseHold: (() => void) | undefined
    let stop: (() => void) | undefined
    try {
      checkEditors()
      ui.installing.current = true
      ui.report({ stage: 'prepare', downloaded: 0, total: release.size })
      releaseHold = await hold?.()
      stop = await listen<Progress>('lifeos-update-progress', (event) => {
        if (ui.installing.current) ui.report(event.payload)
      })
      checkEditors()
      // The new binary can display this changelog even if the first launch is offline.
      ui.remember({ pending: release })
      await command('install_update', { version: release.version })
      ui.report({ stage: 'restart', downloaded: 0, total: null })
    } catch (e) {
      ui.installing.current = false
      ui.report(undefined)
      releaseHold?.()
      if (stop) ui.remember({ pending: undefined })
      warn(reason(e) || '更新未完成，请重试。')
    } finally {
      if (stop) void Promise.resolve(stop()).catch(() => {})
    }
  }
  const date = release.date && Date.parse(release.date)
  return (
    <Modal
      title={installed ? 'LifeOS 已更新' : ui.progress ? '正在更新 LifeOS' : '发现新版本'}
      onClose={close}
      preventClose={!!ui.progress}
    >
      <div className="stack update-dialog">
        <div className="between wrap">
          <div className="row update-version">
            {!installed && (
              <>
                <span>{VERSION}</span>
                <ArrowRight />
              </>
            )}
            <strong>LifeOS {release.version}</strong>
          </div>
          <small className="muted">
            {[
              date && Number.isFinite(date) ? new Date(date).toLocaleDateString('zh-CN') : '',
              !installed && release.size ? bytes(release.size) : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
        <div className="update-notes" tabIndex={0} role="region" aria-label="更新说明">
          {release.notes.trim() || '此版本未附更新说明。'}
        </div>
        {installed ? (
          <button className="btn primary" onClick={close}>
            开始使用
          </button>
        ) : ui.progress ? (
          <DownloadProgress progress={ui.progress} total={release.size} />
        ) : (
          <>
            <small className="muted">安装前会校验更新包并自动备份本地资料库，完成后将重启 LifeOS。</small>
            {(blocked || problem) && (
              <p className="warning" role="alert">
                {blocked || problem}
              </p>
            )}
            <div className="row wrap update-footer">
              <button
                className="link"
                onClick={() => {
                  ui.remember({ skip: release.version, later: undefined })
                  close()
                }}
              >
                跳过此版本
              </button>
              <button
                className="btn"
                onClick={() => {
                  ui.remember({
                    skip: undefined,
                    later: { version: release.version, until: Date.now() + interval },
                  })
                  close()
                }}
              >
                稍后提醒
              </button>
              <button className="btn primary" onClick={install} disabled={!!blocked || ui.checking}>
                <Download />
                立即更新
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
