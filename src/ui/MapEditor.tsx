import { useMemo, useState } from 'react'
import { applyOp, axisLabels, axisValues, formatValue, interpolate, readGrid, smooth, stepCells, type CellOp } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { useProject } from '../store/project.ts'
import { CurveChart } from './CurveChart.tsx'
import { MapGrid } from './MapGrid.tsx'
import { Surface3D } from './Surface3D.tsx'
import { useTrace } from './useTrace.ts'

const OPS: [CellOp, string][] = [['+', 'Tambah'], ['-', 'Kurangi'], ['*', 'Kali'], ['%', 'Persen (±)'], ['=', 'Isi nilai']]
const STRENGTHS: [number, string][] = [[0.25, 'Ringan'], [0.5, 'Sedang'], [1, 'Kuat']]
const VIEWS = { both: 'Keduanya', grid: 'Tabel', chart: 'Grafik' } as const

export function MapEditor({ item }: { item: XdfTable }) {
  const bin = useProject(s => s.bin)!
  const rect = useProject(s => s.rect)
  const writeValues = useProject(s => s.writeValues)
  const [op, setOp] = useState<CellOp>('%')
  const [operand, setOperand] = useState('2')
  const [strength, setStrength] = useState(0.5)
  const [view, setView] = useState<keyof typeof VIEWS>('both')

  const grid = useMemo(() => readGrid(bin, item.block, item.conv), [bin, item])
  const xs = useMemo(() => axisValues(bin, item.x), [bin, item])
  const ys = useMemo(() => axisValues(bin, item.y), [bin, item])
  const { available, trace } = useTrace(item, grid, xs, ys)
  const { rows, cols } = item.block
  const flat = rows === 1 || cols === 1
  const ro = !!item.readOnlyReason
  const w = rect.c1 - rect.c0 + 1
  const h = rect.r1 - rect.r0 + 1

  const apply = () => {
    const n = Number(operand.replace(',', '.'))
    if (!operand.trim() || !Number.isFinite(n)) return useProject.getState().notify('error', 'Masukkan angka untuk operasi ini')
    const values = grid.slice(rect.r0, rect.r1 + 1).map(row => row.slice(rect.c0, rect.c1 + 1).map(v => applyOp(v, op, n)))
    writeValues(`${op} ${n}`, item, rect.r0, rect.c0, values)
  }
  const interp = (dir: 'h' | 'v' | 'both') =>
    writeValues(`Interpolasi ${dir}`, item, rect.r0, rect.c0, interpolate(grid, rect, dir, xs, ys))
  const soften = () =>
    writeValues('Haluskan', item, rect.r0, rect.c0, smooth(grid, rect, strength, xs, ys))
  const step = (dir: 1 | -1) =>
    writeValues('Langkah', item, rect.r0, rect.c0, stepCells(bin, item.block, item.conv, rect, dir))

  const along = cols === 1 && rows > 1 ? item.y : item.x
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <form className="flex gap-1" onSubmit={e => { e.preventDefault(); apply() }}>
          {OPS.map(([o, label]) => (
            <button type="button" key={o} title={label} aria-label={label} aria-pressed={op === o} className={`btn num w-7 ${op === o ? 'btn-on' : ''}`} onClick={() => setOp(o)}>{o}</button>
          ))}
          <input className="field num w-20" aria-label="Nilai operasi" value={operand} onChange={e => setOperand(e.target.value)} />
          <button className="btn" disabled={ro}>Terapkan</button>
        </form>
        <span className="h-5 border-l border-line" />
        <button className="btn" disabled={ro} title="Naik satu langkah raw (PageUp)" onClick={() => step(1)}>Naik</button>
        <button className="btn" disabled={ro} title="Turun satu langkah raw (PageDown)" onClick={() => step(-1)}>Turun</button>
        <span className="h-5 border-l border-line" />
        <button className="btn" disabled={ro || w < 3} title="Mengikuti jarak axis X; pilih minimal 3 kolom" onClick={() => interp('h')}>Interpolasi H</button>
        <button className="btn" disabled={ro || h < 3} title="Mengikuti jarak axis Y; pilih minimal 3 baris" onClick={() => interp('v')}>Interpolasi V</button>
        <button className="btn" disabled={ro || w < 2 || h < 2 || w * h < 6} title="Bilinear dari empat sudut pilihan, mengikuti jarak axis" onClick={() => interp('both')}>Interpolasi 2D</button>
        <span className="h-5 border-l border-line" />
        <button className="btn" disabled={ro} title="Haluskan sel terpilih terhadap tetangganya, mengikuti jarak axis. Tekan lagi untuk hasil lebih halus." onClick={soften}>Haluskan</button>
        <select className="field" aria-label="Kekuatan smoothing" value={strength} disabled={ro} onChange={e => setStrength(Number(e.target.value))}>
          {STRENGTHS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
        <span className="num text-xs text-dim">{h}×{w} sel</span>
        {trace && <span className="num text-xs text-accent">Aktif: {formatValue(trace.point.z, item.decimals)} {item.units}</span>}
        {!available && <span className="text-xs text-dim">Tracing tidak tersedia: axis tabel tidak dikenali</span>}
        <div className="ml-auto flex gap-1">
          {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map(v => (
            <button key={v} aria-pressed={view === v} className={`btn ${view === v ? 'btn-on' : ''}`} onClick={() => setView(v)}>{VIEWS[v]}</button>
          ))}
        </div>
      </div>
      <div className={`flex min-h-0 flex-1 ${flat ? 'flex-col' : ''}`}>
        {view !== 'chart' && (
          <div className={`overflow-auto p-2 ${view === 'both' ? (flat ? 'shrink-0' : 'max-w-[68%] shrink-0') : 'flex-1'}`}>
            <MapGrid item={item} bin={bin} grid={grid} trace={trace?.cells ?? null} />
          </div>
        )}
        {view !== 'grid' && (
          <div className="min-h-0 min-w-0 flex-1 border-l border-line">
            {flat
              ? <CurveChart values={grid.flat()} labels={axisLabels(bin, along)} decimals={item.decimals} live={trace ? (along === item.y ? trace.row : trace.col) : null}
                  xTitle={`${along.label} (${along.units})`} yTitle={`${item.title} (${item.units})`}
                  selected={i => (along === item.y ? i >= rect.r0 && i <= rect.r1 : i >= rect.c0 && i <= rect.c1)} />
              : <Surface3D item={item} grid={grid} xs={xs} ys={ys} rect={rect} live={trace?.point ?? null} />}
          </div>
        )}
      </div>
    </div>
  )
}
