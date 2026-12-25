import { blockFits } from '../core/binary.ts'
import { axisValues, readGrid } from '../core/table.ts'
import type { XdfDefinition, XdfTable } from '../core/types.ts'
import { bilinear, makeTracer, type Tracer } from './tracing.ts'
import type { Sample } from './types.ts'

const STOICH = 14.7

export interface AfrOptions {
  /** Sampel minimum per sel sebelum koreksi diusulkan. */
  minHits: number
  /** Suhu mesin minimum (°C); null = tidak diperiksa. */
  minEct: number | null
  /** Perubahan TPS tercepat yang masih dianggap stabil (% per detik). */
  maxTpsRate: number
  /** Sampel diabaikan selama ini (ms) setelah transien atau fuel cut, karena sensor AFR tertinggal. */
  settleMs: number
  /** Batas koreksi (±%). */
  maxPercent: number
}
export const DEFAULT_AFR_OPTIONS: AfrOptions = { minHits: 10, minEct: 70, maxTpsRate: 40, settleMs: 500, maxPercent: 10 }

/** Di luar rentang ini sensor jenuh atau bahan bakar sedang diputus. */
const AFR_VALID = [9, 19]
/** Jarak waktu minimum untuk menghitung laju TPS, supaya derau logger cepat tidak dianggap transien. */
const RATE_BASE_MS = 100

export type Verdict = 'used' | 'noData' | 'cold' | 'cut' | 'transient'

/** Nilai tiap sampel: dipakai, atau alasan diabaikan. `samples` terurut menurut waktu. */
export function classify(samples: Sample[], o: AfrOptions): Verdict[] {
  let base = 0
  let blockedUntil = -Infinity
  return samples.map((s, i) => {
    while (base + 1 < i && samples[base + 1].t <= s.t - RATE_BASE_MS) base++
    const from = samples[base].tps
    // Jeda panjang dihitung paling lama 1 detik: lompatan besar di log lambat tetap terlihat.
    const seconds = Math.min(1000, Math.max(RATE_BASE_MS, s.t - samples[base].t)) / 1000
    const moving = s.tps !== null && from !== null && Math.abs(s.tps - from) / seconds > o.maxTpsRate
    const cut = s.pulse === 0 || (s.afr !== null && (s.afr < AFR_VALID[0] || s.afr > AFR_VALID[1]))
    if (moving || cut) blockedUntil = s.t + o.settleMs
    if (s.afr === null || s.rpm === null || s.tps === null || (o.minEct !== null && s.ect === null)) return 'noData'
    if (o.minEct !== null && s.ect! < o.minEct) return 'cold'
    if (cut) return 'cut'
    return moving || s.t < blockedUntil ? 'transient' : 'used'
  })
}

export interface AfrCell {
  hits: number
  /** Rata-rata AFR terukur dan target pada titik kerja yang sama. NaN tanpa sampel. */
  afr: number
  target: number
  /** Usulan perubahan bahan bakar (%). null = data kurang. */
  percent: number | null
  /** Usulan dipotong oleh batas aman. */
  clamped: boolean
}
export interface AfrAnalysis { cells: AfrCell[][]; counts: Record<Verdict, number> }

/**
 * Kelompokkan AFR ke sel terdekat. Target dibaca pada RPM/TPS tiap sampel, sehingga axis kedua tabel boleh berbeda.
 * Bahan bakar berbanding terbalik dengan AFR: AFR 10% di atas target butuh bahan bakar 10% lebih banyak.
 */
export function analyzeAfr(
  samples: Sample[], tracer: Tracer, rows: number, cols: number, targetAt: (s: Sample) => number | null, o: AfrOptions,
): AfrAnalysis {
  const counts: Record<Verdict, number> = { used: 0, noData: 0, cold: 0, cut: 0, transient: 0 }
  const sums = Array.from({ length: rows }, () => Array.from({ length: cols }, () => ({ hits: 0, afr: 0, target: 0 })))
  classify(samples, o).forEach((verdict, i) => {
    const s = samples[i]
    const hit = verdict === 'used' ? tracer.at(s) : null
    const target = hit && targetAt(s)
    if (verdict === 'used' && (!hit || target === null || !(target > 0))) verdict = 'noData'
    counts[verdict]++
    if (verdict !== 'used') return
    const cell = sums[hit!.y.nearest][hit!.x.nearest]
    cell.hits++
    cell.afr += s.afr!
    cell.target += target!
  })
  const cells = sums.map(row => row.map(({ hits, afr, target }): AfrCell => {
    const ideal = (afr / target - 1) * 100
    const enough = hits > 0 && hits >= o.minHits
    const percent = enough ? Math.min(o.maxPercent, Math.max(-o.maxPercent, ideal)) : null
    return { hits, afr: afr / hits, target: target / hits, percent, clamped: enough && Math.abs(ideal) > o.maxPercent }
  }))
  return { cells, counts }
}

/** Nilai fuel map setelah koreksi; null = sel tidak disentuh. */
export const correctedValues = (grid: number[][], cells: AfrCell[][]): (number | null)[][] =>
  grid.map((row, r) => row.map((v, c) => {
    const p = cells[r][c].percent
    return p === null || !Number.isFinite(v) ? null : v * (1 + p / 100)
  }))

const isAfr = (t: XdfTable) => /\bafr\b|lambda|air.?fuel|rasio udara/i.test(`${t.title} ${t.units}`)
const isFuel = (t: XdfTable) => /fuel|inject|injeksi|\bve\b|volumetric|bahan bakar/i.test(t.title)
/** Persen bahan bakar tidak boleh diterapkan ke tabel pengapian. */
const isIgnition = (t: XdfTable) => /ignition|spark|timing|advance|pengapian/i.test(t.title) || /^(deg|°)(?!\s?[cf]\b)|btdc/i.test(t.units.trim())

export function tracerOf(bin: Uint8Array, t: XdfTable): Tracer | null {
  return makeTracer(t.x, t.y, axisValues(bin, t.x), axisValues(bin, t.y))
}

/** Tabel yang bisa dipakai: axis-nya dikenali dan salah satunya RPM. Tebakan terbaik berada paling depan. */
export function afrTables(def: XdfDefinition, bin: Uint8Array): { fuel: XdfTable[]; target: XdfTable[]; fuelGuess: XdfTable | null } {
  const usable = def.items.filter((i): i is XdfTable => {
    if (i.kind !== 'table' || !blockFits(i.block, bin.length)) return false
    const t = tracerOf(bin, i)
    return t?.x === 'rpm' || t?.y === 'rpm'
  })
  const fuel = usable.filter(t => !isAfr(t) && !isIgnition(t) && !t.readOnlyReason).sort((a, b) => +isFuel(b) - +isFuel(a))
  return { fuel, target: usable.filter(isAfr), fuelGuess: fuel.find(isFuel) ?? null }
}

/** Pembaca target dari tabel AFR atau lambda (nilai hingga 2 dianggap lambda). */
export function targetReader(bin: Uint8Array, t: XdfTable): (s: Sample) => number | null {
  const tracer = tracerOf(bin, t)
  const grid = readGrid(bin, t.block, t.conv)
  const scale = grid.every(row => row.every(v => !(v > 2))) ? STOICH : 1
  return s => {
    const hit = tracer?.at(s)
    return hit ? bilinear(grid, hit.y, hit.x) * scale : null
  }
}
