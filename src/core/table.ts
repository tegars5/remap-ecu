import { blockFits, cellAddress, encodeRaw, rawRange, readRaw } from './binary.ts'
import type { Conversion, DataBlock, Patch, XdfAxis, XdfFlag, XdfItem } from './types.ts'

/** Persegi pilihan, inklusif. */
export interface Rect { r0: number; c0: number; r1: number; c1: number }

export type CellOp = '+' | '-' | '*' | '%' | '='

export function readGrid(bin: Uint8Array, block: DataBlock, conv: Conversion): number[][] {
  return Array.from({ length: block.rows }, (_, r) =>
    Array.from({ length: block.cols }, (_, c) => conv.toPhysical(readRaw(bin, cellAddress(block, r, c), block.format))))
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

/** Isi sel di antara tepi pilihan. 'both' = bilinear dari empat sudut. */
export function interpolate(grid: number[][], s: Rect, dir: 'h' | 'v' | 'both'): number[][] {
  const rows = s.r1 - s.r0
  const cols = s.c1 - s.c0
  return Array.from({ length: rows + 1 }, (_, i) => Array.from({ length: cols + 1 }, (_, j) => {
    const r = s.r0 + i
    const c = s.c0 + j
    const tx = cols ? j / cols : 0
    const ty = rows ? i / rows : 0
    if (dir === 'h') return lerp(grid[r][s.c0], grid[r][s.c1], tx)
    if (dir === 'v') return lerp(grid[s.r0][c], grid[s.r1][c], ty)
    return lerp(lerp(grid[s.r0][s.c0], grid[s.r0][s.c1], tx), lerp(grid[s.r1][s.c0], grid[s.r1][s.c1], tx), ty)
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
  if (!conv.toRaw) throw new Error('Item ini read-only')
  if (!blockFits(block, bin.length)) throw new Error('Alamat item di luar ukuran BIN')
  values.forEach((line, i) => line.forEach((v, j) => {
    const r = row + i
    const c = col + j
    if (v === null || r >= block.rows || c >= block.cols) return
    if (!Number.isFinite(v)) throw new Error('Nilai bukan angka yang valid')
    const offset = cellAddress(block, r, c)
    const before = readRaw(bin, offset, block.format)
    const raw = conv.toRaw!(v)
    // Terbatas = hasil meleset lebih dari satu langkah raw ke arah mana pun.
    const got = conv.toPhysical(raw)
    const step = Math.max(...[raw - 1, raw + 1].map(n => Math.abs(conv.toPhysical(n) - got)).filter(Number.isFinite), 0)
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
  const out: number[][] = []
  for (let r = s.r0; r <= s.r1; r++) {
    const line: number[] = []
    for (let c = s.c0; c <= s.c1; c++) {
      const raw = readRaw(bin, cellAddress(block, r, c), block.format)
      const now = conv.toPhysical(raw)
      const near = [raw - 1, raw + 1].filter(n => n >= min && n <= max).map(conv.toPhysical)
      line.push(near.find(v => (v - now) * dir > 0) ?? now)
    }
    out.push(line)
  }
  return out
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
