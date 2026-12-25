import { blockFits, cellAddress, encodeRaw, rawRange, readRaw } from './binary.ts'
import type { Conversion, DataBlock, Patch, XdfAxis, XdfFlag, XdfItem } from './types.ts'

/** Persegi pilihan, inklusif. */
export interface Rect { r0: number; c0: number; r1: number; c1: number }

export type CellOp = '+' | '-' | '*' | '%' | '='

/** Konversi yang berlaku untuk tiap sel pada BIN ini. */
export const cellConversions = (bin: Uint8Array, conv: Conversion) => conv.bind?.(bin) ?? (() => conv)

export function readGrid(bin: Uint8Array, block: DataBlock, conv: Conversion): number[][] {
  const at = cellConversions(bin, conv)
  return Array.from({ length: block.rows }, (_, r) =>
    Array.from({ length: block.cols }, (_, c) => at(r, c).toPhysical(readRaw(bin, cellAddress(block, r, c), block.format))))
}

/** Nilai numerik axis; label non-angka menghasilkan indeksnya. */
export function axisValues(bin: Uint8Array, axis: XdfAxis): number[] {
  if (axis.block && axis.conv) return readGrid(bin, axis.block, axis.conv)[0]
  const parsed = axis.labels?.map(l => (l.trim() === '' ? NaN : Number(l)))
  if (parsed?.every(Number.isFinite)) return parsed
  return Array.from({ length: axis.count }, (_, i) => i)
}

export function axisLabels(bin: Uint8Array, axis: XdfAxis): string[] {
  if (!axis.block && axis.labels) return axis.labels
  return axisValues(bin, axis).map(v => (axis.block ? formatValue(v, axis.decimals) : String(v)))
}

export const formatValue = (v: number, decimals: number) => (Number.isFinite(v) ? v.toFixed(decimals) : '—')

export function applyOp(value: number, op: CellOp, operand: number): number {
  switch (op) {
    case '+': return value + operand
    case '-': return value - operand
    case '*': return value * operand
    case '%': return value * (1 + operand / 100)
    case '=': return operand
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Posisi 0..1 tiap titik di antara dua ujung, menurut nilai axis. Axis yang tidak monoton memakai indeks. */
function fractions(axis: number[] | undefined, from: number, to: number): number[] {
  const n = to - from
  const part = axis?.slice(from, to + 1) ?? []
  const span = part[n] - part[0]
  if (part.length === n + 1 && Number.isFinite(span) && span !== 0 && part.every((v, i) => i === 0 || (v - part[i - 1]) * span >= 0)) {
    return part.map(v => (v - part[0]) / span)
  }
  return Array.from({ length: n + 1 }, (_, i) => (n ? i / n : 0))
}

/** Isi sel di antara tepi pilihan, sebanding dengan jarak breakpoint axis. 'both' = bilinear dari empat sudut. */
export function interpolate(grid: number[][], s: Rect, dir: 'h' | 'v' | 'both', xs?: number[], ys?: number[]): number[][] {
  const rows = s.r1 - s.r0
  const cols = s.c1 - s.c0
  const txs = fractions(xs, s.c0, s.c1)
  const tys = fractions(ys, s.r0, s.r1)
  return Array.from({ length: rows + 1 }, (_, i) => Array.from({ length: cols + 1 }, (_, j) => {
    const r = s.r0 + i
    const c = s.c0 + j
    const tx = txs[j]
    const ty = tys[i]
    if (dir === 'h') return lerp(grid[r][s.c0], grid[r][s.c1], tx)
    if (dir === 'v') return lerp(grid[s.r0][c], grid[s.r1][c], ty)
    return lerp(lerp(grid[s.r0][s.c0], grid[s.r0][s.c1], tx), lerp(grid[s.r1][s.c0], grid[s.r1][s.c1], tx), ty)
  }))
}

/**
 * Haluskan sel terpilih: tiap sel digeser sebesar `strength` (0..1) ke garis lurus antara tetangganya di arah X dan Y.
 * Jarak axis diperhitungkan, jadi map yang sudah linear tidak berubah. Tetangga di luar pilihan ikut dibaca agar tepi
 * pilihan menyatu; arah tanpa dua tetangga (tepi tabel) dilewati. null = sel tidak bernilai.
 */
export function smooth(grid: number[][], s: Rect, strength: number, xs?: number[], ys?: number[]): (number | null)[][] {
  const between = (a: number | undefined, b: number | undefined, axis: number[] | undefined, i: number) =>
    (a === undefined || b === undefined ? NaN : lerp(a, b, fractions(axis, i - 1, i + 1)[1]))
  return Array.from({ length: s.r1 - s.r0 + 1 }, (_, i) => Array.from({ length: s.c1 - s.c0 + 1 }, (_, j) => {
    const r = s.r0 + i
    const c = s.c0 + j
    const v = grid[r][c]
    if (!Number.isFinite(v)) return null
    const goals = [between(grid[r][c - 1], grid[r][c + 1], xs, c), between(grid[r - 1]?.[c], grid[r + 1]?.[c], ys, r)].filter(Number.isFinite)
    return goals.length ? lerp(v, goals.reduce((a, b) => a + b, 0) / goals.length, strength) : v
  }))
}

export interface WriteResult {
  patches: Patch[]
  /** Sel yang nilainya dibatasi rentang format. */
  clipped: number
  /** Sel yang tidak berubah karena resolusi raw. */
  unchanged: number
}

/** Ubah nilai fisik menjadi patch, mulai dari (row, col). null = lewati sel. */
export function writeCells(
  bin: Uint8Array, block: DataBlock, conv: Conversion, row: number, col: number, values: (number | null)[][],
): WriteResult {
  const res: WriteResult = { patches: [], clipped: 0, unchanged: 0 }
  const at = cellConversions(bin, conv)
  if (!blockFits(block, bin.length)) throw new Error('Alamat item di luar ukuran BIN')
  values.forEach((line, i) => line.forEach((v, j) => {
    const r = row + i
    const c = col + j
    if (v === null || r >= block.rows || c >= block.cols) return
    if (!Number.isFinite(v)) throw new Error('Nilai bukan angka yang valid')
    const offset = cellAddress(block, r, c)
    const before = readRaw(bin, offset, block.format)
    const { toPhysical, toRaw } = at(r, c)
    if (!toRaw) throw new Error('Persamaan sel ini tidak bisa dibalik, jadi nilainya read-only')
    const raw = toRaw(v)
    // Terbatas = hasil meleset lebih dari satu langkah raw ke arah mana pun.
    const got = toPhysical(raw)
    const step = Math.max(...[raw - 1, raw + 1].map(n => Math.abs(toPhysical(n) - got)).filter(Number.isFinite), 0)
    if (!block.format.float && Math.abs(got - v) > step * 0.51 + 1e-9) res.clipped++
    if (raw === before) { res.unchanged++; return }
    res.patches.push({ offset, bytes: encodeRaw(raw, block.format) })
  }))
  return res
}

export const readFlag = (bin: Uint8Array, f: XdfFlag) =>
  ((readRaw(bin, f.block.address, f.block.format) & f.mask) >>> 0) === (f.mask >>> 0)

export function writeFlag(bin: Uint8Array, f: XdfFlag, on: boolean): Patch {
  if (!blockFits(f.block, bin.length)) throw new Error('Alamat item di luar ukuran BIN')
  const raw = readRaw(bin, f.block.address, f.block.format)
  const next = (on ? raw | f.mask : raw & ~f.mask) >>> 0
  return { offset: f.block.address, bytes: encodeRaw(next, f.block.format) }
}

/** Sel mana yang menyimpan byte pada `offset`. */
export function cellAtOffset(block: DataBlock, offset: number): { row: number; col: number } | null {
  const size = block.format.bits / 8
  for (let row = 0; row < block.rows; row++) {
    for (let col = 0; col < block.cols; col++) {
      const a = cellAddress(block, row, col)
      if (offset >= a && offset < a + size) return { row, col }
    }
  }
  return null
}

/** Semua offset byte yang ditempati blok. */
export function* blockBytes(b: DataBlock): Generator<number> {
  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < b.cols; c++) {
      const a = cellAddress(b, r, c)
      for (let k = 0; k < b.format.bits / 8; k++) yield a + k
    }
  }
}

/** Semua offset byte milik item, atau hanya yang ada di dalam pilihan. */
export function itemBytes(item: XdfItem, rect?: Rect): Set<number> {
  const b = item.block
  const s = rect ?? { r0: 0, c0: 0, r1: b.rows - 1, c1: b.cols - 1 }
  const out = new Set<number>()
  for (let r = s.r0; r <= Math.min(s.r1, b.rows - 1); r++) {
    for (let c = s.c0; c <= Math.min(s.c1, b.cols - 1); c++) {
      const a = cellAddress(b, r, c)
      for (let k = 0; k < b.format.bits / 8; k++) out.add(a + k)
    }
  }
  return out
}

/** Nilai sel setelah raw digeser satu langkah ke arah nilai fisik yang lebih besar (dir=1) atau kecil (dir=-1). */
export function stepCells(bin: Uint8Array, block: DataBlock, conv: Conversion, s: Rect, dir: 1 | -1): number[][] {
  const [min, max] = rawRange(block.format)
  const at = cellConversions(bin, conv)
  const out: number[][] = []
  for (let r = s.r0; r <= s.r1; r++) {
    const line: number[] = []
    for (let c = s.c0; c <= s.c1; c++) {
      const raw = readRaw(bin, cellAddress(block, r, c), block.format)
      const { toPhysical } = at(r, c)
      const now = toPhysical(raw)
      const near = [raw - 1, raw + 1].filter(n => n >= min && n <= max).map(toPhysical)
      line.push(near.find(v => (v - now) * dir > 0) ?? now)
    }
    out.push(line)
  }
  return out
}

/** Pilihan sebagai TSV. 12 digit cukup untuk kembali ke raw yang sama tanpa sisa pembulatan biner seperti 0.30000000000000004. */
export function toTsv(grid: number[][], s: Rect): string {
  return grid.slice(s.r0, s.r1 + 1)
    .map(row => row.slice(s.c0, s.c1 + 1).map(v => (Number.isFinite(v) ? String(Number(v.toPrecision(12))) : '')).join('\t')).join('\n')
}

/** Teks TSV dari spreadsheet. Koma desimal diterima; sel kosong dilewati. */
export function parseTsv(text: string): (number | null)[][] {
  return text.replace(/[\r\n]+$/, '').split(/\r?\n/).map(line => line.split('\t').map(cell => {
    const t = cell.trim()
    if (!t) return null
    const n = Number(t.includes('.') ? t : t.replace(',', '.'))
    if (!Number.isFinite(n)) throw new Error(`"${t}" bukan angka`)
    return n
  }))
}
