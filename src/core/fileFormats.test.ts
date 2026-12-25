import { describe, expect, it } from 'vitest'
import { parseAddressed, parseIntelHex, parseSRecord, sniffFormat, suggestBase, toImage, toIntelHex, toSRecord, type Layout } from './hexFormats.ts'
import { decodeXdf } from './xdfText.ts'

const ascii = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0))
const random = (n: number) => { let s = 9; return Uint8Array.from({ length: n }, () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 16) & 0xff) }

describe('decodeXdf', () => {
  const xml = (enc = '') => `${enc && `<?xml version="1.0" encoding="${enc}"?>`}<t>`
  it('Windows-1252 tanpa deklarasi, termasuk rentang 0x80–0x9F', () => {
    expect(decodeXdf(Uint8Array.of(...ascii('<t>'), 0xb0, 0x43, 0x80, 0x96, 0x93, 0xfc))).toBe('<t>°C€–“ü')
  })
  it('UTF-8 dengan dan tanpa BOM', () => {
    const utf8 = new TextEncoder().encode('<t>°C – ü')
    expect(decodeXdf(utf8)).toBe('<t>°C – ü')
    expect(decodeXdf(Uint8Array.of(0xef, 0xbb, 0xbf, ...utf8))).toBe('<t>°C – ü')
  })
  it('deklarasi dipakai, kecuali jika isinya membuktikan sebaliknya', () => {
    expect(decodeXdf(Uint8Array.of(...ascii(xml('ISO-8859-1')), 0xc2, 0xb0))).toBe(`${xml('ISO-8859-1')}Â°`)
    expect(decodeXdf(Uint8Array.of(...ascii(xml('utf-8')), 0xb0))).toBe(`${xml('utf-8')}°`)
    expect(decodeXdf(Uint8Array.of(...ascii(xml('utf-16')), 0xb0))).toBe(`${xml('utf-16')}°`)
    expect(decodeXdf(Uint8Array.of(...ascii(xml('tidak-ada')), 0xb0))).toBe(`${xml('tidak-ada')}°`)
  })
  it('UTF-16 dengan BOM atau dikenali dari tanda < pertama', () => {
    const le = [...'<t>°ü'].flatMap(c => [c.charCodeAt(0) & 0xff, c.charCodeAt(0) >> 8])
    const be = le.map((_, i) => le[i ^ 1])
    for (const b of [[0xff, 0xfe, ...le], le, [0xfe, 0xff, ...be], be]) expect(decodeXdf(Uint8Array.from(b))).toBe('<t>°ü')
    expect(() => decodeXdf(Uint8Array.of(0xff, 0xfe, 0x3c))).toThrow(/UTF-16/)
  })
})

describe('contoh dari spesifikasi', () => {
  const HEX = [':10010000214601360121470136007EFE09D2190140', ':100110002146017E17C20001FF5F16002148011928', ':00000001FF']
  const SREC = [
    'S00F000068656C6C6F202020202000003C', 'S11F00007C0802A6900100049421FFF07C6C1B787C8C23783C6000003863000026',
    'S11F001C4BFFFFE5398000007D83637880010014382100107C0803A64E800020E9', 'S111003848656C6C6F20776F726C642E0A0042', 'S5030003F9', 'S9030000FC',
  ]
  it('Intel HEX', () => {
    const p = parseIntelHex(HEX.join('\r\n'))
    expect(p.segments).toHaveLength(1)
    expect([p.segments[0].address, p.segments[0].bytes.length]).toEqual([0x100, 32])
    expect(suggestBase(p)).toBe(0)
    const { bin, layout } = toImage(p, 0)
    expect([bin.length, bin[0xff], bin[0x100], bin[0x11f]]).toEqual([0x120, 0xff, 0x21, 0x19])
    expect(toIntelHex(bin, layout).trim().split('\r\n')).toEqual(HEX)
  })
  it('S-Record', () => {
    const p = parseSRecord(SREC.join('\n'))
    const { bin, layout } = toImage(p, 0)
    expect(new TextDecoder().decode(bin.subarray(0x38, 0x44))).toBe('Hello world.')
    expect(String.fromCharCode(...p.header).trim()).toMatch(/^hello/)
    expect(parseSRecord(toSRecord(bin, layout))).toEqual(p)
  })
})

describe('impor lalu ekspor', () => {
  const bin = random(0x1234)
  const layout = (base: number, format: Layout['format']): Layout =>
    ({ format, base, ranges: [{ start: 0x10, end: 0x200 }, { start: 0x203, end: 0x1234 }], entry: { type: 5, value: base + 0x10 }, header: [65, 66] })
  const image = bin.slice().fill(0xff, 0, 0x10).fill(0xff, 0x200, 0x203)

  it.each([0, 0x8000, 0xf800, 0xfff800, 0x8000f800])('alamat, celah, dan alamat mulai kembali sama (basis 0x%s)', base => {
    for (const [write, format] of [[toIntelHex, 'hex'], [toSRecord, 'srec']] as const) {
      const from = layout(base, format)
      const parsed = parseAddressed(ascii(write(image, from)), 'x.bin')!
      const back = toImage(parsed, base)
      expect(back.bin).toEqual(image)
      expect(back.layout).toEqual({ ...from, header: format === 'hex' ? [] : from.header })
    }
  })
  it('celah yang diedit ikut ditulis', () => {
    const edited = image.slice()
    edited[0x201] = 0x12
    const p = parseIntelHex(toIntelHex(edited, layout(0, 'hex')))
    expect(p.segments.map(s => [s.address, s.bytes.length])).toEqual([[0x10, 0x1f0], [0x201, 1], [0x203, 0x1031]])
    expect(toImage(p, 0).bin).toEqual(edited)
  })
  it('file binary bisa diekspor ke kedua format', () => {
    for (const text of [toIntelHex(bin), toSRecord(bin)]) expect(toImage(parseAddressed(ascii(text), 'x')!, 0).bin).toEqual(bin)
  })
  it('CS:IP Intel menjadi alamat linear di S-Record', () => {
    const p = parseSRecord(toSRecord(bin, { ...layout(0, 'hex'), entry: { type: 3, value: 0x01000020 } }))
    expect(p.entry).toEqual({ type: 5, value: 0x1020 })
  })
  it('alamat segmen (jenis 02) dan urutan record acak', () => {
    const p = parseIntelHex([':020000021000EC', ':0100100001EE', ':0100000002FD', ':00000001FF'].join('\n'))
    expect(p.segments.map(s => [s.address, s.bytes[0]])).toEqual([[0x10000, 2], [0x10010, 1]])
  })
})

describe('file rusak ditolak dengan letak kesalahannya', () => {
  const data = ':0100000002FD'
  const end = ':00000001FF'
  it.each([
    ['checksum', [':0100000002FE', end], /baris 1: checksum/], ['terpotong', [data], /terpotong/],
    ['baris terpotong', [data, ':01000100'], /baris 2: panjang|baris 2: bukan/], ['bukan hex', [data, 'halo', end], /baris 2: bukan/],
    ['isi setelah penutup', [data, end, data], /baris 3: ada isi/], ['jenis asing', [':0000000 9F7'.replace(' ', ''), end], /jenis record 9/],
    ['tanpa data', [end], /tidak berisi data/], ['nilai bertabrakan', [data, ':0100000003FC', end], /0x0 diisi dua kali/],
    ['rentang terlalu besar', [data, ':020000041FFFDC', data, end], /melebihi 32 MB/],
  ])('Intel HEX: %s', (_, rows, reason) => expect(() => parseIntelHex(rows.join('\n'))).toThrow(reason))
  it.each([
    ['checksum', ['S104000001FB', 'S9030000FC'], /baris 1: checksum/], ['terpotong', ['S104000001FA'], /terpotong/],
    ['jumlah record', ['S104000001FA', 'S5030002FA', 'S9030000FC'], /jumlah record 1, seharusnya 2/],
    ['jenis asing', ['S4030000FC'], /baris 1: bukan/], ['panjang', ['S10400000102F8'], /panjang/],
  ])('S-Record: %s', (_, rows, reason) => expect(() => parseSRecord(rows.join('\n'))).toThrow(reason))
  it('record ganda yang isinya sama diterima', () => expect(parseIntelHex([data, data, end].join('\n')).segments[0].bytes).toEqual(Uint8Array.of(2)))
  it('alamat awal di luar batas ditolak', () => {
    const p = parseIntelHex(toIntelHex(random(16), { format: 'hex', base: 0x8000, ranges: [{ start: 0, end: 16 }], entry: null, header: [] }))
    for (const base of [0x8001, -1, NaN]) expect(() => toImage(p, base)).toThrow(/alamat awal/)
  })
})

describe('pengenalan format', () => {
  it('memakai isi, bukan nama', () => {
    expect(parseAddressed(ascii(toSRecord(random(40))), 'dump.hex')!.format).toBe('srec')
    expect(sniffFormat(random(4096))).toBe('bin')
    expect(sniffFormat(ascii(':bukan record'))).toBe('bin')
    expect(sniffFormat(new Uint8Array())).toBe('bin')
    expect(parseAddressed(random(4096), 'dump.bin')).toBeNull()
  })
  it('.hex atau .s19 yang rusak tidak dibuka diam-diam sebagai binary', () => {
    for (const name of ['a.hex', 'a.S19']) expect(() => parseAddressed(random(64), name)).toThrow(/baris 1/)
  })
})
