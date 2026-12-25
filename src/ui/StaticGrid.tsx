import { axisLabels, formatValue } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import type { CellColor } from './colors.ts'

interface Props {
  item: XdfTable
  bin: Uint8Array
  grid: number[][]
  color: (v: number) => CellColor
  signed?: boolean
}

/** Grid hanya-baca untuk tampilan perbandingan. */
export function StaticGrid({ item, bin, grid, color, signed }: Props) {
  const xs = axisLabels(bin, item.x)
  const ys = axisLabels(bin, item.y)
  return (
    <table className="num border-separate border-spacing-px text-xs">
      <thead>
        <tr><th />{xs.map((x, c) => <th key={c} className="bg-raised px-1 py-0.5 font-normal text-dim">{x}</th>)}</tr>
      </thead>
      <tbody>
        {grid.map((row, r) => (
          <tr key={r}>
            <th className="bg-raised px-2 text-right font-normal text-dim">{ys[r]}</th>
            {row.map((v, c) => (
              <td key={c} style={color(v)} className="min-w-12 px-1 py-0.5 text-right">
                {signed && v > 0 ? '+' : ''}{formatValue(v, item.decimals)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
