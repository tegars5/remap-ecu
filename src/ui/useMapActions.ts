import { applyOp, interpolate, smooth, stepCells, type CellOp, type Rect } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { useProject } from '../store/project.ts'

interface Input { item: XdfTable; bin: Uint8Array; grid: number[][]; xs: number[]; ys: number[]; rect: Rect }

/** Semua cara mengubah sel tabel. Tanpa `area`, aksi berlaku pada pilihan saat ini. */
export function useMapActions({ item, bin, grid, xs, ys, rect }: Input) {
  const write = (label: string, values: (number | null)[][], at = rect) =>
    useProject.getState().writeValues(label, item, at.r0, at.c0, values)
  return {
    /** Terapkan operasi dengan operand yang diketik pengguna. */
    apply(op: CellOp, operand: string) {
      const n = Number(operand.replace(',', '.'))
      if (!operand.trim() || !Number.isFinite(n)) return useProject.getState().notify('error', 'Masukkan angka untuk operasi ini')
      write(`${op} ${n}`, grid.slice(rect.r0, rect.r1 + 1).map(row => row.slice(rect.c0, rect.c1 + 1).map(v => applyOp(v, op, n))))
    },
    interpolate: (dir: 'h' | 'v' | 'both') => write(`Interpolasi ${dir}`, interpolate(grid, rect, dir, xs, ys)),
    smooth: (strength: number) => write('Haluskan', smooth(grid, rect, strength, xs, ys)),
    /** Satu langkah raw ke nilai fisik yang lebih besar (1) atau lebih kecil (-1). */
    step: (dir: 1 | -1) => write('Langkah', stepCells(bin, item.block, item.conv, rect, dir)),
    fill(v: number, area = rect) {
      const line = Array<number>(area.c1 - area.c0 + 1).fill(v)
      write('Set', Array.from({ length: area.r1 - area.r0 + 1 }, () => line), area)
    },
    paste: (values: (number | null)[][]) => write('Tempel', values),
  }
}

export type MapActions = ReturnType<typeof useMapActions>
