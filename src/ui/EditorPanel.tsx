import { useState } from 'react'
import { blockFits, hex } from '../core/binary.ts'
import { openBuilder } from '../store/builder.ts'
import { useProject, useSelectedItem } from '../store/project.ts'
import { HexView } from './HexView.tsx'
import { MapEditor } from './MapEditor.tsx'
import { FlagEditor, ScalarEditor } from './ScalarEditor.tsx'

export function EditorPanel() {
  const bin = useProject(s => s.bin)
  const def = useProject(s => s.def)
  const item = useSelectedItem()
  const [showHex, setShowHex] = useState(true)
  if (!bin) return <p className="p-4 text-dim">Buka file BIN dan XDF, atau muat sample.</p>
  if (!def) return <p className="p-4 text-dim">Buka file XDF yang cocok dengan BIN ini. Belum punya? Pilih byte di tab Hex, lalu buat parameternya sendiri.</p>
  if (!item) return <p className="p-4 text-dim">Pilih parameter di daftar kiri.</p>

  let body
  if (!blockFits(item.block, bin.length)) body = <p className="p-4 text-bad">Alamat item di luar ukuran BIN. XDF mungkin tidak cocok dengan file ini.</p>
  else if (item.kind === 'flag') body = <FlagEditor item={item} />
  else if (item.kind === 'scalar') body = <ScalarEditor item={item} />
  else body = <MapEditor item={item} />
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-baseline gap-3 border-b border-line px-3 py-2">
        <h2 className="text-sm font-semibold">{item.title}</h2>
        <span className="min-w-0 flex-1 truncate text-xs text-dim">{item.description}</span>
        <span className="num text-xs text-dim">0x{hex(item.block.address, 4)} · {item.block.format.bits}-bit</span>
        <button className="btn" onClick={() => openBuilder(item.id)}>Ubah definisi</button>
        <button className="btn" onClick={() => useProject.getState().deleteItem(item.id)}>Hapus definisi</button>
        <button className={`btn ${showHex ? 'btn-on' : ''}`} aria-pressed={showHex} onClick={() => setShowHex(!showHex)}>Hex</button>
      </div>
      {item.readOnlyReason && <p className="border-b border-line px-3 py-1 text-xs text-warn">Read-only: {item.readOnlyReason}</p>}
      <div className="min-h-0 flex-1 overflow-auto">{body}</div>
      {showHex && <div className="h-44 shrink-0 border-t border-line"><HexView /></div>}
    </div>
  )
}
