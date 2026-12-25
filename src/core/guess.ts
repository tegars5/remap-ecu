import { readRaw } from './binary.ts'
import type { DataFormat } from './types.ts'
import { emptyDraft, type ItemDraft } from './xdfWrite.ts'

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length

/** Rata-rata lompatan antarnilai berjarak `step`, relatif terhadap sebaran nilainya. Data kalibrasi biasanya kecil. */
function roughness(v: number[], step = 1): number {
  const m = mean(v)
  const spread = mean(v.map(x => Math.abs(x - m)))
  return spread ? mean(v.slice(step).map((x, i) => Math.abs(x - v[i]))) / spread : 0
}

/** Lebar kolom yang membuat baris bertetangga paling mirip. */
function guessCols(v: number[]): number {
  const n = v.length
  if (n < 32) return n
  const widths = Array.from({ length: 62 }, (_, k) => k + 3).filter(w => n % w === 0 && n / w >= 3 && n / w <= 64)
  if (!widths.length) return n
  // Datar atau acak: tidak ada petunjuk, jadi pilih yang paling persegi.
  const shape = (w: number) => Math.abs(Math.log(w * w / n))
  const scores = widths.map(w => ({ w, s: roughness(v, w) + 0.02 * shape(w) }))
  return scores.reduce((a, b) => (b.s < a.s ? b : a)).w
}

/** Tebakan definisi untuk byte yang dipilih. Hanya titik awal; pengguna memeriksanya lewat preview. */
export function guessDraft(bin: Uint8Array, start: number, length: number, lsbFirst = false): ItemDraft {
  const format = (bits: 8 | 16 | 32, lsb = lsbFirst): DataFormat => ({ bits, signed: false, lsbFirst: bits > 8 && lsb, float: false })
  const draft = (f: DataFormat, over: Partial<ItemDraft> = {}) => emptyDraft({ address: start, ...f, ...over })
  if (length === 1 || length === 2 || length === 4) return draft(format((length * 8) as 8 | 16 | 32))

  const read = (f: DataFormat) => Array.from({ length: length / (f.bits / 8) }, (_, i) => readRaw(bin, start + i * (f.bits / 8), f))
  const options = [format(8)]
  if (length % 2 === 0) options.push(format(16, lsbFirst), format(16, !lsbFirst))
  // 16-bit yang salah baca selalu tampak kasar, jadi yang paling halus adalah tebakan terbaik. Seri dimenangkan yang pertama.
  const scored = options.map(f => { const values = read(f); return { f, values, s: roughness(values) } })
  const best = scored.reduce((a, b) => (b.s < a.s * 0.8 ? b : a))
  const cols = guessCols(best.values)
  return draft(best.f, { kind: 'table', rows: best.values.length / cols, cols })
}
