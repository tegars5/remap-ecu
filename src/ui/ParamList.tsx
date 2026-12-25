import { useMemo, useState } from 'react'
import type { XdfItem } from '../core/types.ts'
import { openBuilder } from '../store/builder.ts'
import { useProject } from '../store/project.ts'
import { useItemDiffs } from './useItemDiffs.ts'

const KIND = { table: 'TBL', scalar: 'VAL', flag: 'FLG' } as const

export function ParamList() {
  const def = useProject(s => s.def)
  const hasBin = useProject(s => !!s.bin)
  const selectedId = useProject(s => s.selectedId)
  const [query, setQuery] = useState('')

  const diffs = useItemDiffs()
  const changed = useMemo(() => new Set(diffs.map(d => d.item.id)), [diffs])
  const groups = useMemo(() => {
    const out = new Map<string, XdfItem[]>()
    const q = query.trim().toLowerCase()
    for (const item of def?.items ?? []) {
      if (q && !`${item.title} ${item.description}`.toLowerCase().includes(q)) continue
      for (const c of item.categories.length ? item.categories : ['Tanpa kategori']) {
        out.set(c, [...(out.get(c) ?? []), item])
      }
    }
    return [...out]
  }, [def, query])

  const open = (id: string) => {
    const s = useProject.getState()
    s.select(id)
    if (s.tab === 'dashboard' || s.tab === 'checksum' || s.tab === 'afr') s.setTab('editor')
  }

  return (
    <nav className="flex w-60 shrink-0 flex-col border-r border-line bg-panel" aria-label="Daftar parameter">
      <div className="flex gap-2 border-b border-line p-2">
        <input className="field min-w-0 flex-1" placeholder="Cari parameter" aria-label="Cari parameter" value={query} onChange={e => setQuery(e.target.value)} />
        <button className="btn" disabled={!hasBin} title="Buat definisi parameter baru" onClick={() => openBuilder(null)}>Tambah</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        {!def && <p className="p-3 text-dim">Buka file XDF untuk melihat parameter{hasBin && ', atau tekan Tambah untuk membuat definisi sendiri'}.</p>}
        {def && !groups.length && <p className="p-3 text-dim">{def.items.length ? 'Tidak ada parameter yang cocok.' : 'XDF ini belum berisi parameter. Tekan Tambah untuk membuatnya.'}</p>}
        {groups.map(([name, items]) => (
          <section key={name}>
            <h2 className="head px-3 pt-3 pb-1">{name}</h2>
            {items.map(i => (
              <button key={i.id} onClick={() => open(i.id)} title={i.description}
                className={`flex w-full cursor-pointer items-center gap-2 border-l-2 px-3 py-1 text-left hover:bg-raised ${
                  i.id === selectedId ? 'border-accent bg-raised' : 'border-transparent'}`}>
                <span className="num text-[10px] text-dim">{KIND[i.kind]}</span>
                <span className="flex-1 truncate">{i.title}</span>
                {changed.has(i.id) && <span className="text-[10px] text-warn" title="Berbeda dari BIN referensi">beda</span>}
              </button>
            ))}
          </section>
        ))}
      </div>
      {def && def.warnings.length > 0 && (
        <details className="max-h-40 overflow-y-auto border-t border-line p-2 text-xs">
          <summary className="cursor-pointer text-warn">{def.warnings.length} peringatan XDF</summary>
          <ul className="mt-1 list-disc pl-4 text-dim">{def.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </details>
      )}
    </nav>
  )
}
