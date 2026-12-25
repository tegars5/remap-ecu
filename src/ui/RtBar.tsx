import { useState } from 'react'
import { logDuration, toCsv } from '../rt/log.ts'
import { ElmSource, openSerial, serialSupported, StreamSource } from '../rt/serial.ts'
import { SIM_MODES, type SimMode } from '../rt/simulator.ts'
import { CHANNELS } from '../rt/types.ts'
import { useRt } from '../store/rt.ts'
import { confirmDiscardLog, download, openWith } from './files.ts'
import { Icon } from './Icon.tsx'
import { Menu, MenuItem } from './Menu.tsx'
import { Dot, type Tone } from './Status.tsx'
import { loadSampleLog } from './sample.ts'

const SOURCES = { sim: 'ECU Simulator', stream: 'Serial: stream teks', elm: 'Serial: ELM327' } as const
const BAUDS = [9600, 10400, 19200, 38400, 57600, 115200, 230400, 500000]
const STATUS = { idle: 'Siap', connecting: 'Menghubungkan…', live: 'Live', playback: 'Playback' }
const TONE: Record<keyof typeof STATUS, Tone> = { idle: 'idle', connecting: 'warn', live: 'good', playback: 'accent' }
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${(Math.floor(ms / 100) / 10 % 60).toFixed(1).padStart(4, '0')}`

function Readouts() {
  const latest = useRt(s => s.latest)
  return (
    <div className="num flex shrink-0 gap-1" data-testid="readouts">
      {CHANNELS.slice(0, 4).map(c => (
        <span key={c.key} className="flex w-13 flex-col items-end leading-tight">
          <span className="text-[10px] text-dim">{c.label}</span>{' '}<span className="text-[13px] font-semibold">{latest?.[c.key]?.toFixed(c.decimals) ?? '—'}</span>
        </span>
      ))}
    </div>
  )
}

const openCsv = () => openWith('.csv,.txt', async f => {
  const text = await f.text()
  if (confirmDiscardLog()) useRt.getState().openCsv(text, f.name)
})

function Player() {
  const { log, playing, position, speed, play, pause, seek, setSpeed, status } = useRt()
  const live = status === 'live' || status === 'connecting'
  return (
    <div className="flex flex-1 items-center gap-2">
      <Menu label="Menu Log" up trigger={<><Icon name="log" /><span>Log</span><Icon name="chevron" className="size-3 rotate-180 text-dim" /></>}>
        <MenuItem icon="layers" onSelect={() => { if (confirmDiscardLog()) loadSampleLog() }}>Log contoh</MenuItem>
        <MenuItem icon="folder" onSelect={openCsv}>Buka CSV</MenuItem>
        <MenuItem icon="download" disabled={!log} onSelect={() => {
          if (!log) return
          download(log.name.replace(/(\.\w+)?$/, '.csv'), toCsv(log.samples), 'text/csv')
          useRt.getState().markLogSaved()
        }}>Ekspor CSV</MenuItem>
      </Menu>
      <button className="btn w-18" disabled={!log} onClick={playing ? pause : play}><Icon name={playing ? 'pause' : 'play'} />{playing ? 'Jeda' : 'Putar'}</button>
      {/* Selama live posisi log tidak bisa digeser, jadi ruangnya diberikan ke kontrol rekam. */}
      {!live && (
        <>
          <select className="field px-1" aria-label="Kecepatan playback" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
            {[0.25, 0.5, 1, 2, 4, 8].map(v => <option key={v} value={v}>{v}×</option>)}
          </select>
          <input type="range" className="min-w-12 flex-1 accent-accent" aria-label="Posisi log" disabled={!log}
            min={0} max={log ? logDuration(log) : 1} step={10} value={log ? position : 0} onChange={e => seek(Number(e.target.value))} />
        </>
      )}
      <span className="num flex w-24 shrink-0 flex-col text-[10px] whitespace-nowrap leading-tight text-dim" title={log?.name}>
        {log ? <><span className="truncate text-ink">{log.name}</span><span>{clock(position)} / {clock(logDuration(log))}</span></> : 'Belum ada log'}
      </span>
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
    <footer className="flex min-h-12 flex-wrap items-center gap-2 border-t border-line bg-panel px-3 py-1.5 lg:flex-nowrap">
      <select className="field w-30 min-w-18" title={SOURCES[kind]} aria-label="Sumber data" value={kind} disabled={live} onChange={e => setKind(e.target.value as keyof typeof SOURCES)}>
        {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      {kind === 'sim' ? (
        <>
          <select className="field w-28 min-w-18" title={SIM_MODES[simMode]} aria-label="Mode simulator" value={simMode} onChange={e => setSimMode(e.target.value as SimMode)}>
            {Object.entries(SIM_MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {simMode === 'manual' && live && (
            <label className="num flex shrink-0 items-center gap-1.5 text-xs" title="Bukaan gas">
              <input type="range" aria-label="Gas" min={0} max={100} value={manualTps} className="w-16 accent-accent" onChange={e => setManualTps(Number(e.target.value))} />
              <span className="w-8 text-right">{manualTps}%</span>
            </label>
          )}
        </>
      ) : (
        <select className="field w-28 min-w-18" aria-label="Baud rate" value={baud} disabled={live} onChange={e => setBaud(Number(e.target.value))}>
          {BAUDS.map(b => <option key={b} value={b}>{b} baud</option>)}
        </select>
      )}
      <button className={`btn ${live ? '' : 'btn-primary'}`} disabled={blocked} title={blocked ? 'Web Serial butuh Chrome atau Edge desktop.' : undefined}
        onClick={() => void (live ? stop() : start())}><Icon name={live ? 'stop' : 'play'} />{live ? 'Berhenti' : 'Mulai'}</button>
      <button className={`btn num ${recording ? 'btn-danger' : ''}`} disabled={status !== 'live'} onClick={() => (recording ? stopRecording() : confirmDiscardLog() && startRecording())}>
        <Icon name="record" className={`size-3 ${recording ? '' : 'text-bad'}`} />{recording ? `Selesai rekam (${count})` : 'Rekam'}
      </button>
      <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs" title="Sorot sel yang sedang dipakai mesin">
        <input type="checkbox" className="accent-accent" checked={tracing} onChange={e => setTracing(e.target.checked)} />Tracing
      </label>
      {blocked
        ? <span className="pill text-warn" title="Web Serial butuh Chrome atau Edge desktop."><Dot tone="warn" />Butuh Chrome/Edge</span>
        : <span className="pill"><Dot tone={TONE[status]} /><span data-testid="rt-status">{STATUS[status]}</span></span>}
      <span className="divider" />
      <Player />
      <span className="divider" />
      <Readouts />
    </footer>
  )
}
