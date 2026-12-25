import { expect, it } from 'vitest'
import { makeConversion } from './mathExpr.ts'
import { parseTsv, stepCells } from './table.ts'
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
