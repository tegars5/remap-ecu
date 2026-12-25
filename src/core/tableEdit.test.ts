import { expect, it } from 'vitest'
import { minMax } from './binary.ts'
import { makeConversion } from './mathExpr.ts'
import { interpolate, parseTsv, readGrid, smooth, stepCells, toTsv, writeCells } from './table.ts'
import type { DataBlock, DataFormat } from './types.ts'

const u8: DataFormat = { bits: 8, signed: false, lsbFirst: false, float: false }
const block: DataBlock = { address: 0, format: u8, rows: 1, cols: 3, rowStride: 3, colStride: 1 }
const all = { r0: 0, c0: 0, r1: 0, c1: 2 }

it('langkah raw mengikuti arah nilai fisik dan berhenti di batas', () => {
  const bin = Uint8Array.of(0, 10, 255)
  expect(stepCells(bin, block, makeConversion('X*0.5', u8), all, 1)).toEqual([[0.5, 5.5, 127.5]])
  expect(stepCells(bin, block, makeConversion('X*0.5', u8), all, -1)).toEqual([[0, 4.5, 127]])
  expect(stepCells(bin, block, makeConversion('100-X', u8), all, 1)).toEqual([[100, 91, -154]])
})
it('membaca TSV dengan koma desimal dan sel kosong', () => {
  expect(parseTsv('1,5\t2.5\t\r\n3\t\t4\r\n')).toEqual([[1.5, 2.5, null], [3, null, 4]])
  expect(() => parseTsv('1\tabc')).toThrow(/abc/)
})
it('salin lalu tempel di tempat yang sama tidak mengubah byte', () => {
  const u16: DataFormat = { ...u8, bits: 16 }
  const b: DataBlock = { address: 0, format: u16, rows: 2, cols: 64, rowStride: 128, colStride: 2 }
  const bin = Uint8Array.from({ length: 256 }, (_, i) => (i * 73) & 0xff)
  for (const eq of ['X*0.004', 'X/3', 'X*0.0123-40']) {
    const conv = makeConversion(eq, u16)
    const text = toTsv(readGrid(bin, b, conv), { r0: 0, c0: 0, r1: 1, c1: 63 })
    expect(writeCells(bin, b, conv, 0, 0, parseTsv(text)).patches).toEqual([])
  }
})
it('salinan hanya berisi pilihan, tanpa sisa pembulatan biner, dan sel tak valid kosong', () => {
  expect(toTsv([[9, 9, 9], [9, 0.1 + 0.2, NaN]], { r0: 1, c0: 1, r1: 1, c1: 2 })).toBe('0.3\t')
})
it('interpolasi mengikuti jarak axis yang tidak seragam', () => {
  const rpm = [2000, 2500, 3000, 4000, 6000]
  const row = { r0: 0, c0: 0, r1: 0, c1: 4 }
  expect(interpolate([[2, 0, 0, 0, 6]], row, 'h', rpm)[0]).toEqual([2, 2.5, 3, 4, 6])
  expect(interpolate([[2], [0], [0], [0], [6]], { r0: 0, c0: 0, r1: 4, c1: 0 }, 'v', [0], rpm).flat()).toEqual([2, 2.5, 3, 4, 6])
  expect(interpolate([[2, 0, 0, 0, 6]], row, 'h', [...rpm].reverse())[0]).toEqual([2, 4, 5, 5.5, 6])
  const both = interpolate([[0, 0, 4], [0, 0, 0], [8, 0, 12]], { r0: 0, c0: 0, r1: 2, c1: 2 }, 'both', [0, 1, 4], [0, 1, 4])
  expect(both).toEqual([[0, 1, 4], [2, 3, 6], [8, 9, 12]])
})
it('interpolasi kembali ke indeks bila axis di pilihan tidak monoton', () => {
  for (const xs of [[0, 5, 1], [3, 3, 3], [0, NaN, 2]]) {
    expect(interpolate([[0, 9, 4]], all, 'h', xs)[0]).toEqual([0, 2, 4])
  }
})
it('minMax aman untuk data sangat besar dan mengabaikan nilai tak valid', () => {
  const big = Float64Array.from({ length: 300_000 }, (_, i) => i - 5)
  expect(minMax(big)).toEqual([-5, 299_994])
  expect(minMax(new Set([NaN, 3, Infinity, 1]))).toEqual([1, 3])
  expect(minMax([])).toBeNull()
})

const full = { r0: 0, c0: 0, r1: 2, c1: 2 }
it('smoothing meredam lonjakan sesuai kekuatan', () => {
  const spike = [[1, 1, 1], [1, 5, 1], [1, 1, 1]]
  const middle = { r0: 1, c0: 1, r1: 1, c1: 1 }
  expect(smooth(spike, middle, 1)).toEqual([[1]])
  expect(smooth(spike, middle, 0.5)).toEqual([[3]])
  expect(smooth(spike, middle, 0)).toEqual([[5]])
  // Tepi hanya memakai arah yang punya dua tetangga; sudut dipertahankan.
  expect(smooth(spike, full, 1)).toEqual([[1, 1, 1], [1, 1, 1], [1, 1, 1]])
  expect(smooth([[7, 1, 3]], { r0: 0, c0: 0, r1: 0, c1: 2 }, 1)).toEqual([[7, 5, 3]])
  expect(spike[1][1]).toBe(5)
})
it('smoothing mempertahankan bidang linear pada axis yang tidak seragam', () => {
  const xs = [0, 1, 10]
  const ys = [100, 80, 0]
  const plane = ys.map(y => xs.map(x => 2 * x + y))
  smooth(plane, full, 1, xs, ys).forEach((row, r) => row.forEach((v, c) => expect(v).toBeCloseTo(plane[r][c], 9)))
  expect(smooth(plane, full, 1)[0][1]).not.toBeCloseTo(plane[0][1], 1)
})
it('smoothing melewati sel dan tetangga yang tidak bernilai', () => {
  expect(smooth([[1, NaN, 3], [1, 5, 3], [1, 5, 3]], full, 1)[0][1]).toBeNull()
  expect(smooth([[1, NaN, 3], [1, 5, 3], [1, 5, 3]], full, 1)[1][1]).toBe(2)
})
