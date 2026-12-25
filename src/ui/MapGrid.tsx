import { useEffect, useMemo, useRef, useState } from 'react'
import { axisLabels, formatValue, parseTsv, stepCells, toTsv, type Rect } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { useProject } from '../store/project.ts'
import { extent, heat } from './colors.ts'

/** Sel yang sedang dipakai mesin: `main` terdekat, `near` ikut dalam interpolasi. */
export interface TraceCells { main: string; near: Set<string>; trail: Set<string> }

interface Props { item: XdfTable; bin: Uint8Array; grid: number[][]; trace: TraceCells | null }

const span = (a: { r: number; c: number }, b: { r: number; c: number }): Rect =>
  ({ r0: Math.min(a.r, b.r), c0: Math.min(a.c, b.c), r1: Math.max(a.r, b.r), c1: Math.max(a.c, b.c) })

export function MapGrid({ item, bin, grid, trace }: Props) {
  const rect = useProject(s => s.rect)
  const setRect = useProject(s => s.setRect)
  const box = useRef<HTMLDivElement>(null)
  const anchor = useRef({ r: 0, c: 0 })
  const head = useRef({ r: 0, c: 0 })
  const [typing, setTypingState] = useState<string | null>(null)
  /** Salinan sinkron: memindahkan fokus memicu onBlur sebelum React merender ulang. */
  const draft = useRef<string | null>(null)
  const setTyping = (v: string | null) => { draft.current = v; setTypingState(v) }
  const editable = !item.readOnlyReason
  const xs = useMemo(() => axisLabels(bin, item.x), [bin, item])
  const ys = useMemo(() => axisLabels(bin, item.y), [bin, item])
  const [min, max] = useMemo(() => extent(grid), [grid])
  const { rows, cols } = item.block

  // Selaraskan jangkar bila pilihan berubah dari luar (hex viewer, daftar parameter).
  useEffect(() => {
    const now = span(anchor.current, head.current)
    if (now.r0 === rect.r0 && now.c0 === rect.c0 && now.r1 === rect.r1 && now.c1 === rect.c1) return
    anchor.current = { r: rect.r0, c: rect.c0 }
    head.current = { r: rect.r1, c: rect.c1 }
  }, [rect])
  useEffect(() => setTyping(null), [item])

  const pick = (r: number, c: number, extend: boolean) => {
    const p = { r: Math.min(rows - 1, Math.max(0, r)), c: Math.min(cols - 1, Math.max(0, c)) }
    head.current = p
    if (!extend) anchor.current = p
    setRect(span(anchor.current, p))
    box.current?.querySelector(`[data-cell="${p.r},${p.c}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const fill = (v: number) => {
    const line = Array<number>(rect.c1 - rect.c0 + 1).fill(v)
    useProject.getState().writeValues('Set', item, rect.r0, rect.c0, Array.from({ length: rect.r1 - rect.r0 + 1 }, () => line))
  }
  const finish = (save: boolean) => {
    const text = draft.current
    if (text === null) return
    setTyping(null)
    if (save && text.trim()) {
      const v = Number(text.replace(',', '.'))
      if (Number.isFinite(v)) fill(v)
      else useProject.getState().notify('error', `"${text}" bukan angka`)
    }
    box.current?.focus()
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (typing !== null) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      anchor.current = { r: 0, c: 0 }
      head.current = { r: rows - 1, c: cols - 1 }
      return setRect(span(anchor.current, head.current))
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const { r, c } = head.current
    const move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]
    if (move) { e.preventDefault(); return pick(r + move[0], c + move[1], e.shiftKey) }
    if (!editable) return
    if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault()
      const up = e.key === 'PageUp'
      return useProject.getState().writeValues('Langkah', item, rect.r0, rect.c0, stepCells(bin, item.block, item.conv, rect, up ? 1 : -1))
    }
    if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); return setTyping(formatValue(grid[r][c], item.decimals)) }
    if (/^[-\d.,]$/.test(e.key)) { e.preventDefault(); setTyping(e.key) }
  }
  const onCopy = (e: React.ClipboardEvent) => {
    if (typing !== null) return
    e.preventDefault()
    e.clipboardData.setData('text/plain', toTsv(grid, rect))
  }
  const onPaste = (e: React.ClipboardEvent) => {
    if (typing !== null) return
    e.preventDefault()
    try {
      const values = parseTsv(e.clipboardData.getData('text/plain'))
      if (values.length === 1 && values[0].length === 1) {
        if (values[0][0] !== null) fill(values[0][0])
      } else useProject.getState().writeValues('Tempel', item, rect.r0, rect.c0, values)
    } catch (err) {
      useProject.getState().notify('error', `Tempel gagal: ${(err as Error).message}`)
    }
  }

  return (
    <div ref={box} tabIndex={0} onKeyDown={onKey} onCopy={onCopy} onPaste={onPaste} data-testid="map-grid"
      className="w-fit select-none" aria-label={`Tabel ${item.title}`} role="application">
      <table className="num border-separate border-spacing-px text-xs">
        <thead>
          <tr>
            <th className="px-1 text-left text-[10px] font-normal text-dim">{[item.y.units, item.x.units].filter(Boolean).join(" \\ ")}</th>
            {xs.map((x, c) => (
              <th key={c} onMouseDown={e => { e.preventDefault(); box.current?.focus(); anchor.current = { r: 0, c }; pick(rows - 1, c, true) }}
                className={`cursor-pointer px-1 py-0.5 text-right font-normal ${c >= rect.c0 && c <= rect.c1 ? 'bg-line text-ink' : 'bg-raised text-dim'}`}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map((row, r) => (
            <tr key={r}>
              <th onMouseDown={e => { e.preventDefault(); box.current?.focus(); anchor.current = { r, c: 0 }; pick(r, cols - 1, true) }}
                className={`cursor-pointer px-2 text-right font-normal ${r >= rect.r0 && r <= rect.r1 ? 'bg-line text-ink' : 'bg-raised text-dim'}`}>{ys[r]}</th>
              {row.map((v, c) => {
                const key = `${r},${c}`
                const inRect = r >= rect.r0 && r <= rect.r1 && c >= rect.c0 && c <= rect.c1
                const editing = typing !== null && r === head.current.r && c === head.current.c
                const outline = trace?.main === key ? 'outline-3 outline-accent z-10'
                  : inRect ? 'outline-2 outline-white z-[5]'
                    : trace?.near.has(key) ? 'outline-1 outline-accent z-[4]' : ''
                return (
                  <td key={c} data-cell={key} data-trace={trace?.main === key ? 'main' : undefined}
                    title={trace?.trail.has(key) ? 'Dilewati selama tracing' : undefined}
                    onMouseDown={e => { if (editing) return; e.preventDefault(); finish(true); box.current?.focus(); pick(r, c, e.shiftKey) }}
                    onMouseEnter={e => { if (e.buttons === 1 && typing === null) pick(r, c, true) }}
                    onDoubleClick={() => editable && setTyping(formatValue(v, item.decimals))}
                    style={heat(v, min, max)}
                    className={`relative h-[22px] min-w-[42px] cursor-cell px-1 text-right -outline-offset-1 ${outline}`}>
                    {trace?.trail.has(key) && <span className="absolute top-0.5 left-0.5 size-1.5 bg-accent" />}
                    {editing ? (
                      <input autoFocus value={typing} aria-label="Nilai baru" onChange={e => setTyping(e.target.value)}
                        onBlur={() => finish(true)}
                        onKeyDown={e => {
                          e.stopPropagation()
                          if (e.key === 'Enter') finish(true)
                          if (e.key === 'Escape') finish(false)
                        }}
                        className="absolute inset-0 w-full bg-bg px-1 text-right text-ink" />
                    ) : formatValue(v, item.decimals)}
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
