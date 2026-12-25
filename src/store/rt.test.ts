// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { XdfTable } from '../core/types.ts'
import { emptySample, type DataSource, type Sample } from '../rt/types.ts'
import { buildBin, buildLog, buildXdf } from '../sample/buildSample.ts'
import { useProject } from './project.ts'
import { currentSimMaps, hasUnsavedLog, recentSamples, useRt } from './rt.ts'

const s = () => useRt.getState()
class Fake implements DataSource {
  emit!: (s: Sample) => void
  end!: (r: string) => void
  stopped = false
  async start(emit: (s: Sample) => void, end: (r: string) => void) { this.emit = emit; this.end = end }
  async stop() { this.stopped = true }
}
const row = (t: number, rpm = 3000) => ({ ...emptySample(t), rpm })

beforeEach(async () => { vi.useFakeTimers(); await s().stop(); useRt.setState({ log: null, position: 0 }) })
afterEach(() => vi.useRealTimers())

it('live, rekam, lalu putar ulang', async () => {
  const src = new Fake()
  await s().startLive(() => src)
  src.emit(row(1000))
  s().startRecording()
  for (let i = 0; i < 20; i++) src.emit(row(2000 + i * 100, 3000 + i))
  s().stopRecording()
  expect(s().log!.samples).toHaveLength(20)
  expect(s().log!.samples[0].t).toBe(0)
  expect(s().status).toBe('live')

  s().play()
  expect(src.stopped).toBe(true)
  s().setSpeed(2)
  vi.advanceTimersByTime(500)
  expect(s().status).toBe('playback')
  expect(s().latest!.rpm).toBe(3010)
  vi.advanceTimersByTime(2000)
  expect(s().playing).toBe(false)
  expect(s().latest!.rpm).toBe(3019)
  s().seek(300)
  expect(s().latest!.rpm).toBe(3003)
  s().setSpeed(1)
})
it('buffer live hanya menyimpan 30 detik', async () => {
  const src = new Fake()
  await s().startLive(() => src)
  for (let t = 0; t <= 60_000; t += 1000) src.emit(row(t))
  expect(s().buffer[0].t).toBe(30_000)
  expect(recentSamples(s(), 5000)).toHaveLength(6)
})
it('sesi lama diabaikan dan koneksi putus mengembalikan ke idle', async () => {
  const a = new Fake()
  const b = new Fake()
  await s().startLive(() => a)
  await s().startLive(() => b)
  a.emit(row(0, 1))
  expect(s().latest).toBeNull()
  b.end('putus')
  expect(s().status).toBe('idle')
  expect(useProject.getState().toast?.text).toBe('putus')
})
it('gagal terhubung menutup sumber', async () => {
  const src = new Fake()
  src.start = () => Promise.reject(new Error('x'))
  await s().startLive(() => src)
  expect(src.stopped).toBe(true)
  expect(s().status).toBe('idle')
})
it('editan fuel map langsung dipakai simulator', () => {
  const p = useProject.getState()
  p.loadProject({ bin: buildBin('tuned'), binName: 't', ref: buildBin('stock'), refName: 's', xml: buildXdf(), xdfName: 'x' })
  const fuel = useProject.getState().def!.items.find(i => i.title === 'Fuel Map') as XdfTable
  expect(currentSimMaps().revLimit).toBe(11200)
  p.writeValues('Set', fuel, 6, 9, [[9]])
  expect(currentSimMaps().pulse(4000, 40)).toBeCloseTo(9, 5)
})
it('sample log bisa dibuka', () => {
  s().openCsv(buildLog(), 'demo-log.csv')
  expect(s().status).toBe('playback')
  expect(s().log!.samples).toHaveLength(750)
})

async function record(n: number) {
  const src = new Fake()
  await s().startLive(() => src)
  src.emit(row(0))
  s().startRecording()
  for (let i = 0; i < n; i++) src.emit(row(i * 100))
}
it('rekaman ditandai belum disimpan sampai diekspor atau diganti', async () => {
  await record(5)
  expect(hasUnsavedLog(s())).toBe(true)
  s().stopRecording()
  expect(hasUnsavedLog(s())).toBe(true)
  s().markLogSaved()
  expect(hasUnsavedLog(s())).toBe(false)
  await record(5)
  s().openCsv('time_s,rpm\n0,1\n1,2', 'lain.csv')
  expect(s().log!.name).toBe('lain.csv')
  expect(hasUnsavedLog(s())).toBe(false)
})
it('memutar log saat merekam memakai rekaman baru dan berhenti di ujungnya', async () => {
  s().openCsv('time_s,rpm\n0,1\n600,2', 'panjang.csv')
  await record(6)
  s().play()
  expect(s().log!.samples).toHaveLength(6)
  vi.advanceTimersByTime(1000)
  expect(s().playing).toBe(false)
})
