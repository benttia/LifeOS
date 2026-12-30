import { useLayoutEffect, useState } from 'react'
import type { Cell } from './boardGrid'

type History = { steps: Cell[][]; index: number }
const empty: History = { steps: [], index: -1 }

// Draft steps stay in memory. Only an explicit save writes the active board.
export function useBoardEditor(initial: Cell[], busy: boolean) {
  const [history, update] = useState<History>(empty)
  const [leave, setLeave] = useState<{ resume: () => void }>()
  const { steps, index } = history
  const draft = steps[index] as Cell[] | undefined
  const layout = draft ?? initial
  const dirty = !!draft && JSON.stringify(initial) !== JSON.stringify(draft)
  const begin = () => update({ steps: [initial], index: 0 })
  const end = (resume?: () => void) => {
    update(empty)
    setLeave(undefined)
    if (resume) requestAnimationFrame(() => resume())
  }
  const commit = (next: Cell[]) => {
    if (busy) return
    update((prev) => {
      const current = prev.steps[prev.index] ?? initial
      if (JSON.stringify(next) === JSON.stringify(current)) return prev
      const kept = prev.index < 0 ? [initial] : prev.steps.slice(Math.max(0, prev.index - 38), prev.index + 1)
      return { steps: [...kept, next], index: kept.length }
    })
  }
  function step(delta: number) {
    if (busy) return
    update((prev) => (prev.steps[prev.index + delta] ? { ...prev, index: prev.index + delta } : prev))
  }
  useLayoutEffect(() => {
    if (!draft) return
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        (!e.metaKey && !e.ctrlKey) ||
        e.key.toLowerCase() !== 'z' ||
        document.querySelector('dialog[open],.vb-ghost') ||
        (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]'))
      )
        return
      e.preventDefault()
      step(e.shiftKey ? 1 : -1)
    }
    function guard(e: Event) {
      if (!dirty || e.defaultPrevented) return
      e.preventDefault()
      const resume = (e as CustomEvent).detail
      if (!busy && typeof resume === 'function') setLeave({ resume })
    }
    function prevent(e: BeforeUnloadEvent) {
      if (dirty) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('keydown', key)
    window.addEventListener('lifeos:leave', guard)
    window.addEventListener('beforeunload', prevent)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('lifeos:leave', guard)
      window.removeEventListener('beforeunload', prevent)
    }
  }, [!!draft, dirty, busy])
  return {
    layout,
    draft,
    commit,
    begin,
    end,
    leave,
    cancelLeave: () => setLeave(undefined),
    undo: () => step(-1),
    redo: () => step(1),
    canUndo: index > 0,
    canRedo: index >= 0 && index < steps.length - 1,
  }
}
