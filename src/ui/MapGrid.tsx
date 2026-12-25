import { useMemo, useRef } from 'react'
import { axisLabels, formatValue } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { extent, heat } from './colors.ts'
import { useCellEditor } from './useCellEditor.ts'
import { useGridClipboard } from './useGridClipboard.ts'
import { useGridSelection } from './useGridSelection.ts'
import type { MapActions } from './useMapActions.ts'

/** Sel yang sedang dipakai mesin: `main` terdekat, `near` ikut dalam interpolasi. */
export interface TraceCells { main: string; near: Set<string>; trail: Set<string> }

interface Props { item: XdfTable; bin: Uint8Array; grid: number[][]; trace: TraceCells | null; actions: MapActions }

const MOVES: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }

function CellInput({ text, change, finish }: { text: string; change: (t: string) => void; finish: (save: boolean) => void }) {
  return (
    <input autoFocus value={text} aria-label="Nilai baru" onChange={e => change(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
      className="absolute inset-0 w-full rounded-[3px] bg-bg px-[3px] text-right text-ink" />
  )
}

export function MapGrid({ item, bin, grid, trace, actions }: Props) {
  const { rows, cols } = item.block
  const box = useRef<HTMLDivElement>(null)
  const { rect, head, pick, pickRow, pickColumn, pickAll } = useGridSelection(rows, cols, box)
  const { draft, start, change, finish } = useCellEditor(item, box, actions.fill)
  const clipboard = useGridClipboard(grid, rect, draft !== null, actions)
  const editable = !item.readOnlyReason
  const xs = useMemo(() => axisLabels(bin, item.x), [bin, item])
  const ys = useMemo(() => axisLabels(bin, item.y), [bin, item])
  const [min, max] = useMemo(() => extent(grid), [grid])

  const onKey = (e: React.KeyboardEvent) => {
    if (draft) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); return pickAll() }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const { r, c } = head.current
    const move = MOVES[e.key]
    if (move) { e.preventDefault(); return pick(r + move[0], c + move[1], e.shiftKey) }
    if (!editable) return
    if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); return actions.step(e.key === 'PageUp' ? 1 : -1) }
    if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); return start(formatValue(grid[r][c], item.decimals), { r, c }, rect) }
    if (/^[-\d.,]$/.test(e.key)) { e.preventDefault(); start(e.key, { r, c }, rect) }
  }

  return (
    <div ref={box} tabIndex={0} onKeyDown={onKey} {...clipboard} data-testid="map-grid"
      className="w-full min-w-fit select-none rounded-sm" style={{ maxWidth: 64 + cols * 80 }} aria-label={`Tabel ${item.title}`} role="application">
      <table className="num w-full border-separate border-spacing-px text-[length:var(--cell-font,11px)]">
        <thead>
          <tr>
            <th className="px-1 text-left text-[9px] leading-none font-normal text-dim">{[item.y.units, item.x.units].filter(Boolean).join(" \\ ")}</th>
            {xs.map((x, c) => (
              <th key={c} onMouseDown={e => { e.preventDefault(); box.current?.focus(); pickColumn(c) }}
                className={`cursor-pointer rounded-[3px] px-[3px] py-0.5 text-right font-normal ${c >= rect.c0 && c <= rect.c1 ? 'bg-edge text-ink' : 'bg-elevated text-dim'}`}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map((row, r) => (
            <tr key={r}>
              <th onMouseDown={e => { e.preventDefault(); box.current?.focus(); pickRow(r) }}
                className={`w-11 cursor-pointer rounded-[3px] px-1.5 text-right font-normal ${r >= rect.r0 && r <= rect.r1 ? 'bg-edge text-ink' : 'bg-elevated text-dim'}`}>{ys[r]}</th>
              {row.map((v, c) => {
                const key = `${r},${c}`
                const inRect = r >= rect.r0 && r <= rect.r1 && c >= rect.c0 && c <= rect.c1
                const editing = draft?.cell.r === r && draft.cell.c === c
                const outline = trace?.main === key ? 'outline-3 outline-accent z-10'
                  : inRect ? 'outline-2 outline-white z-[5]'
                    : trace?.near.has(key) ? 'outline-1 outline-accent z-[4]' : ''
                return (
                  <td key={c} data-cell={key} data-trace={trace?.main === key ? 'main' : undefined}
                    title={trace?.trail.has(key) ? 'Dilewati selama tracing' : undefined}
                    onMouseDown={e => { if (editing) return; e.preventDefault(); finish(true); box.current?.focus(); pick(r, c, e.shiftKey) }}
                    onMouseEnter={e => { if (e.buttons === 1 && !draft) pick(r, c, true) }}
                    onDoubleClick={() => { if (editable && !editing) start(formatValue(v, item.decimals), { r, c }, rect) }}
                    style={{ ...heat(v, min, max), height: `clamp(22px, calc((100cqh - ${rows + 30}px) / ${rows}), 40px)` }}
                    className={`relative min-w-9 cursor-cell rounded-[3px] px-[3px] text-right -outline-offset-1 ${outline}`}>
                    {trace?.trail.has(key) && <span className="absolute top-0.5 left-0.5 size-1.5 rounded-full bg-accent" />}
                    {editing ? <CellInput text={draft.text} change={change} finish={finish} /> : formatValue(v, item.decimals)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
