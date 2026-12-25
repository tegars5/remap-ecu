import { channelByName, setChannel } from './protocol.ts'
import { CHANNELS, emptySample, type ChannelKey, type Sample } from './types.ts'

export interface Log { name: string; samples: Sample[] }

export const logDuration = (l: Log) => l.samples.at(-1)?.t ?? 0

/** Geser waktu sehingga sampel pertama berada di t=0. */
export const rebase = (samples: Sample[]): Sample[] => samples.map(s => ({ ...s, t: s.t - samples[0].t }))

export function toCsv(samples: Sample[]): string {
  const head = ['time_s', ...CHANNELS.map(c => c.key)].join(',')
  return `${[head, ...samples.map(s => [(s.t / 1000).toFixed(3), ...CHANNELS.map(c => s[c.key] ?? '')].join(','))].join('\n')}\n`
}

export function parseCsv(text: string): Sample[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim())
  const delimiter = [';', '\t', ','].find(d => lines[0]?.includes(d)) ?? ','
  const split = (l: string) => l.split(delimiter).map(c => c.trim().replace(/^"|"$/g, ''))
  const columns = split(lines[0] ?? '')
  const timeAt = columns.findIndex(c => /^(time|timestamp|waktu|t)\b|^time_/i.test(c))
  if (timeAt < 0) throw new Error('kolom waktu (time_s atau time_ms) tidak ditemukan')
  if (!columns.some(channelByName)) throw new Error('tidak ada kolom yang dikenal (rpm, tps, afr, ect, …)')
  const scale = /ms|milli/i.test(columns[timeAt]) ? 1 : 1000
  const number = (c: string | undefined) => (!c ? NaN : Number(delimiter === ',' ? c : c.replace(',', '.')))

  const out: Sample[] = []
  for (const line of lines.slice(1)) {
    const cells = split(line)
    const t = Math.round(number(cells[timeAt]) * scale * 1000) / 1000
    if (!Number.isFinite(t)) continue
    const s = emptySample(t)
    columns.forEach((c, i) => { if (i !== timeAt) setChannel(s, c, number(cells[i])) })
    out.push(s)
  }
  if (!out.length) throw new Error('log tidak berisi data')
  return rebase(out.sort((a, b) => a.t - b.t))
}

/** Indeks sampel terakhir dengan t <= waktu. */
export function indexAt(samples: Sample[], t: number): number {
  let lo = 0
  let hi = samples.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (samples[mid].t <= t) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Paling banyak `count` sampel terakhir dengan t <= waktu; `samples` terurut. */
export function samplesUntil(samples: Sample[], t: number, count: number): Sample[] {
  const end = samples.length && samples[0].t <= t ? indexAt(samples, t) + 1 : 0
  return samples.slice(Math.max(0, end - count), end)
}

/** Titik grafik: min dan max per ember supaya lonjakan pendek tetap terlihat. */
export function decimate(samples: Sample[], key: ChannelKey, buckets: number): { t: number; v: number }[] {
  const pts = samples.flatMap(s => (s[key] === null ? [] : [{ t: s.t, v: s[key]! }]))
  if (pts.length <= buckets * 2) return pts
  const out: { t: number; v: number }[] = []
  for (let b = 0; b < buckets; b++) {
    const part = pts.slice(Math.floor((b * pts.length) / buckets), Math.floor(((b + 1) * pts.length) / buckets))
    let lo = part[0]
    let hi = part[0]
    for (const p of part) { if (p.v < lo.v) lo = p; if (p.v > hi.v) hi = p }
    out.push(...(lo.t < hi.t ? [lo, hi] : lo === hi ? [lo] : [hi, lo]))
  }
  return out
}

export type Alert = { channel: ChannelKey; level: 'warn' | 'bad'; text: string }

export function alertsFor(s: Sample, revLimit: number): Alert[] {
  const out: Alert[] = []
  if (s.rpm !== null && s.rpm >= revLimit - 300) out.push({ channel: 'rpm', level: 'bad', text: 'Limiter' })
  if (s.ect !== null && s.ect >= 110) out.push({ channel: 'ect', level: 'bad', text: 'Overheat' })
  else if (s.ect !== null && s.ect >= 103) out.push({ channel: 'ect', level: 'warn', text: 'Panas' })
  if (s.afr !== null && s.tps !== null && s.tps >= 60) {
    if (s.afr > 13.6) out.push({ channel: 'afr', level: 'bad', text: 'Terlalu irit' })
    else if (s.afr < 11.5) out.push({ channel: 'afr', level: 'warn', text: 'Terlalu kaya' })
  }
  return out
}
