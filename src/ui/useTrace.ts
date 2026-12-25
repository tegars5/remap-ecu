import { useMemo } from 'react'
import type { XdfTable } from '../core/types.ts'
import { bilinear, makeTracer } from '../rt/tracing.ts'
import { recentSamples, useRt } from '../store/rt.ts'
import type { TraceCells } from './MapGrid.tsx'
import type { Point3 } from './surfaceData.ts'

export interface Trace { cells: TraceCells; point: Point3; row: number; col: number }

/** Posisi mesin saat ini di tabel. `available` false jika axis tabel tidak punya kanal data. */
export function useTrace(item: XdfTable, grid: number[][], xs: number[], ys: number[]): { available: boolean; trace: Trace | null } {
  const tracing = useRt(s => s.tracing)
  const latest = useRt(s => (s.tracing ? s.latest : null))
  const tracer = useMemo(() => makeTracer(item.x, item.y, xs, ys), [item, xs, ys])
  const trace = useMemo(() => {
    if (!tracing || !latest || !tracer) return null
    const hit = tracer.at(latest)
    if (!hit) return null
    const { x, y } = hit
    const trail = new Set<string>()
    for (const s of recentSamples(useRt.getState())) {
      const h = tracer.at(s)
      if (h) trail.add(`${h.y.nearest},${h.x.nearest}`)
    }
    const near = new Set([`${y.lo},${x.lo}`, `${y.lo},${x.hi}`, `${y.hi},${x.lo}`, `${y.hi},${x.hi}`])
    const along = (v: number[], h: typeof x) => v[h.lo] + (v[h.hi] - v[h.lo]) * h.frac
    return {
      cells: { main: `${y.nearest},${x.nearest}`, near, trail },
      point: { x: along(xs, x), y: along(ys, y), z: bilinear(grid, y, x) },
      row: y.lo + y.frac, col: x.lo + x.frac,
    }
  }, [tracing, latest, tracer, grid, xs, ys])
  return { available: !!tracer, trace }
}
