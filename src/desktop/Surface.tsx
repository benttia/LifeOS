import { useLayoutEffect, useState } from 'react'
import { CalendarArrowUp, Check, ChevronRight, CornerDownLeft, LockKeyhole, Settings2, X } from 'lucide-react'
import { md, today } from '../model'
import { useAction } from '../ui'
import type { View } from './cards'

export type State = { view?: View; token: string; blocked?: string; at: string; probe?: string }
export type Request = { token: string; action: string; text?: string }
export type Perform = (request: Request) => Promise<void>
export function Surface({
  state,
  send,
  close,
  preview = false,
  onHold,
}: {
  state: State
  send: Perform
  close?: () => void
  preview?: boolean
  onHold?: (probe: string, dirty: boolean) => void
}) {
  const { view, token, at } = state
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [entered, setEntered] = useState<Record<string, string>>({})
  const { run, busy, error } = useAction()
  const dirty = busy || Object.values(drafts).some((value) => value.length > 0)
  useLayoutEffect(() => {
    if (state.probe) onHold?.(state.probe, dirty)
  }, [state.probe])
  const sendAction = (action: string, text?: string) =>
    run(async () => {
      if (preview) return
      if (view && view.day !== today() && action !== 'main' && action !== 'settings')
        throw Error('日期已变更，请等待更新。')
      if (text && view && entered[action] && entered[action] !== view.day) {
        setEntered((v) => ({ ...v, [action]: view.day }))
        throw Error('日期已变更。再提交一次，记入 ' + view.day + '。')
      }
      await send({ token, action, text })
      if (text) setDrafts((v) => ({ ...v, [action]: '' }))
    })
  if (!view)
    return (
      <div className="desk-surface desk-locked" data-has-draft={dirty || undefined}>
        <LockKeyhole size={22} />
        <strong>{state.blocked || '正在连接 LifeOS'}</strong>
        <button className="link" onClick={() => sendAction('focus')}>
          回到 LifeOS <ChevronRight />
        </button>
      </div>
    )
  const [done, total] = view.bars || [0, 0]
  return (
    <div
      className="desk-surface"
      data-has-draft={dirty || undefined}
      data-kind={view.kind}
      data-size={view.size}
    >
      <header>
        <button
          type="button"
          className="desk-title"
          onClick={() => sendAction('main')}
          title="在 LifeOS 内查看"
        >
          {view.title}
        </button>
        <small className="ellipsis">{view.scope || md(view.day)}</small>
        <button
          type="button"
          aria-label={'设置' + view.title + '浮窗'}
          className="icon-btn"
          onClick={() => sendAction('settings')}
        >
          <Settings2 />
        </button>
        {close && (
          <button type="button" className="icon-btn" aria-label="关闭预览浮窗" onClick={close}>
            <X />
          </button>
        )}
      </header>
      <strong className="desk-summary">{view.summary}</strong>
      {total > 0 && <progress value={done} max={total} aria-label={view.title + '进度'} />}
      {!!view.links.length && (
        <div className="desk-links">
          {view.links.map((l) => (
            <button type="button" key={l.action} disabled={busy} onClick={() => sendAction(l.action)}>
              {l.name}
            </button>
          ))}
        </div>
      )}
      {view.rows.map((row, i) => (
        <div className={'desk-line' + (row.done ? ' done' : '')} key={(row.open || '') + i}>
          {row.check && (
            <button
              type="button"
              className="desk-check"
              role="checkbox"
              aria-checked={row.done}
              aria-label={row.name}
              disabled={busy}
              onClick={() => sendAction(row.check!)}
            >
              {row.done && <Check size={13} />}
            </button>
          )}
          <button
            type="button"
            disabled={!row.open || busy}
            className="desk-row"
            onClick={() => sendAction(row.open!)}
          >
            <span className="ellipsis" title={row.name}>
              {row.name}
            </span>
            {row.detail && <small className={row.emphasis ? 'emphasis' : ''}>{row.detail}</small>}
          </button>
          {row.move && (
            <button
              type="button"
              className="icon-btn"
              title="移至明天"
              aria-label={'移至明天 · ' + row.name}
              disabled={busy}
              onClick={() => sendAction(row.move!)}
            >
              <CalendarArrowUp />
            </button>
          )}
        </div>
      ))}
      {view.empty && <p className="desk-empty">{view.empty}</p>}
      {view.forms.map(({ action, title, placeholder }) => (
        <form
          key={action}
          className="desk-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (drafts[action]?.trim()) void sendAction(action, drafts[action])
          }}
        >
          <span>{title}</span>
          <input
            value={drafts[action] || ''}
            maxLength={120}
            disabled={busy}
            placeholder={placeholder}
            aria-label={'桌面新增' + title}
            onChange={(e) => {
              const text = e.target.value
              if (!drafts[action]) setEntered((v) => ({ ...v, [action]: view.day }))
              setDrafts((d) => ({ ...d, [action]: text }))
            }}
          />
          <button className="icon-btn" aria-label={'保存' + title} disabled={busy || !drafts[action]?.trim()}>
            <CornerDownLeft />
          </button>
        </form>
      ))}
      {error}
      <footer>LifeOS　·　{at.slice(11, 16)} 更新</footer>
    </div>
  )
}
