import { useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { hex } from '../core/binary.ts'
import { copyItemPatches, diffRegions } from '../core/compare.ts'
import { formatValue, readFlag, readGrid } from '../core/table.ts'
import { useProject } from '../store/project.ts'
import { delta, extent, heat } from './colors.ts'
import { confirmDiscard, IMAGE_FILES, openWith, readImage } from './files.ts'
import { StaticGrid } from './StaticGrid.tsx'
import { useItemDiffs } from './useItemDiffs.ts'

const MODES = { delta: 'Selisih', work: 'BIN kerja', ref: 'Referensi' } as const

export function ComparePanel() {
  const s = useProject(useShallow(p => ({
    bin: p.bin, ref: p.ref, selectedId: p.selectedId, binName: p.binName, refName: p.refName,
    commit: p.commit, loadRef: p.loadRef, swapRef: p.swapRef, select: p.select, selectOffset: p.selectOffset, setTab: p.setTab,
  })))
  const { bin, ref, selectedId } = s
  const [mode, setMode] = useState<keyof typeof MODES>('delta')
  const items = useItemDiffs()
  const regions = useMemo(() => (bin && ref ? diffRegions(bin, ref) : []), [bin, ref])
  if (!bin || !ref) return <p className="p-4 text-dim">Buka file BIN terlebih dahulu.</p>

  const current = items.find(d => d.item.id === selectedId)
  const item = current?.item
  const copy = () => {
    if (!item) return
    const patches = copyItemPatches(item, bin, ref)
    if (!patches.length) return useProject.getState().notify('info', 'Byte item ini sudah sama; bedanya berasal dari parameter lain yang dipakai persamaannya')
    s.commit(`Salin dari referensi: ${item.title}`, patches)
  }
  let body = null
  if (item?.kind === 'table') {
    const a = readGrid(bin, item.block, item.conv)
    const b = readGrid(ref, item.block, item.conv)
    const grid = mode === 'work' ? a : mode === 'ref' ? b : a.map((row, r) => row.map((v, c) => v - b[r][c]))
    const [min, max] = extent(mode === 'delta' ? grid : [...a, ...b])
    body = <StaticGrid item={item} bin={bin} grid={grid} signed={mode === 'delta'}
      color={v => (mode === 'delta' ? delta(v, Math.max(Math.abs(min), Math.abs(max))) : heat(v, min, max))} />
  } else if (item) {
    const show = (d: Uint8Array) => item.kind === 'flag' ? (readFlag(d, item) ? 'Aktif' : 'Nonaktif')
      : `${formatValue(readGrid(d, item.block, item.conv)[0][0], item.decimals)} ${item.units}`
    body = <p className="num text-base">{show(ref)} <span className="text-dim">menjadi</span> {show(bin)}</p>
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-2 text-xs">
        <span><span className="text-dim">Kerja</span> {s.binName}</span>
        <span><span className="text-dim">Referensi</span> {s.refName}</span>
        <button className="btn" onClick={() => openWith(IMAGE_FILES, async f => {
          const image = await readImage(f)
          if (image) s.loadRef(image.bin, f.name, image.layout)
        })}>Buka referensi</button>
        <button className="btn" onClick={() => {
          const p = useProject.getState()
          if (confirmDiscard({ xdf: p.isSample && !p.refIsSample })) s.swapRef()
        }}>Tukar</button>
        <span className="num ml-auto text-dim">
          {regions.reduce((n, r) => n + r.count, 0)} byte berbeda di {regions.length} region
        </span>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="w-80 shrink-0 overflow-y-auto border-r border-line">
          <h2 className="head px-3 pt-3 pb-1">Item berbeda ({items.length})</h2>
          {!items.length && <p className="px-3 text-dim">Tidak ada perbedaan pada item XDF.</p>}
          {items.map(d => (
            <button key={d.item.id} onClick={() => s.select(d.item.id)}
              className={`flex w-full cursor-pointer gap-2 border-l-2 px-3 py-1 text-left hover:bg-raised ${d.item.id === selectedId ? 'border-accent bg-raised' : 'border-transparent'}`}>
              <span className="flex-1 truncate">{d.item.title}</span>
              <span className="num text-xs text-dim">
                {d.item.kind === 'flag' ? 'flag' : `${d.changed}/${d.total} · maks ${d.maxDelta > 0 ? '+' : ''}${formatValue(d.maxDelta, d.item.decimals)}`}
              </span>
            </button>
          ))}
          <h2 className="head px-3 pt-4 pb-1">Region byte</h2>
          {regions.slice(0, 500).map(r => (
            <button key={r.start} className="num flex w-full cursor-pointer justify-between px-3 py-0.5 text-xs hover:bg-raised"
              onClick={() => { s.selectOffset(r.start); s.setTab('hex') }}>
              <span>0x{hex(r.start, 6)}–0x{hex(r.end, 6)}</span><span className="text-dim">{r.count} byte</span>
            </button>
          ))}
          {regions.length > 500 && <p className="px-3 text-dim">{regions.length - 500} region lain tidak ditampilkan.</p>}
        </div>
        <div className="min-w-0 flex-1 overflow-auto p-3">
          {!item && <p className="text-dim">Pilih item yang berbeda di daftar kiri.</p>}
          {item && (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="mr-2 font-semibold">{item.title}</h2>
                {item.kind === 'table' && (Object.keys(MODES) as (keyof typeof MODES)[]).map(m => (
                  <button key={m} aria-pressed={mode === m} className={`btn ${mode === m ? 'btn-on' : ''}`} onClick={() => setMode(m)}>{MODES[m]}</button>
                ))}
                <button className="btn" onClick={copy}>Salin dari referensi</button>
              </div>
              {body}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
