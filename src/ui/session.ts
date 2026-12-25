import { isDirty, isXdfDirty, useProject } from '../store/project.ts'
import { createAutosave, useSession } from '../store/session.ts'
import { idbStorage } from '../store/sessionDb.ts'
import { loadSampleProject } from './sample.ts'

const storage = idbStorage()
const autosave = createAutosave(storage)
const empty = () => !useProject.getState().bin && !useProject.getState().def

/** Pulihkan sesi terakhir, atau muat sample. File yang keburu dibuka pengguna tidak pernah ditimpa. */
export async function startSession() {
  try {
    const session = await storage.read()
    if (session && empty()) {
      const { restore, notify } = useProject.getState()
      const readable = restore(session)
      const s = useProject.getState()
      if (readable && (!s.isSample || isDirty(s) || isXdfDirty(s))) notify('info', `Sesi terakhir dipulihkan: ${s.binName || s.xdfName}`)
    }
  } catch (e) {
    useProject.getState().notify('warn', `Sesi terakhir tidak bisa dibaca: ${(e as Error).message}`)
  }
  if (empty()) await loadSampleProject(empty)
  autosave.start()
  document.addEventListener('visibilitychange', () => { if (document.hidden) void autosave.flush() })
}

export async function resetSession() {
  if (!window.confirm('Hapus sesi tersimpan dan mulai ulang dari sample? BIN, XDF, dan pengaturan checksum yang belum diekspor akan hilang.')) return
  useProject.getState().reset()
  await autosave.flush()
  await loadSampleProject()
}

/** Editan hanya hilang saat halaman ditutup jika belum diekspor dan belum tersimpan di sesi. */
export const hasUnsavedEdits = () => (isDirty(useProject.getState()) || isXdfDirty(useProject.getState())) && useSession.getState().status !== 'saved'
