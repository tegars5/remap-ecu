import { hex } from './binary.ts'
import type { ChecksumDef, DataBlock, DataFormat, XdfAxis, XdfDefinition, XdfItem } from './types.ts'
import {
  child, children, FLAG_COLUMN_MAJOR, FLAG_FLOAT, FLAG_LSB_FIRST, FLAG_SIGNED, MAX_CELLS, num, readXdf, type XdfDocument,
} from './xdf.ts'

/** Data di BIN. `address` adalah offset file. `equation` null = persamaan khusus (per-sel, tertaut) dari file dipertahankan. */
export interface DataSpec extends DataFormat {
  address: number
  equation: string | null
}

interface AxisBase { units: string; decimals: number }
export type AxisDraft =
  /** `linked` = mengikuti tabel lain; hanya bisa dipertahankan atau diganti. */
  | AxisBase & { kind: 'index' | 'linked' }
  | AxisBase & { kind: 'labels'; labels: string[] }
  | AxisBase & DataSpec & { kind: 'data' }

/** Definisi item yang bisa diedit pengguna. Kolom yang tidak berlaku untuk `kind`-nya diabaikan. */
export interface ItemDraft extends DataSpec {
  kind: XdfItem['kind']
  title: string
  description: string
  categories: string[]
  units: string
  decimals: number
  rows: number
  cols: number
  columnMajor: boolean
  x: AxisDraft
  y: AxisDraft
  mask: number
}

const INDEX: AxisDraft = { kind: 'index', units: '', decimals: 0 }

export const emptyDraft = (over: Partial<ItemDraft> = {}): ItemDraft => ({
  kind: 'scalar', title: '', description: '', categories: [], units: '', decimals: 0,
  address: 0, bits: 8, signed: false, lsbFirst: false, float: false, equation: 'X',
  rows: 1, cols: 1, columnMajor: false, x: INDEX, y: INDEX, mask: 1, ...over,
})

/** Persamaan tunggal dengan variabel X, atau null jika elemennya lebih rumit dari itu. */
function plainEquation(owner: Element): string | null {
  const [m, ...more] = children(owner, 'MATH')
  if (!m) return 'X'
  const simple = !more.length && !m.hasAttribute('row') && !m.hasAttribute('col') && children(m, 'VAR').every(v =>
    !['type', 'linkid', 'address'].some(a => v.hasAttribute(a)) && (v.getAttribute('id') || 'X').toUpperCase() === 'X')
  return simple ? m.getAttribute('equation')?.trim() || 'X' : null
}

const axisElement = (table: Element, id: string) => children(table, 'XDFAXIS').find(a => a.getAttribute('id')?.toLowerCase() === id)
const isColumnMajor = (owner: Element) => ((num(child(owner, 'EMBEDDEDDATA')?.getAttribute('mmedtypeflags')) ?? 0) & FLAG_COLUMN_MAJOR) !== 0

function axisDraft(axis: XdfAxis, el: Element | undefined): AxisDraft {
  const base = { units: axis.units, decimals: axis.decimals }
  if (el && child(el, 'embedinfo')?.getAttribute('linkobjid')) return { ...base, kind: 'linked' }
  if (el && axis.block) return { ...base, kind: 'data', address: axis.block.address, ...axis.block.format, equation: plainEquation(el) }
  if (axis.labels) return { ...base, kind: 'labels', labels: axis.labels }
  return { ...base, kind: 'index' }
}

function draftOf(item: XdfItem, el: Element): ItemDraft {
  const { address, format, rows, cols } = item.block
  const base = { kind: item.kind, title: item.title, description: item.description, categories: item.categories, address, ...format }
  if (item.kind === 'flag') return emptyDraft({ ...base, mask: item.mask })
  const owner = item.kind === 'table' ? axisElement(el, 'z')! : el
  const values = { ...base, units: item.units, decimals: item.decimals, equation: plainEquation(owner) }
  if (item.kind === 'scalar') return emptyDraft(values)
  return emptyDraft({
    ...values, rows, cols, columnMajor: isColumnMajor(owner),
    x: axisDraft(item.x, axisElement(el, 'x')), y: axisDraft(item.y, axisElement(el, 'y')),
  })
}

export function readDraft(xml: string, id: string): ItemDraft {
  const { def, elements } = readXdf(xml)
  const item = def.items.find(i => i.id === id)
  if (!item) throw new Error('Parameter tidak ada di XDF ini')
  return draftOf(item, elements.get(id)!)
}

function checkData(d: DataSpec, what: string) {
  if (!Number.isInteger(d.address) || d.address < 0) throw new Error(`${what}: alamat tidak valid`)
  if (d.float && d.bits !== 32) throw new Error(`${what}: float harus 32-bit`)
}
function checkDecimals(n: number, what: string) {
  if (!Number.isInteger(n) || n < 0 || n > 8) throw new Error(`${what}: desimal harus 0 sampai 8`)
}

function checkDraft(d: ItemDraft) {
  if (!d.title.trim()) throw new Error('Judul belum diisi')
  checkData(d, 'Data')
  if (d.kind === 'flag') {
    if (!Number.isInteger(d.mask) || d.mask <= 0 || d.mask >= 2 ** d.bits) throw new Error(`Mask harus antara 0x1 dan 0x${hex(2 ** d.bits - 1)}`)
    return
  }
  checkDecimals(d.decimals, 'Data')
  if (d.kind === 'scalar') return
  if (![d.rows, d.cols].every(n => Number.isInteger(n) && n >= 1)) throw new Error('Jumlah baris dan kolom minimal 1')
  if (d.rows * d.cols > MAX_CELLS) throw new Error(`Tabel paling besar ${MAX_CELLS} sel`)
  for (const [axis, count, what] of [[d.x, d.cols, 'Axis X'], [d.y, d.rows, 'Axis Y']] as const) {
    checkDecimals(axis.decimals, what)
    if (axis.kind === 'data') checkData(axis, what)
    if (axis.kind === 'labels' && axis.labels.length !== count) throw new Error(`${what}: ada ${axis.labels.length} label untuk ${count} titik`)
  }
}

/** Urutan elemen seperti yang ditulis TunerPro. */
const ORDER = [
  'title', 'description', 'CATEGORYMEM', 'XDFAXIS', 'EMBEDDEDDATA', 'mask', 'units', 'indexcount', 'decimalpl', 'min', 'max', 'rangelow', 'rangehigh',
  'outputtype', 'embedinfo', 'datatype', 'unittype', 'DALINK', 'LABEL', 'MATH',
].map(t => t.toUpperCase())
const rank = (tag: string) => { const i = ORDER.indexOf(tag.toUpperCase()); return i < 0 ? ORDER.length : i }

/** Karakter yang tidak boleh ada di XML 1.0. */
const clean = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')

function add(owner: Element, tag: string, attrs: Record<string, string | number> = {}): Element {
  const el = owner.ownerDocument.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, clean(String(v)))
  owner.insertBefore(el, [...owner.children].find(c => rank(c.tagName) > rank(tag)) ?? null)
  return el
}
const ensure = (owner: Element, tag: string) => child(owner, tag) ?? add(owner, tag)
const setText = (owner: Element, tag: string, value: string | number) => { ensure(owner, tag).textContent = clean(String(value)) }
const removeAll = (owner: Element, tag: string) => { for (const c of children(owner, tag)) c.remove() }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function setAddress(e: Element, address: number, offset: number) {
  if (address < offset) throw new Error(`Alamat 0x${hex(address)} berada sebelum base offset XDF (0x${hex(offset)})`)
  e.setAttribute('mmedaddress', `0x${hex(address - offset)}`)
}
function setFormat(e: Element, f: DataFormat, columnMajor: boolean) {
  const flags = (f.signed ? FLAG_SIGNED : 0) | (f.lsbFirst ? FLAG_LSB_FIRST : 0) | (columnMajor ? FLAG_COLUMN_MAJOR : 0) | (f.float ? FLAG_FLOAT : 0)
  // Selalu ditulis, karena tanpa atribut ini nilai DEFAULTS di header yang berlaku.
  e.setAttribute('mmedtypeflags', `0x${hex(flags, 2)}`)
  e.setAttribute('mmedelementsizebits', String(f.bits))
}
function setStrides(e: Element, major: number, minor: number) {
  e.setAttribute('mmedmajorstridebits', String(major))
  e.setAttribute('mmedminorstridebits', String(minor))
}
function setEquation(owner: Element, equation: string) {
  removeAll(owner, 'MATH')
  add(add(owner, 'MATH', { equation: equation.trim() || 'X' }), 'VAR', { id: 'X' })
}
const formatOf = (d: DataFormat): DataFormat => ({ bits: d.bits, signed: d.signed, lsbFirst: d.lsbFirst, float: d.float })

/** Sel tersusun rapat tanpa jarak khusus. */
function isPacked(b: DataBlock, columnMajor: boolean): boolean {
  const size = b.format.bits / 8
  return columnMajor ? b.rowStride === size && b.colStride === size * b.rows : b.colStride === size && b.rowStride === size * b.cols
}

function writeAxis(table: Element, id: 'x' | 'y', next: AxisDraft, count: number, prev: AxisDraft | null, prevCount: number, offset: number) {
  if (same(next, prev) && count === prevCount) return
  let el = axisElement(table, id)
  if (!el) {
    el = add(table, 'XDFAXIS', { id, uniqueid: '0x0' })
    // Urutan axis di file: x, y, z.
    const after = axisElement(table, id === 'x' ? 'y' : 'z') ?? axisElement(table, 'z')
    if (after) table.insertBefore(el, after)
  }
  if (next.units !== (prev?.units ?? '')) setText(el, 'units', next.units)
  if (!prev || next.decimals !== prev.decimals) setText(el, 'decimalpl', next.decimals)
  setText(el, 'indexcount', count)
  const kept = prev?.kind === next.kind ? prev : null
  const e = ensure(el, 'EMBEDDEDDATA')
  if (next.kind === 'linked') return
  if (!kept) {
    removeAll(el, 'embedinfo')
    removeAll(el, 'LABEL')
  }
  if (next.kind === 'data') {
    const old = kept?.kind === 'data' ? kept : null
    if (next.address !== old?.address) setAddress(e, next.address, offset)
    if (!old || !same(formatOf(next), formatOf(old))) {
      const step = num(e.getAttribute('mmedminorstridebits')) || Math.max(0, num(e.getAttribute('mmedmajorstridebits')) ?? 0) || old?.bits
      const spaced = old && step !== old.bits
      setFormat(e, next, false)
      if (!spaced) setStrides(e, next.bits, 0)
    }
    e.setAttribute('mmedcolcount', String(count))
    if (!old) add(el, 'embedinfo', { type: 1 })
    if (next.equation !== null && next.equation !== old?.equation) setEquation(el, next.equation)
    return
  }
  if (!kept) {
    for (const a of ['mmedaddress', 'mmedrowcount', 'mmedcolcount', 'mmedtypeflags']) e.removeAttribute(a)
    if (!e.hasAttribute('mmedelementsizebits')) e.setAttribute('mmedelementsizebits', '8')
    setStrides(e, -32, 0)
    setEquation(el, 'X')
  }
  if (next.kind === 'labels') {
    removeAll(el, 'LABEL')
    next.labels.forEach((value, index) => add(el, 'LABEL', { index, value }))
  }
}

function writeCategories(root: Element, el: Element, names: string[]) {
  const header = child(root, 'XDFHEADER') ?? root.insertBefore(root.ownerDocument.createElement('XDFHEADER'), root.firstChild)
  removeAll(el, 'CATEGORYMEM')
  const wanted = [...new Set(names.map(n => clean(n).trim()).filter(Boolean))]
  wanted.forEach((name, index) => {
    const known = children(header, 'CATEGORY').map(c => ({ name: c.getAttribute('name'), index: num(c.getAttribute('index')) ?? -1 }))
    let at = known.find(c => c.name === name && c.index >= 0)?.index
    if (at === undefined) {
      at = Math.max(-1, ...known.map(c => c.index)) + 1
      const c = root.ownerDocument.createElement('CATEGORY')
      c.setAttribute('index', `0x${hex(at)}`)
      c.setAttribute('name', name)
      header.append(c)
    }
    add(el, 'CATEGORYMEM', { index, category: at + 1 })
  })
}

const TAGS = { table: 'XDFTABLE', scalar: 'XDFCONSTANT', flag: 'XDFFLAG' } as const

function writeItem(src: XdfDocument, el: Element, next: ItemDraft, prev: ItemDraft | null, block: DataBlock | null) {
  const { offset, doc } = src
  if (next.title !== prev?.title) setText(el, 'title', next.title.trim())
  if (next.description !== (prev?.description ?? '')) setText(el, 'description', next.description)
  if (!same(next.categories, prev?.categories ?? [])) writeCategories(doc.documentElement, el, next.categories)

  const table = next.kind === 'table'
  const owner = table ? axisElement(el, 'z') ?? add(el, 'XDFAXIS', { id: 'z' }) : el
  const e = ensure(owner, 'EMBEDDEDDATA')
  if (next.address !== prev?.address) setAddress(e, next.address, offset)
  const shape = (d: ItemDraft) => [formatOf(d), table && [d.rows, d.cols, d.columnMajor]]
  if (!prev || !same(shape(next), shape(prev))) {
    setFormat(e, next, table && next.columnMajor)
    if (table) {
      e.setAttribute('mmedrowcount', String(next.rows))
      e.setAttribute('mmedcolcount', String(next.cols))
    }
    // Jarak antarsel yang khusus (data berselang-seling) dipertahankan.
    if (!block || !prev || isPacked(block, prev.columnMajor)) setStrides(e, 0, 0)
  }
  if (next.kind === 'flag') {
    if (next.mask !== prev?.mask) setText(el, 'mask', `0x${hex(next.mask, 2)}`)
    return
  }
  if (next.units !== (prev?.units ?? '')) setText(owner, 'units', next.units)
  if (next.decimals !== prev?.decimals) setText(owner, 'decimalpl', next.decimals)
  if (!prev) setText(owner, 'outputtype', 1)
  if (next.equation !== null && next.equation !== prev?.equation) setEquation(owner, next.equation)
  if (table) {
    writeAxis(el, 'x', next.x, next.cols, prev?.x ?? null, prev?.cols ?? 0, offset)
    writeAxis(el, 'y', next.y, next.rows, prev?.y ?? null, prev?.rows ?? 0, offset)
  }
}

/** Rapikan elemen baru dengan indentasi. */
function indent(el: Element, level: number) {
  if (!el.children.length) return
  const pad = (n: number) => el.ownerDocument.createTextNode(`\n${'  '.repeat(n)}`)
  for (const c of [...el.children]) {
    el.insertBefore(pad(level + 1), c)
    indent(c, level + 1)
  }
  el.append(pad(level))
}

const serialize = (doc: XMLDocument) => new XMLSerializer().serializeToString(doc)

function freeId(root: Element): string {
  const used = new Set([...root.querySelectorAll('[uniqueid]')].map(e => num(e.getAttribute('uniqueid'))))
  let id = 0x100
  while (used.has(id)) id++
  return `0x${hex(id)}`
}

export interface XdfEdit { xml: string; def: XdfDefinition; item: XdfItem }

/**
 * Tambah (`id` null) atau ubah satu item. Hanya bagian yang berbeda dari isi file yang ditulis, sehingga elemen lain,
 * termasuk yang belum dikenal aplikasi, tetap utuh. Melempar error jika definisinya tidak bisa dipakai.
 */
export function applyDraft(xml: string, id: string | null, draft: ItemDraft): XdfEdit {
  checkDraft(draft)
  const src = readXdf(xml)
  const root = src.doc.documentElement
  const old = id === null ? null : src.def.items.find(i => i.id === id)
  if (old === undefined) throw new Error('Parameter tidak ada di XDF ini')
  if (old && old.kind !== draft.kind) throw new Error('Jenis parameter tidak bisa diganti')
  const el = old ? src.elements.get(old.id)! : src.doc.createElement(TAGS[draft.kind])
  let newId = id
  if (!el.hasAttribute('uniqueid')) {
    newId = freeId(root)
    el.setAttribute('uniqueid', newId)
  }
  const prev = old ? draftOf(old, el) : null
  writeItem(src, el, draft, prev, old?.block ?? null)
  if (!old) {
    indent(el, 1)
    const last = children(root, el.tagName).at(-1) ?? [...root.children].filter(c => /^XDF(HEADER|TABLE|CONSTANT|FLAG|FUNCTION)$/i.test(c.tagName)).at(-1)
    if (last) last.after('\n  ', el)
    else root.append('\n  ', el, '\n')
  }
  const out = serialize(src.doc)
  const { def } = readXdf(out)
  const item = def.items.find(i => i.id === newId)
  if (!item) throw new Error(def.warnings.at(-1) ?? 'Definisi tidak bisa dibaca kembali')
  const reason = (s = '') => s.replace(' (nilai raw ditampilkan)', '')
  if (item.rawOnly && (!old?.rawOnly || draft.equation !== prev?.equation)) throw new Error(reason(item.readOnlyReason))
  if (item.kind === 'table') {
    for (const k of ['x', 'y'] as const) {
      const before = old?.kind === 'table' ? old[k] : undefined
      if (item[k].rawOnly && (!before?.rawOnly || !same(draft[k], prev?.[k]))) {
        throw new Error(`Axis ${k.toUpperCase()}: persamaan tidak bisa dihitung`)
      }
    }
  }
  return { xml: out, def, item }
}

/** XDF yang hanya berisi header dan satu item, agar preview pada file besar tetap ringan. */
export function isolateItem(xml: string, id: string | null): { xml: string; id: string | null } {
  const { doc, elements } = readXdf(xml)
  const kept = id === null ? undefined : elements.get(id)
  for (const el of [...doc.documentElement.children]) if (el !== kept && el.tagName.toUpperCase() !== 'XDFHEADER') el.remove()
  const out = serialize(doc)
  return { xml: out, id: kept ? readXdf(out).def.items[0].id : null }
}

/** Apakah nilai item ini bisa bergantung pada item lain. */
export const usesOthers = (d: ItemDraft) =>
  [d, d.x, d.y].some(p => ('kind' in p && p.kind === 'linked') || ('equation' in p && (p.equation === null || /\bTHAT\b/i.test(p.equation))))

export function removeItem(xml: string, id: string): { xml: string; def: XdfDefinition } {
  const { doc, elements } = readXdf(xml)
  const el = elements.get(id)
  if (!el) throw new Error('Parameter tidak ada di XDF ini')
  if (el.previousSibling?.nodeType === 3 && !el.previousSibling.textContent?.trim()) el.previousSibling.remove()
  el.remove()
  const out = serialize(doc)
  return { xml: out, def: readXdf(out).def }
}

/** XDF kosong untuk BIN yang belum punya definisi. */
export function newXdf(title: string, size: number): string {
  const doc = new DOMParser().parseFromString(`<XDFFORMAT version="1.60">
  <XDFHEADER>
    <flags>0x1</flags>
    <deftitle></deftitle>
    <BASEOFFSET offset="0" subtract="0" />
    <DEFAULTS datasizeinbits="8" sigdigits="2" outputtype="1" signed="0" lsbfirst="0" float="0" />
    <REGION type="0xFFFFFFFF" startaddress="0x0" size="0x${hex(size)}" regionflags="0x0" name="Binary File" desc="" />
  </XDFHEADER>
</XDFFORMAT>`, 'text/xml')
  setText(child(doc.documentElement, 'XDFHEADER')!, 'deftitle', title)
  return serialize(doc)
}

/** Terapkan pengaturan checksum pengguna ke XDF. Elemen yang tidak berubah, termasuk plugin-nya, dibiarkan. */
export function withChecksums(xml: string, checksums: ChecksumDef[]): string {
  const { def, doc, checksumElements, offset } = readXdf(xml)
  if (same(def.checksums, checksums)) return xml
  const root = doc.documentElement
  const free = def.checksums.map((c, i) => ({ c, el: checksumElements[i] }))
  // Yang sama persis dipasangkan dulu, lalu yang judulnya sama.
  const pairs = checksums.map(c => ({ c, el: undefined as Element | undefined }))
  for (const match of [same, (a: ChecksumDef, b: ChecksumDef) => a.title === b.title]) {
    for (const p of pairs) {
      const i = p.el ? -1 : free.findIndex(f => match(f.c, p.c))
      if (i >= 0) p.el = free.splice(i, 1)[0].el
    }
  }
  for (const f of free) f.el.remove()
  for (const { c, el: found } of pairs) {
    if (found && same(def.checksums[checksumElements.indexOf(found)], c)) continue
    const el = found ?? doc.createElement('XDFCHECKSUM')
    if (!found) {
      el.setAttribute('uniqueid', freeId(root))
      setText(el, 'title', c.title)
      add(el, 'REGION')
    }
    const region = child(el, 'REGION') ?? el
    for (const [tag, at] of [['datastart', c.start], ['dataend', c.end], ['storeaddress', c.store]] as const) {
      if (at < offset) throw new Error(`${c.title}: alamat berada sebelum base offset XDF`)
      setText(region, tag, `0x${hex(at - offset)}`)
    }
    if (c.algorithm) setText(region, 'remapalgorithm', c.algorithm)
    else removeAll(region, 'remapalgorithm')
    setText(region, 'remaplsbfirst', +c.lsbFirst)
    if (!found) { indent(el, 1); root.append('  ', el, '\n') }
  }
  return serialize(doc)
}

/**
 * Teks XDF untuk disimpan sebagai file. Karakter di luar ASCII ditulis sebagai referensi angka (`&#176;`), sehingga hasilnya
 * sama di program yang menganggap file sebagai Windows-1252 maupun UTF-8.
 */
export function xdfFileText(xml: string): string {
  const escape = (s: string) => s.replace(/[^\x00-\x7f]/gu, c => `&#${c.codePointAt(0)};`)
  return xml.replace(/^\ufeff?\s*<\?xml[^>]*\?>\s*/, '').split(/(<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>)/).map(part => {
    if (part.startsWith('<!--')) return part.replace(/[^\x00-\x7f]/gu, '?')
    if (part.startsWith('<![CDATA[')) return escape(part.slice(9, -3).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'))
    return escape(part)
  }).join('')
}

/** Urutan byte yang paling banyak dipakai XDF ini. */
export function usualLsbFirst(def: XdfDefinition | null): boolean {
  const wide = (def?.items ?? []).filter(i => i.block.format.bits > 8)
  return wide.filter(i => i.block.format.lsbFirst).length * 2 > wide.length
}

