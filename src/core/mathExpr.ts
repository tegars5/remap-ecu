import { rawRange } from './binary.ts'
import type { Conversion, DataFormat } from './types.ts'

const roundTo = (x: number, step: number) => Math.sign(x) * Math.round(Math.abs(x / step)) * Math.abs(step)

const FUNCS: Record<string, [arity: number, fn: (...a: number[]) => number]> = {
  ABS: [1, Math.abs], SQRT: [1, Math.sqrt], SQR: [1, Math.sqrt], EXP: [1, Math.exp],
  LN: [1, Math.log], LOG: [1, Math.log], LOG10: [1, Math.log10],
  SIN: [1, Math.sin], COS: [1, Math.cos], TAN: [1, Math.tan],
  INT: [1, Math.trunc], ROUND: [1, Math.round], FLOOR: [1, Math.floor], CEIL: [1, Math.ceil],
  POW: [2, Math.pow], MIN: [2, Math.min], MAX: [2, Math.max], MROUND: [2, roundTo],
}

/** Hasil logika. NaN (misalnya tautan di luar BIN) diteruskan agar tidak berubah menjadi angka yang tampak sah. */
const logic = (f: (a: number, b: number) => boolean) => (a: number, b: number) => (Number.isNaN(a) || Number.isNaN(b) ? NaN : +f(a, b))
const bits = (f: (a: number, b: number) => number) => (a: number, b: number) => {
  if (Number.isNaN(a) || Number.isNaN(b)) return NaN
  return a >= 0 && b >= 0 ? f(a, b) >>> 0 : f(a, b)
}

const BINARY: Record<string, [prec: number, fn: (a: number, b: number) => number]> = {
  '||': [1, logic((a, b) => a !== 0 || b !== 0)], '&&': [2, logic((a, b) => a !== 0 && b !== 0)],
  '|': [3, bits((a, b) => a | b)], '&': [4, bits((a, b) => a & b)],
  '==': [5, logic((a, b) => a === b)], '!=': [5, logic((a, b) => a !== b)],
  '<': [6, logic((a, b) => a < b)], '>': [6, logic((a, b) => a > b)],
  '<=': [6, logic((a, b) => a <= b)], '>=': [6, logic((a, b) => a >= b)],
  '<<': [7, (a, b) => Math.trunc(a) * 2 ** b], '>>': [7, (a, b) => Math.floor(a / 2 ** b)],
  '+': [8, (a, b) => a + b], '-': [8, (a, b) => a - b],
  '*': [9, (a, b) => a * b], '/': [9, (a, b) => a / b], '%': [9, (a, b) => a % b],
  '^': [11, Math.pow],
}
const UNARY_PREC = 10
const isCompare = (op?: string) => !!op && /^([<>]=?|[=!]=)$/.test(op)
const isBit = (op?: string) => op === '&' || op === '|'

function tokenize(src: string): string[] {
  const re = /\s*(0x[0-9a-f]+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-z_]\w*|<<|>>|<=|>=|==|!=|&&|\|\||[-+*/%^(),;<>&|])/iy
  const out: string[] = []
  const text = src.trimEnd()
  while (re.lastIndex < text.length) {
    const at = re.lastIndex
    const m = re.exec(text)
    if (!m) throw new SyntaxError(`Karakter tidak dikenal di posisi ${at + 1}: "${text.slice(at, at + 8)}"`)
    out.push(m[1])
  }
  return out
}

/** Hal di luar nilai raw sel yang boleh dibaca persamaan. Baris dan kolom mulai dari 0. */
export interface Env {
  row: number
  col: number
  /** Nilai variabel tertaut menurut nomor urutnya. */
  slot: (n: number) => number
  /** Nilai fisik sel lain di item yang sama. */
  cell: (row: number, col: number) => number
  /** Nilai fisik sel di item lain. */
  that: (id: number, row: number, col: number) => number
}

/** Nama variabel huruf besar: 'raw' = nilai raw sel ini, angka = nomor variabel tertaut. */
export type Names = Record<string, 'raw' | number>
export interface Shape { rows: number; cols: number }

type Eval = (raw: number, env: Env) => number
export interface Program {
  run: Eval
  usesRaw: boolean
  usesCell: boolean
  /** Hasil bergantung pada posisi sel. */
  positional: boolean
  slots: Set<number>
  /** ID item yang dibaca lewat THAT(). */
  refs: Set<number>
}

/** Kompilasi persamaan XDF tanpa `eval`. Tanpa `shape`, fungsi posisi sel ditolak. */
export function compile(src: string, names: Names, shape?: Shape): Program {
  const tokens = tokenize(src)
  const program = { usesRaw: false, usesCell: false, positional: false, slots: new Set<number>(), refs: new Set<number>() }
  /** `op` = operator terluar yang tidak berada dalam kurung. */
  type Node = { run: Eval; op?: string }
  let i = 0
  const fail = (why: string) => new SyntaxError(`Persamaan "${src.trim()}": ${why}`)
  const expect = (t: string) => {
    if (tokens[i++] !== t) throw fail(`diharapkan "${t}"`)
  }
  const separator = () => tokens[i] === ';' || tokens[i] === ','
  const position = (f: (env: Env) => number): Eval => { program.positional = true; return (_, env) => f(env) }

  /** Fungsi yang membaca posisi atau sel lain. */
  const contextual = (name: string, args: Node[], texts: string[][], s: Shape): Eval | undefined => {
    const want = (n: number) => { if (args.length !== n) throw fail(`fungsi ${name} butuh ${n} argumen`) }
    // Nilai sebelum konversi (TRUE) tidak pernah ditemukan di file nyata, jadi artinya tidak ditebak.
    const converted = () => {
      if (!/^(FALSE|0)$/i.test(texts.at(-1)!.join(''))) throw fail(`argumen terakhir ${name} harus FALSE`)
    }
    const line = s.rows === 1 || s.cols === 1
    switch (name) {
      case 'THIS': want(0); program.usesRaw = true; return raw => raw
      case 'ROW': want(0); return position(e => e.row)
      case 'COL': want(0); return position(e => e.col)
      case 'ROWS': want(0); return () => s.rows
      case 'COLS': want(0); return () => s.cols
      case 'INDEXES': want(0); return () => s.rows * s.cols
      case 'INDEX':
        want(0)
        if (!line) throw fail('INDEX hanya didukung untuk satu baris atau satu kolom')
        return position(e => e.row + e.col)
      case 'CELL': {
        program.usesCell = true
        if (args.length === 2 && line) {
          converted()
          const [at] = args
          return (raw, e) => { const k = at.run(raw, e); return s.cols === 1 ? e.cell(k, 0) : e.cell(0, k) }
        }
        want(3)
        converted()
        const [r, c] = args
        return (raw, e) => e.cell(r.run(raw, e), c.run(raw, e))
      }
      case 'THAT': {
        want(4)
        converted()
        const id = Number(texts[0].join(''))
        if (!Number.isInteger(id)) throw fail('ID item pada THAT harus angka tetap')
        program.refs.add(id)
        const [, r, c] = args
        return (raw, e) => e.that(id, r.run(raw, e), c.run(raw, e))
      }
    }
  }
  const call = (t: string): Eval => {
    const name = t.toUpperCase()
    const known = Object.hasOwn(FUNCS, name) || /^(IF|THIS|ROWS?|COLS?|INDEX(ES)?|CELL|THAT)$/.test(name)
    if (!known) throw fail(`"${t}" tidak didukung`)
    expect('(')
    const args: Node[] = []
    const texts: string[][] = []
    if (tokens[i] !== ')') {
      for (;;) {
        const start = i
        // TRUE/FALSE hanya dikenal sebagai argumen penuh.
        if (/^(TRUE|FALSE)$/i.test(tokens[i] ?? '')) { const v = +/^t/i.test(tokens[i++]); args.push({ run: () => v }) } else args.push(binary(0))
        texts.push(tokens.slice(start, i))
        if (!separator()) break
        i++
      }
    }
    expect(')')
    if (name === 'IF') {
      if (args.length !== 3) throw fail('fungsi IF butuh 3 argumen')
      const [test, yes, no] = args
      return (raw, env) => {
        const v = test.run(raw, env)
        return Number.isNaN(v) ? NaN : (v !== 0 ? yes : no).run(raw, env)
      }
    }
    if (!Object.hasOwn(FUNCS, name)) {
      const f = shape && contextual(name, args, texts, shape)
      if (!f) throw fail(`"${t}" tidak didukung di sini`)
      return f
    }
    const [arity, f] = FUNCS[name]
    if (args.length !== arity) throw fail(`fungsi ${t} butuh ${arity} argumen`)
    const [a, b] = args
    return arity === 1 ? (raw, env) => f(a.run(raw, env)) : (raw, env) => f(a.run(raw, env), b.run(raw, env))
  }
  const primary = (): Node => {
    const t = tokens[i++]
    if (t === undefined) throw fail('tidak lengkap')
    if (t === '-') { const a = binary(UNARY_PREC); return { run: (raw, env) => -a.run(raw, env) } }
    if (t === '+') return binary(UNARY_PREC)
    if (t === '(') { const e = binary(0); expect(')'); return { run: e.run } }
    if (/^[\d.]/.test(t)) { const n = Number(t); return { run: () => n } }
    const variable = Object.hasOwn(names, t.toUpperCase()) ? names[t.toUpperCase()] : undefined
    if (variable === 'raw') { program.usesRaw = true; return { run: raw => raw } }
    if (variable !== undefined) { program.slots.add(variable); return { run: (_, env) => env.slot(variable) } }
    return { run: call(t) }
  }
  const binary = (minPrec: number): Node => {
    let left = primary()
    for (;;) {
      const op = tokens[i] ?? ''
      const def = Object.hasOwn(BINARY, op) ? BINARY[op] : undefined
      if (!def || def[0] < minPrec) return left
      i++
      const right = binary(def[0] + 1)
      // Urutan & | terhadap perbandingan berbeda antarbahasa, jadi tanpa kurung artinya tidak pasti.
      if ([left.op, right.op].some(o => (isBit(op) && isCompare(o)) || (isCompare(op) && isBit(o)))) {
        throw fail('campuran operator bit dan perbandingan butuh tanda kurung')
      }
      const l = left.run
      const r = right.run
      const f = def[1]
      left = { run: (raw, env) => f(l(raw, env), r(raw, env)), op }
    }
  }
  const { run } = binary(0)
  if (i < tokens.length) throw fail(`"${tokens[i]}" tidak terduga`)
  return { ...program, run }
}

const NOWHERE: Env = { row: 0, col: 0, slot: () => NaN, cell: () => NaN, that: () => NaN }

/** Kompilasi persamaan satu variabel. */
export function compileExpr(src: string, variable = 'X'): (x: number) => number {
  const { run } = compile(src, { [variable.toUpperCase()]: 'raw' })
  return x => run(x, NOWHERE)
}

function probes(f: DataFormat): number[] {
  if (f.float) return [-1000, -1, 0, 0.5, 1, 2, 17, 1000]
  const [min, max] = rawRange(f)
  const n = f.bits === 8 ? 255 : 512
  return Array.from({ length: n + 1 }, (_, k) => Math.round(min + ((max - min) * k) / n))
}

export function makeConversion(equation: string, f: DataFormat, variable = 'X'): Conversion {
  return remember(JSON.stringify([equation, variable, f.bits, f.signed, f.float]), () => {
    const toPhysical = compileExpr(equation, variable)
    return { equation, toPhysical, toRaw: invert(toPhysical, f) }
  })
}

const known = new Map<string, Conversion>()
/** Ribuan item biasanya hanya memakai puluhan persamaan, dan mencari kebalikannya mahal. */
export function remember(key: string, make: () => Conversion): Conversion {
  let conv = known.get(key)
  if (!conv) {
    conv = make()
    if (known.size >= 500) known.clear()
    known.set(key, conv)
  }
  return conv
}

/** Kebalikan dari `toPhysical`, atau null jika tidak bisa dibalik. */
export function invert(toPhysical: (raw: number) => number, f: DataFormat): Conversion['toRaw'] {
  const [min, max] = rawRange(f)
  const finish = (raw: number) => Math.min(max, Math.max(min, f.float ? raw : Math.round(raw)))

  const b = toPhysical(0)
  const a = toPhysical(1) - b
  const linear = a !== 0 && probes(f).every(x => {
    const y = toPhysical(x)
    return Math.abs(y - (a * x + b)) <= 1e-7 * Math.max(Math.abs(a * x), Math.abs(b), Math.abs(a))
  })
  if (linear) return v => finish((v - b) / a)
  if (f.float || f.bits === 32) return null

  // Nonlinear 8/16-bit: cari raw dengan hasil terdekat dari semua kemungkinan.
  let sorted: { raw: number; y: number }[] | null = null
  const table = () => {
    if (!sorted) {
      sorted = []
      for (let raw = min; raw <= max; raw++) {
        const y = toPhysical(raw)
        if (Number.isFinite(y)) sorted.push({ raw, y })
      }
      sorted.sort((p, q) => p.y - q.y)
    }
    return sorted
  }
  const ys = probes(f).map(toPhysical).filter(Number.isFinite)
  if (new Set(ys).size < 2) return null
  return v => {
    const t = table()
    let lo = 0
    let hi = t.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (t[mid].y < v) lo = mid + 1
      else hi = mid
    }
    const prev = t[Math.max(0, lo - 1)]
    return Math.abs(prev.y - v) < Math.abs(t[lo].y - v) ? prev.raw : t[lo].raw
  }
}
