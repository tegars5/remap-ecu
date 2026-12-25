import type { XdfAxis } from '../core/types.ts'
import type { ChannelKey, Sample } from './types.ts'

export interface AxisHit { lo: number; hi: number; frac: number; nearest: number }

/** Posisi nilai di antara breakpoint. Di luar rentang dijepit ke ujung. null jika axis tidak monoton. */
export function locate(axis: number[], v: number | null): AxisHit | null {
  const n = axis.length
  if (v === null || !Number.isFinite(v) || n === 0) return null
  if (n === 1) return { lo: 0, hi: 0, frac: 0, nearest: 0 }
  const dir = Math.sign(axis[n - 1] - axis[0])
  if (!dir) return null
  for (let i = 1; i < n; i++) if (!((axis[i] - axis[i - 1]) * dir >= 0)) return null
  if ((v - axis[0]) * dir <= 0) return { lo: 0, hi: 0, frac: 0, nearest: 0 }
  if ((v - axis[n - 1]) * dir >= 0) return { lo: n - 1, hi: n - 1, frac: 0, nearest: n - 1 }
  let hi = 1
  while ((axis[hi] - v) * dir < 0) hi++
  const lo = hi - 1
  const frac = (v - axis[lo]) / (axis[hi] - axis[lo])
  return { lo, hi, frac, nearest: frac < 0.5 ? lo : hi }
}

export function bilinear(grid: number[][], y: AxisHit, x: AxisHit): number {
  const row = (r: number) => grid[r][x.lo] + (grid[r][x.hi] - grid[r][x.lo]) * x.frac
  const a = row(y.lo)
  return a + (row(y.hi) - a) * y.frac
}

/** Kanal yang cocok dengan axis, ditebak dari satuan dan judul. */
export function channelForAxis(axis: XdfAxis): ChannelKey | null {
  const s = `${axis.label} ${axis.units}`.toLowerCase()
  if (/\brpm\b|engine speed|putaran|r\/min/.test(s)) return 'rpm'
  if (/\btps\b|throttle|bukaan gas/.test(s)) return 'tps'
  if (/\bbatt?(ery)?\b|\bvolt|\baki\b/.test(s)) return 'volt'
  if (/coolant|\bect\b|\bclt\b|engine temp|suhu mesin/.test(s)) return 'ect'
  return null
}

export interface TracePosition { x: AxisHit; y: AxisHit }

export interface Tracer {
  x: ChannelKey | null
  y: ChannelKey | null
  at: (s: Sample) => TracePosition | null
}

const FIXED: AxisHit = { lo: 0, hi: 0, frac: 0, nearest: 0 }

/** null jika salah satu axis dengan lebih dari satu titik tidak punya kanal. */
export function makeTracer(x: XdfAxis, y: XdfAxis, xs: number[], ys: number[]): Tracer | null {
  const cx = xs.length > 1 ? channelForAxis(x) : null
  const cy = ys.length > 1 ? channelForAxis(y) : null
  if ((xs.length > 1 && !cx) || (ys.length > 1 && !cy) || (!cx && !cy)) return null
  return {
    x: cx, y: cy,
    at: s => {
      const hx = cx ? locate(xs, s[cx]) : FIXED
      const hy = cy ? locate(ys, s[cy]) : FIXED
      return hx && hy ? { x: hx, y: hy } : null
    },
  }
}
