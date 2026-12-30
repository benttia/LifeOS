import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X, ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react'
import { addDays, dayName, md, today } from './model'

export function Modal({
  title,
  onClose,
  children,
  closeLabel = '关闭',
  dismissOnBackdrop = false,
  preventClose = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  closeLabel?: string
  dismissOnBackdrop?: boolean
  preventClose?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    node.querySelector<HTMLElement>('[data-focus],input[aria-label=金额]')?.focus()
    return () => node.close()
  }, [])
  return (
    <dialog
      className="modal"
      ref={ref}
      aria-label={title}
      onClick={(e) => {
        if (preventClose || !dismissOnBackdrop || e.target !== e.currentTarget) return
        const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect()
        if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) onClose()
      }}
      onCancel={(e) => {
        e.preventDefault()
        if (!preventClose) onClose()
      }}
    >
      <header className="between">
        <h2>{title}</h2>
        <button
          type="button"
          disabled={preventClose}
          aria-label={closeLabel}
          title={closeLabel}
          className="icon-btn"
          onClick={onClose}
        >
          <X />
        </button>
      </header>
      {children}
    </dialog>
  )
}

export function DateNav({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  return (
    <div className="date-nav">
      <button
        className="icon-btn"
        aria-label="前一天"
        title="前一天"
        onClick={() => setDate(addDays(date, -1))}
      >
        <ChevronLeft />
      </button>
      <label>
        <CalendarDays size={16} />
        {date.slice(0, 4)}年{md(date)} · {dayName(date)}
        <input
          aria-label="切换日期"
          type="date"
          value={date}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker?.()
            } catch {
              /* native picker */
            }
          }}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
      </label>
      <button
        className="icon-btn"
        aria-label="后一天"
        title="后一天"
        onClick={() => setDate(addDays(date, 1))}
      >
        <ChevronRight />
      </button>
      {date !== today() && (
        <button className="link" onClick={() => setDate(today())}>
          今天
        </button>
      )}
    </div>
  )
}

export function useAction() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e))
    } finally {
      setBusy(false)
    }
  }
  return {
    busy,
    run,
    error: error ? (
      <div role="alert" className="warning">
        {error}
      </div>
    ) : null,
  }
}
