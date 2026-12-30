// The saved width is in columns. Keep fixed heights in pixels for existing
// 2.0 layouts. New positions use zero-based grid units, per breakpoint.
export type Columns = 1 | 2 | 4
export type Point = { x: number; y: number }
export type Cell = { id: string; w: number; h?: number; positions?: Partial<Record<Columns, Point>> }
export type Tile = Point & { id: string; width: number; rows: number }
export const GAP = 12
export const PITCH = 28
export const MIN_ROWS = 3
export const MAX_ROWS = 43
export const MAX_Y = 2000
export const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))
export const pixels = (rows: number) => rows * PITCH - GAP
export const rowsFor = (height: number) => Math.max(MIN_ROWS, Math.ceil((height + GAP) / PITCH))
export const snapHeight = (height: number) =>
  pixels(clamp(Math.round((height + GAP) / PITCH), MIN_ROWS, MAX_ROWS))
export const columnsFor = (width: number): Columns => (width > 860 ? 4 : width > 600 ? 2 : 1)
export const overlaps = (a: Tile, b: Tile) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.rows && a.y + a.rows > b.y

export function readLayout(input: Cell[]) {
  const seen = new Set<string>()
  const cells: Cell[] = []
  for (const c of input) {
    if (!c || typeof c.id !== 'string' || seen.has(c.id)) continue
    seen.add(c.id)
    const cell: Cell = { id: c.id, w: Number.isInteger(c.w) ? clamp(c.w, 1, 4) : 2 }
    if (c.h && Number.isFinite(c.h)) cell.h = clamp(c.h, pixels(MIN_ROWS), 1200)
    for (const n of [1, 2, 4] as const) {
      const p = c.positions?.[n]
      if (!p || !Number.isInteger(p.x) || !Number.isInteger(p.y) || p.y < 0 || p.y > MAX_Y) continue
      ;(cell.positions ??= {})[n] = { x: clamp(p.x, 0, n - 1), y: p.y }
    }
    cells.push(cell)
  }
  return cells
}

// Advance only along the columns a collision actually occupies. The rest
// of the board stays anchored, including deliberate empty cells.
function settle(tile: Tile, placed: Tile[]): Tile {
  const next = { ...tile }
  for (;;) {
    const hit = placed.find((t) => overlaps(t, next))
    if (!hit) return next
    next.y = hit.y + hit.rows
  }
}
function firstFree(tile: Tile, placed: Tile[], columns: Columns) {
  let best: Tile | undefined
  for (let x = 0; x <= columns - tile.width; x++) {
    const free = settle({ ...tile, x, y: 0 }, placed)
    if (!best || free.y < best.y) best = free
  }
  return best!
}
const byPosition = (a: Tile, b: Tile) => a.y - b.y || a.x - b.x
export function arrange(cells: Cell[], columns: Columns, heights: ReadonlyMap<string, number>) {
  const fixed: Tile[] = [],
    auto: Tile[] = []
  for (const cell of cells) {
    const pos = cell.positions?.[columns]
    const width = Math.min(cell.w, columns)
    const rows = rowsFor(cell.h ?? heights.get(cell.id) ?? 156)
    const tile = { id: cell.id, width, rows, x: clamp(pos?.x ?? 0, 0, columns - width), y: pos?.y ?? 0 }
    ;(pos ? fixed : auto).push(tile)
  }
  const placed: Tile[] = []
  for (const t of fixed.sort(byPosition)) placed.push(settle(t, placed))
  for (const t of auto) placed.push(firstFree(t, placed, columns))
  return placed
}

// Move or resize from the immutable start of the gesture so moving the
// pointer back also undoes any temporary displacement of other tiles.
export function changeTile(
  cells: Cell[],
  tiles: Tile[],
  columns: Columns,
  id: string,
  change: Partial<Point & Pick<Cell, 'w' | 'h'>>,
  swap?: string,
) {
  const original = tiles.find((t) => t.id === id)!
  const originalCell = cells.find((c) => c.id === id)!
  const changed = {
    ...originalCell,
    ...('w' in change ? { w: change.w! } : {}),
    ...('h' in change ? { h: change.h } : {}),
  }
  const width = Math.min(columns, changed.w)
  const moved: Tile = {
    id,
    width,
    rows: changed.h ? rowsFor(changed.h) : original.rows,
    x: clamp(change.x ?? original.x, 0, columns - width),
    y: clamp(change.y ?? original.y, 0, MAX_Y),
  }
  if (
    !swap &&
    changed.w === originalCell.w &&
    changed.h === originalCell.h &&
    moved.x === original.x &&
    moved.y === original.y
  )
    return cells
  const placed = [moved]
  const other = tiles.find((t) => t.id === swap && t.id !== id)
  if (other)
    placed.push(settle({ ...other, x: Math.min(original.x, columns - other.width), y: original.y }, placed))
  for (const t of [...tiles].sort(byPosition)) {
    if (t.id !== id && t.id !== other?.id) placed.push(settle(t, placed))
  }
  const source = new Map(cells.map((c) => [c.id, c]))
  source.set(id, changed)
  // Resizing changes the occupied cells only. Keep the reading order for
  // keyboard navigation, including on narrower screens and after relaunch.
  const moving =
    !!swap ||
    ((change.x ?? original.x) !== original.x && !('w' in change)) ||
    (change.y ?? original.y) !== original.y
  const ordered = moving ? placed.sort(byPosition) : cells.map((c) => placed.find((t) => t.id === c.id)!)
  return ordered.map(({ id, x, y }) => {
    const c = source.get(id)!
    return { ...c, positions: { ...c.positions, [columns]: { x, y } } }
  })
}

// Keep the user's card selection, width and reading order. Release only this
// breakpoint's pins and use content heights to let firstFree fill the gaps.
export function compactLayout(cells: Cell[], columns: Columns) {
  return cells.map((c) => {
    const positions = { ...c.positions }
    delete positions[columns]
    return { id: c.id, w: c.w, ...(Object.keys(positions).length ? { positions } : {}) }
  })
}
