import { useRef } from 'react'
import { blockFits, hex } from '../core/binary.ts'
import { openBuilder } from '../store/builder.ts'
import { useProject, useSelectedItem } from '../store/project.ts'
import { HexView } from './HexView.tsx'
import { Icon } from './Icon.tsx'
import { HEX_MAX, HEX_MIN, useLayout, VIEWS, type MapView } from './layout.ts'
import { MapEditor } from './MapEditor.tsx'
import { FlagEditor, ScalarEditor } from './ScalarEditor.tsx'
import { Empty } from './Status.tsx'

/** Panel Hex di bawah editor; tepi atasnya bisa digeser dengan mouse atau panah atas/bawah. */
function HexDock() {
  const height = useLayout(s => s.hexHeight)
  const setHeight = useLayout(s => s.setHexHeight)
  const dock = useRef<HTMLDivElement>(null)
  /** Selisih kursor dari tepi atas panel; null saat tidak digeser. */
  const grab = useRef<number | null>(null)
  const bottom = () => dock.current!.getBoundingClientRect().bottom
  return (
    <div ref={dock} data-testid="hex-dock" className="relative max-h-[50%] shrink-0 border-t border-edge" style={{ height }}>
      <div role="separator" aria-orientation="horizontal" aria-label="Tinggi panel Hex" tabIndex={0}
        aria-valuemin={HEX_MIN} aria-valuemax={HEX_MAX} aria-valuenow={height}
        className="absolute inset-x-0 -top-1 z-20 h-2 cursor-row-resize touch-none hover:bg-accent/40 focus-visible:bg-accent/40"
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId)
          grab.current = e.clientY - dock.current!.getBoundingClientRect().top
        }}
        onPointerMove={e => { if (grab.current !== null) setHeight(bottom() - e.clientY + grab.current) }}
        onLostPointerCapture={() => { grab.current = null }}
        onKeyDown={e => {
          const step = { ArrowUp: 18, ArrowDown: -18 }[e.key]
          // Mulai dari tinggi yang tampak, karena layar pendek bisa memotong nilai yang tersimpan.
          if (step) { e.preventDefault(); setHeight(dock.current!.offsetHeight + step) }
        }} />
      <HexView />
    </div>
  )
}

export function EditorPanel() {
  const bin = useProject(s => s.bin)
  const def = useProject(s => s.def)
  const item = useSelectedItem()
  const { view, setView, hexOpen, toggleHex } = useLayout()
  if (!bin) return <Empty>Buka file BIN dan XDF, atau muat sample.</Empty>
  if (!def) return <Empty>Buka file XDF yang cocok dengan BIN ini. Belum punya? Pilih byte di tab Hex, lalu buat parameternya sendiri.</Empty>
  if (!item) return <Empty>Pilih parameter di daftar kiri.</Empty>

  const fits = blockFits(item.block, bin.length)
  let body
  if (!fits) body = <Empty tone="text-bad">Alamat item di luar ukuran BIN. XDF mungkin tidak cocok dengan file ini.</Empty>
  else if (item.kind === 'flag') body = <FlagEditor item={item} />
  else if (item.kind === 'scalar') body = <ScalarEditor item={item} />
  else body = <MapEditor item={item} />
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="bar">
        <h2 className="max-w-[40%] shrink-0 truncate text-sm font-semibold" title={item.title}>{item.title}</h2>
        <span className="min-w-0 flex-1 truncate text-xs text-dim" title={item.description}>{item.description}</span>
        <span className="num pill text-dim">0x{hex(item.block.address, 4)} · {item.block.format.bits}-bit</span>
        <button className="btn btn-ghost" onClick={() => openBuilder(item.id)}><Icon name="edit" />Ubah definisi</button>
        <button className="btn btn-danger" onClick={() => useProject.getState().deleteItem(item.id)}><Icon name="trash" />Hapus definisi</button>
        <span className="divider" />
        {item.kind === 'table' && fits && (
          <div className="seg" role="group" aria-label="Tampilan tabel">
            {(Object.keys(VIEWS) as MapView[]).map(v => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{VIEWS[v]}</button>)}
          </div>
        )}
        <button className={`btn ${hexOpen ? 'btn-on' : ''}`} aria-pressed={hexOpen} title="Tampilkan byte item ini di bawah editor" onClick={toggleHex}>Hex</button>
      </div>
      {item.readOnlyReason && <p className="border-b border-warn/20 bg-warn/10 px-3 py-1 text-xs text-warn">Read-only: {item.readOnlyReason}</p>}
      <div className="min-h-0 flex-1 overflow-auto">{body}</div>
      {hexOpen && <HexDock />}
    </div>
  )
}
