import { createItemDiffer, type ItemDiff } from '../core/compare.ts'
import { useProject } from '../store/project.ts'

/** Satu differ untuk semua panel, supaya tiap perubahan BIN hanya dihitung sekali. */
const differ = createItemDiffer()

const NONE: ItemDiff[] = []

export function useItemDiffs() {
  const def = useProject(s => s.def)
  const bin = useProject(s => s.bin)
  const ref = useProject(s => s.ref)
  return def && bin && ref ? differ(def, bin, ref) : NONE
}
