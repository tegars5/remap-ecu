import { create } from 'zustand'
import { SESSION_KEYS, useProject, type ProjectState, type Session } from './project.ts'

export interface SessionStorage {
  read: () => Promise<Session | null>
  write: (session: Session) => Promise<void>
  clear: () => Promise<void>
}

export type SessionStatus = 'idle' | 'pending' | 'saved' | 'error'
export const useSession = create<{ status: SessionStatus }>()(() => ({ status: 'idle' }))

const snapshot = (s: ProjectState) => Object.fromEntries(SESSION_KEYS.map(k => [k, s[k]])) as unknown as Session

/** Simpan project setiap kali berubah. Penulisan tidak pernah tumpang tindih; project kosong menghapus sesi. */
export function createAutosave(storage: SessionStorage, delay = 400) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let waiting = false
  let running: Promise<void> | null = null

  const run = async () => {
    while (waiting) {
      waiting = false
      try {
        const s = useProject.getState()
        await (s.bin || s.def ? storage.write(snapshot(s)) : storage.clear())
        if (!waiting) useSession.setState({ status: 'saved' })
      } catch (e) {
        // Cukup sekali; indikator di toolbar tetap menunjukkan masalahnya.
        if (useSession.getState().status !== 'error') {
          useProject.getState().notify('warn', `Sesi tidak bisa disimpan otomatis: ${(e as Error).message}. Ekspor BIN agar editan tidak hilang.`)
        }
        useSession.setState({ status: 'error' })
      }
    }
    running = null
  }
  const flush = (): Promise<void> => {
    clearTimeout(timer)
    if (waiting && !running) running = run()
    return running ?? Promise.resolve()
  }
  const schedule = () => {
    waiting = true
    if (useSession.getState().status !== 'error') useSession.setState({ status: 'pending' })
    clearTimeout(timer)
    timer = setTimeout(() => void flush(), delay)
  }
  return {
    /** Mulai mengikuti project; mengembalikan fungsi untuk berhenti. */
    start() {
      schedule()
      const stop = useProject.subscribe((s, prev) => { if (SESSION_KEYS.some(k => s[k] !== prev[k])) schedule() })
      return () => { stop(); clearTimeout(timer) }
    },
    flush,
  }
}
