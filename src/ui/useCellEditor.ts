import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Rect } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { useProject } from '../store/project.ts'
import type { Cell } from './useGridSelection.ts'

interface Draft { text: string; cell: Cell; rect: Rect }

/** Ketikan di sel. Tujuan penulisan dikunci saat mulai, jadi pilihan yang berubah dari luar tidak memindahkannya. */
export function useCellEditor(item: XdfTable, box: RefObject<HTMLElement | null>, save: (v: number, area: Rect) => void) {
  const [draft, setState] = useState<Draft | null>(null)
  /** Salinan sinkron: memindahkan fokus memicu onBlur sebelum React merender ulang. */
  const current = useRef<Draft | null>(null)
  const setDraft = (d: Draft | null) => { current.current = d; setState(d) }
  useEffect(() => setDraft(null), [item])

  return {
    draft,
    start: (text: string, cell: Cell, rect: Rect) => setDraft({ text, cell, rect }),
    change: (text: string) => { if (current.current) setDraft({ ...current.current, text }) },
    finish: (commit: boolean) => {
      const d = current.current
      if (!d) return
      setDraft(null)
      if (commit && d.text.trim()) {
        const v = Number(d.text.replace(',', '.'))
        if (Number.isFinite(v)) save(v, d.rect)
        else useProject.getState().notify('error', `"${d.text}" bukan angka`)
      }
      box.current?.focus()
    },
  }
}
