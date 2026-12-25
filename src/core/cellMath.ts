import { readRaw, cellAddress } from './binary.ts'
import { compile, invert, makeConversion, remember, type Env, type Names, type Program } from './mathExpr.ts'
import { blockBytes, cellConversions, readFlag } from './table.ts'
import type { Conversion, DataBlock, XdfItem } from './types.ts'

export type VarSource = { kind: 'raw' } | { kind: 'address'; block: DataBlock } | { kind: 'link'; id: number }

/** Satu elemen MATH. `row`/`col` mulai dari 1 seperti di file XDF; tanpa keduanya berlaku untuk seluruh item. */
export interface MathSpec {
  row?: number
  col?: number
  equation: string
  vars: { name: string; source: VarSource }[]
}

export interface MathResult {
  conv: Conversion
  /** Alasan item tidak boleh diedit; nilainya tetap benar. */
  problem?: string
}

interface Compiled {
  equation: string
  program: Program
  sources: VarSource[]
  /** Terisi jika persamaan hanya bergantung pada raw sel itu sendiri. */
  fixed?: Conversion
}

/** Rantai CELL() yang lebih panjang dari ini dianggap tidak bernilai, agar file yang rusak tidak menghabiskan stack. */
const MAX_CHAIN = 300

/** Persamaan mana yang berlaku di tiap sel: sel, lalu baris, lalu kolom, lalu umum. */
function assign(specs: MathSpec[], block: DataBlock): MathSpec[] {
  const { rows, cols } = block
  // Kasus paling umum: satu persamaan untuk semua sel.
  if (specs.length === 1 && specs[0].row === undefined && specs[0].col === undefined) return Array<MathSpec>(rows * cols).fill(specs[0])
  const scopes = new Map<string, MathSpec>()
  for (const s of specs) {
    for (const [n, max, what] of [[s.row, rows, 'baris'], [s.col, cols, 'kolom']] as const) {
      if (n !== undefined && (!Number.isInteger(n) || n < 1 || n > max)) throw new Error(`persamaan untuk ${what} ${n} di luar tabel`)
    }
    const key = `${s.row ?? '*'},${s.col ?? '*'}`
    const twin = scopes.get(key)
    if (twin && specKey(twin) !== specKey(s)) throw new Error('ada dua persamaan berbeda untuk sel yang sama')
    scopes.set(key, s)
  }
  return Array.from({ length: rows * cols }, (_, k) => {
    const r = Math.floor(k / cols) + 1
    const c = (k % cols) + 1
    const s = scopes.get(`${r},${c}`) ?? scopes.get(`${r},*`) ?? scopes.get(`*,${c}`) ?? scopes.get('*,*')
    if (!s) throw new Error('sebagian sel tidak punya persamaan')
    return s
  })
}

/** Persamaan dengan kunci sama selalu menghasilkan nilai yang sama. Nama tidak membedakan huruf besar dan kecil. */
const specKey = (s: MathSpec) => JSON.stringify([s.equation.trim(), s.vars]).toUpperCase()

function compileSpec(s: MathSpec, block: DataBlock): Compiled {
  const names: Names = {}
  s.vars.forEach((v, n) => { names[v.name.toUpperCase()] = v.source.kind === 'raw' ? 'raw' : n })
  // Sebagian file tidak menulis VAR sama sekali; X lalu berarti nilai sel.
  if (!s.vars.length) names.X = 'raw'
  const program = compile(s.equation, names, block)
  const sources = s.vars.map(v => v.source)
  const free = !program.positional && !program.usesCell && !program.slots.size && !program.refs.size
  if (!free) return { equation: s.equation, program, sources }
  const { bits, signed, float } = block.format
  const fixed = remember(JSON.stringify([s.equation, names, bits, signed, float, block.rows, block.cols]), () => {
    const toPhysical = (raw: number) => program.run(raw, NO_ENV)
    return { equation: s.equation, toPhysical, toRaw: invert(toPhysical, block.format) }
  })
  return { equation: s.equation, program, sources, fixed }
}
const NO_ENV: Env = { row: 0, col: 0, slot: () => NaN, cell: () => NaN, that: () => NaN }

const isSingle = (b: DataBlock) => b.rows * b.cols === 1
const inside = (b: DataBlock, r: number, c: number) => Number.isInteger(r) && Number.isInteger(c) && r >= 0 && c >= 0 && r < b.rows && c < b.cols

/** Nilai satu sel item lain, setelah konversi. Flag bernilai 0 atau 1. */
function itemValue(bin: Uint8Array, item: XdfItem, r: number, c: number): number {
  if (!inside(item.block, r, c)) return NaN
  const raw = readRaw(bin, cellAddress(item.block, r, c), item.block.format)
  if (Number.isNaN(raw)) return NaN
  return item.kind === 'flag' ? +readFlag(bin, item) : cellConversions(bin, item.conv)(r, c).toPhysical(raw)
}

/**
 * Susun konversi dari elemen MATH milik satu item atau axis. `find` mengembalikan item yang nilainya sudah bisa dibaca
 * dan melempar error jika tidak. Melempar error jika nilai tidak bisa dihitung dengan pasti.
 */
export function buildConversion(specs: MathSpec[], block: DataBlock, find: (id: number) => XdfItem): MathResult {
  if (!specs.length) return { conv: makeConversion('X', block.format) }
  const compiled = new Map<string, Compiled>()
  const keys = new Map(specs.map(s => [s, specKey(s)]))
  const cells = assign(specs, block).map(s => {
    const key = keys.get(s)!
    let c = compiled.get(key)
    if (!c) compiled.set(key, c = compileSpec(s, block))
    return c
  })
  const used = [...compiled.values()]

  const deps: DataBlock[] = []
  const targets = new Map<number, XdfItem>()
  const include = (id: number, single: boolean) => {
    const item = targets.get(id) ?? find(id)
    if (single && !isSingle(item.block)) throw new Error(`variabel tertaut ke tabel "${item.title}" belum didukung`)
    if (targets.has(id)) return
    targets.set(id, item)
    deps.push(item.block, ...(item.kind === 'flag' ? [] : item.conv.deps ?? []))
  }
  for (const { program, sources } of used) {
    for (const id of program.refs) include(id, false)
    for (const n of program.slots) {
      const s = sources[n]
      if (s.kind === 'address') deps.push(s.block)
      else if (s.kind === 'link') include(s.id, true)
    }
  }

  let problem: string | undefined
  if (used.some(u => u.program.usesCell)) problem = 'nilai tiap sel dihitung dari sel lain'
  else if (used.some(u => !u.program.usesRaw)) problem = 'ada persamaan yang tidak memakai nilai selnya sendiri'
  else if (used.some(u => u.fixed && !u.fixed.toRaw)) problem = 'persamaan tidak bisa dibalik'
  else if (deps.length) {
    const own = new Set(blockBytes(block))
    if (deps.some(d => [...blockBytes(d)].some(at => own.has(at)))) problem = 'persamaan membaca byte milik item ini sendiri'
  }
  if (used.length === 1 && used[0].fixed) return { conv: used[0].fixed, problem }

  // BIN tidak pernah diubah di tempat, sehingga hasil per BIN aman diingat.
  const bound = new WeakMap<Uint8Array, (row: number, col: number) => Conversion>()
  const bind = (bin: Uint8Array) => {
    const known = bound.get(bin)
    if (known) return known
    const values = new Map<number, number>()
    const made = new Map<Compiled, Map<number, Conversion>>()
    let depth = 0
    const cell = (r: number, c: number): number => {
      if (!inside(block, r, c) || depth > MAX_CHAIN) return NaN
      const k = r * block.cols + c
      const seen = values.get(k)
      if (seen !== undefined) return seen
      // Sel yang akhirnya menunjuk dirinya sendiri tidak punya nilai.
      values.set(k, NaN)
      depth++
      const v = at(r, c).toPhysical(readRaw(bin, cellAddress(block, r, c), block.format))
      depth--
      values.set(k, v)
      return v
    }
    const that: Env['that'] = (id, r, c) => itemValue(bin, targets.get(id)!, r, c)
    const at = (row: number, col: number): Conversion => {
      const c = cells[row * block.cols + col]
      if (c.fixed) return c.fixed
      let of = made.get(c)
      if (!of) made.set(c, of = new Map())
      const k = c.program.positional ? row * block.cols + col : 0
      let conv = of.get(k)
      if (!conv) {
        const slots = c.sources.map((s, n) => {
          if (s.kind === 'raw' || !c.program.slots.has(n)) return NaN
          return s.kind === 'address' ? readRaw(bin, s.block.address, s.block.format) : itemValue(bin, targets.get(s.id)!, 0, 0)
        })
        const env: Env = { row, col, slot: n => slots[n], cell, that }
        const toPhysical = (raw: number) => c.program.run(raw, env)
        let toRaw: Conversion['toRaw'] | undefined
        // Kebalikan hanya dihitung saat sel ditulis.
        conv = { equation: c.equation, toPhysical, get toRaw() { return toRaw === undefined ? (toRaw = invert(toPhysical, block.format)) : toRaw } }
        of.set(k, conv)
      }
      return conv
    }
    bound.set(bin, at)
    return at
  }
  const equation = used.length === 1 ? used[0].equation : `${used.length} persamaan berbeda`
  return { conv: { equation, toPhysical: () => NaN, toRaw: null, bind, deps: [...new Set(deps)] }, problem }
}
