import { makeConversion } from './mathExpr.ts'
import { CHECKSUMS } from './checksum.ts'
import type {
  ChecksumDef, Conversion, DataBlock, DataFormat, XdfAxis, XdfDefinition, XdfItem, XdfScalar, XdfTable,
} from './types.ts'

const FLAG_SIGNED = 0x01
const FLAG_LSB_FIRST = 0x02
const FLAG_COLUMN_MAJOR = 0x04
const FLAG_FLOAT = 0x10000

function num(s: string | null | undefined): number | undefined {
  if (s == null || s.trim() === '') return undefined
  const t = s.trim()
  const n = /^-0x/i.test(t) ? -Number(t.slice(1)) : Number(t)
  return Number.isFinite(n) ? n : undefined
}

const children = (el: Element, tag: string) =>
  [...el.children].filter(c => c.tagName.toUpperCase() === tag.toUpperCase())
const child = (el: Element, tag: string): Element | undefined => children(el, tag)[0]
const text = (el: Element, tag: string) => child(el, tag)?.textContent?.trim() ?? ''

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
  if (rows * cols > 65536) throw new Error(`dimensi ${rows}x${cols} terlalu besar`)
  const size = bits / 8
  const columnMajor = count === undefined && ((flags ?? 0) & FLAG_COLUMN_MAJOR) !== 0
  const minor = (num(e.getAttribute('mmedminorstridebits')) ?? 0) / 8 || size
  const major = (num(e.getAttribute('mmedmajorstridebits')) ?? 0) / 8 || minor * (columnMajor ? rows : cols)
  if (!Number.isInteger(minor) || !Number.isInteger(major)) throw new Error('stride bukan kelipatan byte')
  return {
    address: address + ctx.offset, format, rows, cols,
    rowStride: columnMajor ? minor : major,
    colStride: columnMajor ? major : minor,
  }
}

function parseMath(owner: Element, format: DataFormat): { conv: Conversion; problem?: string } {
  const all = children(owner, 'MATH')
  const main = all.find(m => !m.hasAttribute('row') && !m.hasAttribute('col')) ?? all[0]
  const equation = main?.getAttribute('equation')?.trim() || 'X'
  const vars = main ? children(main, 'VAR') : []
  const raw = (): Conversion => ({ ...makeConversion('X', format), equation })
  if (all.length > 1) return { conv: raw(), problem: 'persamaan per-sel belum didukung (nilai raw ditampilkan)' }
  if (vars.some(v => v.hasAttribute('type') || v.hasAttribute('linkid') || v.hasAttribute('address'))) {
    return { conv: raw(), problem: 'persamaan memakai variabel tertaut (nilai raw ditampilkan)' }
  }
  try {
    const conv = makeConversion(equation, format, vars[0]?.getAttribute('id') || 'X')
    return conv.toRaw ? { conv } : { conv, problem: 'persamaan tidak bisa dibalik' }
  } catch (e) {
    return { conv: raw(), problem: `${(e as Error).message} (nilai raw ditampilkan)` }
  }
}

const decimalsOf = (el: Element, ctx: Context) =>
  Math.min(8, Math.max(0, num(text(el, 'decimalpl')) ?? ctx.defaults.decimals))

export function parseXdf(xml: string): XdfDefinition {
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
  const usedIds = new Set<string>()
  const links: { axis: XdfAxis; target: string }[] = []
  const common = (el: Element, index: number) => {
    let id = el.getAttribute('uniqueid') ?? `item-${index}`
    if (usedIds.has(id)) id = `${id}#${index}`
    usedIds.add(id)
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
      const { conv, problem } = parseMath(el, block.format)
      axis.block = block
      axis.conv = conv
      if (problem) warnings.push(`Axis "${axis.label}": ${problem}`)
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
        const { conv, problem } = parseMath(z, block.format)
        const base = common(el, index)
        const table: XdfTable = {
          ...base, kind: 'table', block, conv,
          units: text(z, 'units'), decimals: decimalsOf(z, ctx),
          x: parseAxis(get('x'), block.cols, 'X'),
          y: parseAxis(get('y'), block.rows, 'Y'),
          readOnlyReason: problem,
        }
        if (problem) warnings.push(`${table.title}: ${problem}`)
        items.push(table)
      } else if (tag === 'XDFCONSTANT') {
        const block = parseBlock(el, ctx, 1)
        if (!block) throw new Error('constant tanpa alamat data')
        const { conv, problem } = parseMath(el, block.format)
        const scalar: XdfScalar = {
          ...common(el, index), kind: 'scalar', block, conv,
          units: text(el, 'units'), decimals: decimalsOf(el, ctx), readOnlyReason: problem,
        }
        if (problem) warnings.push(`${scalar.title}: ${problem}`)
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

  for (const { axis, target } of links) {
    const src = items.find(i => i.kind === 'table' && num(i.id) !== undefined && num(i.id) === num(target)) as XdfTable | undefined
    const b = src?.block
    if (!src || !b || b.rows * b.cols < axis.count || (b.rows > 1 && b.cols > 1)) {
      warnings.push(`Axis "${axis.label}": tautan ke ${target} tidak dapat dipakai`)
      continue
    }
    axis.block = { ...b, rows: 1, cols: axis.count, colStride: b.cols === 1 ? b.rowStride : b.colStride }
    axis.conv = src.conv
    axis.units ||= src.units
    axis.decimals = src.decimals
  }

  const checksums: ChecksumDef[] = []
  for (const el of children(root, 'XDFCHECKSUM')) {
    const region = child(el, 'REGION') ?? el
    const start = num(text(region, 'datastart'))
    const end = num(text(region, 'dataend'))
    const store = num(text(region, 'storeaddress'))
    if (start === undefined || end === undefined || store === undefined) {
      warnings.push(`Checksum "${text(el, 'title')}" dilewati: region tidak lengkap`)
      continue
    }
    // `remapalgorithm` adalah ekstensi aplikasi ini; XDF biasa menunjuk plugin DLL yang tidak bisa dijalankan.
    const algorithm = text(region, 'remapalgorithm')
    checksums.push({
      title: text(el, 'title') || 'Checksum',
      algorithm: CHECKSUMS.some(c => c.id === algorithm) ? algorithm : null,
      start: start + ctx.offset, end: end + ctx.offset, store: store + ctx.offset,
      lsbFirst: ctx.defaults.lsbFirst,
    })
  }

  return {
    title: (header && text(header, 'deftitle')) || 'XDF tanpa judul',
    description: (header && text(header, 'description')) || '',
    items, checksums, warnings,
  }
}
