import { alertsFor, logDuration, samplesUntil } from '../rt/log.ts'
import { CHANNELS } from '../rt/types.ts'
import { currentSimMaps, LIVE_WINDOW_MS, useRt } from '../store/rt.ts'
import { Gauge } from './Gauge.tsx'
import { StripCharts } from './StripCharts.tsx'

export function Dashboard() {
  const { status, latest, buffer, log, position, seek } = useRt()
  const playback = status === 'playback' && log
  const { revLimit } = currentSimMaps()
  const alerts = latest ? alertsFor(latest, revLimit) : []
  const end = buffer.at(-1)?.t ?? LIVE_WINDOW_MS
  const samples = playback ? log.samples : buffer
  return (
    <div className="h-full space-y-3 overflow-auto p-3">
      {!latest && <p className="text-dim">Belum ada data. Tekan Mulai di bar bawah untuk menjalankan ECU Simulator, atau putar log contoh.</p>}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {CHANNELS.slice(0, 4).map(c => (
          <Gauge key={c.key} channel={c} value={latest?.[c.key] ?? null} alert={alerts.find(a => a.channel === c.key)}
            dangerFrom={c.key === 'rpm' ? revLimit : c.key === 'ect' ? 110 : undefined} />
        ))}
      </div>
      <dl className="grid grid-cols-3 gap-3">
        {CHANNELS.slice(4).map(c => (
          <div key={c.key} className="flex items-baseline justify-between border border-line bg-panel px-3 py-2">
            <dt className="text-dim">{c.label}</dt>
            <dd className="num text-lg">{latest?.[c.key]?.toFixed(c.decimals) ?? '—'} <span className="text-xs text-dim">{c.unit}</span></dd>
          </div>
        ))}
      </dl>
      {playback
        ? <StripCharts samples={samples} from={0} to={logDuration(log)} cursor={position} onSeek={seek} />
        : <StripCharts samples={samples} from={end - LIVE_WINDOW_MS} to={end} cursor={null} />}
      {samples.length > 0 && (
        <details className="border border-line bg-panel p-2">
          <summary className="cursor-pointer text-xs text-dim">Tabel data terakhir</summary>
          <table className="num mt-2 w-full text-right text-xs">
            <thead><tr className="text-dim"><th>Waktu (s)</th>{CHANNELS.map(c => <th key={c.key}>{c.label}</th>)}</tr></thead>
            <tbody>
              {(playback ? samplesUntil(samples, position, 10) : samples.slice(-10)).reverse().map(s => (
                <tr key={s.t}><td>{(s.t / 1000).toFixed(2)}</td>{CHANNELS.map(c => <td key={c.key}>{s[c.key]?.toFixed(c.decimals) ?? '—'}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  )
}
