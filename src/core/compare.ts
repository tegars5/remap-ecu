import { blockFits, cellAddress } from './binary.ts'
import { itemBytes, readFlag, readGrid } from './table.ts'
import type { DataBlock, Patch, XdfDefinition, XdfItem } from './types.ts'

export interface DiffRegion { start: number; end: number; count: number }

/** Region byte yang berbeda; celah hingga `gap` byte digabung. Ekor file yang lebih panjang dihitung berbeda. */
export function diffRegions(a: Uint8Array, b: Uint8Array, gap = 8): DiffRegion[] {
  const out: DiffRegion[] = []
  const n = Math.max(a.length, b.length)
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) continue
    const last = out.at(-1)
    if (last && i - last.end <= gap) { last.end = i; last.count++ } else out.push({ start: i, end: i, count: 1 })
  }
  return out
}

export interface ItemDiff {
  item: XdfItem
  changed: number
  total: number
  /** Selisih fisik (working - referensi) dengan magnitudo terbesar. */
  maxDelta: number
}

function sameBytes(b: DataBlock, work: Uint8Array, ref: Uint8Array): boolean {
  const size = b.format.bits / 8
  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < b.cols; c++) {
      const at = cellAddress(b, r, c)
      for (let k = 0; k < size; k++) if (work[at + k] !== ref[at + k]) return false
    }
  }
  return true
}

/** Blok item beserta blok lain yang ikut menentukan nilainya. */
const blocksOf = (item: XdfItem) => (item.kind === 'flag' || !item.conv.deps ? [item.block] : [item.block, ...item.conv.deps])

function diffItem(item: XdfItem, work: Uint8Array, ref: Uint8Array): ItemDiff | null {
  if (!blockFits(item.block, work.length) || !blockFits(item.block, ref.length)) return null
  // Byte yang sama pasti menghasilkan nilai yang sama, jadi konversi tidak diperlukan.
  if (blocksOf(item).every(b => sameBytes(b, work, ref))) return null
  if (item.kind === 'flag') {
    const a = readFlag(work, item)
    return a === readFlag(ref, item) ? null : { item, changed: 1, total: 1, maxDelta: a ? 1 : -1 }
  }
  const a = readGrid(work, item.block, item.conv)
  const b = readGrid(ref, item.block, item.conv)
  let changed = 0
  let maxDelta = 0
  a.forEach((row, r) => row.forEach((v, c) => {
    if (Object.is(v, b[r][c])) return
    changed++
    if (Math.abs(v - b[r][c]) > Math.abs(maxDelta)) maxDelta = v - b[r][c]
  }))
  return changed ? { item, changed, total: item.block.rows * item.block.cols, maxDelta } : null
}

const present = (list: (ItemDiff | null)[]) => list.filter(d => d !== null)

export const diffItems = (def: XdfDefinition, work: Uint8Array, ref: Uint8Array): ItemDiff[] =>
  present(def.items.map(item => diffItem(item, work, ref)))

/** Apakah rentang byte blok bersinggungan dengan salah satu region (terurut). */
function touches(b: DataBlock, regions: DiffRegion[]): boolean {
  const corners = [cellAddress(b, 0, 0), cellAddress(b, b.rows - 1, 0), cellAddress(b, 0, b.cols - 1), cellAddress(b, b.rows - 1, b.cols - 1)]
  const first = Math.min(...corners)
  const last = Math.max(...corners) + b.format.bits / 8 - 1
  let lo = 0
  let hi = regions.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (regions[mid].end < first) lo = mid + 1
    else hi = mid
  }
  return lo < regions.length && regions[lo].start <= last
}

/**
 * `diffItems` yang mengingat hasil terakhir: bila hanya BIN kerja yang berubah, cukup item yang byte-nya berubah
 * yang dihitung ulang. Perubahan dicari dari isi BIN, sehingga edit, undo, dan beberapa commit sekaligus sama-sama benar.
 */
export function createItemDiffer(compute = diffItem): typeof diffItems {
  let last: { def: XdfDefinition; work: Uint8Array; ref: Uint8Array; each: (ItemDiff | null)[]; out: ItemDiff[] } | null = null
  return (def, work, ref) => {
    const prev = last?.def === def && last.ref === ref && last.work.length === work.length ? last : null
    if (prev?.work === work) return prev.out
    const regions = prev && diffRegions(prev.work, work)
    const each = def.items.map((item, i) => (prev && !blocksOf(item).some(b => touches(b, regions!)) ? prev.each[i] : compute(item, work, ref)))
    last = { def, work, ref, each, out: present(each) }
    return last.out
  }
}

/** Patch untuk menyalin seluruh item dari `ref` ke `work`. Flag hanya menyalin bit mask. */
export function copyItemPatches(item: XdfItem, work: Uint8Array, ref: Uint8Array): Patch[] {
  if (!blockFits(item.block, work.length) || !blockFits(item.block, ref.length)) {
    throw new Error('Alamat item di luar ukuran BIN')
  }
  const patches: Patch[] = []
  const size = item.block.format.bits / 8
  for (const offset of itemBytes(item)) {
    let value = ref[offset]
    if (item.kind === 'flag') {
      const k = offset - item.block.address
      const shift = 8 * (item.block.format.lsbFirst ? k : size - 1 - k)
      const mask = (item.mask >>> shift) & 0xff
      value = (work[offset] & ~mask) | (ref[offset] & mask)
    }
    if (value !== work[offset]) patches.push({ offset, bytes: Uint8Array.of(value) })
  }
  return patches
}
