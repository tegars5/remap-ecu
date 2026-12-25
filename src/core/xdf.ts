import { buildConversion, type MathResult, type MathSpec, type VarSource } from './cellMath.ts'
import { CHECKSUMS } from './checksum.ts'
import { makeConversion } from './mathExpr.ts'
import type {
  ChecksumDef, DataBlock, DataFormat, XdfAxis, XdfDefinition, XdfItem, XdfScalar, XdfTable,
} from './types.ts'

export const FLAG_SIGNED = 0x01
export const FLAG_LSB_FIRST = 0x02
export const FLAG_COLUMN_MAJOR = 0x04
export const FLAG_FLOAT = 0x10000

export function num(s: string | null | undefined): number | undefined {
  if (s == null || s.trim() === '') return undefined
  const t = s.trim()
  const n = /^-0x/i.test(t) ? -Number(t.slice(1)) : Number(t)
  return Number.isFinite(n) ? n : undefined
}

export const children = (el: Element, tag: string) =>
  [...el.children].filter(c => c.tagName.toUpperCase() === tag.toUpperCase())
export const child = (el: Element, tag: string): Element | undefined => children(el, tag)[0]
export const text = (el: Element, tag: string) => child(el, tag)?.textContent?.trim() ?? ''

export const MAX_CELLS = 65536

interface Context {
  offset: number
  defaults: { bits: number; signed: boolean; lsbFirst: boolean; float: boolean; decimals: number }
}

function parseBlock(owner: Element, ctx: Context, count?: number): DataBlock | undefined {
  const e = child(owner, 'EMBEDDEDDATA')
  const address = num(e?.getAttribute('mmedaddress'))
  if (!e || address === undefined) return undefined
  const flags = num(e.getAttribute('mmedtypeflags'))
  const bits = num(e.getAttribute('mmedelementsizebits')) ?? ctx.defaults.bits
  if (bits !== 8 && bits !== 16 && bits !== 32) throw new Error(`ukuran elemen ${bits}-bit tidak didukung`)
  const float = flags === undefined ? ctx.defaults.float : (flags & FLAG_FLOAT) !== 0
  if (float && bits !== 32) throw new Error('float harus 32-bit')
  const format: DataFormat = {
    bits, float,
    signed: flags === undefined ? ctx.defaults.signed : (flags & FLAG_SIGNED) !== 0,
    lsbFirst: flags === undefined ? ctx.defaults.lsbFirst : (flags & FLAG_LSB_FIRST) !== 0,
  }
  const rows = count === undefined ? num(e.getAttribute('mmedrowcount')) || 1 : 1
  const cols = count === undefined ? num(e.getAttribute('mmedcolcount')) || 1 : count
  if (rows * cols > MAX_CELLS) throw new Error(`dimensi ${rows}x${cols} terlalu besar`)
  const size = bits / 8
  const columnMajor = count === undefined && ((flags ?? 0) & FLAG_COLUMN_MAJOR) !== 0
  const majorBits = num(e.getAttribute('mmedmajorstridebits')) ?? 0
  // Pada axis, TunerPro menulis jarak antartitik sebagai major stride.
  const minor = (num(e.getAttribute('mmedminorstridebits')) || (count !== undefined && majorBits > 0 ? majorBits : 0)) / 8 || size
  const major = majorBits / 8 || minor * (columnMajor ? rows : cols)
  if (!Number.isInteger(minor) || !Number.isInteger(major)) throw new Error('stride bukan kelipatan byte')
  return {
    address: address + ctx.offset, format, rows, cols,
    rowStride: columnMajor ? minor : major,
    colStride: columnMajor ? major : minor,
  }
}

/** Byte tunggal tanpa tanda, satu-satunya bentuk yang ditemukan di file nyata. */
const addressVar = (address: number): DataBlock => ({
  address, format: { bits: 8, signed: false, lsbFirst: false, float: false }, rows: 1, cols: 1, rowStride: 1, colStride: 1,
})

function parseVar(el: Element, ctx: Context): VarSource {
  const type = el.getAttribute('type')?.toLowerCase()
  if (!type && !el.hasAttribute('linkid') && !el.hasAttribute('address')) return { kind: 'raw' }
  const extra = [...el.attributes].find(a => !['id', 'type', 'linkid', 'address'].includes(a.name.toLowerCase()))
  if (extra) throw new Error(`atribut variabel "${extra.name}" tidak didukung`)
  if (type === 'link') {
    const id = num(el.getAttribute('linkid'))
    if (id !== undefined) return { kind: 'link', id }
  }
  if (type === 'address') {
    const address = num(el.getAttribute('address'))
    if (address !== undefined) return { kind: 'address', block: addressVar(address + ctx.offset) }
  }
  throw new Error(`variabel "${el.getAttribute('id') ?? ''}" tidak lengkap atau jenisnya tidak didukung`)
}

/** Elemen MATH milik item atau axis. Axis hanya punya satu dimensi, jadi `row` dan `col` sama-sama berarti urutan titik. */
function parseMath(owner: Element, ctx: Context, axis = false): MathSpec[] {
  const selector = (m: Element, name: string) => (m.hasAttribute(name) ? num(m.getAttribute(name)) ?? NaN : undefined)
  return children(owner, 'MATH').map(m => {
    const [row, col] = [selector(m, 'row'), selector(m, 'col')]
    return {
      ...(axis ? { row: undefined, col: row === 1 && col !== undefined ? col : col === 1 && row !== undefined ? row : col ?? row } : { row, col }),
      equation: m.getAttribute('equation')?.trim() || 'X',
      vars: children(m, 'VAR').map(v => ({ name: v.getAttribute('id') || 'X', source: parseVar(v, ctx) })),
    }
  })
}

/** Rantai tautan antaritem yang lebih panjang dari ini ditolak. */
const MAX_LINK_DEPTH = 50

const decimalsOf = (el: Element, ctx: Context) =>
  Math.min(8, Math.max(0, num(text(el, 'decimalpl')) ?? ctx.defaults.decimals))

export const parseXdf = (xml: string): XdfDefinition => readXdf(xml).def

export interface XdfDocument {
  def: XdfDefinition
  doc: XMLDocument
  /** Elemen asal tiap item menurut ID-nya. */
  elements: Map<string, Element>
  /** Elemen asal tiap checksum, seurutan dengan `def.checksums`. */
  checksumElements: Element[]
  /** Ditambahkan ke alamat XDF untuk mendapat offset file. */
  offset: number
}

export function readXdf(xml: string): XdfDocument {
  const doc = new DOMParser().parseFromString(xml, 'text/xml')
  const root = doc.documentElement
  if (doc.getElementsByTagName('parsererror').length > 0) throw new Error('File XDF bukan XML yang valid')
  if (root.tagName.toUpperCase() !== 'XDFFORMAT') throw new Error('File ini bukan XDF (elemen XDFFORMAT tidak ada)')

  const warnings: string[] = []
  const header = child(root, 'XDFHEADER')
  const base = header && child(header, 'BASEOFFSET')
  const baseValue = base ? num(base.getAttribute('offset')) ?? 0 : num(header && text(header, 'baseoffset')) ?? 0
  const d = header && child(header, 'DEFAULTS')
  const ctx: Context = {
    offset: base?.getAttribute('subtract') === '1' ? -baseValue : baseValue,
    defaults: {
      bits: num(d?.getAttribute('datasizeinbits')) ?? 8,
      signed: num(d?.getAttribute('signed')) === 1,
      lsbFirst: num(d?.getAttribute('lsbfirst')) === 1,
      float: num(d?.getAttribute('float')) === 1,
      decimals: num(d?.getAttribute('sigdigits')) ?? 2,
    },
  }

  const categoryNames = new Map<number, string>()
  for (const c of header ? children(header, 'CATEGORY') : []) {
    categoryNames.set(num(c.getAttribute('index')) ?? -1, c.getAttribute('name') ?? '')
  }

  const items: XdfItem[] = []
  const itemElements = new Map<string, Element>()
  const links: { axis: XdfAxis; target: string }[] = []
  const maths: { item: XdfTable | XdfScalar; el: Element }[] = []
  const axisMaths: { axis: XdfAxis; el: Element }[] = []
  const common = (el: Element, index: number) => {
    let id = el.getAttribute('uniqueid') ?? `item-${index}`
    if (itemElements.has(id)) id = `${id}#${index}`
    itemElements.set(id, el)
    return {
      id,
      title: text(el, 'title') || `Tanpa judul (${id})`,
      description: text(el, 'description'),
      // CATEGORYMEM memakai nomor mulai 1, sedangkan CATEGORY index mulai 0.
      categories: children(el, 'CATEGORYMEM')
        .map(m => categoryNames.get((num(m.getAttribute('category')) ?? 0) - 1))
        .filter((n): n is string => !!n),
    }
  }

  const parseAxis = (el: Element | undefined, count: number, label: string): XdfAxis => {
    if (!el) return { label, units: '', decimals: 0, count }
    const axis: XdfAxis = { label: text(el, 'title') || label, units: text(el, 'units'), decimals: decimalsOf(el, ctx), count }
    const embed = child(el, 'embedinfo')
    const target = embed?.getAttribute('linkobjid')
    if (target) links.push({ axis, target })
    const block = parseBlock(el, ctx, count)
    if (block) {
      axis.block = block
      axisMaths.push({ axis, el })
    } else {
      const labels = children(el, 'LABEL')
      if (labels.length) {
        axis.labels = Array.from({ length: count }, (_, k) => String(k))
        for (const l of labels) {
          const k = num(l.getAttribute('index'))
          if (k !== undefined && k >= 0 && k < count) axis.labels[k] = l.getAttribute('value') ?? ''
        }
      }
    }
    return axis
  }

  ;[...root.children].forEach((el, index) => {
    const tag = el.tagName.toUpperCase()
    try {
      if (tag === 'XDFTABLE') {
        const axes = children(el, 'XDFAXIS')
        const get = (id: string) => axes.find(a => a.getAttribute('id')?.toLowerCase() === id)
        const z = get('z')
        const block = z && parseBlock(z, ctx)
        if (!z || !block) throw new Error('axis z tanpa alamat data')
        const table: XdfTable = {
          ...common(el, index), kind: 'table', block, conv: makeConversion('X', block.format),
          units: text(z, 'units'), decimals: decimalsOf(z, ctx),
          x: parseAxis(get('x'), block.cols, 'X'),
          y: parseAxis(get('y'), block.rows, 'Y'),
        }
        maths.push({ item: table, el: z })
        items.push(table)
      } else if (tag === 'XDFCONSTANT') {
        const block = parseBlock(el, ctx, 1)
        if (!block) throw new Error('constant tanpa alamat data')
        const scalar: XdfScalar = {
          ...common(el, index), kind: 'scalar', block, conv: makeConversion('X', block.format),
          units: text(el, 'units'), decimals: decimalsOf(el, ctx),
        }
        maths.push({ item: scalar, el })
        items.push(scalar)
      } else if (tag === 'XDFFLAG') {
        const block = parseBlock(el, ctx, 1)
        const mask = num(text(el, 'mask'))
        if (!block || !mask) throw new Error('flag tanpa alamat atau mask')
        block.format = { ...block.format, signed: false, float: false }
        items.push({ ...common(el, index), kind: 'flag', block, mask })
      }
    } catch (e) {
      warnings.push(`${text(el, 'title') || tag} dilewati: ${(e as Error).message}`)
    }
  })

  // Persamaan bisa menunjuk item mana pun, jadi baru disusun setelah semua item terbaca; yang ditunjuk didahulukan.
  const byId = new Map<number, XdfItem>()
  for (const i of items) {
    const id = num(i.id)
    if (id !== undefined && !byId.has(id)) byId.set(id, i)
  }
  const elements = new Map(maths.map(m => [m.item as XdfItem, m.el]))
  /** Kedalaman tautan item yang selesai; NaN = nilainya tidak bisa dihitung, undefined = sedang disusun. */
  const depths = new Map<XdfItem, number | undefined>()
  const build = (el: Element, block: DataBlock, axis = false): MathResult & { depth: number } => {
    let depth = 0
    const result = buildConversion(parseMath(el, ctx, axis), block, id => {
      const item = byId.get(id)
      if (!item) throw new Error(`item 0x${id.toString(16).toUpperCase()} yang ditautkan tidak ada`)
      const d = settle(item)
      if (d === undefined) throw new Error(`tautan melingkar lewat "${item.title}"`)
      if (Number.isNaN(d)) throw new Error(`item "${item.title}" yang ditautkan tidak bisa dihitung`)
      depth = Math.max(depth, d + 1)
      if (depth > MAX_LINK_DEPTH) throw new Error('rantai tautan terlalu panjang')
      return item
    })
    return { ...result, depth }
  }
  const settle = (item: XdfItem): number | undefined => {
    if (item.kind === 'flag') return 0
    if (depths.has(item)) return depths.get(item)
    depths.set(item, undefined)
    try {
      const { conv, problem, depth } = build(elements.get(item)!, item.block)
      item.conv = conv
      item.readOnlyReason = problem
      depths.set(item, depth)
    } catch (e) {
      item.readOnlyReason = `${(e as Error).message} (nilai raw ditampilkan)`
      item.rawOnly = true
      depths.set(item, NaN)
    }
    return depths.get(item)
  }
  for (const { item } of maths) {
    settle(item)
    if (item.readOnlyReason) warnings.push(`${item.title}: ${item.readOnlyReason}`)
  }
  for (const { axis, el } of axisMaths) {
    axis.conv = makeConversion('X', axis.block!.format)
    try {
      axis.conv = build(el, axis.block!, true).conv
    } catch (e) {
      axis.rawOnly = true
      warnings.push(`Axis "${axis.label}": ${(e as Error).message} (nilai raw ditampilkan)`)
    }
  }

  for (const { axis, target } of links) {
    const linked = byId.get(num(target) ?? NaN)
    const src = linked?.kind === 'table' ? linked : undefined
    const b = src?.block
    if (!src || !b || b.rows * b.cols < axis.count || (b.rows > 1 && b.cols > 1)) {
      warnings.push(`Axis "${axis.label}": tautan ke ${target} tidak dapat dipakai`)
      continue
    }
    axis.block = { ...b, rows: 1, cols: axis.count, colStride: b.cols === 1 ? b.rowStride : b.colStride }
    const { conv } = src
    // Titik axis ke-n adalah sel ke-n tabel sumber, yang bisa tersusun sebagai kolom.
    axis.conv = conv.bind && b.cols === 1 ? { ...conv, bind: bin => { const at = conv.bind!(bin); return (_, n) => at(n, 0) } } : conv
    axis.units ||= src.units
    axis.decimals = src.decimals
  }

  const checksums: ChecksumDef[] = []
  const checksumElements: Element[] = []
  for (const el of children(root, 'XDFCHECKSUM')) {
    const region = child(el, 'REGION') ?? el
    const start = num(text(region, 'datastart'))
    const end = num(text(region, 'dataend'))
    const store = num(text(region, 'storeaddress'))
    if (start === undefined || end === undefined || store === undefined) {
      warnings.push(`Checksum "${text(el, 'title')}" dilewati: region tidak lengkap`)
      continue
    }
    // `remapalgorithm` dan `remaplsbfirst` adalah ekstensi aplikasi ini; XDF biasa menunjuk plugin DLL yang tidak bisa dijalankan.
    const algorithm = text(region, 'remapalgorithm')
    const lsbFirst = num(text(region, 'remaplsbfirst'))
    checksumElements.push(el)
    checksums.push({
      title: text(el, 'title') || 'Checksum',
      algorithm: CHECKSUMS.some(c => c.id === algorithm) ? algorithm : null,
      start: start + ctx.offset, end: end + ctx.offset, store: store + ctx.offset,
      lsbFirst: lsbFirst === undefined ? ctx.defaults.lsbFirst : lsbFirst === 1,
    })
  }

  const def: XdfDefinition = {
    title: (header && text(header, 'deftitle')) || 'XDF tanpa judul',
    description: (header && text(header, 'description')) || '',
    items, checksums, warnings,
  }
  return { def, doc, elements: itemElements, checksumElements, offset: ctx.offset }
}
