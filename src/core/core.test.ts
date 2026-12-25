import { describe, expect, it } from 'vitest'
import { applyPatches, encodeRaw, readRaw } from './binary.ts'
import { CHECKSUMS, checksumPatch, verifyChecksum } from './checksum.ts'
import { diffRegions } from './compare.ts'
import { compileExpr, makeConversion } from './mathExpr.ts'
import { applyOp, cellAtOffset, interpolate, writeCells } from './table.ts'
import type { ChecksumDef, DataBlock, DataFormat } from './types.ts'

const fmt = (bits: 8 | 16 | 32, o: Partial<DataFormat> = {}): DataFormat =>
  ({ bits, signed: false, lsbFirst: false, float: false, ...o })

describe('binary', () => {
  it.each([
    [fmt(8), 200, [200]],
    [fmt(8, { signed: true }), -2, [0xfe]],
    [fmt(16), 0x1234, [0x12, 0x34]],
    [fmt(16, { lsbFirst: true }), 0x1234, [0x34, 0x12]],
    [fmt(16, { signed: true }), -300, [0xfe, 0xd4]],
    [fmt(32), 0xdeadbeef, [0xde, 0xad, 0xbe, 0xef]],
    [fmt(32, { float: true }), 1.5, [0x3f, 0xc0, 0, 0]],
  ])('bolak-balik %o', (f, value, bytes) => {
    const enc = encodeRaw(value, f)
    expect([...enc]).toEqual(bytes)
    expect(readRaw(enc, 0, f)).toBe(value)
  })
  it('menolak nilai yang tidak muat dan offset di luar file', () => {
    expect(() => encodeRaw(256, fmt(8))).toThrow(RangeError)
    expect(() => encodeRaw(1.5, fmt(8))).toThrow(RangeError)
    expect(readRaw(new Uint8Array(1), 0, fmt(16))).toBeNaN()
    expect(() => applyPatches(new Uint8Array(1), [{ offset: 1, bytes: Uint8Array.of(1) }])).toThrow()
  })
  it('tidak mengubah BIN asal', () => {
    const a = new Uint8Array(2)
    expect([...applyPatches(a, [{ offset: 1, bytes: Uint8Array.of(9) }])]).toEqual([0, 9])
    expect([...a]).toEqual([0, 0])
  })
})

describe('mathExpr', () => {
  it.each([
    ['X*0.5-10', 40, 10], ['-X^2', 3, -9], ['2^3^2', 0, 64], ['(X+1)/(2-1)', 4, 5],
    ['0x10+X', 1, 17], ['1e3*x', 2, 2000], ['MAX(X, 5)', 2, 5], ['IF(X>=2, 1, 0)', 2, 1], ['10-4-3', 0, 3],
  ])('%s', (src, x, y) => expect(compileExpr(src)(x)).toBeCloseTo(y, 9))
  it.each(['X*', 'Y+1', '(X', 'X 2', 'alert(1)', 'constructor(X)', 'X $ 2'])('menolak %s', s =>
    expect(() => compileExpr(s)).toThrow())
  it('membalik persamaan linear dan membatasi rentang', () => {
    const c = makeConversion('X*0.5-10', fmt(8))
    expect(c.toRaw!(10)).toBe(40)
    expect(c.toRaw!(9999)).toBe(255)
    expect(c.toRaw!(-9999)).toBe(0)
  })
  it('membalik persamaan nonlinear untuk semua raw', () => {
    const c = makeConversion('14700/X', fmt(16))
    for (const raw of [1, 2, 100, 1000]) expect(c.toRaw!(c.toPhysical(raw))).toBe(raw)
  })
  it('konstanta dan nonlinear 32-bit tidak bisa dibalik', () => {
    expect(makeConversion('5', fmt(8)).toRaw).toBeNull()
    expect(makeConversion('X*X', fmt(32)).toRaw).toBeNull()
  })
})

describe('table', () => {
  const block: DataBlock = { address: 2, format: fmt(8), rows: 2, cols: 3, rowStride: 3, colStride: 1 }
  const conv = makeConversion('X*0.5', fmt(8))
  it('operasi sel', () => {
    expect([applyOp(10, '+', 2), applyOp(10, '-', 2), applyOp(10, '*', 2), applyOp(10, '%', -5), applyOp(10, '=', 2)])
      .toEqual([12, 8, 20, 9.5, 2])
  })
  it('interpolasi horizontal, vertikal, dan bilinear', () => {
    const g = [[0, 9, 4], [9, 9, 9], [8, 9, 12]]
    const all = { r0: 0, c0: 0, r1: 2, c1: 2 }
    expect(interpolate(g, all, 'h')).toEqual([[0, 2, 4], [9, 9, 9], [8, 10, 12]])
    expect(interpolate(g, all, 'v')).toEqual([[0, 9, 4], [4, 9, 8], [8, 9, 12]])
    expect(interpolate(g, all, 'both')).toEqual([[0, 2, 4], [4, 6, 8], [8, 10, 12]])
  })
  it('menulis sel, melaporkan sel terbatas dan tak berubah', () => {
    const bin = new Uint8Array(8)
    const r = writeCells(bin, block, conv, 0, 0, [[5, 0.1, 999], [null, 2, 0]])
    expect(r.clipped).toBe(1)
    expect(r.unchanged).toBe(2)
    expect([...applyPatches(bin, r.patches)]).toEqual([0, 0, 10, 0, 255, 0, 4, 0])
  })
  it('nilai pas di batas tidak dianggap terbatas', () => {
    expect(writeCells(new Uint8Array(8), block, conv, 0, 0, [[127.5]]).clipped).toBe(0)
  })
  it('memetakan offset ke sel', () => {
    expect(cellAtOffset(block, 6)).toEqual({ row: 1, col: 1 })
    expect(cellAtOffset(block, 1)).toBeNull()
  })
})

describe('checksum', () => {
  const ascii = new TextEncoder().encode('123456789')
  it.each([['crc16-ccitt', 0x29b1], ['crc16-xmodem', 0x31c3], ['crc32', 0xcbf43926], ['sum8', 0xdd], ['sum16', 477]])(
    'nilai acuan %s', (id, want) => expect(CHECKSUMS.find(c => c.id === id)!.compute([ascii], false)).toBe(want))
  it.each(CHECKSUMS.map(c => c.id))('%s: koreksi membuat checksum valid, di dalam dan di luar region', algorithm => {
    const bin = Uint8Array.from({ length: 64 }, (_, i) => (i * 37) & 0xff)
    for (const store of [0, 8, 28, 40]) {
      const def: ChecksumDef = { title: '', algorithm, start: 0, end: 31, store, lsbFirst: true }
      const fixed = applyPatches(bin, [checksumPatch(bin, def)])
      expect(verifyChecksum(fixed, def).valid).toBe(true)
      fixed[20] ^= 1
      expect(verifyChecksum(fixed, def).valid).toBe(false)
    }
  })
  it('hasil sama dengan perhitungan bit demi bit pada salinan, untuk semua posisi simpan dan kedua urutan byte', () => {
    const bin = Uint8Array.from({ length: 80 }, (_, i) => (i * 167 + 13) & 0xff)
    const crc = (d: number[], init: number) => d.reduce((acc, b) => {
      let c = acc ^ (b << 8)
      for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff
      return c
    }, init)
    const total = (d: number[]) => d.reduce((a, b) => a + b, 0)
    const naive: Record<string, (d: number[], le: boolean) => number> = {
      sum8: d => total(d) & 0xff, twos8: d => -total(d) & 0xff, xor8: d => d.reduce((a, b) => a ^ b, 0),
      sum16: d => total(d) & 0xffff, sum32: total,
      wordsum16: (d, le) => d.reduce((a, b, i) => (a + ((i % 2 === 0) === le ? b : b << 8)) & 0xffff, 0),
      'crc16-ccitt': d => crc(d, 0xffff), 'crc16-xmodem': d => crc(d, 0),
      crc32: d => (d.reduce((acc, b) => {
        let c = acc ^ b
        for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
        return c
      }, 0xffffffff) ^ 0xffffffff) >>> 0,
    }
    for (const { id, bits } of CHECKSUMS) {
      for (const lsbFirst of [true, false]) {
        for (let store = 0; store <= 76; store++) {
          const def: ChecksumDef = { title: '', algorithm: id, start: 5, end: 60, store, lsbFirst }
          const data = [...bin].filter((_, i) => i >= 5 && i <= 60 && !(i >= store && i < store + bits / 8))
          expect(verifyChecksum(bin, def).computed, `${id} @${store}`).toBe(naive[id](data, lsbFirst))
        }
      }
    }
  })
  it('menolak region di luar file dan algoritma kosong', () => {
    const def = { title: '', start: 0, end: 99, store: 0, lsbFirst: false }
    expect(() => verifyChecksum(new Uint8Array(10), { ...def, algorithm: 'sum8' })).toThrow()
    expect(() => verifyChecksum(new Uint8Array(100), { ...def, algorithm: null })).toThrow()
  })
})

it('diffRegions menggabungkan celah kecil dan menghitung ekor', () => {
  const a = new Uint8Array(40)
  const b = new Uint8Array(41)
  b[1] = 1; b[4] = 1; b[30] = 1
  expect(diffRegions(a, b)).toEqual([{ start: 1, end: 4, count: 2 }, { start: 30, end: 30, count: 1 }, { start: 40, end: 40, count: 1 }])
})
