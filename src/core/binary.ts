import type { DataBlock, DataFormat, Patch } from './types.ts'

const view = (bin: Uint8Array) => new DataView(bin.buffer, bin.byteOffset, bin.byteLength)

export function rawRange(f: DataFormat): [number, number] {
  if (f.float) return [-3.4028234663852886e38, 3.4028234663852886e38]
  const span = 2 ** f.bits
  return f.signed ? [-span / 2, span / 2 - 1] : [0, span - 1]
}

export function readRaw(bin: Uint8Array, offset: number, f: DataFormat): number {
  if (offset < 0 || offset + f.bits / 8 > bin.length) return NaN
  const v = view(bin)
  const le = f.lsbFirst
  if (f.float) return v.getFloat32(offset, le)
  if (f.bits === 8) return f.signed ? v.getInt8(offset) : v.getUint8(offset)
  if (f.bits === 16) return f.signed ? v.getInt16(offset, le) : v.getUint16(offset, le)
  return f.signed ? v.getInt32(offset, le) : v.getUint32(offset, le)
}

/** Encode nilai raw menjadi byte. Melempar error jika nilai tidak muat. */
export function encodeRaw(raw: number, f: DataFormat): Uint8Array {
  const [min, max] = rawRange(f)
  if (!Number.isFinite(raw) || raw < min || raw > max || (!f.float && !Number.isInteger(raw))) {
    throw new RangeError(`Nilai raw ${raw} tidak valid untuk ${f.bits}-bit`)
  }
  const out = new Uint8Array(f.bits / 8)
  const v = view(out)
  const le = f.lsbFirst
  if (f.float) v.setFloat32(0, raw, le)
  else if (f.bits === 8) v.setUint8(0, raw & 0xff)
  else if (f.bits === 16) v.setUint16(0, raw & 0xffff, le)
  else v.setUint32(0, raw >>> 0, le)
  return out
}

export function applyPatches(bin: Uint8Array, patches: Patch[]): Uint8Array {
  const next = bin.slice()
  for (const p of patches) {
    if (p.offset < 0 || p.offset + p.bytes.length > bin.length) throw new RangeError('Patch di luar ukuran BIN')
    next.set(p.bytes, p.offset)
  }
  return next
}

export const cellAddress = (b: DataBlock, row: number, col: number) =>
  b.address + row * b.rowStride + col * b.colStride

/** Apakah seluruh sel blok berada di dalam file. */
export function blockFits(b: DataBlock, size: number): boolean {
  const corners = [
    cellAddress(b, 0, 0), cellAddress(b, b.rows - 1, 0),
    cellAddress(b, 0, b.cols - 1), cellAddress(b, b.rows - 1, b.cols - 1),
  ]
  return Math.min(...corners) >= 0 && Math.max(...corners) + b.format.bits / 8 <= size
}

/** Nilai hingga terkecil dan terbesar. Tanpa spread, karena `Math.min(...x)` gagal pada ratusan ribu elemen. */
export function minMax(values: Iterable<number>): [number, number] | null {
  let lo = Infinity
  let hi = -Infinity
  for (const v of values) {
    if (!Number.isFinite(v)) continue
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  return lo <= hi ? [lo, hi] : null
}

export const hex = (n: number, width = 0) => n.toString(16).toUpperCase().padStart(width, '0')
