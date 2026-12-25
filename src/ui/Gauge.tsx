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
    <figure className="relative border border-line bg-panel p-2">
      <svg viewBox="0 0 200 165" className="mx-auto block max-h-52 w-full" role="img"
        aria-label={`${c.label} ${value === null ? 'tidak ada data' : `${value.toFixed(c.decimals)} ${c.unit}`}`}>
        <path d={arc(START, START + SWEEP, 78)} fill="none" stroke="#2c343d" strokeWidth="12" />
        {dangerFrom !== undefined && <path d={arc(angle(dangerFrom), START + SWEEP, 88)} fill="none" stroke="#ef5b5b" strokeWidth="3" />}
        {now > START + 0.5 && <path d={arc(START, now, 78)} fill="none" stroke={c.color} strokeWidth="12" />}
        {[0, 0.25, 0.5, 0.75, 1].map(t => {
          const v = c.min + (c.max - c.min) * t
          const [x, y] = point(START + SWEEP * t, 58).split(',')
          return <text key={t} x={x} y={Number(y) + 3} textAnchor="middle" fontSize="10" fill="#9aa5b1">{c.key === 'rpm' ? v / 1000 : v}</text>
        })}
        <text x="100" y="108" textAnchor="middle" fontSize="30" fontWeight="600" fill="#e6e9ec" className="num">
          {value === null ? '—' : value.toFixed(c.decimals)}
        </text>
        <text x="100" y="126" textAnchor="middle" fontSize="11" fill="#9aa5b1">{c.key === 'rpm' ? '×1000 rpm' : c.unit}</text>
        <text x="100" y="156" textAnchor="middle" fontSize="13" fill="#e6e9ec">{c.label}</text>
      </svg>
      {alert && (
        <span className={`absolute top-2 left-2 border px-1.5 text-xs ${alert.level === 'bad' ? 'border-bad text-bad' : 'border-warn text-warn'}`}>
          ▲ {alert.text}
        </span>
      )}
    </figure>
  )
}
