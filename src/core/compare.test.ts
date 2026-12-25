import { expect, it, vi } from 'vitest'
import { applyPatches } from './binary.ts'
import { createItemDiffer, diffItems } from './compare.ts'
import { makeConversion } from './mathExpr.ts'
import type { DataFormat, XdfDefinition, XdfItem } from './types.ts'

const u8: DataFormat = { bits: 8, signed: false, lsbFirst: false, float: false }
const u16: DataFormat = { ...u8, bits: 16 }
const base = (id: string) => ({ id, title: id, description: '', categories: [] })
const scalar = (id: string, address: number, format = u8): XdfItem => ({
  ...base(id), kind: 'scalar', units: '', decimals: 0, conv: makeConversion('X*2', format),
  block: { address, format, rows: 1, cols: 1, rowStride: 1, colStride: 1 },
})
const axis = { label: '', units: '', decimals: 0, count: 2 }
const def: XdfDefinition = {
  title: '', description: '', checksums: [], warnings: [],
  items: [
    scalar('a', 0), scalar('b', 1, u16),
    // Kolom berselang-seling dan stride negatif: rentang byte 8..15.
    { ...base('t'), kind: 'table', x: axis, y: axis, units: '', decimals: 0, conv: makeConversion('X', u8), block: { address: 12, format: u8, rows: 2, cols: 2, rowStride: -4, colStride: 3 } },
    { ...base('f'), kind: 'flag', mask: 0x10, block: { address: 20, format: u8, rows: 1, cols: 1, rowStride: 1, colStride: 1 } },
    scalar('luar', 999),
  ],
}
const ref = new Uint8Array(32)
const poke = (bin: Uint8Array, offset: number, ...bytes: number[]) => applyPatches(bin, [{ offset, bytes: Uint8Array.from(bytes) }])

it('differ inkremental selalu sama dengan perhitungan penuh', () => {
  const differ = createItemDiffer()
  let bin: Uint8Array = ref
  let seed = 7
  const history = [bin]
  for (let i = 0; i < 400; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    // Sesekali kembali ke keadaan lama, seperti undo; sesekali beberapa perubahan sekaligus.
    bin = i % 7 === 0 ? history[seed % history.length] : poke(bin, (seed >>> 8) % 32, (seed >>> 16) & 0x13)
    history.push(bin)
    if (i % 3) expect(differ(def, bin, ref)).toEqual(diffItems(def, bin, ref))
  }
})
it('hanya item yang byte-nya berubah yang dihitung ulang', () => {
  const compute = vi.fn(() => null)
  const differ = createItemDiffer(compute)
  const ids = () => (compute.mock.calls as unknown as [XdfItem][]).map(c => c[0].id)
  differ(def, ref, ref)
  expect(ids()).toHaveLength(def.items.length)
  const step = (bin: Uint8Array) => { compute.mockClear(); differ(def, bin, ref); return ids() }
  const one = poke(ref, 2, 9)
  expect(step(one)).toEqual(['b'])
  expect(step(one)).toEqual([])
  const two = poke(one, 8, 1)
  expect(step(two)).toEqual(['t'])
  expect(step(poke(two, 30, 1))).toEqual([])
})
it('mengganti referensi, definisi, atau ukuran BIN menghitung ulang semuanya', () => {
  const differ = createItemDiffer()
  const bin = poke(ref, 0, 5)
  expect(differ(def, bin, ref).map(d => d.item.id)).toEqual(['a'])
  expect(differ(def, bin, bin.slice())).toEqual([])
  expect(differ({ ...def, items: [def.items[1]] }, bin, ref)).toEqual([])
  expect(differ(def, new Uint8Array(1).fill(5), ref).map(d => d.item.id)).toEqual(['a'])
})
it('flag hanya dianggap beda bila bit miliknya berubah', () => {
  expect(diffItems(def, poke(ref, 20, 0x01), ref)).toEqual([])
  expect(diffItems(def, poke(ref, 20, 0x10), ref)).toMatchObject([{ changed: 1, maxDelta: 1 }])
})
