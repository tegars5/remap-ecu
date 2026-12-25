import { create } from 'zustand'
import { guessDraft } from '../core/guess.ts'
import { emptyDraft, readDraft, usualLsbFirst, type ItemDraft } from '../core/xdfWrite.ts'
import { useProject } from './project.ts'

/** Definisi yang sedang dibuat (`id` null) atau diubah di dialog. */
interface Builder { open: { id: string | null; draft: ItemDraft } | null }
export const useBuilder = create<Builder>()(() => ({ open: null }))

const category = () => {
  const { def, selectedId } = useProject.getState()
  return def?.items.find(i => i.id === selectedId)?.categories ?? []
}

export function openBuilder(id: string | null) {
  const { def, xdfText, hexCursor, notify } = useProject.getState()
  try {
    const draft = id === null ? emptyDraft({ address: hexCursor, lsbFirst: usualLsbFirst(def), categories: category() }) : readDraft(xdfText, id)
    useBuilder.setState({ open: { id, draft } })
  } catch (e) {
    notify('error', (e as Error).message)
  }
}

/** Buat parameter dari rentang byte yang dipilih di hex viewer. */
export function openBuilderAt(start: number, length: number) {
  const { bin, def, notify } = useProject.getState()
  if (!bin) return
  if (length > 65536) return notify('error', 'Pilih paling banyak 65536 byte')
  useBuilder.setState({ open: { id: null, draft: { ...guessDraft(bin, start, length, usualLsbFirst(def)), categories: category() } } })
}

export const closeBuilder = () => useBuilder.setState({ open: null })
