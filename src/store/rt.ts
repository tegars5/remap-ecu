import { create } from 'zustand'
import { indexAt, logDuration, parseCsv, rebase, type Log } from '../rt/log.ts'
import { simMapsFrom } from '../rt/simMaps.ts'
import { DEFAULT_MAPS, EcuSimulator, SimulatorSource, type SimMaps, type SimMode } from '../rt/simulator.ts'
import type { DataSource, Sample } from '../rt/types.ts'
import { useProject } from './project.ts'

export type Status = 'idle' | 'connecting' | 'live' | 'playback'
export const LIVE_WINDOW_MS = 30_000
const MAX_RECORD = 200_000

interface RtState {
  status: Status
  latest: Sample | null
  /** Data live 30 detik terakhir. */
  buffer: Sample[]
  recording: boolean
  recordedCount: number
  log: Log | null
  /** Log berasal dari rekaman yang belum diekspor. */
  logUnsaved: boolean
  playing: boolean
  speed: number
  position: number
  tracing: boolean
  simMode: SimMode
  manualTps: number

  startLive: (make: () => DataSource | Promise<DataSource>) => Promise<void>
  startSimulator: () => Promise<void>
  stop: () => Promise<void>
  startRecording: () => void
  stopRecording: () => void
  markLogSaved: () => void
  loadLog: (log: Log) => void
  openCsv: (text: string, name: string) => void
  play: () => void
  pause: () => void
  seek: (t: number) => void
  setSpeed: (speed: number) => void
  setTracing: (on: boolean) => void
  setSimMode: (m: SimMode) => void
  setManualTps: (v: number) => void
}

const sim = new EcuSimulator(Date.now() >>> 0)
let source: DataSource | null = null
/** Naik setiap kali sesi berganti; data dari sesi lama diabaikan. */
let session = 0
let recorded: Sample[] = []
let ticker: ReturnType<typeof setInterval> | undefined

let mapsKey: Uint8Array | null = null
let mapsCache: SimMaps = DEFAULT_MAPS
export function currentSimMaps(): SimMaps {
  const { bin, def, isSample } = useProject.getState()
  if (!isSample || !bin || !def) return DEFAULT_MAPS
  if (bin !== mapsKey) {
    mapsKey = bin
    mapsCache = simMapsFrom(def, bin)
  }
  return mapsCache
}

export const useRt = create<RtState>()((set, get) => ({
  status: 'idle', latest: null, buffer: [], recording: false, recordedCount: 0,
  log: null, logUnsaved: false, playing: false, speed: 1, position: 0, tracing: true, simMode: 'street', manualTps: 20,

  startLive: async make => {
    await get().stop()
    const id = ++session
    set({ status: 'connecting' })
    let next: DataSource | null = null
    try {
      next = await make()
      if (id !== session) return void (await next.stop())
      source = next
      await next.start(s => {
        if (id !== session) return
        const { buffer, recording } = get()
        const from = buffer.findIndex(b => b.t >= s.t - LIVE_WINDOW_MS)
        if (recording) recorded.push(s)
        set({
          status: 'live', latest: s, recordedCount: recorded.length,
          buffer: [...(from > 0 ? buffer.slice(from) : from < 0 ? [] : buffer), s],
        })
        if (recording && recorded.length >= MAX_RECORD) {
          get().stopRecording()
          useProject.getState().notify('warn', `Rekaman dihentikan otomatis di ${MAX_RECORD} sampel`)
        }
      }, reason => {
        if (id !== session) return
        useProject.getState().notify('error', reason)
        void get().stop()
      })
      if (id === session) set({ status: 'live', buffer: [], latest: null })
    } catch (e) {
      if (next) await next.stop().catch(() => {})
      if (id !== session) return
      source = null
      set({ status: 'idle' })
      // Pengguna menutup dialog pemilihan port.
      if ((e as Error).name !== 'NotFoundError') useProject.getState().notify('error', `Gagal terhubung: ${(e as Error).message}`)
    }
  },
  startSimulator: () => {
    sim.mode = get().simMode
    sim.manualTps = get().manualTps
    return get().startLive(() => new SimulatorSource(sim, currentSimMaps))
  },
  stop: async () => {
    session++
    get().pause()
    if (get().recording) get().stopRecording()
    const s = source
    source = null
    set({ status: 'idle', latest: null })
    await s?.stop().catch(() => {})
  },

  startRecording: () => {
    if (get().status !== 'live') return
    recorded = []
    set({ recording: true, recordedCount: 0 })
  },
  stopRecording: () => {
    const samples = recorded
    recorded = []
    set({ recording: false })
    if (samples.length < 2) return
    const stamp = new Date().toLocaleTimeString('sv').replaceAll(':', '')
    set({ log: { name: `rekaman-${stamp}.csv`, samples: rebase(samples) }, logUnsaved: true, position: 0 })
    useProject.getState().notify('info', `${samples.length} sampel direkam. Putar ulang atau ekspor lewat bar bawah.`)
  },

  markLogSaved: () => set({ logUnsaved: false }),
  loadLog: log => {
    void get().stop()
    set({ log, logUnsaved: false, position: 0, status: 'playback', latest: log.samples[0] })
  },
  openCsv: (text, name) => get().loadLog({ name, samples: parseCsv(text) }),
  play: () => {
    const { status } = get()
    if (!get().log) return
    if (status === 'live' || status === 'connecting') void get().stop()
    // Dibaca setelah stop(): rekaman yang sedang berjalan menjadi log baru.
    const log = get().log!
    clearInterval(ticker)
    get().seek(get().position >= logDuration(log) ? 0 : get().position)
    set({ playing: true })
    let last = performance.now()
    ticker = setInterval(() => {
      const t = performance.now()
      const next = get().position + (t - last) * get().speed
      last = t
      get().seek(next)
      if (next >= logDuration(log)) get().pause()
    }, 50)
  },
  pause: () => {
    clearInterval(ticker)
    if (get().playing) set({ playing: false })
  },
  seek: t => {
    const { log, status } = get()
    if (!log || status === 'live' || status === 'connecting') return
    const position = Math.min(logDuration(log), Math.max(0, t))
    set({ status: 'playback', position, latest: log.samples[indexAt(log.samples, position)] })
  },
  setSpeed: speed => set({ speed }),
  setTracing: tracing => set({ tracing }),
  setSimMode: simMode => { sim.mode = simMode; set({ simMode }) },
  setManualTps: manualTps => { sim.manualTps = manualTps; set({ manualTps }) },
}))

/** Ada rekaman yang hilang jika log diganti atau halaman ditutup. */
export const hasUnsavedLog = (s: Pick<RtState, 'recording' | 'logUnsaved'>) => s.recording || s.logUnsaved

/** Sampel untuk jejak tracing: 10 detik terakhir dari data live atau posisi playback. */
export function recentSamples(s: Pick<RtState, 'status' | 'log' | 'position' | 'buffer' | 'latest'>, ms = 10_000): Sample[] {
  if (s.status === 'playback' && s.log) {
    return s.log.samples.slice(indexAt(s.log.samples, s.position - ms), indexAt(s.log.samples, s.position) + 1)
  }
  return s.latest ? s.buffer.filter(b => b.t >= s.latest!.t - ms) : []
}
