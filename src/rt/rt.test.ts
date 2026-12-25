import { describe, expect, it, vi } from 'vitest'
import type { XdfAxis } from '../core/types.ts'
import { alertsFor, decimate, indexAt, parseCsv, samplesUntil, toCsv } from './log.ts'
import { decodeObd, LineParser, OBD_PIDS } from './protocol.ts'
import { ElmSource, StreamSource, type ByteLink } from './serial.ts'
import { DEFAULT_MAPS, EcuSimulator } from './simulator.ts'
import { bilinear, channelForAxis, locate, makeTracer } from './tracing.ts'
import { emptySample, type Sample } from './types.ts'

const axis = (label: string, units: string): XdfAxis => ({ label, units, decimals: 0, count: 3 })

describe('tracing', () => {
  it('menemukan posisi di axis naik, turun, dan di luar rentang', () => {
    expect(locate([0, 10, 20], 14)).toEqual({ lo: 1, hi: 2, frac: 0.4, nearest: 1 })
    expect(locate([20, 10, 0], 14)).toEqual({ lo: 0, hi: 1, frac: 0.6, nearest: 1 })
    expect(locate([0, 10, 20], 99)!.nearest).toBe(2)
    expect(locate([0, 10, 20], -5)!.nearest).toBe(0)
    expect(locate([0, 10, 5], 3)).toBeNull()
    expect(locate([0, 10], null)).toBeNull()
  })
  it('interpolasi bilinear', () => {
    expect(bilinear([[0, 10], [20, 30]], locate([0, 1], 0.5)!, locate([0, 1], 0.5)!)).toBe(15)
  })
  it('memilih kanal dari axis', () => {
    expect(channelForAxis(axis('Engine Speed', 'RPM'))).toBe('rpm')
    expect(channelForAxis(axis('Throttle', '%'))).toBe('tps')
    expect(channelForAxis(axis('Coolant Temp', 'degC'))).toBe('ect')
    expect(channelForAxis(axis('Intake Air Temp', 'degC'))).toBeNull()
    expect(channelForAxis(axis('Load', 'kPa'))).toBeNull()
  })
  it('tracer butuh kanal untuk setiap axis', () => {
    expect(makeTracer(axis('MAP', 'kPa'), axis('', 'RPM'), [0, 1], [0, 1])).toBeNull()
    const t = makeTracer(axis('TPS', '%'), axis('', 'RPM'), [0, 50, 100], [1000, 5000])!
    const p = t.at({ ...emptySample(0), rpm: 4900, tps: 60 })!
    expect([p.y.nearest, p.x.nearest]).toEqual([1, 1])
    expect(t.at({ ...emptySample(0), rpm: 4900 })).toBeNull()
  })
})

describe('simulator', () => {
  const run = (mode: 'pull' | 'idle' | 'manual', n: number, maps = DEFAULT_MAPS, tps = 0) => {
    const sim = new EcuSimulator(7)
    sim.mode = mode
    sim.manualTps = tps
    return Array.from({ length: n }, () => sim.step(50, maps))
  }
  it('deterministik dan dalam rentang wajar', () => {
    const a = run('pull', 2000)
    expect(a).toEqual(run('pull', 2000))
    for (const s of a) {
      expect(s.rpm).toBeGreaterThanOrEqual(600)
      expect(s.rpm).toBeLessThan(DEFAULT_MAPS.revLimit + 600)
      expect(s.afr).toBeGreaterThanOrEqual(10)
      expect(s.ect).toBeLessThan(125)
    }
    expect(Math.max(...a.map(s => s.rpm!))).toBeGreaterThan(10000)
    expect(Math.min(...a.map(s => s.rpm!))).toBeLessThan(3200)
  })
  it('langsam stabil di sekitar target', () => {
    expect(Math.abs(run('idle', 400).at(-1)!.rpm! - DEFAULT_MAPS.idle)).toBeLessThan(150)
  })
  it('menambah bahan bakar 10% menurunkan AFR sekitar 10%', () => {
    const rich = { ...DEFAULT_MAPS, pulse: (r: number, t: number) => DEFAULT_MAPS.pulse(r, t) * 1.1 }
    const mean = (s: Sample[]) => s.slice(-100).reduce((n, x) => n + x.afr!, 0) / 100
    const ratio = mean(run('manual', 400, DEFAULT_MAPS, 40)) / mean(run('manual', 400, rich, 40))
    expect(ratio).toBeCloseTo(1.1, 1)
  })
})

describe('protocol', () => {
  it('membaca JSON, pasangan, dan CSV', () => {
    const p = new LineParser()
    expect(p.parse('{"RPM":3000,"lambda":1}', 5)).toMatchObject({ t: 5, rpm: 3000, afr: 14.7, tps: null })
    expect(p.parse('rpm=3000, tps:12.5, xyz=1', 0)).toMatchObject({ rpm: 3000, tps: 12.5 })
    expect(p.parse('4000,20,13.1,85', 0)).toMatchObject({ rpm: 4000, tps: 20, afr: 13.1, ect: 85 })
    expect(p.parse('TPS,RPM', 0)).toBeNull()
    expect(p.parse('20,4000', 0)).toMatchObject({ rpm: 4000, tps: 20 })
    for (const bad of ['', '{oops', 'hello', 'a=b']) expect(p.parse(bad, 0)).toBeNull()
  })
  it('decode PID OBD-II', () => {
    const pid = (c: string) => OBD_PIDS.find(p => p.channel === c)!
    expect(decodeObd('41 0C 1A F8\r\r>', pid('rpm'))).toBe(1726)
    expect(decodeObd('SEARCHING...\r41057B\r>', pid('ect'))).toBe(83)
    expect(decodeObd('NO DATA\r>', pid('rpm'))).toBeNull()
    expect(decodeObd('410C1A\r>', pid('rpm'))).toBeNull()
    expect(decodeObd('413480007FFF\r>', pid('afr'))).toBeCloseTo(14.7, 3)
  })
})

/** Link palsu: `reply` menjawab setiap tulisan. */
function fakeLink(reply: (cmd: string) => string | null) {
  const queue: (string | null)[] = []
  let waiter: ((v: string | null) => void) | null = null
  const push = (v: string | null) => { if (waiter) { waiter(v); waiter = null } else queue.push(v) }
  const link: ByteLink = {
    read: () => (queue.length ? Promise.resolve(queue.shift()!) : new Promise(r => { waiter = r })),
    write: async t => { const r = reply(t.trim()); if (r !== null) push(r) },
    close: async () => push(null),
  }
  return { link, push }
}

describe('serial', () => {
  it('StreamSource menyambung baris yang terpotong dan melaporkan putus', async () => {
    const { link, push } = fakeLink(() => null)
    const got: Sample[] = []
    const end = vi.fn()
    await new StreamSource(link).start(s => got.push(s), end)
    push('rpm=30'); push('00,tps=5\r\nrpm=31'); push('00\n'); push(null)
    await vi.waitFor(() => expect(end).toHaveBeenCalled())
    expect(got.map(s => s.rpm)).toEqual([3000, 3100])
  })
  it('ElmSource hanya meminta PID yang didukung', async () => {
    const asked: string[] = []
    const answers: Record<string, string> = { '010C': '410C1AF8\r\r>', '0111': '411180\r\r>' }
    const { link } = fakeLink(c => { asked.push(c); return c.startsWith('AT') ? 'OK\r\r>' : answers[c] ?? 'NO DATA\r\r>' })
    const src = new ElmSource(link, 200)
    const got: Sample[] = []
    await src.start(s => { got.push(s); if (got.length === 3) void src.stop() }, () => {})
    await vi.waitFor(() => expect(got.length).toBeGreaterThanOrEqual(3))
    expect(got[0]).toMatchObject({ rpm: 1726, afr: null, ect: null })
    expect(got[0].tps).toBeCloseTo(50.2, 1)
    expect(asked.filter(c => c === '0105')).toHaveLength(1)
  })
  it('ElmSource gagal jelas jika adapter diam atau tanpa RPM', async () => {
    await expect(new ElmSource(fakeLink(() => null).link, 20).start(() => {}, () => {})).rejects.toThrow(/ATZ/)
    await expect(new ElmSource(fakeLink(() => 'NO DATA\r>').link, 20).start(() => {}, () => {})).rejects.toThrow(/RPM/)
  })
})

describe('log', () => {
  const samples = Array.from({ length: 1000 }, (_, i) => ({ ...emptySample(i * 100), rpm: i === 500 ? 9999 : 3000, tps: i % 100 }))
  it('CSV bolak-balik tanpa kehilangan data', () => expect(parseCsv(toCsv(samples))).toEqual(samples))
  it('menerima titik koma, koma desimal, dan nama kolom lain', () => {
    const got = parseCsv('Time (ms);Engine Speed (rpm);Throttle (%)\r\n1000;3000;12,5\r\n1100;;13\r\n')
    expect(got).toEqual([{ ...emptySample(0), rpm: 3000, tps: 12.5 }, { ...emptySample(100), tps: 13 }])
  })
  it('menolak CSV tanpa waktu, kanal, atau data', () => {
    for (const bad of ['', 'rpm,tps\n1,2', 'time_s,foo\n1,2', 'time_s,rpm\n']) expect(() => parseCsv(bad)).toThrow()
  })
  it('indexAt memilih sampel terakhir yang sudah lewat', () => {
    expect([-5, 0, 99, 100, 1e9].map(t => indexAt(samples, t))).toEqual([0, 0, 0, 1, 999])
  })
  it('decimate mempertahankan lonjakan', () => {
    const d = decimate(samples, 'rpm', 50)
    expect(d.length).toBeLessThanOrEqual(100)
    expect(Math.max(...d.map(p => p.v))).toBe(9999)
  })
  it('peringatan AFR hanya berlaku saat beban tinggi', () => {
    const s = { ...emptySample(0), rpm: 5000, tps: 80, afr: 14.7, ect: 90 }
    expect(alertsFor(s, 10500).map(a => a.text)).toEqual(['Terlalu irit'])
    expect(alertsFor({ ...s, tps: 20 }, 10500)).toEqual([])
    expect(alertsFor({ ...s, rpm: 10400, afr: 12.8, ect: 112 }, 10500).map(a => a.channel)).toEqual(['rpm', 'ect'])
  })
})
it('samplesUntil mengambil sampel terakhir sampai posisi playback', () => {
  const list = Array.from({ length: 50 }, (_, i) => emptySample(i * 100))
  for (const t of [0, 50, 100, 2345, 9999]) {
    expect(samplesUntil(list, t, 10)).toEqual(list.filter(x => x.t <= t).slice(-10))
  }
  expect(samplesUntil([], 0, 10)).toEqual([])
})
