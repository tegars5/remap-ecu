import { useMemo, useState } from 'react'
import type { XdfItem } from '../core/types.ts'
import { openBuilder } from '../store/builder.ts'
import { useProject } from '../store/project.ts'
import { Icon } from './Icon.tsx'
import { Dot } from './Status.tsx'
import { useItemDiffs } from './useItemDiffs.ts'

const KIND = { table: ['TBL', 'Tabel'], scalar: ['VAL', 'Scalar'], flag: ['FLG', 'Flag'] } as const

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
    <nav className="flex w-56 shrink-0 flex-col border-r border-line bg-panel" aria-label="Daftar parameter">
      <div className="flex gap-2 border-b border-line p-2">
        <div className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-dim"><Icon name="search" /></span>
          <input className="field w-full pl-7" placeholder="Cari parameter" aria-label="Cari parameter" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <button className="btn btn-icon" disabled={!hasBin} aria-label="Tambah parameter" title="Buat definisi parameter baru" onClick={() => openBuilder(null)}><Icon name="plus" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {!def && <p className="px-1 py-3 leading-relaxed text-dim">Buka file XDF untuk melihat parameter{hasBin && ', atau tekan tombol + untuk membuat definisi sendiri'}.</p>}
        {def && !groups.length && <p className="px-1 py-3 leading-relaxed text-dim">{def.items.length ? 'Tidak ada parameter yang cocok.' : 'XDF ini belum berisi parameter. Tekan tombol + untuk membuatnya.'}</p>}
        {groups.map(([name, items]) => (
          <section key={name}>
            <h2 className="head px-2 pt-4 pb-1.5">{name}</h2>
            {items.map(i => (
              <button key={i.id} onClick={() => open(i.id)} title={i.description || i.title} aria-current={i.id === selectedId || undefined}
                className={`relative mb-px flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left transition-colors ${
                  i.id === selectedId ? 'bg-accent/12 font-medium before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-accent' : 'text-ink/85 hover:bg-elevated hover:text-ink'}`}>
                <span className="num rounded bg-elevated px-1 py-px text-[9px] text-dim" title={KIND[i.kind][1]}>{KIND[i.kind][0]}</span>
                <span className="flex-1 truncate">{i.title}</span>
                {changed.has(i.id) && <span className="inline-flex items-center gap-1 text-[10px] font-normal text-warn" title="Berbeda dari BIN referensi"><Dot tone="warn" />beda</span>}
              </button>
            ))}
          </section>
        ))}
      </div>
      {def && def.warnings.length > 0 && (
        <details className="max-h-40 overflow-y-auto border-t border-line p-3 text-xs">
          <summary className="cursor-pointer text-warn">{def.warnings.length} peringatan XDF</summary>
          <ul className="mt-1 list-disc pl-4 text-dim">{def.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </details>
      )}
    </nav>
  )
}
