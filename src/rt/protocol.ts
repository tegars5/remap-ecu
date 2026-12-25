import { emptySample, type ChannelKey, type Sample } from './types.ts'

const ALIASES: Record<string, ChannelKey | 'lambda'> = {
  rpm: 'rpm', enginespeed: 'rpm', tps: 'tps', throttle: 'tps', throttleposition: 'tps',
  afr: 'afr', lambda: 'lambda', ect: 'ect', clt: 'ect', coolant: 'ect', coolanttemp: 'ect', temp: 'ect',
  volt: 'volt', vbat: 'volt', batt: 'volt', battery: 'volt', pulse: 'pulse', pw: 'pulse', inj: 'pulse',
  ign: 'ign', ignition: 'ign', adv: 'ign', advance: 'ign', timing: 'ign',
}

/** "Throttle Position (%)" dan "tps_pct" harus cocok, jadi satuan dan tanda baca dibuang. */
export const channelByName = (name: string) => {
  const base = name.toLowerCase().replace(/[([].*$/, '').replace(/_(pct|c|v|ms|deg)$/, '').replace(/[^a-z]/g, '')
  return Object.hasOwn(ALIASES, base) ? ALIASES[base] : undefined
}

export function setChannel(s: Sample, name: string, value: number): boolean {
  const key = channelByName(name)
  if (!key || !Number.isFinite(value)) return false
  if (key === 'lambda') s.afr = value * 14.7
  else s[key] = value
  return true
}

/**
 * Parser stream teks, satu baris per sampel:
 * JSON `{"rpm":3000}`, pasangan `rpm=3000,tps=12`, atau CSV dengan baris header (bawaan: rpm,tps,afr,ect).
 */
export class LineParser {
  private columns = ['rpm', 'tps', 'afr', 'ect']

  parse(line: string, t: number): Sample | null {
    const text = line.trim()
    if (!text) return null
    const s = emptySample(t)
    let hits = 0
    if (text.startsWith('{')) {
      try {
        for (const [k, v] of Object.entries(JSON.parse(text) as object)) if (v !== null && setChannel(s, k, Number(v))) hits++
      } catch { return null }
      return hits ? s : null
    }
    const parts = text.split(/[,;\t]/).map(p => p.trim())
    if (/[:=]/.test(text)) {
      for (const p of parts) {
        const m = /^([^:=]+)[:=]\s*(-?[\d.]+)/.exec(p)
        if (m && setChannel(s, m[1], Number(m[2]))) hits++
      }
      return hits ? s : null
    }
    if (parts.some(p => /[a-z]/i.test(p))) {
      if (parts.some(channelByName)) this.columns = parts
      return null
    }
    parts.forEach((p, i) => { if (p && this.columns[i] && setChannel(s, this.columns[i], Number(p))) hits++ })
    return hits ? s : null
  }
}

export interface ObdPid { pid: string; channel: ChannelKey; bytes: number; decode: (b: number[]) => number }

export const OBD_PIDS: ObdPid[] = [
  { pid: '0C', channel: 'rpm', bytes: 2, decode: ([a, b]) => (a * 256 + b) / 4 },
  { pid: '11', channel: 'tps', bytes: 1, decode: ([a]) => (a * 100) / 255 },
  { pid: '05', channel: 'ect', bytes: 1, decode: ([a]) => a - 40 },
  { pid: '42', channel: 'volt', bytes: 2, decode: ([a, b]) => (a * 256 + b) / 1000 },
  { pid: '0E', channel: 'ign', bytes: 1, decode: ([a]) => a / 2 - 64 },
  // Rasio terukur dari sensor wideband; PID 44 sengaja tidak dipakai karena hanya nilai perintah.
  { pid: '34', channel: 'afr', bytes: 4, decode: ([a, b]) => ((a * 256 + b) * 2 / 65536) * 14.7 },
]

/** Decode jawaban ELM327 mode 01. null jika tidak ada data untuk PID ini. */
export function decodeObd(response: string, p: ObdPid): number | null {
  for (const line of response.split(/[\r\n>]+/)) {
    const h = line.replace(/\s/g, '').toUpperCase()
    const at = h.indexOf(`41${p.pid}`)
    if (at < 0 || !/^[0-9A-F]+$/.test(h)) continue
    const data = h.slice(at + 4, at + 4 + p.bytes * 2)
    if (data.length === p.bytes * 2) return p.decode(data.match(/../g)!.map(x => parseInt(x, 16)))
  }
  return null
}
