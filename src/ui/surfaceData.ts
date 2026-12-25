import type { Rect } from '../core/table.ts'

export interface Point3 { x: number; y: number; z: number }
export interface Points { x: number[]; y: number[]; z: number[] }

const monotonic = (v: number[]) => v.every((x, i) => i === 0 || x > v[i - 1]) || v.every((x, i) => i === 0 || x < v[i - 1])

/** Axis yang tidak monoton akan melipat surface, jadi pakai indeks. */
export const positions = (axis: number[]) => (monotonic(axis) ? axis : axis.map((_, i) => i))

/** Titik penanda untuk sel terpilih. */
export function selectionPoints(rect: Rect, xs: number[], ys: number[], grid: number[][]): Points {
  const out: Points = { x: [], y: [], z: [] }
  for (let r = rect.r0; r <= Math.min(rect.r1, grid.length - 1); r++) {
    for (let c = rect.c0; c <= Math.min(rect.c1, grid[r].length - 1); c++) {
      out.x.push(xs[c])
      out.y.push(ys[r])
      out.z.push(grid[r][c])
    }
  }
  return out
}

export const livePoints = (p: Point3 | null): Points => (p ? { x: [p.x], y: [p.y], z: [p.z] } : { x: [], y: [], z: [] })
