import type { ClipboardEvent } from 'react'
import { parseTsv, toTsv, type Rect } from '../core/table.ts'
import { useProject } from '../store/project.ts'
import type { MapActions } from './useMapActions.ts'

/** Salin dan tempel TSV yang kompatibel dengan spreadsheet. Selama sel diedit, clipboard milik input. */
export function useGridClipboard(grid: number[][], rect: Rect, editing: boolean, { fill, paste }: Pick<MapActions, 'fill' | 'paste'>) {
  const onCopy = (e: ClipboardEvent) => {
    if (editing) return
    e.preventDefault()
    e.clipboardData.setData('text/plain', toTsv(grid, rect))
  }
  const onPaste = (e: ClipboardEvent) => {
    if (editing) return
    e.preventDefault()
    try {
      const values = parseTsv(e.clipboardData.getData('text/plain'))
      if (values.length > 1 || values[0].length > 1) paste(values)
      else if (values[0][0] !== null) fill(values[0][0])
    } catch (err) {
      useProject.getState().notify('error', `Tempel gagal: ${(err as Error).message}`)
    }
  }
  return { onCopy, onPaste }
}
