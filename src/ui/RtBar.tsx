import { useState } from 'react'
import { logDuration, toCsv } from '../rt/log.ts'
import { ElmSource, openSerial, serialSupported, StreamSource } from '../rt/serial.ts'
import { SIM_MODES, type SimMode } from '../rt/simulator.ts'
import { CHANNELS } from '../rt/types.ts'
import { useRt } from '../store/rt.ts'
import { confirmDiscardLog, download, openWith } from './files.ts'
import { loadSampleLog } from './sample.ts'

const SOURCES = { sim: 'ECU Simulator', stream: 'Serial: stream teks', elm: 'Serial: ELM327' } as const
const BAUDS = [9600, 10400, 19200, 38400, 57600, 115200, 230400, 500000]
const STATUS = { idle: 'Siap', connecting: 'Menghubungkan…', live: 'Live', playback: 'Playback' }
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${(Math.floor(ms / 100) / 10 % 60).toFixed(1).padStart(4, '0')}`

function Readouts() {
  const latest = useRt(s => s.latest)
  return (
    <div className="num ml-auto flex gap-4" data-testid="readouts">
      {CHANNELS.slice(0, 4).map(c => (
        <span key={c.key} className="min-w-20 text-right"><span className="text-xs text-dim">{c.label}</span> {latest?.[c.key]?.toFixed(c.decimals) ?? '—'}</span>
      ))}
    </div>
  )
}

function Player() {
  const { log, playing, position, speed, play, pause, seek, setSpeed, status } = useRt()
  const live = status === 'live' || status === 'connecting'
  return (
    <div className="flex items-center gap-2">
      <span className="head">Log</span>
      <button className="btn" onClick={() => confirmDiscardLog() && loadSampleLog()}>Log contoh</button>
      <button className="btn" onClick={() => openWith('.csv,.txt', async f => {
        const text = await f.text()
        if (confirmDiscardLog()) useRt.getState().openCsv(text, f.name)
      })}>Buka CSV</button>
      <button className="btn" disabled={!log} onClick={() => {
        if (!log) return
        download(log.name.replace(/(\.\w+)?$/, '.csv'), toCsv(log.samples), 'text/csv')
        useRt.getState().markLogSaved()
      }}>Ekspor CSV</button>
      <button className="btn w-16" disabled={!log} onClick={playing ? pause : play}>{playing ? 'Jeda' : 'Putar'}</button>
      <select className="field" aria-label="Kecepatan playback" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
        {[0.25, 0.5, 1, 2, 4, 8].map(v => <option key={v} value={v}>{v}×</option>)}
      </select>
      <input type="range" className="min-w-24 flex-1 accent-accent" aria-label="Posisi log" disabled={!log || live}
        min={0} max={log ? logDuration(log) : 1} step={10} value={log ? position : 0} onChange={e => seek(Number(e.target.value))} />
      <span className="num text-xs text-dim">{log ? `${clock(position)} / ${clock(logDuration(log))} · ${log.name}` : 'Belum ada log'}</span>
    </div>
  )
}

export function RtBar() {
  const status = useRt(s => s.status)
  const recording = useRt(s => s.recording)
  const count = useRt(s => s.recordedCount)
  const tracing = useRt(s => s.tracing)
  const simMode = useRt(s => s.simMode)
  const manualTps = useRt(s => s.manualTps)
  const { startLive, startSimulator, stop, startRecording, stopRecording, setTracing, setSimMode, setManualTps } = useRt.getState()
  const [kind, setKind] = useState<keyof typeof SOURCES>('sim')
  const [baud, setBaud] = useState(115200)
  const live = status === 'live' || status === 'connecting'
  const blocked = kind !== 'sim' && !serialSupported()

  const start = () => {
    if (kind === 'sim') return startSimulator()
    return startLive(async () => {
      const link = await openSerial(baud)
      return kind === 'elm' ? new ElmSource(link) : new StreamSource(link)
    })
  }
  return (
    <footer className="space-y-2 border-t border-line bg-panel px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="head">RT</span>
        <select className="field" aria-label="Sumber data" value={kind} disabled={live} onChange={e => setKind(e.target.value as keyof typeof SOURCES)}>
          {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {kind === 'sim' ? (
          <>
            <select className="field" aria-label="Mode simulator" value={simMode} onChange={e => setSimMode(e.target.value as SimMode)}>
              {Object.entries(SIM_MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            {simMode === 'manual' && (
              <label className="num flex items-center gap-2 text-xs">Gas
                <input type="range" min={0} max={100} value={manualTps} className="accent-accent" onChange={e => setManualTps(Number(e.target.value))} />{manualTps}%
              </label>
            )}
          </>
        ) : (
          <select className="field" aria-label="Baud rate" value={baud} disabled={live} onChange={e => setBaud(Number(e.target.value))}>
            {BAUDS.map(b => <option key={b} value={b}>{b} baud</option>)}
          </select>
        )}
        <button className={`btn ${live ? '' : 'btn-on'}`} disabled={blocked} onClick={() => void (live ? stop() : start())}>{live ? 'Berhenti' : 'Mulai'}</button>
        <button className={`btn ${recording ? 'border-bad text-bad' : ''}`} disabled={status !== 'live'} onClick={() => (recording ? stopRecording() : confirmDiscardLog() && startRecording())}>
          {recording ? `Selesai rekam (${count})` : 'Rekam'}
        </button>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="accent-accent" checked={tracing} onChange={e => setTracing(e.target.checked)} /> Map tracing</label>
        <span className={`text-xs ${status === 'live' ? 'text-good' : 'text-dim'}`} data-testid="rt-status">{STATUS[status]}</span>
        {blocked && <span className="text-xs text-warn">Web Serial butuh Chrome atau Edge desktop.</span>}
        <Readouts />
      </div>
      <Player />
    </footer>
  )
}
