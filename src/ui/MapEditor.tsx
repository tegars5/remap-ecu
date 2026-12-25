import { useMemo, useState, type CSSProperties } from 'react'
import { axisLabels, axisValues, formatValue, readGrid, type CellOp } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { useProject } from '../store/project.ts'
import { CurveChart } from './CurveChart.tsx'
import { Icon } from './Icon.tsx'
import { useLayout } from './layout.ts'
import { MapGrid } from './MapGrid.tsx'
import { Surface3D } from './Surface3D.tsx'
import { Dot } from './Status.tsx'
import { useMapActions } from './useMapActions.ts'
import { useTrace } from './useTrace.ts'

const OPS: [CellOp, string][] = [['+', 'Tambah'], ['-', 'Kurangi'], ['*', 'Kali'], ['%', 'Persen (±)'], ['=', 'Isi nilai']]
const STRENGTHS: [number, string][] = [[0.25, 'Ringan'], [0.5, 'Sedang'], [1, 'Kuat']]

export function MapEditor({ item }: { item: XdfTable }) {
  const bin = useProject(s => s.bin)!
  const rect = useProject(s => s.rect)
  const [op, setOp] = useState<CellOp>('%')
  const [operand, setOperand] = useState('2')
  const [strength, setStrength] = useState(0.5)
  const view = useLayout(s => s.view)

  const grid = useMemo(() => readGrid(bin, item.block, item.conv), [bin, item])
  const xs = useMemo(() => axisValues(bin, item.x), [bin, item])
  const ys = useMemo(() => axisValues(bin, item.y), [bin, item])
  const actions = useMapActions({ item, bin, grid, xs, ys, rect })
  const { available, trace } = useTrace(item, grid, xs, ys)
  const { rows, cols } = item.block
  const flat = rows === 1 || cols === 1
  /** Lebar tabel agar semua kolom terbaca tanpa digulir; grafik mendapat sisanya. */
  const width = useMemo(() => {
    const chars = grid.flat().reduce((n, v) => Math.max(n, formatValue(v, item.decimals).length), 4)
    return { need: `${72 + cols * 7}px + ${cols * chars}ch`, full: 96 + cols * 64,
      // Huruf 11–12px, sebesar yang muat; 0.61 adalah lebar angka monospace terlebar dibanding tinggi hurufnya.
      font: `clamp(11px, calc((100cqw - ${56 + cols * 7}px) / ${(cols * chars * 0.61).toFixed(1)}), 12px)` }
  }, [grid, item, cols])
  const ro = !!item.readOnlyReason
  const w = rect.c1 - rect.c0 + 1
  const h = rect.r1 - rect.r0 + 1

  const along = cols === 1 && rows > 1 ? item.y : item.x
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="bar flex-wrap">
        <form className="flex gap-1.5" onSubmit={e => { e.preventDefault(); actions.apply(op, operand) }}>
          <div className="seg" role="group" aria-label="Operasi">
          {OPS.map(([o, label]) => (
            <button type="button" key={o} title={label} aria-label={label} aria-pressed={op === o} className="num" onClick={() => setOp(o)}>{o}</button>
          ))}
          </div>
          <input className="field num w-16" aria-label="Nilai operasi" value={operand} onChange={e => setOperand(e.target.value)} />
          <button className="btn btn-primary" disabled={ro}>Terapkan</button>
        </form>
        <span className="divider" />
        <button className="btn" disabled={ro} title="Naik satu langkah raw (PageUp)" onClick={() => actions.step(1)}><Icon name="up" />Naik</button>
        <button className="btn" disabled={ro} title="Turun satu langkah raw (PageDown)" onClick={() => actions.step(-1)}><Icon name="down" />Turun</button>
        <span className="divider" />
        <span className="text-xs text-dim">Interpolasi</span>
        <div className="seg" role="group" aria-label="Interpolasi">
          <button aria-label="Interpolasi H" disabled={ro || w < 3} title="Mengikuti jarak axis X; pilih minimal 3 kolom" onClick={() => actions.interpolate('h')}>H</button>
          <button aria-label="Interpolasi V" disabled={ro || h < 3} title="Mengikuti jarak axis Y; pilih minimal 3 baris" onClick={() => actions.interpolate('v')}>V</button>
          <button aria-label="Interpolasi 2D" disabled={ro || w < 2 || h < 2 || w * h < 6} title="Bilinear dari empat sudut pilihan, mengikuti jarak axis" onClick={() => actions.interpolate('both')}>2D</button>
        </div>
        <span className="divider" />
        <button className="btn" disabled={ro} title="Haluskan sel terpilih terhadap tetangganya, mengikuti jarak axis. Tekan lagi untuk hasil lebih halus." onClick={() => actions.smooth(strength)}>Haluskan</button>
        <select className="field" aria-label="Kekuatan smoothing" value={strength} disabled={ro} onChange={e => setStrength(Number(e.target.value))}>
          {STRENGTHS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
        <span className="num ml-auto text-xs text-dim">{h}×{w} sel</span>
        {trace && <span className="num pill border-accent/40 text-accent"><Dot tone="accent" />Aktif: {formatValue(trace.point.z, item.decimals)} {item.units}</span>}
        {!available && <span className="text-xs text-dim" title="Axis tabel tidak dikenali">Tracing tidak tersedia</span>}
      </div>
      <div className={`flex min-h-0 flex-1 gap-2 p-2 ${rows === 1 ? 'flex-col' : ''}`}>
        {view !== 'chart' && (
          <div className={`card num text-[11px] @container overflow-auto p-2 ${rows === 1 ? '' : '[container-type:size]'} ${view === 'both' ? 'shrink-0' : 'flex-1'}`}
            style={{ '--cell-font': width.font, width: view === 'both' && rows > 1 ? `min(72%, max(${width.need}, min(62%, ${width.full}px)))` : undefined } as CSSProperties}>
            <MapGrid item={item} bin={bin} grid={grid} trace={trace?.cells ?? null} actions={actions} />
          </div>
        )}
        {view !== 'grid' && (
          <div className="card min-h-0 min-w-0 flex-1 overflow-hidden">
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
