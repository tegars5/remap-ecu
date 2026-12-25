import { blockFits } from './binary.ts'
import { itemBytes, readFlag, readGrid } from './table.ts'
import type { Patch, XdfDefinition, XdfItem } from './types.ts'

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

export function diffItems(def: XdfDefinition, work: Uint8Array, ref: Uint8Array): ItemDiff[] {
  const out: ItemDiff[] = []
  for (const item of def.items) {
    if (!blockFits(item.block, work.length) || !blockFits(item.block, ref.length)) continue
    if (item.kind === 'flag') {
      const a = readFlag(work, item)
      if (a !== readFlag(ref, item)) out.push({ item, changed: 1, total: 1, maxDelta: a ? 1 : -1 })
      continue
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
    if (changed) out.push({ item, changed, total: item.block.rows * item.block.cols, maxDelta })
  }
  return out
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
