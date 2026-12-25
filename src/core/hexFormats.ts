import { hex } from './binary.ts'

export type FileFormat = 'bin' | 'hex' | 'srec'
export const FORMATS: Record<FileFormat, { label: string; ext: string }> = {
  bin: { label: 'Binary (.bin)', ext: 'bin' },
  hex: { label: 'Intel HEX (.hex)', ext: 'hex' },
  srec: { label: 'S-Record (.s19)', ext: 's19' },
}

/** Rentang alamat, `end` eksklusif. */
export interface Range { start: number; end: number }

/** Alamat mulai program. Jenis 3 = CS:IP (Intel segmen), 5 = alamat linear. */
export interface Entry { type: 3 | 5; value: number }

/** Asal BIN yang dibuka dari file beralamat; dipakai agar ekspor menghasilkan alamat yang sama. */
export interface Layout {
  format: 'hex' | 'srec'
  /** Alamat perangkat untuk offset 0. */
  base: number
  /** Offset yang benar-benar ada di file; sisanya diisi 0xFF. */
  ranges: Range[]
  entry: Entry | null
  /** Isi record S0. */
  header: number[]
}

export interface Parsed {
  format: 'hex' | 'srec'
  /** Terurut menurut alamat dan tidak bersinggungan. */
  segments: { address: number; bytes: Uint8Array }[]
  entry: Entry | null
  header: number[]
}

export const FILL = 0xff
const MAX_SPAN = 32 * 1024 * 1024
const PER_LINE = 16

interface Line { no: number; text: string }

function lines(text: string): Line[] {
  const all = text.split(/\r\n|\r|\n/).map((t, i) => ({ no: i + 1, text: t.trim() }))
  // Ctrl+Z adalah penanda akhir file dari alat zaman DOS.
  return all.filter(l => l.text !== '' && l.text !== '\x1a')
}

/** Digit hex menjadi byte; null jika ada karakter lain atau jumlahnya ganjil. */
function unhex(text: string, from: number): Uint8Array | null {
  if ((text.length - from) % 2 || /[^0-9a-f]/i.test(text.slice(from))) return null
  const out = new Uint8Array((text.length - from) / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(text.slice(from + 2 * i, from + 2 * i + 2), 16)
  return out
}
const total = (b: Uint8Array) => sum(b) & 0xff
const bigEndian = (b: Uint8Array) => b.reduce((a, v) => a * 256 + v, 0)

type Chunk = { address: number; bytes: Uint8Array; no: number }

function merge(chunks: Chunk[]): Parsed['segments'] {
  if (!chunks.length) throw new Error('file tidak berisi data')
  // Urutan stabil, jadi record yang ditulis dua kali tetap berdampingan.
  const sorted = [...chunks].sort((a, b) => a.address - b.address)
  const first = sorted[0].address
  const last = sorted.reduce((m, c) => Math.max(m, c.address + c.bytes.length), 0)
  if (last > 2 ** 32) throw new Error('alamat melewati 32-bit')
  if (last - first > MAX_SPAN) throw new Error(`rentang alamat 0x${hex(first)}–0x${hex(last - 1)} melebihi 32 MB`)
  const groups: { address: number; end: number; parts: Chunk[] }[] = []
  for (const c of sorted) {
    const g = groups.at(-1)
    if (g && c.address <= g.end) { g.parts.push(c); g.end = Math.max(g.end, c.address + c.bytes.length) } else groups.push({ address: c.address, end: c.address + c.bytes.length, parts: [c] })
  }
  return groups.map(g => {
    const bytes = new Uint8Array(g.end - g.address)
    let filled = 0
    for (const p of g.parts) {
      const at = p.address - g.address
      for (let i = 0; i < p.bytes.length; i++) {
        if (at + i < filled && bytes[at + i] !== p.bytes[i]) throw new Error(`baris ${p.no}: alamat 0x${hex(p.address + i)} diisi dua kali dengan nilai berbeda`)
        bytes[at + i] = p.bytes[i]
      }
      filled = Math.max(filled, at + p.bytes.length)
    }
    return { address: g.address, bytes }
  })
}

export function parseIntelHex(text: string): Parsed {
  const chunks: Chunk[] = []
  let base = 0
  let segmented = false
  let entry: Entry | null = null
  let ended = false
  for (const { no, text: t } of lines(text)) {
    const fail = (why: string) => new Error(`baris ${no}: ${why}`)
    if (ended) throw fail('ada isi setelah record penutup')
    const b = t[0] === ':' ? unhex(t, 1) : null
    if (!b || b.length < 5) throw fail('bukan record Intel HEX')
    if (b.length !== b[0] + 5) throw fail('panjang record tidak sesuai')
    if (total(b) !== 0) throw fail('checksum record salah')
    const data = b.subarray(4, -1)
    const offset = b[1] * 256 + b[2]
    const need = (n: number) => { if (data.length !== n) throw fail('panjang record tidak sesuai') }
    switch (b[3]) {
      case 0:
        if (segmented && offset + data.length > 0x10000) throw fail('data melewati batas segmen 64 KB')
        if (data.length) chunks.push({ address: base + offset, bytes: data, no })
        break
      case 1: need(0); ended = true; break
      case 2: need(2); base = bigEndian(data) * 16; segmented = true; break
      case 4: need(2); base = bigEndian(data) * 0x10000; segmented = false; break
      case 3: case 5: need(4); entry = { type: b[3], value: bigEndian(data) }; break
      default: throw fail(`jenis record ${b[3]} tidak dikenal`)
    }
  }
  if (!ended) throw new Error('record penutup tidak ada; file mungkin terpotong')
  return { format: 'hex', segments: merge(chunks), entry, header: [] }
}

export function parseSRecord(text: string): Parsed {
  const chunks: Chunk[] = []
  let entry: Entry | null = null
  let header: number[] = []
  let records = 0
  let ended = false
  for (const { no, text: t } of lines(text)) {
    const fail = (why: string) => new Error(`baris ${no}: ${why}`)
    if (ended) throw fail('ada isi setelah record penutup')
    const type = /^S[0-35-9]/i.test(t) ? Number(t[1]) : NaN
    const b = Number.isNaN(type) ? null : unhex(t, 2)
    if (!b || !b.length) throw fail('bukan record S-Record')
    const width = [2, 2, 3, 4, 0, 2, 3, 4, 3, 2][type]
    if (b.length !== b[0] + 1 || b[0] < width + 1) throw fail('panjang record tidak sesuai')
    if (total(b) !== 0xff) throw fail('checksum record salah')
    const address = bigEndian(b.subarray(1, 1 + width))
    const data = b.subarray(1 + width, -1)
    if (type === 0) header = [...data]
    else if (type <= 3) {
      records++
      if (data.length) chunks.push({ address, bytes: data, no })
    } else if (data.length) throw fail('panjang record tidak sesuai')
    else if (type <= 6) {
      if (address !== records) throw fail(`jumlah record ${records}, seharusnya ${address}; file mungkin terpotong`)
    } else {
      ended = true
      if (address) entry = { type: 5, value: address }
    }
  }
  if (!ended) throw new Error('record penutup tidak ada; file mungkin terpotong')
  return { format: 'srec', segments: merge(chunks), entry, header }
}

/** Format menurut isi baris pertama, bukan nama file: `.hex` kadang berisi S-Record. */
export function sniffFormat(bytes: Uint8Array): FileFormat {
  const [first] = lines(String.fromCharCode(...bytes.subarray(0, 600)))
  if (!first) return 'bin'
  const b = first.text[0] === ':' ? unhex(first.text, 1) : /^S[0-3]/i.test(first.text) ? unhex(first.text, 2) : null
  if (first.text[0] === ':') return b && b.length === b[0] + 5 && total(b) === 0 ? 'hex' : 'bin'
  return b?.length && b.length === b[0] + 1 && total(b) === 0xff ? 'srec' : 'bin'
}

const EXTENSIONS: [RegExp, 'hex' | 'srec'][] = [[/\.(hex|ihex|ihx)$/i, 'hex'], [/\.(s19|s28|s37|srec|s|mot)$/i, 'srec']]

/** Uraikan file beralamat; null berarti file binary biasa. Ekstensi yang menjanjikan teks tidak pernah dibaca sebagai binary. */
export function parseAddressed(bytes: Uint8Array, name: string): Parsed | null {
  const sniffed = sniffFormat(bytes)
  const format = sniffed !== 'bin' ? sniffed : EXTENSIONS.find(([re]) => re.test(name))?.[1]
  if (!format) return null
  const text = new TextDecoder('windows-1252').decode(bytes)
  return format === 'hex' ? parseIntelHex(text) : parseSRecord(text)
}

/** Tebakan alamat untuk byte pertama BIN: awal data, dibulatkan turun ke 4 KB karena awal yang kosong sering tidak ditulis. */
export const suggestBase = (p: Parsed) => Math.floor(p.segments[0].address / 0x1000) * 0x1000

export function toImage(p: Parsed, base: number): { bin: Uint8Array; layout: Layout } {
  const first = p.segments[0].address
  const last = p.segments.at(-1)!
  if (!Number.isInteger(base) || base < 0 || base > first) throw new Error(`alamat awal harus antara 0 dan 0x${hex(first)}`)
  const size = last.address + last.bytes.length - base
  if (size > MAX_SPAN) throw new Error('alamat awal itu membuat BIN melebihi 32 MB')
  const bin = new Uint8Array(size).fill(FILL)
  const ranges = p.segments.map(s => {
    bin.set(s.bytes, s.address - base)
    return { start: s.address - base, end: s.address - base + s.bytes.length }
  })
  return { bin, layout: { format: p.format, base, ranges, entry: p.entry, header: p.header } }
}

/** Rentang yang ditulis: isi file asal ditambah celah yang sudah diedit sehingga bukan 0xFF lagi. */
function written(bin: Uint8Array, layout: Layout | null): Range[] {
  if (!layout) return [{ start: 0, end: bin.length }]
  const out: Range[] = []
  const add = (start: number, end: number) => {
    const last = out.at(-1)
    if (last && last.end === start) last.end = end
    else if (end > start) out.push({ start, end })
  }
  let at = 0
  for (const r of [...layout.ranges, { start: bin.length, end: bin.length }]) {
    for (; at < r.start; at++) if (bin[at] !== FILL) add(at, at + 1)
    add(r.start, r.end)
    at = r.end
  }
  return out
}

const HEX2 = Array.from({ length: 256 }, (_, v) => hex(v, 2))
const digits = (b: number[]) => { let s = ''; for (const v of b) s += HEX2[v & 0xff]; return s }
const bytesOf = (n: number, width: number) => Array.from({ length: width }, (_, i) => Math.floor(n / 256 ** (width - 1 - i)) % 256)
const sum = (b: ArrayLike<number>) => { let s = 0; for (let i = 0; i < b.length; i++) s += b[i]; return s }

/** Potongan data yang sejajar kelipatan 16 dan tidak melewati batas 64 KB. */
function* chunks(bin: Uint8Array, layout: Layout | null): Generator<{ address: number; data: number[] }> {
  const base = layout?.base ?? 0
  if (base + bin.length > 2 ** 32) throw new Error('alamat melewati 32-bit')
  for (const r of written(bin, layout)) {
    for (let at = r.start; at < r.end;) {
      const end = Math.min(r.end, at + PER_LINE - ((base + at) % PER_LINE))
      yield { address: base + at, data: [...bin.subarray(at, end)] }
      at = end
    }
  }
}

export function toIntelHex(bin: Uint8Array, layout: Layout | null = null): string {
  const out: string[] = []
  const record = (type: number, offset: number, data: number[]) => {
    const b = [data.length, ...bytesOf(offset, 2), type, ...data]
    out.push(`:${digits([...b, -sum(b)])}`)
  }
  let upper = 0
  for (const { address, data } of chunks(bin, layout)) {
    const high = Math.floor(address / 0x10000)
    if (high !== upper) record(4, 0, bytesOf(high, 2))
    upper = high
    record(0, address % 0x10000, data)
  }
  if (layout?.entry) record(layout.entry.type, 0, bytesOf(layout.entry.value, 4))
  record(1, 0, [])
  return `${out.join('\r\n')}\r\n`
}

export function toSRecord(bin: Uint8Array, layout: Layout | null = null): string {
  const out: string[] = []
  const e = layout?.entry
  const entry = !e ? 0 : e.type === 5 ? e.value : Math.floor(e.value / 0x10000) * 16 + (e.value % 0x10000)
  const top = Math.max(entry, (layout?.base ?? 0) + bin.length - 1)
  // S1/S9 = alamat 16-bit, S2/S8 = 24-bit, S3/S7 = 32-bit.
  const kind = top < 2 ** 16 ? 1 : top < 2 ** 24 ? 2 : 3
  const record = (type: number, width: number, address: number, data: number[]) => {
    const b = [width + data.length + 1, ...bytesOf(address, width), ...data]
    out.push(`S${type}${digits([...b, ~sum(b)])}`)
  }
  record(0, 2, 0, layout?.header ?? [])
  let n = 0
  for (const { address, data } of chunks(bin, layout)) { record(kind, kind + 1, address, data); n++ }
  if (n < 0x10000) record(5, 2, n, [])
  record(10 - kind, kind + 1, entry, [])
  return `${out.join('\r\n')}\r\n`
}
