// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildBin, buildXdf, SAMPLE_CHECKSUM } from '../sample/buildSample.ts'
import { guessDraft } from './guess.ts'
import { axisValues, readFlag, readGrid } from './table.ts'
import type { ChecksumDef, XdfDefinition, XdfItem, XdfTable } from './types.ts'
import { parseXdf } from './xdf.ts'
import { decodeXdf } from './xdfText.ts'
import { applyDraft, emptyDraft, isolateItem, newXdf, readDraft, removeItem, usesOthers, withChecksums, xdfFileText, type ItemDraft } from './xdfWrite.ts'

const bin = buildBin('stock')
const motronic = () => decodeXdf(readFileSync('src/core/fixtures/motronic-1252.xdf'))
/** Yang terlihat pengguna: definisi tanpa ID, beserta semua nilai yang terbaca. */
const view = (def: XdfDefinition, data: Uint8Array = bin) => def.items.map((i: XdfItem) => ({
  ...i, id: '', conv: null,
  values: i.kind === 'flag' ? readFlag(data, i) : readGrid(data, i.block, i.conv),
  axes: i.kind === 'table' ? [axisValues(data, i.x), axisValues(data, i.y)] : null,
  ...(i.kind === 'table' && { x: { ...i.x, conv: null }, y: { ...i.y, conv: null } }),
}))
const file = (xml: string) => decodeXdf(new TextEncoder().encode(xdfFileText(xml)))
const wrap = (body: string, header = '') => `<XDFFORMAT version="1.60"><XDFHEADER>${header}</XDFHEADER>${body}</XDFFORMAT>`
const table = (over: Partial<ItemDraft> = {}) => emptyDraft({ kind: 'table', title: 'T', rows: 2, cols: 3, ...over })
const id = (xml: string, title: string) => parseXdf(xml).items.find(i => i.title === title)!.id

describe('round-trip', () => {
  it('sample yang dibangun ulang dari definisinya menghasilkan item dan nilai yang sama', () => {
    const xml = buildXdf()
    let out = newXdf('Salinan', bin.length)
    for (const i of parseXdf(xml).items) out = applyDraft(out, null, readDraft(xml, i.id)).xml
    const def = parseXdf(file(out))
    expect(def.warnings).toEqual([])
    const plain = (d: XdfDefinition) => view(d).map(i => (i.kind === 'table' ? { ...i, x: axis(i.x), y: axis(i.y) } : i))
    // Judul axis tidak ikut disalin, dan jarak antarbaris tidak berarti pada axis satu baris.
    const axis = (a: unknown) => { const x = a as XdfTable['x']; return { ...x, label: '', block: x.block && { ...x.block, rowStride: 0 } } }
    const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title)
    expect(plain(def).sort(byTitle)).toEqual(plain(parseXdf(xml)).sort(byTitle))
  })
  it('menyimpan tanpa perubahan tidak menulis ulang apa pun', () => {
    for (const xml of [buildXdf(), motronic()]) {
      const same = new XMLSerializer().serializeToString(new DOMParser().parseFromString(xml, 'text/xml'))
      for (const i of parseXdf(xml).items) expect(applyDraft(xml, i.id, readDraft(xml, i.id)).xml).toBe(same)
    }
  })
  it('mengedit satu item tidak menyentuh bagian lain, termasuk yang tidak dikenal', () => {
    const extra = '<XDFPATCH uniqueid="0x900"><title>Patch</title><XDFPATCHENTRY name="a" address="0x1" /></XDFPATCH>'
    const xml = motronic().replace('</XDFFORMAT>', `${extra}</XDFFORMAT>`)
    const map = id(xml, 'Zündung – Vollast')
    const out = applyDraft(xml, map, { ...readDraft(xml, map), title: 'Baru', units: 'deg' }).xml
    expect(out.replaceAll(/\s*\/>/g, '/>')).toContain(extra.replaceAll(/\s*\/>/g, '/>'))
    const data = Uint8Array.from({ length: 0x140 }, (_, i) => i & 0xff)
    const expected = view(parseXdf(xml), data).map(i => (i.title === 'Zündung – Vollast' ? { ...i, title: 'Baru', units: 'deg' } : i))
    expect(view(parseXdf(out), data)).toEqual(expected)
  })
  it('semua jenis data, axis, dan karakter khusus', () => {
    const draft = table({
      title: 'A & B <"°C – ü"> \u{1f600}', description: 'baris\u0001 ü', categories: ['Satu', 'Dua & tiga'], units: '°C', decimals: 2,
      address: 0x20, bits: 32, float: true, lsbFirst: true, columnMajor: true, equation: 'IF(X>1; X/2; X)',
      x: { kind: 'labels', units: 'V', decimals: 0, labels: ['a;b', '', '1,5'] },
      y: { kind: 'data', units: 'RPM', decimals: 1, address: 0x10, bits: 16, signed: true, lsbFirst: true, float: false, equation: 'X*-2' },
    })
    const { xml, item } = applyDraft(newXdf('n', 64), null, draft)
    expect(xdfFileText(xml)).toMatch(/^[\x00-\x7f]+$/)
    expect(readDraft(file(xml), item.id)).toEqual({ ...draft, description: 'baris ü' })
    expect(parseXdf(xml).items[0].categories).toEqual(['Satu', 'Dua & tiga'])
  })
})

describe('applyDraft', () => {
  const xml = wrap(`<XDFCONSTANT uniqueid="0x100"><title>S</title><EMBEDDEDDATA mmedaddress="0x4" /></XDFCONSTANT>`,
    '<BASEOFFSET offset="256" subtract="0"/><DEFAULTS datasizeinbits="16" lsbfirst="1"/><CATEGORY index="0x3" name="Lama"/>')
  it('memakai offset file dan menulis alamat relatif terhadap base offset', () => {
    const r = applyDraft(xml, null, emptyDraft({ title: 'N', address: 0x110, categories: ['Baru', 'Lama'] }))
    expect(r.item.block).toMatchObject({ address: 0x110, format: { bits: 8, lsbFirst: false } })
    expect(r.xml).toContain('mmedaddress="0x10"')
    expect(r.item.categories).toEqual(['Baru', 'Lama'])
    expect(r.item.id).toBe('0x101')
    expect(() => applyDraft(xml, null, emptyDraft({ title: 'N', address: 0x10 }))).toThrow(/base offset/)
  })
  it('atribut yang tidak ditulis tetap mengikuti DEFAULTS sampai diubah', () => {
    const d = readDraft(xml, '0x100')
    expect(d).toMatchObject({ address: 0x104, bits: 16, lsbFirst: true })
    expect(applyDraft(xml, '0x100', { ...d, title: 'S2' }).xml).not.toContain('mmedtypeflags')
    expect(applyDraft(xml, '0x100', { ...d, lsbFirst: false }).item.block.format.lsbFirst).toBe(false)
  })
  it('jarak antarsel khusus dipertahankan, yang rapat mengikuti dimensi baru', () => {
    const t = (strides: string) => wrap(`<XDFTABLE uniqueid="1"><title>T</title><XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="0" mmedelementsizebits="8" mmedrowcount="2" mmedcolcount="2" ${strides}/></XDFAXIS></XDFTABLE>`)
    const wide = (x: string) => applyDraft(x, '1', { ...readDraft(x, '1'), cols: 3 }).item.block
    expect(wide(t('mmedmajorstridebits="64" mmedminorstridebits="16"'))).toMatchObject({ rowStride: 8, colStride: 2, cols: 3 })
    expect(wide(t('mmedmajorstridebits="16" mmedminorstridebits="8"'))).toMatchObject({ rowStride: 3, colStride: 1 })
  })
  it('axis berselang-seling memakai major stride, dan tetap begitu setelah diedit', () => {
    const src = wrap(`<XDFTABLE uniqueid="1"><title>T</title><XDFAXIS id="x"><EMBEDDEDDATA mmedaddress="0" mmedelementsizebits="16" mmedcolcount="2" mmedmajorstridebits="32" mmedminorstridebits="0"/></XDFAXIS>
      <XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="0" mmedelementsizebits="8" mmedcolcount="2"/></XDFAXIS></XDFTABLE>`)
    const data = Uint8Array.of(0, 1, 9, 9, 0, 2, 9, 9)
    const d = readDraft(src, '1')
    expect(axisValues(data, (parseXdf(src).items[0] as XdfTable).x)).toEqual([1, 2])
    const r = applyDraft(src, '1', { ...d, x: { ...d.x, signed: true } as ItemDraft['x'] })
    expect(axisValues(data, (r.item as XdfTable).x)).toEqual([1, 2])
  })
  it('persamaan per-sel dan axis tertaut dipertahankan sampai pengguna menggantinya', () => {
    const src = motronic()
    const map = id(src, 'Zündung – Vollast')
    const d = readDraft(src, map)
    expect([d.equation, d.x.kind, d.y.kind]).toEqual([null, 'labels', 'linked'])
    expect(applyDraft(src, map, { ...d, address: 0x121 }).item.readOnlyReason).toBeUndefined()
    const single = applyDraft(src, map, { ...d, equation: 'X', y: { kind: 'index', units: '', decimals: 0 } }).item as XdfTable
    expect(single.conv.bind).toBeUndefined()
    expect(single.y.block).toBeUndefined()
    // Persamaan khusus menunjuk baris 1 dan kolom 3, jadi tabel tidak boleh menyusut tanpa menggantinya.
    expect(() => applyDraft(src, map, { ...d, cols: 2, x: { kind: 'index', units: '', decimals: 0 } })).toThrow(/kolom 3/)
  })
  it('axis bisa berganti sumber tanpa sisa dari sumber lama', () => {
    let r = applyDraft(newXdf('n', 9), null, table({ x: { kind: 'labels', units: 'V', decimals: 0, labels: ['1', '2', '3'] } }))
    const data = { kind: 'data', units: 'V', decimals: 0, address: 6, bits: 8, signed: false, lsbFirst: false, float: false, equation: 'X*10' } as const
    r = applyDraft(r.xml, r.item.id, { ...readDraft(r.xml, r.item.id), x: data })
    expect(axisValues(Uint8Array.of(0, 0, 0, 0, 0, 0, 1, 2, 3), (r.item as XdfTable).x)).toEqual([10, 20, 30])
    r = applyDraft(r.xml, r.item.id, { ...readDraft(r.xml, r.item.id), x: { kind: 'index', units: '', decimals: 0 } })
    expect((r.item as XdfTable).x).toEqual({ label: 'X', units: '', decimals: 0, count: 3 })
  })
  it.each([
    ['judul kosong', { title: ' ' }, /Judul/], ['float 16-bit', { float: true, bits: 16 as const }, /32-bit/],
    ['label kurang', { x: { kind: 'labels' as const, units: '', decimals: 0, labels: ['1'] } }, /1 label untuk 3 titik/],
    ['tabel raksasa', { rows: 1000, cols: 1000 }, /65536/], ['nol baris', { rows: 0 }, /minimal 1/], ['alamat negatif', { address: -1 }, /alamat/],
    ['persamaan rusak', { equation: 'X*' }, /tidak lengkap/], ['variabel asing', { equation: 'X*Q' }, /"Q" tidak didukung/],
    ['persamaan axis rusak', { x: { kind: 'data' as const, units: '', decimals: 0, address: 0, bits: 8 as const, signed: false, lsbFirst: false, float: false, equation: '(' } }, /Axis X/],
    ['mask melebihi ukuran', { kind: 'flag' as const, mask: 0x100 }, /Mask/],
  ])('menolak %s', (_, over, reason) => expect(() => applyDraft(newXdf('n', 9), null, table(over))).toThrow(reason))
  it('item yang disendirikan untuk preview tetap bernilai sama', () => {
    for (const src of [buildXdf(), buildXdf().replaceAll(/ uniqueid="[^"]*"/g, '')]) {
      for (const i of parseXdf(src).items) {
        const one = isolateItem(src, i.id)
        const r = applyDraft(one.xml, one.id, readDraft(one.xml, one.id!))
        expect(view(r.def)).toEqual(view({ ...r.def, items: [i] }))
      }
    }
    expect(isolateItem(buildXdf(), null).id).toBeNull()
    const src = motronic()
    const depends = parseXdf(src).items.filter(i => usesOthers(readDraft(src, i.id))).map(i => i.title)
    expect(depends).toEqual(expect.arrayContaining(['Injector Constant', 'Load Factor', 'Zündung – Vollast']))
    expect(depends).not.toContain('Cylinder Count')
  })
  it('menghapus item hanya menghapus item itu', () => {
    const src = buildXdf()
    const out = removeItem(src, id(src, 'Rev Limiter'))
    expect(out.def.items.map(i => i.title)).toEqual(parseXdf(src).items.map(i => i.title).filter(t => t !== 'Rev Limiter'))
    expect(out.def.checksums).toEqual([SAMPLE_CHECKSUM])
    expect(() => removeItem(src, 'tidak-ada')).toThrow()
  })
})

describe('checksum dan teks file', () => {
  const plugin = '<XDFCHECKSUM uniqueid="0x50"><title>Asli</title><REGION><pluginmoduleid>0xAB</pluginmoduleid><datastart>0x0</datastart><dataend>0xF</dataend><storeaddress>0x10</storeaddress></REGION></XDFCHECKSUM>'
  const src = wrap(plugin, '<BASEOFFSET offset="16"/>')
  const [orig] = parseXdf(src).checksums
  const manual: ChecksumDef = { title: 'Manual', algorithm: 'crc32', start: 16, end: 40, store: 41, lsbFirst: true }
  it('pengaturan checksum pengguna ikut diekspor dan plugin asli tetap ada', () => {
    expect(withChecksums(src, [orig])).toBe(src)
    const set = [{ ...orig, algorithm: 'sum16', lsbFirst: true }, manual]
    const out = withChecksums(src, set)
    expect(parseXdf(out).checksums).toEqual(set)
    expect(out).toContain('<pluginmoduleid>0xAB</pluginmoduleid>')
    expect(parseXdf(withChecksums(out, [manual])).checksums).toEqual([manual])
  })
  it('deklarasi encoding lama dibuang; komentar dan CDATA tetap sah', () => {
    const out = xdfFileText('<?xml version="1.0" encoding="windows-1252"?>\n<!-- ü --><a b="°"><![CDATA[1 < 2 & ü]]></a>')
    expect(out).toBe('<!-- ? --><a b="&#176;">1 &lt; 2 &amp; &#252;</a>')
  })
})

describe('guessDraft', () => {
  const shape = (d: ItemDraft) => [d.kind, d.bits, d.lsbFirst, d.rows, d.cols]
  it('mengenali map sample', () => {
    expect(shape(guessDraft(bin, 0x1100, 512))).toEqual(['table', 16, false, 16, 16])
    expect(shape(guessDraft(bin, 0x1300, 256))).toEqual(['table', 8, false, 16, 16])
    expect(shape(guessDraft(bin, 0x1000, 32))).toEqual(['table', 16, false, 1, 16])
    expect(shape(guessDraft(bin, 0x1020, 16))).toEqual(['table', 8, false, 1, 16])
  })
  it('mengenali little-endian meskipun XDF biasanya big-endian', () => {
    const swapped = bin.slice(0x1100, 0x1300).map((_, i, a) => a[i ^ 1])
    expect(shape(guessDraft(swapped, 0, 512))).toEqual(['table', 16, true, 16, 16])
  })
  it('pilihan kecil menjadi scalar, data datar tetap menghasilkan dimensi yang sah', () => {
    expect([1, 2, 4].map(n => guessDraft(bin, 0, n)).map(d => [d.kind, d.bits])).toEqual([['scalar', 8], ['scalar', 16], ['scalar', 32]])
    for (const n of [3, 7, 64, 97, 255, 65536]) {
      const d = guessDraft(new Uint8Array(65536), 0, n)
      expect(d.rows * d.cols * (d.bits / 8), String(n)).toBe(n)
    }
  })
})
