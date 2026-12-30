import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import {
  arrange,
  changeTile,
  clamp,
  columnsFor,
  GAP,
  MAX_Y,
  pixels,
  PITCH,
  rowsFor,
  snapHeight,
  type Cell,
  type Columns,
  type Tile,
} from './boardGrid'

type Gesture = 'move' | 'width' | 'height' | 'both'
type Change = Parameters<typeof changeTile>[4]
type Preview = { tile: Tile; height: number; swap?: string; change: Change }

// Measure the intrinsic content, never the stretched grid row. While editing
// the handles must not change the measurement of the content below them.
export function useBoardGrid(layout: Cell[], editing: boolean, commit: (cells: Cell[]) => void) {
  const grid = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState<Columns>(4)
  const [heights, setHeights] = useState(() => new Map<string, number>())
  const [preview, show] = useState<Preview>()
  const cancel = useRef<(() => void) | null>(null)
  const tiles = arrange(layout, columns, heights)
  const signature = JSON.stringify(layout.map((c) => [c.id, c.w, c.h]))
  useLayoutEffect(() => {
    const node = grid.current!
    const content = Array.from(node.querySelectorAll<HTMLElement>(':scope > .vb-cell > .vb-content'))
    function update() {
      const n = columnsFor(node.clientWidth)
      setColumns(n)
      if (n !== columns) return
      const sizes = new Map<string, number>()
      // Read normal card heights synchronously before paint. This lets a
      // newly added or unpinned card preview at its actual saved size.
      const restore = editing && node.classList.contains('editing')
      if (restore) node.classList.remove('editing')
      try {
        for (const el of content) {
          const parent = el.parentElement!
          if (parent.hasAttribute('data-fixed')) continue
          const css = getComputedStyle(parent)
          const inset =
            parseFloat(css.paddingTop) +
            parseFloat(css.paddingBottom) +
            parseFloat(css.borderTopWidth) +
            parseFloat(css.borderBottomWidth)
          sizes.set(parent.dataset.cell!, Math.ceil(el.getBoundingClientRect().height + inset))
        }
      } finally {
        if (restore) node.classList.add('editing')
      }
      setHeights((old) =>
        old.size === sizes.size && Array.from(sizes).every(([key, h]) => old.get(key) === h) ? old : sizes,
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    if (!editing) for (const el of content) observer.observe(el)
    return () => {
      observer.disconnect()
      cancel.current?.()
    }
  }, [signature, columns, editing])

  const apply = (id: string, change: Change, swap?: string) =>
    commit(changeTile(layout, tiles, columns, id, change, swap))
  const reorder = (i: number, j: number) => {
    if (!layout[j]) return
    const dest = tiles.find((t) => t.id === layout[j].id)!
    apply(layout[i].id, { x: dest.x, y: dest.y }, dest.id)
  }
  function begin(e: PointerEvent<HTMLElement>, tile: Tile, mode: Gesture) {
    if (!editing || e.button !== 0 || !e.isPrimary || (e.target as Element).closest('.vb-control-group'))
      return
    e.preventDefault()
    cancel.current?.()
    const control = e.currentTarget
    if (mode === 'move') control.querySelector<HTMLElement>('.vb-grip')?.focus({ preventScroll: true })
    const node = grid.current!
    const bounds = node.getBoundingClientRect()
    const pitchX = (bounds.width + GAP) / columns
    const ox = e.clientX - bounds.left,
      oy = e.clientY - bounds.top
    const initial = layout.find((c) => c.id === tile.id)!
    const height = initial.h ?? pixels(tile.rows)
    // Only use the starting grid's blank drop area. The moving preview may
    // extend the document and must not serve as a new source of empty rows.
    const lastRow = Math.min(MAX_Y, Math.round((bounds.height + GAP) / PITCH))
    let proposed: Preview | undefined
    let frame = 0
    let point = { x: e.clientX, y: e.clientY }
    control.setPointerCapture(e.pointerId)
    function update() {
      const box = node.getBoundingClientRect()
      const dx = Math.round((point.x - box.left - ox) / pitchX)
      const offsetY = point.y - box.top - oy
      const dy = Math.round(offsetY / PITCH)
      const next = { ...tile }
      const change: Change = {}
      let swap: string | undefined
      if (mode === 'move') {
        const under = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>('.vb-handle')
          ?.parentElement?.dataset.cell
        const target = tiles.find((t) => t.id === under && t.id !== tile.id)
        if (target) swap = target.id
        change.x = next.x = clamp(target?.x ?? tile.x + dx, 0, columns - tile.width)
        change.y = next.y = clamp(target?.y ?? tile.y + dy, 0, lastRow)
      } else {
        if (mode !== 'height' && dx) {
          next.width = clamp(tile.width + dx, 1, columns)
          next.x = Math.min(tile.x, columns - next.width)
          if (next.width !== tile.width) change.w = next.width
        }
        // Keep near-horizontal corner drags on the same row. Measure from
        // the actual edge of older cards, which may sit between grid lines.
        const horizontal = mode === 'both' && dx && Math.abs(offsetY) < PITCH
        if (mode !== 'width' && !horizontal && Math.abs(offsetY) >= PITCH / 2) {
          const snapped = snapHeight(height + offsetY)
          if (snapped !== height && (snapped - height) * offsetY > 0) {
            next.rows = rowsFor(snapped)
            change.h = snapped
          }
        }
        // A horizontal resize must keep its current visible height, even if
        // narrowing the text would otherwise make an auto card taller.
        if (change.w && !initial.h && !change.h) change.h = height
      }
      const changed =
        next.x !== tile.x || next.y !== tile.y || change.h !== undefined || next.width !== tile.width || swap
      proposed = changed ? { tile: next, height: change.h ?? height, swap, change } : undefined
      show(proposed)
    }
    function scroll() {
      if (!control.isConnected) return cleanup()
      if (mode === 'width' || Math.abs(point.y - e.clientY) < (mode === 'both' ? PITCH : PITCH / 2)) return
      const velocity = point.y < 40 ? -12 : point.y > window.innerHeight - 40 ? 12 : 0
      if (!velocity) return
      const before = window.scrollY
      window.scrollBy(0, velocity)
      if (window.scrollY !== before) {
        update()
        frame = requestAnimationFrame(scroll)
      }
    }
    function escape(ev: KeyboardEvent) {
      if (ev.key === 'Escape') cleanup()
    }
    function cleanup() {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', escape)
      window.removeEventListener('blur', cleanup)
      window.removeEventListener('resize', cleanup)
      window.removeEventListener('scroll', update)
      cancel.current = null
      control.onpointermove =
        control.onpointerup =
        control.onpointercancel =
        control.onlostpointercapture =
          null
      if (control.hasPointerCapture(e.pointerId)) control.releasePointerCapture(e.pointerId)
      show(undefined)
    }
    cancel.current = cleanup
    window.addEventListener('keydown', escape)
    window.addEventListener('blur', cleanup)
    window.addEventListener('resize', cleanup)
    window.addEventListener('scroll', update)
    control.onpointermove = (ev) => {
      point = { x: ev.clientX, y: ev.clientY }
      update()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(scroll)
    }
    control.onpointerup = () => {
      cleanup()
      if (proposed) apply(tile.id, proposed.change, proposed.swap)
    }
    control.onpointercancel = control.onlostpointercapture = cleanup
  }
  return { grid, columns, tiles, preview, apply, reorder, begin }
}
