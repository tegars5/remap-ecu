import { useEffect, useRef, useState } from 'react'
import type { Rect } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { SEQUENTIAL } from './colors.ts'

type Plotly = typeof import('plotly.js-gl3d-dist-min').default

export interface Point3 { x: number; y: number; z: number }

interface Props { item: XdfTable; grid: number[][]; xs: number[]; ys: number[]; rect: Rect; live: Point3 | null }

const COLORS = SEQUENTIAL.map((c, i) => [i / (SEQUENTIAL.length - 1), `rgb(${c.join(',')})`])
const monotonic = (v: number[]) => v.every((x, i) => i === 0 || x > v[i - 1]) || v.every((x, i) => i === 0 || x < v[i - 1])
const title = (label: string, units: string) => ({ text: units && units !== label ? `${label} (${units})` : label })

export function Surface3D({ item, grid, xs, ys, rect, live }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [plotly, setPlotly] = useState<Plotly | null>(null)
  const [error, setError] = useState('')

  const latestLive = useRef(live)
  latestLive.current = live
  const pending = useRef(false)
  /** Plot sudah digambar dan belum di-purge. */
  const drawn = useRef(false)
  /** Titik live sedang tampil. */
  const shown = useRef(false)

  useEffect(() => {
    let active = true
    import('plotly.js-gl3d-dist-min').then(
      m => { if (active) setPlotly(() => m.default) },
      () => { if (active) setError('Modul grafik 3D gagal dimuat.') })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const el = box.current
    if (!plotly || !el) return
    const ro = new ResizeObserver(() => { if (el.clientWidth && drawn.current) plotly.Plots.resize(el) })
    ro.observe(el)
    return () => { ro.disconnect(); drawn.current = false; plotly.purge(el) }
  }, [plotly])

  useEffect(() => {
    const el = box.current
    if (!plotly || !el) return
    // Axis yang tidak monoton akan melipat surface, jadi pakai indeks.
    const px = monotonic(xs) ? xs : xs.map((_, i) => i)
    const py = monotonic(ys) ? ys : ys.map((_, i) => i)
    const picked: Point3[] = []
    for (let r = rect.r0; r <= rect.r1; r++) {
      for (let c = rect.c0; c <= rect.c1; c++) picked.push({ x: px[c], y: py[r], z: grid[r][c] })
    }
    const axis = { color: '#9aa5b1', gridcolor: '#2c343d', zerolinecolor: '#2c343d', showspikes: false }
    const hover = `${item.x.label}: %{x}<br>${item.y.label}: %{y}<br>${item.units || 'Nilai'}: %{z:.${item.decimals}f}<extra></extra>`
    plotly.react(el, [
      {
        type: 'surface', x: px, y: py, z: grid, colorscale: COLORS, showscale: false, hovertemplate: hover,
        contours: { x: { show: true, color: '#0d1013', width: 1, highlight: false }, y: { show: true, color: '#0d1013', width: 1, highlight: false }, z: { highlight: false } },
        lighting: { ambient: 0.85, diffuse: 0.3, specular: 0.05 },
      },
      {
        type: 'scatter3d', mode: 'markers', x: picked.map(p => p.x), y: picked.map(p => p.y), z: picked.map(p => p.z),
        marker: { size: 3, color: '#ffffff' }, hoverinfo: 'skip', name: 'Pilihan',
      },
      { type: 'scatter3d', mode: 'markers', x: [], y: [], z: [], marker: { size: 7, color: '#f08c2e' }, hoverinfo: 'skip', name: 'Live' },
    ], {
      uirevision: item.id, paper_bgcolor: '#14181d', margin: { l: 0, r: 0, t: 0, b: 0 }, showlegend: false,
      font: { color: '#9aa5b1', size: 11 },
      scene: {
        xaxis: { ...axis, title: title(item.x.label, item.x.units) },
        yaxis: { ...axis, title: title(item.y.label, item.y.units) },
        zaxis: { ...axis, title: { text: item.units || 'Nilai' } },
        aspectmode: 'manual', aspectratio: { x: 1.1, y: 1.1, z: 0.7 },
        camera: { eye: { x: -1.9, y: -1.9, z: 1.15 }, center: { x: 0, y: 0, z: -0.12 } },
      },
    }, { displaylogo: false, displayModeBar: false }).then(() => { if (el.isConnected) drawn.current = true }, () => setError('Grafik 3D membutuhkan WebGL.'))
    shown.current = false
  }, [plotly, item, grid, xs, ys, rect])

  useEffect(() => {
    const el = box.current
    if (!plotly || !el || !drawn.current || (!live && !shown.current)) return
    // Plotly menggambar ulang seluruh scene, jadi cukup sekitar 8 kali per detik.
    if (pending.current) return
    pending.current = true
    setTimeout(() => {
      pending.current = false
      if (!drawn.current) return
      const p = latestLive.current
      shown.current = !!p
      void plotly.restyle(el, { x: [p ? [p.x] : []], y: [p ? [p.y] : []], z: [p ? [p.z] : []] }, [2])
    }, 120)
  }, [plotly, live, item, grid, rect])

  return (
    <div className="relative h-full min-h-0 w-full bg-panel" data-testid="surface">
      <div ref={box} className="absolute inset-0" />
      {(error || !plotly) && <p className="absolute inset-0 grid place-items-center text-dim">{error || 'Memuat grafik 3D…'}</p>}
    </div>
  )
}
