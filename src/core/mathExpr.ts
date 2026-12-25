import { rawRange } from './binary.ts'
import type { Conversion, DataFormat } from './types.ts'

type Fn = (x: number) => number

const FUNCS: Record<string, [arity: number, fn: (...a: number[]) => number]> = {
  ABS: [1, Math.abs], SQRT: [1, Math.sqrt], SQR: [1, Math.sqrt], EXP: [1, Math.exp],
  LN: [1, Math.log], LOG: [1, Math.log], LOG10: [1, Math.log10],
  SIN: [1, Math.sin], COS: [1, Math.cos], TAN: [1, Math.tan],
  INT: [1, Math.trunc], ROUND: [1, Math.round], FLOOR: [1, Math.floor], CEIL: [1, Math.ceil],
  POW: [2, Math.pow], MIN: [2, Math.min], MAX: [2, Math.max],
  IF: [3, (c, a, b) => (c !== 0 ? a : b)],
}

const BINARY: Record<string, [prec: number, fn: (a: number, b: number) => number]> = {
  '<': [1, (a, b) => +(a < b)], '>': [1, (a, b) => +(a > b)],
  '<=': [1, (a, b) => +(a <= b)], '>=': [1, (a, b) => +(a >= b)],
  '==': [1, (a, b) => +(a === b)], '!=': [1, (a, b) => +(a !== b)],
  '+': [2, (a, b) => a + b], '-': [2, (a, b) => a - b],
  '*': [3, (a, b) => a * b], '/': [3, (a, b) => a / b], '%': [3, (a, b) => a % b],
  '^': [5, Math.pow],
}
const UNARY_PREC = 4

function tokenize(src: string): string[] {
  const re = /\s*(0x[0-9a-f]+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-z_]\w*|<=|>=|==|!=|[-+*/%^(),<>])/iy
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

/** Kompilasi persamaan XDF satu variabel tanpa `eval`. */
export function compileExpr(src: string, variable = 'X'): Fn {
  const tokens = tokenize(src)
  let i = 0
  const expect = (t: string) => {
    if (tokens[i++] !== t) throw new SyntaxError(`Persamaan "${src}": diharapkan "${t}"`)
  }
  const primary = (): Fn => {
    const t = tokens[i++]
    if (t === undefined) throw new SyntaxError(`Persamaan "${src}" tidak lengkap`)
    if (t === '-') { const a = binary(UNARY_PREC); return x => -a(x) }
    if (t === '+') return binary(UNARY_PREC)
    if (t === '(') { const e = binary(0); expect(')'); return e }
    if (/^[\d.]/.test(t)) { const n = Number(t); return () => n }
    if (t.toUpperCase() === variable.toUpperCase()) return x => x
    const f = Object.hasOwn(FUNCS, t.toUpperCase()) ? FUNCS[t.toUpperCase()] : undefined
    if (!f) throw new SyntaxError(`Persamaan "${src}": "${t}" tidak didukung`)
    expect('(')
    const args = [binary(0)]
    while (tokens[i] === ',') { i++; args.push(binary(0)) }
    expect(')')
    if (args.length !== f[0]) throw new SyntaxError(`Fungsi ${t} butuh ${f[0]} argumen`)
    return x => f[1](...args.map(a => a(x)))
  }
  const binary = (minPrec: number): Fn => {
    let left = primary()
    for (;;) {
      const op = Object.hasOwn(BINARY, tokens[i] ?? '') ? BINARY[tokens[i]] : undefined
      if (!op || op[0] < minPrec) return left
      i++
      const right = binary(op[0] + 1)
      const l = left
      left = x => op[1](l(x), right(x))
    }
  }
  const fn = binary(0)
  if (i < tokens.length) throw new SyntaxError(`Persamaan "${src}": "${tokens[i]}" tidak terduga`)
  return fn
}

function probes(f: DataFormat): number[] {
  if (f.float) return [-1000, -1, 0, 0.5, 1, 2, 17, 1000]
  const [min, max] = rawRange(f)
  const n = f.bits === 8 ? 255 : 512
  return Array.from({ length: n + 1 }, (_, k) => Math.round(min + ((max - min) * k) / n))
}

export function makeConversion(equation: string, f: DataFormat, variable = 'X'): Conversion {
  const toPhysical = compileExpr(equation, variable)
  const [min, max] = rawRange(f)
  const finish = (raw: number) => Math.min(max, Math.max(min, f.float ? raw : Math.round(raw)))

  const b = toPhysical(0)
  const a = toPhysical(1) - b
  const linear = a !== 0 && probes(f).every(x => {
    const y = toPhysical(x)
    return Math.abs(y - (a * x + b)) <= 1e-7 * Math.max(Math.abs(a * x), Math.abs(b), Math.abs(a))
  })
  if (linear) return { equation, toPhysical, toRaw: v => finish((v - b) / a) }
  if (f.float || f.bits === 32) return { equation, toPhysical, toRaw: null }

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
  if (new Set(ys).size < 2) return { equation, toPhysical, toRaw: null }
  return {
    equation, toPhysical,
    toRaw: v => {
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
    },
  }
}
