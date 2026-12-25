import { useEffect, useRef, type RefObject } from 'react'
import type { Rect } from '../core/table.ts'
import { useProject } from '../store/project.ts'

export interface Cell { r: number; c: number }

const span = (a: Cell, b: Cell): Rect =>
  ({ r0: Math.min(a.r, b.r), c0: Math.min(a.c, b.c), r1: Math.max(a.r, b.r), c1: Math.max(a.c, b.c) })
const same = (a: Rect, b: Rect) => a.r0 === b.r0 && a.c0 === b.c0 && a.r1 === b.r1 && a.c1 === b.c1

/** Pilihan persegi dengan jangkar dan kepala, seperti di spreadsheet. */
export function useGridSelection(rows: number, cols: number, box: RefObject<HTMLElement | null>) {
  const rect = useProject(s => s.rect)
  const setRect = useProject(s => s.setRect)
  const anchor = useRef<Cell>({ r: 0, c: 0 })
  const head = useRef<Cell>({ r: 0, c: 0 })

  // Selaraskan jangkar bila pilihan berubah dari luar (hex viewer, daftar parameter).
  useEffect(() => {
    if (same(span(anchor.current, head.current), rect)) return
    anchor.current = { r: rect.r0, c: rect.c0 }
    head.current = { r: rect.r1, c: rect.c1 }
  }, [rect])

  const pick = (r: number, c: number, extend: boolean) => {
    const p = { r: Math.min(rows - 1, Math.max(0, r)), c: Math.min(cols - 1, Math.max(0, c)) }
    head.current = p
    if (!extend) anchor.current = p
    setRect(span(anchor.current, p))
    box.current?.querySelector(`[data-cell="${p.r},${p.c}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  return {
    rect, head, pick,
    pickRow: (r: number) => { anchor.current = { r, c: 0 }; pick(r, cols - 1, true) },
    pickColumn: (c: number) => { anchor.current = { r: 0, c }; pick(rows - 1, c, true) },
    /** Tanpa menggulir, supaya tampilan tidak melompat ke sudut tabel. */
    pickAll: () => {
      anchor.current = { r: 0, c: 0 }
      head.current = { r: rows - 1, c: cols - 1 }
      setRect(span(anchor.current, head.current))
    },
  }
}
