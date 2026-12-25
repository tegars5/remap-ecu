import { useMemo, useRef, useState } from 'react'
import { decimate, indexAt } from '../rt/log.ts'
import { CHANNELS, type Channel, type Sample } from '../rt/types.ts'

const W = 1000
const H = 90

interface Props {
  samples: Sample[]
  from: number
  to: number
  /** Posisi playback. */
  cursor: number | null
  onSeek?: (t: number) => void
}

function Strip({ channel: c, samples, from, to, cursor, hover }: Props & { channel: Channel; hover: number | null }) {
  const points = useMemo(() => decimate(samples, c.key, 500), [samples, c])
  const x = (t: number) => ((t - from) / (to - from || 1)) * W
  const y = (v: number) => H - 4 - ((H - 8) * (Math.min(c.max, Math.max(c.min, v)) - c.min)) / (c.max - c.min)
  const mark = hover ?? cursor
  const at = samples.length ? samples[mark === null ? samples.length - 1 : indexAt(samples, mark)] : null
  const value = at?.[c.key] ?? null
  return (
    <div className="flex border-b border-line last:border-0">
      <div className="w-28 shrink-0 p-2">
        <div className="flex items-center gap-1.5 text-xs text-dim"><span className="h-0.5 w-3" style={{ background: c.color }} />{c.label}</div>
        <div className="num text-lg">{value === null ? '—' : value.toFixed(c.decimals)}</div>
        <div className="text-[10px] text-dim">{c.unit}</div>
      </div>
      <div className="num w-10 shrink-0 py-0.5 pr-1 text-right text-[10px] text-dim">
        <div className="flex h-full flex-col justify-between"><span>{c.max}</span><span>{c.min}</span></div>
      </div>
      <div className="relative min-w-0 flex-1">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-24 w-full" aria-hidden="true">
          {[0, 0.5, 1].map(t => <line key={t} x1="0" x2={W} y1={4 + (H - 8) * t} y2={4 + (H - 8) * t} stroke="var(--color-line)" vectorEffect="non-scaling-stroke" />)}
          <polyline points={points.map(p => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')} fill="none" stroke={c.color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
          {cursor !== null && <line x1={x(cursor)} x2={x(cursor)} y1="0" y2={H} stroke="var(--color-ink)" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="var(--color-dim)" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
        </svg>
      </div>
    </div>
  )
}

/** Satu grafik per kanal dengan sumbu waktu yang sama. */
export function StripCharts(props: Props) {
  const { samples, from, to, cursor, onSeek } = props
  const box = useRef<HTMLDivElement>(null)
  const [hoverAt, setHoverAt] = useState<number | null>(null)
  const LEFT = 152
  const timeAt = (clientX: number) => {
    const r = box.current!.getBoundingClientRect()
    const t = (clientX - r.left - LEFT) / (r.width - LEFT)
    return t < 0 || t > 1 ? null : t
  }
  const hover = hoverAt === null ? null : from + hoverAt * (to - from)
  const relative = cursor === null
  return (
    <div className="card overflow-hidden" data-testid="strips">
      <div ref={box} className={onSeek ? 'cursor-pointer' : ''} onMouseMove={e => setHoverAt(timeAt(e.clientX))} onMouseLeave={() => setHoverAt(null)}
        onClick={e => { const t = timeAt(e.clientX); if (t !== null) onSeek?.(from + t * (to - from)) }}>
        {CHANNELS.slice(0, 4).map(c => <Strip key={c.key} {...props} samples={samples} channel={c} hover={hover} />)}
      </div>
      <div className="num flex justify-between border-t border-line py-1 pr-2 text-[10px] text-dim" style={{ paddingLeft: LEFT }}>
        {[0, 0.25, 0.5, 0.75, 1].map(t => (
          <span key={t}>{Number(((relative ? (t - 1) * (to - from) : from + t * (to - from)) / 1000).toFixed(1))} s</span>
        ))}
      </div>
    </div>
  )
}
