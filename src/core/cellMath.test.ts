// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyPatches } from './binary.ts'
import { copyItemPatches, createItemDiffer, diffItems } from './compare.ts'
import { compile, compileExpr, type Env } from './mathExpr.ts'
import { axisValues, readGrid, stepCells, writeCells } from './table.ts'
import type { XdfScalar, XdfTable } from './types.ts'
import { parseXdf } from './xdf.ts'
import { decodeXdf } from './xdfText.ts'

type Numeric = XdfTable | XdfScalar
const fixture = () => parseXdf(decodeXdf(readFileSync('src/core/fixtures/motronic-1252.xdf')))
const firmware = () => {
  const bin = new Uint8Array(0x140)
  bin.set([4, 0, 0x00, 0x20, 0, 0x3f, 5], 0x100)
  bin.set([25, 50, 50, 106], 0x110)
  bin.set([40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150], 0x120)
  bin.set([100, 200], 0x130)
  return bin
}
const byTitle = (def: ReturnType<typeof parseXdf>, title: string) => def.items.find(i => i.title === title) as Numeric
const grid = (bin: Uint8Array, i: Numeric) => readGrid(bin, i.block, i.conv)
const poke = (bin: Uint8Array, offset: number, v: number) => applyPatches(bin, [{ offset, bytes: Uint8Array.of(v) }])

const wrap = (body: string) => `<XDFFORMAT version="1.60"><XDFHEADER/>${body}</XDFFORMAT>`
const constant = (id: number, math: string, address = id) =>
  `<XDFCONSTANT uniqueid="${id}"><title>C${id}</title><EMBEDDEDDATA mmedaddress="${address}" mmedelementsizebits="8"/>${math}</XDFCONSTANT>`
const table = (math: string, size = 'mmedrowcount="2" mmedcolcount="2"') =>
  `<XDFTABLE uniqueid="0x99"><title>T</title><XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="0" mmedelementsizebits="8" ${size}/>${math}</XDFAXIS></XDFTABLE>`
const link = (id: number, eq = 'X*Y') => `<MATH equation="${eq}"><VAR id="X"/><VAR id="Y" type="link" linkid="${id}"/></MATH>`
const only = (body: string) => parseXdf(wrap(body)).items[0] as Numeric

describe('fixture bergaya Motronic', () => {
  const def = fixture()
  const bin = firmware()

  it('teks Windows-1252 terbaca', () => {
    expect(def.title).toBe('Motronic uji – Zündung')
    const map = byTitle(def, 'Zündung – Vollast')
    expect([map.units, map.description, map.categories[0]]).toEqual(['°KW', 'Frühzündung in °KW', 'Zündung'])
  })
  it('hanya tabel kumulatif yang read-only, dan nilainya tetap benar', () => {
    expect(def.warnings).toEqual(['RPM Axis: nilai tiap sel dihitung dari sel lain'])
    const rpm = byTitle(def, 'RPM Axis')
    expect(grid(bin, rpm)).toEqual([[1000], [2000], [4000], [6000]])
    expect(rpm.readOnlyReason).toMatch(/sel lain/)
  })
  it('axis yang ditautkan ke tabel kumulatif memakai persamaan per-selnya', () => {
    expect(axisValues(bin, (byTitle(def, 'Zündung – Vollast') as XdfTable).y)).toEqual([1000, 2000, 4000, 6000])
  })
  it('prioritas persamaan: sel, baris, kolom, lalu umum', () => {
    expect(grid(bin, byTitle(def, 'Zündung – Vollast'))).toEqual([[10, 12.5, 30], [30, 80, 45], [52.5, 110, 67.5], [75, 140, 90]])
  })
  it('edit memakai kebalikan persamaan milik tiap sel', () => {
    const map = byTitle(def, 'Zündung – Vollast')
    const r = writeCells(bin, map.block, map.conv, 0, 0, [[11, 13, 31], [31.5, 81, null]])
    expect(r.patches.map(p => [p.offset, p.bytes[0]])).toEqual([[0x120, 44], [0x121, 52], [0x122, 62], [0x123, 72], [0x124, 81]])
    expect(stepCells(bin, map.block, map.conv, { r0: 0, c0: 0, r1: 1, c1: 1 }, 1)).toEqual([[10.25, 12.75], [30.75, 81]])
    expect(writeCells(bin, map.block, map.conv, 0, 0, grid(bin, map)).patches).toEqual([])
  })
  it('variabel link, address, dan THAT mengikuti byte terbaru', () => {
    const inj = byTitle(def, 'Injector Constant')
    expect(grid(bin, inj)[0][0]).toBeCloseTo(0x2000 / 262144 / 2, 12)
    expect(grid(poke(bin, 0x100, 8), inj)[0][0]).toBeCloseTo(0x2000 / 262144 / 4, 12)
    expect(writeCells(bin, inj.block, inj.conv, 0, 0, [[0x1000 / 262144 / 2]]).patches[0].bytes).toEqual(Uint8Array.of(0x00, 0x10))
    const boost = byTitle(def, 'Boost Limit')
    expect(grid(bin, boost)).toEqual([[100, 200]])
    expect(grid(poke(bin, 0x105, 0), boost)).toEqual([[1024, 2048]])
    expect(grid(bin, byTitle(def, 'Load Factor'))).toEqual([[10]])
    expect(grid(poke(bin, 0x111, 25), byTitle(def, 'Load Factor'))).toEqual([[15]])
  })
  it('compare memperhitungkan byte yang ditautkan, juga pada mode inkremental', () => {
    const titles = (d: ReturnType<typeof diffItems>) => d.map(x => x.item.title)
    const differ = createItemDiffer()
    expect(differ(def, bin, bin)).toEqual([])
    const eight = poke(bin, 0x100, 8)
    expect(titles(differ(def, eight, bin))).toEqual(['Injector Constant', 'Cylinder Count'])
    expect(copyItemPatches(byTitle(def, 'Injector Constant'), eight, bin)).toEqual([])
    const both = poke(eight, 0x113, 100)
    expect(titles(differ(def, both, bin))).toEqual(['Injector Constant', 'Cylinder Count', 'RPM Axis', 'Load Factor'])
    expect(differ(def, both, bin)).toEqual(diffItems(def, both, bin))
  })
  it('byte tautan di luar BIN membuat nilai kosong dan tidak bisa ditulis', () => {
    const t = parseXdf(wrap(`${constant(1, '<MATH equation="IF(Y==1; X; X*2)"><VAR id="X"/><VAR id="Y" type="address" address="0x999"/></MATH>')}`)).items[0] as XdfScalar
    expect(grid(new Uint8Array(4), t)).toEqual([[NaN]])
    expect(() => writeCells(new Uint8Array(4), t.block, t.conv, 0, 0, [[1]])).toThrow(/read-only/)
  })
})

describe('kasus yang maknanya tidak pasti menjadi read-only dengan nilai raw', () => {
  it.each([
    ['indeks 0', '<MATH equation="X"/><MATH row="0" equation="X*2"/>', /baris 0 di luar tabel/],
    ['indeks melewati tabel', '<MATH equation="X"/><MATH col="3" equation="X*2"/>', /kolom 3 di luar tabel/],
    ['sel tanpa persamaan', '<MATH row="1" equation="X*2"/>', /sebagian sel/],
    ['dua persamaan untuk satu sel', '<MATH equation="X"/><MATH row="1" equation="X*2"/><MATH row="1" equation="X*3"/>', /dua persamaan/],
    ['tautan tanpa tujuan', link(0x77), /0x77 yang ditautkan tidak ada/],
    ['jenis variabel asing', '<MATH equation="X*Y"><VAR id="X"/><VAR id="Y" type="dll"/></MATH>', /jenisnya tidak didukung/],
    ['atribut variabel asing', '<MATH equation="X*Y"><VAR id="X"/><VAR id="Y" type="address" address="1" sizeinbits="16"/></MATH>', /sizeinbits/],
    ['nilai sebelum konversi', '<MATH equation="CELL(0;0;TRUE)+X"/>', /harus FALSE/],
    ['ID THAT yang dihitung', '<MATH equation="THAT(X+1;0;0;FALSE)"/>', /angka tetap/],
    ['INDEX pada tabel dua dimensi', '<MATH equation="X+INDEX()"/>', /INDEX/],
  ])('%s', (_, math, reason) => {
    const def = parseXdf(wrap(table(math)))
    const t = def.items[0] as XdfTable
    expect(t.readOnlyReason).toMatch(reason)
    expect(t.readOnlyReason).toMatch(/nilai raw ditampilkan/)
    expect(def.warnings).toHaveLength(1)
    expect(grid(Uint8Array.of(1, 2, 3, 4), t)).toEqual([[1, 2], [3, 4]])
  })
  it('tautan melingkar, dan item yang bergantung padanya', () => {
    const def = parseXdf(wrap(constant(1, link(2)) + constant(2, link(1)) + constant(3, link(1)) + constant(4, link(4))))
    expect(def.items.map(i => /melingkar|tidak bisa dihitung/.test(i.readOnlyReason ?? ''))).toEqual([true, true, true, true])
  })
  it('rantai tautan panjang ditolak tanpa menghabiskan stack', () => {
    const chain = Array.from({ length: 3000 }, (_, k) => constant(3000 - k, k === 2999 ? '' : link(2999 - k))).join('')
    const def = parseXdf(wrap(chain))
    expect(def.items.at(-1)!.readOnlyReason).toBeUndefined()
    expect(def.items[0].readOnlyReason).toBeTruthy()
  })
  it('tautan ke tabel ditolak karena sel tujuannya tidak disebut', () => {
    const def = parseXdf(wrap(table('') + constant(5, link(0x99))))
    expect(def.items[1].readOnlyReason).toMatch(/tabel "T" belum didukung/)
  })
})

describe('kasus read-only dengan nilai yang tetap benar', () => {
  it('persamaan yang membaca byte item sendiri', () => {
    const t = only(table('<MATH equation="X+Y"><VAR id="X"/><VAR id="Y" type="address" address="3"/></MATH>'))
    expect(t.readOnlyReason).toMatch(/milik item ini sendiri/)
    expect(grid(Uint8Array.of(1, 2, 3, 4), t)).toEqual([[5, 6], [7, 8]])
  })
  it('persamaan tanpa nilai sel', () => {
    const t = only(table('<MATH equation="X"/><MATH row="2" col="1" equation="ROW()*10+COL()+ROWS()+COLS()"/>'))
    expect(t.readOnlyReason).toBeTruthy()
    expect(grid(Uint8Array.of(1, 2, 3, 4), t)).toEqual([[1, 2], [14, 4]])
  })
  it('sel yang saling menunjuk atau rantai yang terlalu panjang tidak bernilai dan tidak merusak aplikasi', () => {
    expect(grid(Uint8Array.of(1, 2, 3, 4), only(table('<MATH equation="CELL(ROW();COL();FALSE)+X"/>')))).toEqual([[NaN, NaN], [NaN, NaN]])
    const long = only(table('<MATH equation="CELL(ROW()+1;0;FALSE)+X"/>', 'mmedrowcount="20000" mmedcolcount="1"'))
    expect(grid(new Uint8Array(20000), long)[0]).toEqual([NaN])
  })
})
it('flag yang ditautkan bernilai 0 atau 1', () => {
  const def = parseXdf(wrap(`<XDFFLAG uniqueid="0x7"><title>F</title><EMBEDDEDDATA mmedaddress="0" mmedelementsizebits="8"/><mask>0x08</mask></XDFFLAG>${constant(1, link(7, 'X*(Y+1)'))}`))
  expect(grid(Uint8Array.of(0x08, 5), def.items[1] as XdfScalar)).toEqual([[10]])
  expect(grid(Uint8Array.of(0xf7, 5), def.items[1] as XdfScalar)).toEqual([[5]])
})
it('persamaan per-sel yang semuanya sama diperlakukan sebagai satu persamaan', () => {
  const t = only(table('<MATH equation="X/2"/><MATH row="1" equation=" x/2 "><VAR id="x"/></MATH><MATH row="2" equation="X/2"><VAR id="X"/></MATH>'))
  expect(t.readOnlyReason).toBeUndefined()
  expect(grid(Uint8Array.of(2, 4, 6, 8), t)).toEqual([[1, 2], [3, 4]])
})
it('persamaan per-titik pada axis', () => {
  const t = only(`<XDFTABLE uniqueid="1"><title>T</title><XDFAXIS id="x"><indexcount>3</indexcount><EMBEDDEDDATA mmedaddress="0" mmedelementsizebits="8"/>
    <MATH equation="CELL(INDEX()-1;FALSE)+X"/><MATH col="1" equation="X*100"/></XDFAXIS>
    <XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="3" mmedelementsizebits="8" mmedcolcount="3"/></XDFAXIS></XDFTABLE>`) as XdfTable
  expect(axisValues(Uint8Array.of(5, 10, 20, 0, 0, 0), t.x)).toEqual([500, 510, 530])
})

describe('operator dan fungsi persamaan TunerPro', () => {
  it.each([
    ['20 << 2 >> 5', 0, 2], ['X & 2 | 5', 3, 7], ['((X>>7)&0x01) > 0', 0x80, 1], ['X & 0x80000000', 0xffffffff, 0x80000000],
    ['MROUND(X;5)*10', 12.6, 150], ['MROUND(X;5)', -12.5, -15], ['POW(2;X)', 3, 8], ['IF(X==1; 50; IF(X==2; 65; 82))/2', 2, 32.5],
    ['X==1 || X==2 && 0', 2, 0], ['1+X<<1', 2, 6], ['THIS_', 0, NaN],
  ])('%s', (src, x, y) => {
    if (Number.isNaN(y)) expect(() => compileExpr(src)).toThrow(/tidak didukung/)
    else expect(compileExpr(src)(x)).toBeCloseTo(y, 9)
  })
  it.each(['X & 1 == 1', 'X == 1 | 2', 'X > 3 & 1', 'CELL(0;0;FALSE)', 'POW(2)', 'FALSE', '2;3', 'IF(X;1)'])('menolak %s', s => expect(() => compileExpr(s)).toThrow())
  it('IF hanya menghitung cabang yang dipakai dan meneruskan NaN', () => {
    const env: Env = { row: 0, col: 0, slot: () => NaN, cell: () => { throw new Error('tidak boleh dipanggil') }, that: () => 0 }
    const shape = { rows: 1, cols: 3 }
    expect(compile('IF(COL()==0; X; CELL(0;COL()-1;FALSE))', { X: 'raw' }, shape).run(7, env)).toBe(7)
    for (const s of ['IF(Y==1;1;2)', 'Y&1', 'Y||1', 'Y>>1']) expect(compile(s, { Y: 0 }, shape).run(7, env)).toBeNaN()
  })
})
