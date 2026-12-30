import { useLayoutEffect, useState, type ReactNode, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import {
  GAP,
  compactLayout,
  PITCH,
  MIN_ROWS,
  MAX_ROWS,
  MAX_Y,
  readLayout,
  pixels,
  rowsFor,
  snapHeight,
  type Cell,
  type Tile,
} from './boardGrid'
import { useBoardEditor } from './useBoardEditor'
import { useBoardGrid } from './useBoardGrid'
import {
  ArrowLeft,
  ArrowRight,
  GripHorizontal,
  Plus,
  Settings2,
  X,
  LayoutGrid,
  Check,
  RotateCcw,
  Undo2,
  Redo2,
  Rows3,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import { useLife } from './life'
import { now } from './model'
import { Modal, useAction } from './ui'
import './board.css'

export interface BoardCard {
  id: string
  title: string
  content: ReactNode
  action?: ReactNode
  w?: number
  h?: number
  hidden?: boolean
  bare?: boolean
}
type BoardProps = { id: string; cards: BoardCard[]; children?: ReactNode }
type Options = Pick<Cell, 'id' | 'h' | 'w'> & { x: number; y: number }
const placement = (t: Tile) => ({
  gridColumn: t.x + 1 + ' / span ' + t.width,
  gridRow: t.y + 1 + ' / span ' + t.rows,
})
declare module './model' {
  interface Settings {
    boards?: Record<string, Cell[]>
  }
}
const cell = (c: BoardCard): Cell => ({ id: c.id, w: c.w || 2, h: c.h })
export function Board(props: BoardProps) {
  return <BoardCanvas key={props.id} {...props} />
}
function BoardCanvas({ id, cards, children }: BoardProps) {
  const { settings, save, notify } = useLife()
  const defaults = cards.filter((c) => !c.hidden).map(cell)
  const [adding, add] = useState(false)
  const [config, configure] = useState<Options>()
  const [top, setTop] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (id === 'home' || id === 'review') setTop(document.getElementById('page-board-tools'))
  }, [id])
  const { busy, run, error } = useAction()
  const saved = readLayout(settings.boards?.[id] ?? [])
  const visible = saved.filter((c) => cards.some((card) => card.id === c.id))
  const dormant = saved.filter((c) => !cards.some((card) => card.id === c.id))
  const editor = useBoardEditor(visible.length ? visible : defaults, busy)
  const { layout, draft, commit: set, leave } = editor
  function persist(resume?: () => void) {
    return run(async () => {
      const boards = { ...settings.boards, [id]: [...layout, ...dormant] }
      await save({ ...settings, boards, updated_at: now() })
      editor.end(resume)
      notify('布局已保存')
    })
  }
  // Expanding is a reading preference for this visit. Saved pixel heights and
  // the editor's undo stack always use the original cells.
  const [expanded, expand] = useState<string>()
  const [clipped, setClipped] = useState<string[]>([])
  const display =
    !draft && expanded ? layout.map((c) => (c.id === expanded ? { ...c, h: undefined } : c)) : layout
  const { grid, columns, tiles, preview, apply, reorder, begin } = useBoardGrid(display, !!draft, set)
  const available = cards.filter((c) => !layout.some((x) => x.id === c.id))
  const active = config && cards.find((c) => c.id === config.id)
  const originalHeight = layout.find((c) => c.id === config?.id)?.h
  const legacyHeight = config?.h && config.h === originalHeight && config.h !== snapHeight(config.h)
  const configureTile = (c: Cell, t: Tile) => configure({ id: c.id, w: c.w, h: c.h, x: t.x + 1, y: t.y + 1 })
  // Only tab into a scroll area if it actually contains more data than fits.
  // Card content can change without a window resize, e.g. after a filter change.
  useLayoutEffect(() => {
    const node = grid.current
    if (!node) return
    if (draft) {
      expand(undefined)
      return
    }
    const areas = Array.from(node.querySelectorAll<HTMLElement>('.vb-content, .task-list, .agenda-list'))
    const measure = () => {
      const overflow = new Set<string>()
      for (const area of areas) {
        const style = getComputedStyle(area)
        const scrollY = area.scrollHeight - area.clientHeight
        const vertical = scrollY > 1 && ['auto', 'scroll'].includes(style.overflowY)
        const scrollable =
          vertical ||
          (area.scrollWidth > area.clientWidth + 1 && ['auto', 'scroll'].includes(style.overflowX))
        if (scrollable) area.tabIndex = 0
        else area.removeAttribute('tabindex')
        if (vertical) {
          const cell = area.closest<HTMLElement>('.vb-cell')!
          // A footer consumes part of a fixed card. Ignore its own height
          // so it goes away as soon as all content would fit without it.
          const footer = area.classList.contains('vb-content')
            ? area.querySelector<HTMLElement>(':scope > .vb-fold')
            : null
          if (scrollY > (footer?.offsetHeight || 0) + 1) overflow.add(cell.dataset.cell!)
        }
      }
      setClipped((old) =>
        old.length === overflow.size && old.every((k) => overflow.has(k)) ? old : [...overflow],
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const area of areas) {
      observer.observe(area)
      for (const child of area.children) if (!child.matches('.task-row,.agenda-line')) observer.observe(child)
    }
    return () => observer.disconnect()
  }, [draft, cards, grid, expanded, clipped])
  const actions = (
    <div className={'vboard-actions row wrap' + (draft ? ' vb-edit-tools' : '')}>
      {!draft && children}
      {draft && (
        <div className="row vb-history">
          <button
            className="icon-btn"
            title="撤销上一步 (⌘Z)"
            aria-label="撤销上一步"
            disabled={busy || !editor.canUndo}
            onClick={editor.undo}
          >
            <Undo2 />
          </button>
          <button
            className="icon-btn"
            title="重做 (⇧⌘Z)"
            aria-label="重做"
            disabled={busy || !editor.canRedo}
            onClick={editor.redo}
          >
            <Redo2 />
          </button>
          <button
            className="btn"
            title="保留卡片和宽度，所有窗口改为自适应高度，收起当前视图的空格"
            disabled={busy || !layout.length}
            onClick={() => set(compactLayout(layout, columns))}
          >
            <Rows3 />
            紧凑排列
          </button>
        </div>
      )}
      <div className="vb-tools row wrap" role="group" aria-label="看板布局">
        {draft && (
          <button className="link" disabled={busy} onClick={() => set(defaults)}>
            <RotateCcw />
            恢复默认布局
          </button>
        )}
        <button
          className="btn"
          disabled={busy || !available.length}
          title={!available.length ? '可用组件已全部显示' : undefined}
          onClick={() => add(true)}
        >
          <Plus />
          添加组件
        </button>
        {!draft ? (
          <button className="btn" onClick={editor.begin}>
            <LayoutGrid />
            编辑布局
          </button>
        ) : (
          <>
            <button className="btn" disabled={busy} onClick={() => editor.end()}>
              取消
            </button>
            <button className="btn primary" disabled={busy || !layout.length} onClick={() => persist()}>
              <Check />
              保存布局
            </button>
          </>
        )}
      </div>
    </div>
  )
  const end = Math.max(0, ...tiles.map((t) => t.y + t.rows))
  return (
    <section className="vboard" data-board={id}>
      {top && !draft ? createPortal(actions, top) : actions}
      {error}
      <div
        className={'vb-grid' + (draft ? ' editing' : '')}
        inert={busy}
        ref={grid}
        data-columns={columns}
        style={
          {
            '--cols': columns,
            '--grid-gap': GAP + 'px',
            '--row-pitch': PITCH + 'px',
            minHeight: draft ? pixels(end + 4) : undefined,
          } as CSSProperties
        }
      >
        {preview && (
          <div
            className="vb-ghost"
            aria-hidden="true"
            style={{
              top: preview.tile.y * PITCH,
              left: `calc((100% + ${GAP}px) * ${preview.tile.x / columns})`,
              width: `calc((100% + ${GAP}px) * ${preview.tile.width / columns} - ${GAP}px)`,
              height: preview.height,
            }}
          >
            <strong className="ellipsis">
              {preview.swap
                ? '与「' + cards.find((c) => c.id === preview.swap)?.title + '」交换'
                : preview.tile.width + ' 列 × ' + preview.tile.rows + ' 行'}
            </strong>
          </div>
        )}
        {display.map((c, i) => {
          const { id: key, w, h } = c
          const tile = tiles.find((t) => t.id === key)!
          const card = cards.find((c) => c.id === key)
          if (!card) return null
          return (
            <section
              key={key}
              data-cell={key}
              data-fixed={h ? true : undefined}
              data-compact={h && h < 272 ? true : undefined}
              data-expanded={!draft && expanded === key ? true : undefined}
              data-x={tile.x}
              data-y={tile.y}
              data-rows={tile.rows}
              className={
                'vb-cell' + (card.bare ? ' bare' : ' card') + (preview?.tile.id === key ? ' moving' : '')
              }
              style={{ ...placement(tile), '--span': w, height: h } as CSSProperties}
            >
              {draft && (
                <header
                  className="vb-handle"
                  title="拖动到网格，放在另一张卡片的标题上可交换位置"
                  onPointerDown={(e) => begin(e, tile, 'move')}
                >
                  <button
                    type="button"
                    className="vb-grip"
                    aria-label={'移动' + card.title}
                    title="拖动移动，或使用方向键微调"
                    onClick={(e) => {
                      if (e.detail === 0) configureTile(c, tile)
                    }}
                    onKeyDown={(e) => {
                      const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
                      const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
                      if (dx || dy) {
                        e.preventDefault()
                        apply(key, { x: tile.x + dx, y: tile.y + dy })
                      }
                    }}
                  >
                    <GripHorizontal />
                  </button>
                  <b className="ellipsis" title={card.title}>
                    {card.title}
                  </b>
                  <small className="vb-size">
                    {tile.width} × {tile.rows}
                  </small>
                  <div className="vb-control-group">
                    <button
                      title={'前移 · ' + card.title}
                      aria-label={'前移' + card.title}
                      disabled={!i}
                      onClick={() => reorder(i, i - 1)}
                    >
                      <ArrowLeft />
                    </button>
                    <button
                      title={'后移 · ' + card.title}
                      aria-label={'后移' + card.title}
                      disabled={i === layout.length - 1}
                      onClick={() => reorder(i, i + 1)}
                    >
                      <ArrowRight />
                    </button>
                    <button
                      title={'调整 · ' + card.title}
                      aria-label={'调整' + card.title}
                      onClick={() => configureTile(c, tile)}
                    >
                      <Settings2 />
                    </button>
                    <button
                      title={'移除 · ' + card.title}
                      aria-label={'移除' + card.title}
                      onClick={() => set(layout.filter((x) => x.id !== key))}
                    >
                      <X />
                    </button>
                  </div>
                </header>
              )}
              {draft && tile.rows <= 4 && (
                <span className="vb-compact-label">
                  {tile.width} 列 × {tile.rows} 行
                </span>
              )}
              <div className="vb-content" inert={!!draft} role="group" aria-label={card.title}>
                {!card.bare &&
                  (card.action ? (
                    <header className="vb-heading between">
                      <h2>{card.title}</h2>
                      {card.action}
                    </header>
                  ) : (
                    <h2>{card.title}</h2>
                  ))}
                {card.content}
                {!draft && (expanded === key || clipped.includes(key)) && (
                  <button
                    className="link vb-fold"
                    aria-expanded={expanded === key}
                    aria-label={(expanded === key ? '收起' : '展开') + card.title}
                    onClick={(e) => {
                      const cell = e.currentTarget.closest<HTMLElement>('.vb-cell')!
                      const closing = expanded === key
                      expand(closing ? undefined : key)
                      requestAnimationFrame(() => {
                        const rect = cell.getBoundingClientRect()
                        if (rect.top < 0 || rect.bottom > window.innerHeight)
                          cell.scrollIntoView({
                            block: rect.height > window.innerHeight ? 'start' : 'nearest',
                          })
                      })
                    }}
                  >
                    {expanded === key ? (
                      <>
                        <ChevronUp />
                        收起
                      </>
                    ) : (
                      <>
                        <ChevronDown />
                        展开查看
                      </>
                    )}
                  </button>
                )}
              </div>
              {draft && (
                <>
                  {columns > 1 && (
                    <div
                      className="vb-edge vb-east"
                      title="只调整宽度"
                      onPointerDown={(e) => begin(e, tile, 'width')}
                    />
                  )}
                  <div
                    className="vb-edge vb-south"
                    title="只调整高度"
                    onPointerDown={(e) => begin(e, tile, 'height')}
                  />
                  <button
                    className="vb-resize"
                    title="调整宽度和高度"
                    aria-label={'缩放' + card.title}
                    onPointerDown={(e) => begin(e, tile, 'both')}
                    onClick={(e) => {
                      if (!e.detail) configureTile(c, tile)
                    }}
                  />
                </>
              )}
            </section>
          )
        })}
      </div>
      {!layout.length && <p className="hint">从组件库添加要显示的内容。</p>}
      {leave && (
        <Modal title="看板布局还未保存" onClose={editor.cancelLeave}>
          <div className="stack">
            <p>离开前要保存这次调整吗？</p>
            {error}
            <div className="row wrap vb-footer">
              <button className="btn" disabled={busy} onClick={editor.cancelLeave}>
                继续编辑
              </button>
              <button className="btn" disabled={busy} onClick={() => editor.end(leave.resume)}>
                放弃调整
              </button>
              <button
                className="btn primary"
                disabled={!layout.length || busy}
                onClick={() => persist(leave.resume)}
              >
                保存并离开
              </button>
            </div>
          </div>
        </Modal>
      )}
      {adding && (
        <Modal title="添加组件" dismissOnBackdrop onClose={() => add(false)}>
          <div className="vb-choices">
            {available.map((c) => (
              <button
                key={c.id}
                className="btn"
                onClick={() => {
                  set([...layout, cell(c)])
                  add(false)
                }}
              >
                <Plus />
                {c.title}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {config && active && (
        <Modal title="调整组件" onClose={() => configure(undefined)}>
          <form
            className="fields vb-settings"
            onSubmit={(e) => {
              e.preventDefault()
              const original = layout.find((c) => c.id === config.id)!
              const h = config.h === original.h ? original.h : config.h ? snapHeight(config.h) : undefined
              apply(config.id, { w: config.w, h, x: config.x - 1, y: config.y - 1 })
              configure(undefined)
            }}
          >
            <div className="between">
              <b>{active.title}</b>
              <button
                type="button"
                className="link"
                onClick={() =>
                  configure({
                    ...config,
                    ...cell(active),
                    x: Math.min(config.x, Math.max(1, columns - cell(active).w + 1)),
                  })
                }
              >
                <RotateCcw />
                恢复默认尺寸
              </button>
            </div>
            <div className="form-grid vb-dimensions">
              <label>
                宽度
                <select
                  value={config.w}
                  onChange={(e) => {
                    const w = Number(e.target.value)
                    const t = tiles.find((t) => t.id === config.id)!
                    configure({
                      ...config,
                      w,
                      x: Math.min(config.x, Math.max(1, columns - w + 1)),
                      h: config.h ?? pixels(Math.min(t.rows, MAX_ROWS)),
                    })
                  }}
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n} 列
                    </option>
                  ))}
                </select>
              </label>
              <label>
                高度（行）
                <select
                  value={config.h ? (legacyHeight ? 'legacy' : rowsFor(snapHeight(config.h))) : ''}
                  onChange={(e) =>
                    configure({ ...config, h: e.target.value ? pixels(+e.target.value) : undefined })
                  }
                >
                  <option value="">自适应</option>
                  {config.h && legacyHeight ? (
                    <option value="legacy" disabled>
                      {rowsFor(config.h)} 行（原尺寸）
                    </option>
                  ) : null}
                  {Array.from({ length: MAX_ROWS - MIN_ROWS + 1 }, (_, i) => (
                    <option value={MIN_ROWS + i} key={i}>
                      {MIN_ROWS + i} 行
                    </option>
                  ))}
                </select>
              </label>
              <label>
                高度（像素）
                <input
                  type="number"
                  min={pixels(MIN_ROWS)}
                  max="1200"
                  placeholder="自适应"
                  value={config.h ?? ''}
                  onChange={(e) =>
                    configure({ ...config, h: e.target.value ? Number(e.target.value) : undefined })
                  }
                />
              </label>
            </div>
            <div className="form-grid">
              <label>
                起始列
                <select value={config.x} onChange={(e) => configure({ ...config, x: +e.target.value })}>
                  {Array.from({ length: Math.max(1, columns - config.w + 1) }, (_, i) => (
                    <option key={i} value={i + 1}>
                      第 {i + 1} 列
                    </option>
                  ))}
                </select>
              </label>
              <label>
                起始行
                <input
                  type="number"
                  min={1}
                  max={Math.min(MAX_Y + 1, end + 5)}
                  required
                  value={config.y || ''}
                  onChange={(e) => configure({ ...config, y: +e.target.value })}
                />
              </label>
            </div>
            <small className="muted">
              {config.h && config.h !== originalHeight && config.h !== snapHeight(config.h)
                ? '按网格对齐后高度为 ' + snapHeight(config.h) + ' 像素。'
                : '拖动右边调宽度，拖动底边调高度。'}
              {config.w > columns
                ? '当前窗口最多显示 ' + columns + ' 列。'
                : '位置按当前 ' + columns + ' 列视图保存。'}
            </small>
            <div className="vb-footer row">
              <button type="button" className="btn" onClick={() => configure(undefined)}>
                取消
              </button>
              <button className="btn primary" type="submit">
                完成
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  )
}
