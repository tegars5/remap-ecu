import type { Alert } from '../rt/log.ts'
import type { Channel } from '../rt/types.ts'

const START = -120
const SWEEP = 240
const point = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180
  return `${(100 + r * Math.cos(a)).toFixed(2)},${(96 + r * Math.sin(a)).toFixed(2)}`
}
const arc = (from: number, to: number, r: number) =>
  `M${point(from, r)} A${r},${r} 0 ${to - from > 180 ? 1 : 0} 1 ${point(to, r)}`

interface Props { channel: Channel; value: number | null; alert?: Alert; dangerFrom?: number }

export function Gauge({ channel: c, value, alert, dangerFrom }: Props) {
  const angle = (v: number) => START + SWEEP * Math.min(1, Math.max(0, (v - c.min) / (c.max - c.min)))
  const now = value === null ? START : angle(value)
  return (
    <figure className="card relative p-3">
      <svg viewBox="0 0 200 165" className="mx-auto block max-h-52 w-full" role="img"
        aria-label={`${c.label} ${value === null ? 'tidak ada data' : `${value.toFixed(c.decimals)} ${c.unit}`}`}>
        <path d={arc(START, START + SWEEP, 78)} fill="none" stroke="var(--color-elevated)" strokeWidth="10" strokeLinecap="round" />
        {dangerFrom !== undefined && <path d={arc(angle(dangerFrom), START + SWEEP, 88)} fill="none" stroke="var(--color-bad)" strokeWidth="3" />}
        {now > START + 0.5 && <path d={arc(START, now, 78)} fill="none" stroke={c.color} strokeWidth="10" strokeLinecap="round" />}
        {[0, 0.25, 0.5, 0.75, 1].map(t => {
          const v = c.min + (c.max - c.min) * t
          const [x, y] = point(START + SWEEP * t, 58).split(',')
          return <text key={t} x={x} y={Number(y) + 3} textAnchor="middle" fontSize="10" fill="var(--color-dim)">{v >= 1000 ? `${v / 1000}k` : v}</text>
        })}
        <text x="100" y="108" textAnchor="middle" fontSize="30" fontWeight="600" fill="var(--color-ink)" className="num">
          {value === null ? '—' : value.toFixed(c.decimals)}
        </text>
        <text x="100" y="126" textAnchor="middle" fontSize="11" fill="var(--color-dim)">{c.unit}</text>
        <text x="100" y="156" textAnchor="middle" fontSize="13" fill="var(--color-ink)">{c.label}</text>
      </svg>
      {alert && (
        <span className={`pill absolute top-2.5 left-2.5 ${alert.level === 'bad' ? 'border-bad/40 text-bad' : 'border-warn/40 text-warn'}`}>
          ▲ {alert.text}
        </span>
      )}
    </figure>
  )
}
