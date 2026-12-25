type Rgb = [number, number, number]

/** Satu hue biru, gelap ke terang. Dipakai heatmap dan surface 3D. */
export const SEQUENTIAL: Rgb[] = [[22, 44, 72], [23, 87, 172], [51, 140, 237], [126, 184, 245], [205, 227, 251]]
const DIVERGING: Rgb[] = [[57, 135, 229], [36, 66, 104], [45, 50, 56], [112, 48, 48], [230, 90, 90]]

function ramp(stops: Rgb[], t: number): Rgb {
  const p = Math.min(1, Math.max(0, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(p))
  return stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * (p - i))) as Rgb
}

const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export interface CellColor { backgroundColor: string; color: string }

const paint = (rgb: Rgb): CellColor => ({
  backgroundColor: `rgb(${rgb.join(',')})`,
  color: luminance(rgb) > 0.19 ? '#0b0e11' : '#f2f5f7',
})
const EMPTY: CellColor = { backgroundColor: 'transparent', color: '#9aa5b1' }

export function heat(v: number, min: number, max: number): CellColor {
  return Number.isFinite(v) ? paint(ramp(SEQUENTIAL, max > min ? (v - min) / (max - min) : 0.25)) : EMPTY
}
export function delta(v: number, maxAbs: number): CellColor {
  return Number.isFinite(v) && v !== 0 ? paint(ramp(DIVERGING, 0.5 + v / (2 * maxAbs || 1))) : EMPTY
}

export function extent(grid: number[][]): [number, number] {
  const flat = grid.flat().filter(Number.isFinite)
  return flat.length ? [Math.min(...flat), Math.max(...flat)] : [0, 0]
}
