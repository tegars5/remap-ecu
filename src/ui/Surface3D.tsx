import { useEffect, useMemo, useRef, useState } from 'react'
import type { Rect } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { SEQUENTIAL } from './colors.ts'
import { livePoints, positions, selectionPoints, type Point3, type Points } from './surfaceData.ts'

type Plotly = typeof import('plotly.js-gl3d-dist-min').default

interface Props { item: XdfTable; grid: number[][]; xs: number[]; ys: number[]; rect: Rect; live: Point3 | null }

const COLORS = SEQUENTIAL.map((c, i) => [i / (SEQUENTIAL.length - 1), `rgb(${c.join(',')})`])
const title = (label: string, units: string) => ({ text: label && units && units !== label ? `${label} (${units})` : label || units, font: { size: 11 } })

interface Camera { eye: Point3; center: Point3; up?: Point3 }
interface Drawn { layout?: { scene?: { camera?: Camera } } }

/** Panel sempit memotong sisi kiri dan kanan, jadi kamera mundur sesuai perbandingan lebar dan tinggi. */
const distance = (el: HTMLElement) => Math.min(2, Math.max(1, 1.15 / (el.clientWidth / el.clientHeight || 1.15)))
const zoom = ({ eye, ...rest }: Camera, k: number): Camera => ({ ...rest, eye: { x: eye.x * k, y: eye.y * k, z: eye.z * k } })
const CAMERA: Camera = { eye: { x: -1.9, y: -1.9, z: 1.15 }, center: { x: 0, y: 0, z: -0.12 } }

/** Plotly menghitung ulang surface pada setiap `restyle` (sekitar 40 ms untuk 16×16), jadi pembaruan perlu diberi jeda. */
const OVERLAY_GAP_MS = 120

export function Surface3D({ item, grid, xs, ys, rect, live }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [plotly, setPlotly] = useState<Plotly | null>(null)
  const [error, setError] = useState('')

  const px = useMemo(() => positions(xs), [xs])
  const py = useMemo(() => positions(ys), [ys])
  const latest = useRef({ live, rect, px, py, grid })
  latest.current = { live, rect, px, py, grid }
  /** Pilihan dan titik live yang sedang tergambar. */
  const painted = useRef<{ rect: Rect; live: Point3 | null }>({ rect, live: null })
  /** Plot sudah digambar dan belum di-purge. */
  const drawn = useRef(false)
  /** Item dan jarak kamera dari gambar terakhir, agar sudut pandang pengguna tidak hilang. */
  const view = useRef<{ id: string; k: number } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const frame = useRef(0)
  const lastPaint = useRef(-OVERLAY_GAP_MS)

  /** Gambar ulang penanda pilihan dan titik live saja: segera di frame berikutnya, lalu paling cepat tiap OVERLAY_GAP_MS. */
  const updateOverlay = () => {
    if (timer.current !== undefined || frame.current) return
    const paint = () => {
      frame.current = 0
      const el = box.current
      const now = latest.current
      if (!plotly || !el || !drawn.current) return
      const traces: number[] = []
      const points: Points[] = []
      if (painted.current.rect !== now.rect) { traces.push(1); points.push(selectionPoints(now.rect, now.px, now.py, now.grid)) }
      if (painted.current.live !== now.live) { traces.push(2); points.push(livePoints(now.live)) }
      if (!traces.length) return
      painted.current = { rect: now.rect, live: now.live }
      void plotly.restyle(el, { x: points.map(p => p.x), y: points.map(p => p.y), z: points.map(p => p.z) }, traces)
      lastPaint.current = performance.now()
    }
    const wait = lastPaint.current + OVERLAY_GAP_MS - performance.now()
    if (wait <= 0) frame.current = requestAnimationFrame(paint)
    else timer.current = setTimeout(() => { timer.current = undefined; frame.current = requestAnimationFrame(paint) }, wait)
  }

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
    const ro = new ResizeObserver(() => {
      if (!el.clientWidth || !drawn.current) return
      plotly.Plots.resize(el)
      const camera = (el as Drawn).layout?.scene?.camera
      const k = distance(el)
      if (!camera || !view.current || Math.abs(k - view.current.k) < 0.02) return
      void plotly.relayout(el, { 'scene.camera': zoom(camera, k / view.current.k) })
      view.current.k = k
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      clearTimeout(timer.current)
      timer.current = undefined
      cancelAnimationFrame(frame.current)
      frame.current = 0
      drawn.current = false
      plotly.purge(el)
    }
  }, [plotly])

  useEffect(() => {
    const el = box.current
    if (!plotly || !el) return
    // Dibaca dari ref: perubahan pilihan dan titik live ditangani updateOverlay tanpa menggambar ulang surface.
    const now = latest.current
    painted.current = { rect: now.rect, live: now.live }
    const kept = view.current?.id === item.id ? (el as Drawn).layout?.scene?.camera : undefined
    if (!kept) view.current = { id: item.id, k: distance(el) }
    const axis = { color: '#9ba6b3', gridcolor: '#2c333d', zerolinecolor: '#2c333d', showspikes: false }
    const hover = `${item.x.label}: %{x}<br>${item.y.label}: %{y}<br>${item.units || 'Nilai'}: %{z:.${item.decimals}f}<extra></extra>`
    plotly.react(el, [
      {
        type: 'surface', x: px, y: py, z: grid, colorscale: COLORS, showscale: false, hovertemplate: hover,
        contours: { x: { show: true, color: '#0a0c0f', width: 1, highlight: false }, y: { show: true, color: '#0a0c0f', width: 1, highlight: false }, z: { highlight: false } },
        lighting: { ambient: 0.85, diffuse: 0.3, specular: 0.05 },
      },
      {
        type: 'scatter3d', mode: 'markers', ...selectionPoints(now.rect, px, py, grid),
        marker: { size: 3, color: '#ffffff' }, hoverinfo: 'skip', name: 'Pilihan',
      },
      { type: 'scatter3d', mode: 'markers', ...livePoints(now.live), marker: { size: 7, color: '#f08c2e' }, hoverinfo: 'skip', name: 'Live' },
    ], {
      uirevision: item.id, paper_bgcolor: '#171b21', margin: { l: 0, r: 0, t: 0, b: 0 }, showlegend: false,
      font: { color: '#9ba6b3', size: 11 },
      scene: {
        xaxis: { ...axis, title: title(item.x.label, item.x.units) },
        yaxis: { ...axis, title: title(item.y.label, item.y.units) },
        zaxis: { ...axis, title: title('', item.units || 'Nilai') },
        aspectmode: 'manual', aspectratio: { x: 1.1, y: 1.1, z: 0.7 },
        camera: kept ?? zoom(CAMERA, distance(el)),
      },
    }, { displaylogo: false, displayModeBar: false }).then(() => { if (el.isConnected) { drawn.current = true; updateOverlay() } }, () => setError('Grafik 3D membutuhkan WebGL.'))
  }, [plotly, item, grid, px, py])

  useEffect(updateOverlay, [plotly, rect, live])

  return (
    <div className="relative h-full min-h-0 w-full" data-testid="surface">
      <div ref={box} className="absolute inset-0" />
      {(error || !plotly) && <p className="absolute inset-0 grid place-items-center text-dim">{error || 'Memuat grafik 3D…'}</p>}
    </div>
  )
}
