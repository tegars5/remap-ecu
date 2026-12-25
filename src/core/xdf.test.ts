// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildBin, buildLog, buildXdf, SAMPLE_CHECKSUM } from '../sample/buildSample.ts'
import { applyPatches } from './binary.ts'
import { verifyChecksum } from './checksum.ts'
import { copyItemPatches, diffItems } from './compare.ts'
import { axisValues, readFlag, readGrid, writeFlag } from './table.ts'
import type { XdfFlag, XdfScalar, XdfTable } from './types.ts'
import { parseXdf } from './xdf.ts'

const wrap = (body: string, header = '') => `<XDFFORMAT version="1.60"><XDFHEADER>${header}</XDFHEADER>${body}</XDFFORMAT>`
const data = (attrs: string) => `<EMBEDDEDDATA ${attrs} />`

describe('sample project', () => {
  const def = parseXdf(buildXdf())
  const stock = buildBin('stock')
  const tuned = buildBin('tuned')
  const find = (title: string) => def.items.find(i => i.title === title)!

  it('XDF terbaca tanpa peringatan', () => {
    expect(def.warnings).toEqual([])
    expect(def.items).toHaveLength(14)
    expect(find('Fuel Map').categories).toEqual(['Fuel'])
    expect(find('Rev Limiter').categories).toEqual(['Limits & Idle'])
    expect(def.checksums).toEqual([SAMPLE_CHECKSUM])
  })
  it('axis, tabel, scalar, dan flag terbaca benar', () => {
    const fuel = find('Fuel Map') as XdfTable
    expect(axisValues(stock, fuel.y)[15]).toBe(11000)
    expect(axisValues(stock, fuel.x).at(-1)).toBe(100)
    expect(axisValues(stock, (find('Coolant Fuel Correction') as XdfTable).x)[0]).toBe(-20)
    expect(axisValues(stock, (find('Injector Dead Time') as XdfTable).x)).toEqual([8, 9, 10, 11, 12, 13, 14, 15])
    const rev = find('Rev Limiter') as XdfScalar
    expect(readGrid(stock, rev.block, rev.conv)).toEqual([[10500]])
    expect(readFlag(stock, find('Shift Light') as XdfFlag)).toBe(false)
  })
  it('checksum kedua BIN valid', () => {
    expect(verifyChecksum(stock, SAMPLE_CHECKSUM).valid).toBe(true)
    expect(verifyChecksum(tuned, SAMPLE_CHECKSUM).valid).toBe(true)
  })
  it('compare menemukan item yang berubah dan bisa disalin', () => {
    const d = diffItems(def, tuned, stock)
    expect(d.map(x => x.item.title)).toEqual(['Fuel Map', 'Ignition Map', 'Rev Limiter', 'Fan On Temp', 'Decel Fuel Cut', 'Shift Light'])
    expect(d.find(x => x.item.title === 'Rev Limiter')!.maxDelta).toBe(700)
    let work = tuned as Uint8Array
    work = applyPatches(work, copyItemPatches(find('Shift Light'), work, stock))
    expect(readFlag(work, find('Decel Fuel Cut') as XdfFlag)).toBe(false)
    for (const x of d) work = applyPatches(work, copyItemPatches(x.item, work, stock))
    expect(diffItems(def, work, stock)).toEqual([])
  })
  it('flag hanya mengubah bit miliknya', () => {
    const f = find('Shift Light') as XdfFlag
    const p = writeFlag(stock, f, true)
    expect(p.bytes[0]).toBe(stock[f.block.address] | 8)
  })
  it('file di public/samples sama dengan generator (jalankan `npm run samples` jika gagal)', () => {
    const read = (n: string) => readFileSync(`public/samples/${n}`)
    expect(read('demo-stock.bin').equals(stock)).toBe(true)
    expect(read('demo-tuned.bin').equals(tuned)).toBe(true)
    expect(read('demo.xdf').toString()).toBe(buildXdf())
    expect(read('demo-log.csv').toString()).toBe(buildLog())
  })
})

describe('parseXdf', () => {
  it('menolak file yang bukan XDF', () => {
    expect(() => parseXdf('<a>')).toThrow(/XML/)
    expect(() => parseXdf('<a/>')).toThrow(/XDFFORMAT/)
  })
  it('menerapkan base offset, defaults, dan flag tipe', () => {
    const c = `<XDFCONSTANT uniqueid="1"><title>A</title>${data('mmedaddress="0x110"')}</XDFCONSTANT>
      <XDFCONSTANT uniqueid="2"><title>B</title>${data('mmedtypeflags="0x03" mmedaddress="0x120" mmedelementsizebits="16"')}</XDFCONSTANT>`
    const h = '<BASEOFFSET offset="256" subtract="1"/><DEFAULTS datasizeinbits="16" lsbfirst="1"/>'
    const [a, b] = parseXdf(wrap(c, h)).items
    expect(a.block).toMatchObject({ address: 0x10, format: { bits: 16, lsbFirst: true, signed: false } })
    expect(b.block).toMatchObject({ address: 0x20, format: { bits: 16, lsbFirst: true, signed: true } })
  })
  it('mendukung urutan kolom dan axis tertaut', () => {
    const t = `<XDFTABLE uniqueid="0x5"><title>Ax</title><XDFAXIS id="z">${data('mmedaddress="8" mmedrowcount="2"')}<units>RPM</units><MATH equation="X*100"><VAR id="X"/></MATH></XDFAXIS></XDFTABLE>
      <XDFTABLE uniqueid="0x6"><title>T</title><XDFAXIS id="y"><embedinfo type="3" linkobjid="0x5"/></XDFAXIS>
      <XDFAXIS id="z">${data('mmedtypeflags="0x04" mmedaddress="0" mmedrowcount="2" mmedcolcount="3"')}</XDFAXIS></XDFTABLE>`
    const def = parseXdf(wrap(t))
    const bin = Uint8Array.of(1, 2, 3, 4, 5, 6, 0, 0, 10, 20)
    const table = def.items[1] as XdfTable
    expect(def.warnings).toEqual([])
    expect(readGrid(bin, table.block, table.conv)).toEqual([[1, 3, 5], [2, 4, 6]])
    expect(axisValues(bin, table.y)).toEqual([1000, 2000])
    expect(table.y.units).toBe('RPM')
  })
  it('persamaan yang tidak didukung menjadi read-only, item rusak dilewati', () => {
    const c = `<XDFCONSTANT><title>A</title>${data('mmedaddress="0"')}<MATH equation="X*Y"><VAR id="X"/></MATH></XDFCONSTANT>
      <XDFCONSTANT><title>B</title></XDFCONSTANT>
      <XDFCONSTANT><title>C</title>${data('mmedaddress="0" mmedelementsizebits="12"')}</XDFCONSTANT>`
    const def = parseXdf(wrap(c))
    expect(def.items).toHaveLength(1)
    expect(def.items[0].readOnlyReason).toBeTruthy()
    expect(def.warnings).toHaveLength(3)
  })
})
