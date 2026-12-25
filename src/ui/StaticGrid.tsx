import { axisLabels, formatValue } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import type { CellColor } from './colors.ts'

interface Props {
  item: XdfTable
  bin: Uint8Array
  grid: number[][]
  color: (v: number) => CellColor
  signed?: boolean
  /** Bawaan: desimal milik item. */
  decimals?: number
  /** Sel yang diberi garis tepi. */
  mark?: (r: number, c: number) => boolean
  title?: (r: number, c: number) => string
}

/** Grid hanya-baca untuk perbandingan dan analisis. */
export function StaticGrid({ item, bin, grid, color, signed, decimals = item.decimals, mark, title }: Props) {
  const xs = axisLabels(bin, item.x)
  const ys = axisLabels(bin, item.y)
  return (
    <table className="num border-separate border-spacing-px text-[11px] min-[1400px]:text-xs">
      <thead>
        <tr><th />{xs.map((x, c) => <th key={c} className="rounded-[3px] bg-elevated px-1 py-0.5 font-normal text-dim">{x}</th>)}</tr>
      </thead>
      <tbody>
        {grid.map((row, r) => (
          <tr key={r}>
            <th className="rounded-[3px] bg-elevated px-2 text-right font-normal text-dim">{ys[r]}</th>
            {row.map((v, c) => (
              <td key={c} style={color(v)} title={title?.(r, c)} data-marked={mark?.(r, c) || undefined}
                className={`min-w-[42px] rounded-[3px] px-[3px] min-[1400px]:min-w-12 min-[1400px]:px-1 py-0.5 text-right ${mark?.(r, c) ? 'outline-1 -outline-offset-1 outline-accent' : ''}`}>
                {signed && v > 0 ? '+' : ''}{formatValue(v, decimals)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
