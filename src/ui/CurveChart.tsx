import { useState } from 'react'
import { formatValue } from '../core/table.ts'
import { extent } from './colors.ts'

interface Props {
  values: number[]; labels: string[]; xTitle: string; yTitle: string; decimals: number
  selected: (i: number) => boolean; live: number | null
}

const W = 520
const H = 300
const PAD = { l: 52, r: 16, t: 28, b: 40 }

/** Grafik garis untuk tabel satu dimensi. */
export function CurveChart({ values, labels, xTitle, yTitle, decimals, selected, live }: Props) {
  const [hover, setHover] = useState<number | null>(null)
  const [lo, hi] = extent([values])
  const pad = (hi - lo || 1) * 0.1
  const x = (i: number) => PAD.l + ((W - PAD.l - PAD.r) * i) / Math.max(1, values.length - 1)
  const y = (v: number) => H - PAD.b - ((H - PAD.t - PAD.b) * (v - lo + pad)) / (hi - lo + 2 * pad || 1)
  const every = Math.ceil(values.length / 12)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto h-full max-h-96 w-full" role="img" aria-label={`${yTitle} terhadap ${xTitle}`}
      onMouseLeave={() => setHover(null)}>
      {[0, 0.25, 0.5, 0.75, 1].map(t => {
        const v = lo + (hi - lo) * t
        return (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--color-line)" />
            <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--color-dim)">{formatValue(v, decimals)}</text>
          </g>
        )
      })}
      <text x={PAD.l} y={16} fontSize="11" fill="var(--color-dim)">{yTitle}</text>
      <text x={(W + PAD.l) / 2} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--color-dim)">{xTitle}</text>
      {labels.map((l, i) => i % every === 0 && <text key={i} x={x(i)} y={H - PAD.b + 16} textAnchor="middle" fontSize="11" fill="var(--color-dim)">{l}</text>)}
      <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="#3987e5" strokeWidth="2" />
      {live !== null && <line x1={x(live)} x2={x(live)} y1={PAD.t} y2={H - PAD.b} stroke="#f08c2e" strokeWidth="2" />}
      {values.map((v, i) => (
        <g key={i} onMouseEnter={() => setHover(i)}>
          <rect x={x(i) - 14} y={PAD.t} width={28} height={H - PAD.t - PAD.b} fill="transparent" />
          <circle cx={x(i)} cy={y(v)} r={selected(i) || hover === i ? 6 : 4} fill={selected(i) ? '#ffffff' : '#3987e5'} stroke="var(--color-card)" strokeWidth="2" />
        </g>
      ))}
      {hover !== null && (
        <text x={Math.min(W - 70, Math.max(PAD.l + 50, x(hover)))} y={Math.max(PAD.t, y(values[hover]) - 12)} textAnchor="middle" fontSize="12" fill="var(--color-ink)">
          {labels[hover]}: {formatValue(values[hover], decimals)}
        </text>
      )}
    </svg>
  )
}
