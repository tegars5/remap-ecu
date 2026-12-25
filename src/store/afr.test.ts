// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { readGrid } from '../core/table.ts'
import type { XdfDefinition, XdfTable } from '../core/types.ts'
import { analyzeAfr, classify, correctedValues, DEFAULT_AFR_OPTIONS, targetReader, tracerOf, type AfrOptions } from '../rt/afr.ts'
import { parseCsv, type Log } from '../rt/log.ts'
import { simMapsFrom } from '../rt/simMaps.ts'
import { EcuSimulator } from '../rt/simulator.ts'
import type { Tracer } from '../rt/tracing.ts'
import { emptySample, type Sample } from '../rt/types.ts'
import { buildBin, buildLog, buildXdf } from '../sample/buildSample.ts'
import { applyAfr, FIXED, isApplied, resolveAfr, runAfr, useAfr } from './afr.ts'
import { useProject } from './project.ts'

const opt = (o: Partial<AfrOptions> = {}): AfrOptions => ({ ...DEFAULT_AFR_OPTIONS, minHits: 1, ...o })
const row = (t: number, o: Partial<Sample> = {}): Sample => ({ ...emptySample(t), rpm: 3000, tps: 20, afr: 14, ect: 85, pulse: 3, ...o })
const steady = (n: number, o: Partial<Sample> = {}) => Array.from({ length: n }, (_, i) => row(i * 100, o))

describe('classify', () => {
  it('menolak data kosong dan mesin dingin', () => {
    expect(classify([row(0, { afr: null }), row(100, { tps: null }), row(200, { ect: null }), row(300, { ect: 60 }), row(400)], opt()))
      .toEqual(['noData', 'noData', 'noData', 'cold', 'used'])
    expect(classify([row(0, { ect: null }), row(100, { ect: 20 })], opt({ minEct: null }))).toEqual(['used', 'used'])
  })
  it('menolak transien TPS beserta jedanya', () => {
    const s = Array.from({ length: 12 }, (_, i) => row(i * 100, { tps: i < 3 ? 20 : 40 }))
    const v = classify(s, opt({ settleMs: 300 }))
    expect(v.slice(0, 3)).toEqual(['used', 'used', 'used'])
    expect(v.slice(3, 6)).toEqual(['transient', 'transient', 'transient'])
    expect(v.slice(6)).toEqual(Array(6).fill('used'))
    expect(classify(s, opt({ settleMs: 0 })).filter(x => x === 'transient')).toHaveLength(1)
  })
  it('perubahan gas pelan dan derau logger cepat bukan transien', () => {
    expect(new Set(classify(Array.from({ length: 50 }, (_, i) => row(i * 100, { tps: 20 + i })), opt()))).toEqual(new Set(['used']))
    expect(new Set(classify(Array.from({ length: 200 }, (_, i) => row(i * 5, { tps: 20 + (i % 2) * 0.5 })), opt()))).toEqual(new Set(['used']))
  })
  it('lompatan gas di log yang lambat tetap terdeteksi', () => {
    expect(classify([row(0, { tps: 10 }), row(4000, { tps: 80 })], opt())[1]).toBe('transient')
  })
  it('menolak fuel cut dari pulse atau AFR jenuh, beserta jeda pemulihannya', () => {
    for (const cut of [{ pulse: 0, afr: 15 }, { pulse: null, afr: 20 }]) {
      const s = steady(10).map((x, i) => (i === 2 ? { ...x, ...cut } : x))
      expect(classify(s, opt({ settleMs: 300 })).slice(1, 6)).toEqual(['used', 'cut', 'transient', 'transient', 'used'])
    }
  })
})

describe('analyzeAfr', () => {
  const hit = (n: number) => ({ lo: n, hi: n, frac: 0, nearest: n })
  const tracer: Tracer = { x: 'tps', y: 'rpm', at: s => ({ y: hit(s.rpm! >= 5000 ? 1 : 0), x: hit(0) }) }
  const run = (samples: Sample[], o = opt()) => analyzeAfr(samples, tracer, 2, 2, () => 12.5, o)

  it('menghitung rata-rata, jumlah sampel, dan koreksi per sel', () => {
    const { cells, counts } = run([...steady(2, { afr: 13 }), row(200, { afr: 13.25 }), row(300, { afr: 13.25 }), row(400, { rpm: 6000, afr: 12 })])
    expect(cells[0][0]).toMatchObject({ hits: 4, afr: 13.125, target: 12.5, clamped: false })
    expect(cells[0][0].percent).toBeCloseTo(5, 9)
    expect(cells[1][0].percent).toBeCloseTo(-4, 9)
    expect(cells[0][1]).toMatchObject({ hits: 0, percent: null, afr: NaN })
    expect(counts).toEqual({ used: 5, noData: 0, cold: 0, cut: 0, transient: 0 })
  })
  it('tidak mengusulkan koreksi bila sampel kurang', () => {
    expect(run(steady(4, { afr: 13 }), opt({ minHits: 5 })).cells[0][0]).toMatchObject({ hits: 4, percent: null, clamped: false })
    expect(run(steady(5, { afr: 13 }), opt({ minHits: 5 })).cells[0][0].percent).not.toBeNull()
  })
  it('membatasi koreksi ke dua arah', () => {
    expect(run(steady(3, { afr: 18 })).cells[0][0]).toMatchObject({ percent: 10, clamped: true })
    expect(run(steady(3, { afr: 10 }), opt({ maxPercent: 5 })).cells[0][0]).toMatchObject({ percent: -5, clamped: true })
  })
  it('nilai baru hanya untuk sel yang punya usulan', () => {
    const { cells } = run(steady(3, { afr: 13.125 }))
    const out = correctedValues([[2, 2], [2, 2]], cells)
    expect(out[0][0]).toBeCloseTo(2.1, 9)
    expect([out[0][1], ...out[1]]).toEqual([null, null, null])
  })
})

const p = () => useProject.getState()
const loadStock = () => {
  p().loadProject({ bin: buildBin('stock'), binName: 's', ref: buildBin('tuned'), refName: 't', xml: buildXdf(), xdfName: 'x' })
  p().dismiss()
  useAfr.setState({ fuelId: null, targetId: null, options: DEFAULT_AFR_OPTIONS, applied: null })
}
const setup = () => resolveAfr(p().def!, p().bin!, useAfr.getState())
const analyze = (log: Log) => runAfr(p().bin!, log, setup().fuel!, setup().target, useAfr.getState())
const demo = (name = 'demo.csv'): Log => ({ name, samples: parseCsv(buildLog()) })

describe('sample project', () => {
  beforeEach(loadStock)

  it('menebak tabel dan tidak pernah menawarkan tabel pengapian', () => {
    const s = setup()
    expect([s.fuel?.title, s.target?.title]).toEqual(['Fuel Map', 'AFR Target'])
    expect(s.fuels.map(t => t.title)).toEqual(['Fuel Map'])
    expect(resolveAfr(p().def!, p().bin!, { fuelId: null, targetId: FIXED }).target).toBeNull()
  })
  it('tabel target lambda dikonversi ke AFR', () => {
    const target = setup().target!
    const lambda: XdfTable = { ...target, conv: { ...target.conv, toPhysical: x => target.conv.toPhysical(x) / 14.7 } }
    const s = row(0, { rpm: 5200, tps: 47 })
    expect(targetReader(p().bin!, lambda)(s)).toBeCloseTo(targetReader(p().bin!, target)(s)!, 9)
  })
  it('menemukan kesalahan yang sengaja dibuat di map stock', () => {
    const { cells } = analyze(demo())
    // 5000 rpm/16% terlalu irit 7%, 10000 rpm/100% terlalu kaya 7%.
    expect(cells[7][5].percent).toBeCloseTo((1 / 0.93 - 1) * 100, 0)
    expect(cells[13][15].percent).toBeCloseTo((1 / 1.07 - 1) * 100, 0)
  })
  it('menerapkan koreksi mendekatkan AFR simulator ke target', () => {
    const def: XdfDefinition = p().def!
    const drive = () => {
      const sim = new EcuSimulator(3)
      const maps = simMapsFrom(def, p().bin!)
      const samples: Sample[] = []
      for (let i = 0; i < 6000; i++) {
        sim.mode = i % 2000 < 1400 ? 'street' : 'pull'
        samples.push(sim.step(50, maps))
      }
      return { name: 'sim', samples }
    }
    const error = (log: Log) => {
      const target = targetReader(p().bin!, setup().target!)
      const verdicts = classify(log.samples, DEFAULT_AFR_OPTIONS)
      const used = log.samples.filter((_, i) => verdicts[i] === 'used')
      return used.reduce((a, s) => a + Math.abs(s.afr! / target(s)! - 1), 0) / used.length
    }
    const first = drive()
    const before = error(first)
    applyAfr(first, setup().fuel!, analyze(first))
    const after = error(drive())
    expect(before).toBeGreaterThan(0.03)
    expect(after).toBeLessThan(before / 2)
  })
  it('satu langkah undo, dan log yang sama tidak bisa diterapkan dua kali', () => {
    const fuel = setup().fuel!
    const applied = (log: Log) => isApplied(useAfr.getState().applied, p().undoStack, log, fuel)
    const stock = p().bin!
    applyAfr(demo(), fuel, analyze(demo()))
    const corrected = p().bin!
    expect(p().undoStack).toHaveLength(1)
    expect(p().undoStack[0].label).toBe('Koreksi AFR: Fuel Map')
    expect(readGrid(corrected, fuel.block, fuel.conv)[7][5] / readGrid(stock, fuel.block, fuel.conv)[7][5]).toBeCloseTo(1.075, 2)

    // CSV yang sama dibuka ulang dengan nama lain tetap dikenali.
    expect(applied(demo('salinan.csv'))).toBe(true)
    applyAfr(demo('salinan.csv'), fuel, analyze(demo()))
    expect(p().bin).toBe(corrected)
    expect(p().toast?.kind).toBe('warn')

    const other = { name: 'baru', samples: demo().samples.slice(0, 700) }
    expect(applied(other)).toBe(false)
    p().undo()
    expect(p().bin).toEqual(stock)
    expect(applied(demo())).toBe(false)
    p().redo()
    expect(applied(demo())).toBe(true)
  })
  it('log tanpa data yang lolos filter tidak mengubah BIN', () => {
    const log = { name: 'dingin', samples: steady(50, { ect: 20 }) }
    const before = p().bin
    applyAfr(log, setup().fuel!, analyze(log))
    expect(p().bin).toBe(before)
    expect(useAfr.getState().applied).toBeNull()
  })
  it('tracer fuel map memakai RPM dan TPS', () => {
    expect(tracerOf(p().bin!, setup().fuel!)).toMatchObject({ x: 'tps', y: 'rpm' })
  })
})
