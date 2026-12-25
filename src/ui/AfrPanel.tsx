import { useMemo, useState } from 'react'
import { formatValue, readGrid } from '../core/table.ts'
import type { XdfDefinition } from '../core/types.ts'
import { correctedValues, type AfrCell, type AfrOptions, type Verdict } from '../rt/afr.ts'
import type { Log } from '../rt/log.ts'
import { applyAfr, FIXED, isApplied, resolveAfr, runAfr, useAfr } from '../store/afr.ts'
import { useProject } from '../store/project.ts'
import { useRt } from '../store/rt.ts'
import { delta, extent, heat } from './colors.ts'
import { StaticGrid } from './StaticGrid.tsx'

const VIEWS = { percent: 'Koreksi %', error: 'Selisih AFR', afr: 'AFR terukur', hits: 'Jumlah sampel', result: 'Fuel map baru' } as const
type View = keyof typeof VIEWS

const REASONS: [Verdict, string][] = [['transient', 'transien'], ['cut', 'fuel cut/sensor jenuh'], ['cold', 'mesin dingin'], ['noData', 'data tidak lengkap']]

function NumberField({ label, value, min, max, optional, onChange }: {
  label: string; value: number | null; min: number; max: number; optional?: boolean; onChange: (v: number | null) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const save = () => {
    if (text === null) return
    setText(null)
    if (!text.trim()) return optional ? onChange(null) : undefined
    const v = Number(text.replace(',', '.'))
    if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)))
  }
  return (
    <label className="flex items-center justify-between gap-2 text-xs text-dim">{label}
      <input className="field num w-20 text-right" value={text ?? value ?? ''} placeholder={optional ? 'mati' : undefined}
        onChange={e => setText(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') save() }} />
    </label>
  )
}

const shown = (cells: AfrCell[][], pick: (c: AfrCell) => number | null) => cells.map(row => row.map(c => pick(c) ?? NaN))

function Analysis({ def, bin, log }: { def: XdfDefinition; bin: Uint8Array; log: Log }) {
  const { fuelId, targetId, fixedTarget, options, applied, setOptions } = useAfr()
  const undoStack = useProject(s => s.undoStack)
  const [view, setView] = useState<View>('percent')
  const setup = useMemo(() => resolveAfr(def, bin, { fuelId, targetId }), [def, bin, fuelId, targetId])
  const { fuel, target } = setup
  const analysis = useMemo(
    () => (fuel ? runAfr(bin, log, fuel, target, { fixedTarget, options }) : null), [bin, log, fuel, target, fixedTarget, options])
  const done = !!fuel && isApplied(applied, undoStack, log, fuel)
  const cells = analysis?.cells.flat() ?? []
  const ready = cells.filter(c => c.percent !== null)
  const clamped = cells.filter(c => c.clamped).length
  const option = (key: keyof AfrOptions) => (v: number | null) => setOptions({ [key]: v })

  let grid = null
  if (fuel && analysis) {
    const now = readGrid(bin, fuel.block, fuel.conv)
    const values = view === 'percent' ? shown(analysis.cells, c => c.percent)
      : view === 'error' ? shown(analysis.cells, c => c.afr - c.target)
        : view === 'afr' ? shown(analysis.cells, c => c.afr)
          : view === 'hits' ? shown(analysis.cells, c => c.hits || null)
            : done ? now : correctedValues(now, analysis.cells).map((row, r) => row.map((v, c) => v ?? now[r][c]))
    const signed = view === 'percent' || view === 'error'
    const [min, max] = extent(values)
    grid = <StaticGrid item={fuel} bin={bin} grid={values} signed={signed}
      decimals={view === 'hits' ? 0 : view === 'result' ? fuel.decimals : view === 'percent' ? 1 : 2}
      color={v => (signed ? delta(v, Math.max(Math.abs(min), Math.abs(max))) : heat(v, min, max))}
      mark={(r, c) => analysis.cells[r][c].percent !== null}
      title={(r, c) => {
        const x = analysis.cells[r][c]
        if (!x.hits) return 'Tidak ada sampel'
        return `${x.hits} sampel · AFR ${x.afr.toFixed(2)} · target ${x.target.toFixed(2)} · ${
          x.percent === null ? 'sampel kurang' : `koreksi ${x.percent.toFixed(1)}%${x.clamped ? ' (dibatasi)' : ''}${done ? ' sudah diterapkan' : ` · ${formatValue(now[r][c], fuel.decimals)} menjadi ${formatValue(now[r][c] * (1 + x.percent / 100), fuel.decimals)}`}`}`
      }} />
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="w-72 shrink-0 space-y-3 overflow-y-auto border-r border-line p-3">
        <h2 className="head">Tabel</h2>
        <label className="flex flex-col gap-1 text-xs text-dim">Fuel map
          <select className="field" value={fuel?.id ?? ''} onChange={e => useAfr.setState({ fuelId: e.target.value })}>
            {!fuel && <option value="">Pilih tabel</option>}
            {setup.fuels.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-dim">Target AFR
          <select className="field" value={target?.id ?? FIXED} onChange={e => useAfr.setState({ targetId: e.target.value })}>
            {setup.targets.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
            <option value={FIXED}>Nilai tetap</option>
          </select>
        </label>
        {!target && <NumberField label="Target tetap (AFR)" value={fixedTarget} min={10} max={16} onChange={v => v !== null && useAfr.setState({ fixedTarget: v })} />}
        <h2 className="head pt-2">Filter data</h2>
        <NumberField label="Sampel minimum per sel" value={options.minHits} min={1} max={10000} onChange={option('minHits')} />
        <NumberField label="Suhu mesin minimum (°C)" value={options.minEct} min={-40} max={150} optional onChange={option('minEct')} />
        <NumberField label="Perubahan TPS maks (%/detik)" value={options.maxTpsRate} min={1} max={1000} onChange={option('maxTpsRate')} />
        <NumberField label="Jeda setelah transien (ms)" value={options.settleMs} min={0} max={5000} onChange={option('settleMs')} />
        <h2 className="head pt-2">Batas aman</h2>
        <NumberField label="Koreksi maksimum (±%)" value={options.maxPercent} min={1} max={25} onChange={option('maxPercent')} />
        {analysis && (
          <div className="num space-y-1 border-t border-line pt-3 text-xs" data-testid="afr-summary">
            <p>{analysis.counts.used} dari {log.samples.length} sampel dipakai</p>
            {REASONS.map(([k, label]) => analysis.counts[k] > 0 && <p key={k} className="text-dim">{analysis.counts[k]} diabaikan: {label}</p>)}
            <p>{ready.length} sel siap dikoreksi</p>
            {clamped > 0 && <p className="text-warn">{clamped} sel dipotong ke ±{options.maxPercent}%</p>}
          </div>
        )}
        <button className="btn btn-on w-full" disabled={!ready.length || done} onClick={() => fuel && analysis && applyAfr(log, fuel, analysis)}>
          Terapkan ke {fuel?.title ?? 'fuel map'}
        </button>
        {done && <p className="text-xs text-warn">Koreksi dari log ini sudah diterapkan. Rekam log baru untuk memeriksa hasilnya, atau Undo untuk membatalkan.</p>}
        <p className="text-xs text-dim">Log harus direkam dengan fuel map yang sedang dibuka, dan koreksi closed loop O2 nonaktif. Periksa hasilnya di dyno dengan wideband.</p>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
          {(Object.keys(VIEWS) as View[]).map(v => (
            <button key={v} aria-pressed={view === v} className={`btn ${view === v ? 'btn-on' : ''}`} onClick={() => setView(v)}>{VIEWS[v]}</button>
          ))}
          <span className="num ml-auto text-xs text-dim">{log.name}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-3" data-testid="afr-grid">
          {grid ?? <p className="text-dim">Pilih fuel map dengan axis RPM di kiri.</p>}
          {grid && <p className="mt-2 text-xs text-dim">Garis oranye: sel yang {done ? 'sudah' : 'akan'} dikoreksi. Nilai positif berarti bahan bakar ditambah.</p>}
        </div>
      </div>
    </div>
  )
}

export function AfrPanel() {
  const def = useProject(s => s.def)
  const bin = useProject(s => s.bin)
  const log = useRt(s => s.log)
  if (!bin || !def) return <p className="p-4 text-dim">Buka file BIN dan XDF terlebih dahulu.</p>
  if (!log) return <p className="p-4 text-dim">Belum ada log. Rekam data live, buka CSV, atau putar log contoh lewat bar bawah.</p>
  return <Analysis def={def} bin={bin} log={log} />
}
