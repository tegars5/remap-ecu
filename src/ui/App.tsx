import { useEffect } from 'react'
import { useProject, type Tab } from '../store/project.ts'
import { hasUnsavedLog, useRt } from '../store/rt.ts'
import { AfrPanel } from './AfrPanel.tsx'
import { ChecksumPanel } from './ChecksumPanel.tsx'
import { ComparePanel } from './ComparePanel.tsx'
import { Dashboard } from './Dashboard.tsx'
import { EditorPanel } from './EditorPanel.tsx'
import { ErrorBoundary } from './ErrorBoundary.tsx'
import { DraftDialog } from './DraftDialog.tsx'
import { Guide, openGuideOnce } from './Guide.tsx'
import { HexView } from './HexView.tsx'
import { ParamList } from './ParamList.tsx'
import { RtBar } from './RtBar.tsx'
import { Toolbar } from './Toolbar.tsx'
import { Icon } from './Icon.tsx'
import { hasUnsavedEdits, startSession } from './session.ts'

const TABS: [Tab, string][] = [
  ['editor', 'Editor'], ['hex', 'Hex'], ['compare', 'Compare'], ['checksum', 'Checksum'], ['dashboard', 'Dashboard'], ['afr', 'Koreksi AFR'],
]
const TOAST = { info: 'border-l-good', warn: 'border-l-warn', error: 'border-l-bad' }
const TOAST_LABEL = { info: 'Info', warn: 'Peringatan', error: 'Error' }

function ToastView() {
  const toast = useProject(s => s.toast)
  const dismiss = useProject(s => s.dismiss)
  useEffect(() => {
    if (!toast || toast.kind === 'error') return
    const t = setTimeout(dismiss, 6000)
    return () => clearTimeout(t)
  }, [toast, dismiss])
  if (!toast) return null
  return (
    <div role="status" className={`fixed right-4 bottom-16 z-40 flex max-w-md items-start gap-3 rounded-lg border border-l-4 border-edge bg-elevated py-2.5 pr-2 pl-3 shadow-xl shadow-black/50 ${TOAST[toast.kind]}`}>
      <p className="py-1"><strong>{TOAST_LABEL[toast.kind]}:</strong> {toast.text}</p>
      <button className="btn btn-ghost btn-icon" aria-label="Tutup" onClick={dismiss}><Icon name="close" /></button>
    </div>
  )
}

let started = false

export function App() {
  const tab = useProject(s => s.tab)
  const setTab = useProject(s => s.setTab)
  const selectedId = useProject(s => s.selectedId)

  useEffect(() => {
    // StrictMode menjalankan efek dua kali; sesi cukup dimulai sekali.
    if (!started) {
      started = true
      // Pengguna yang kembali ke project-nya sendiri tidak perlu panduan.
      void startSession().then(() => { if (useProject.getState().isSample) openGuideOnce() })
    }
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest('input, select, textarea')) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); useProject.getState().undo() }
      if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); useProject.getState().redo() }
    }
    const onLeave = (e: BeforeUnloadEvent) => { if (hasUnsavedEdits() || hasUnsavedLog(useRt.getState())) e.preventDefault() }
    window.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', onLeave)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('beforeunload', onLeave)
    }
  }, [])

  return (
    <div className="flex h-full flex-col">
      <Toolbar />
      <div className="flex min-h-0 flex-1">
        <ParamList />
        <main className="flex min-w-0 flex-1 flex-col">
          <div role="tablist" className="flex h-9 shrink-0 gap-1 border-b border-line bg-panel px-2">
            {TABS.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className={`relative my-1 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors after:absolute after:inset-x-3 after:-bottom-1 after:h-0.5 after:rounded-full ${tab === id ? 'text-ink after:bg-accent' : 'text-dim hover:bg-elevated hover:text-ink'}`}>{label}</button>
            ))}
          </div>
          <div className="min-h-0 flex-1">
            <ErrorBoundary resetKey={`${tab}:${selectedId}`}>
              {tab === 'editor' && <EditorPanel />}
              {tab === 'hex' && <HexView />}
              {tab === 'compare' && <ComparePanel />}
              {tab === 'checksum' && <ChecksumPanel />}
              {tab === 'dashboard' && <Dashboard />}
              {tab === 'afr' && <AfrPanel />}
            </ErrorBoundary>
          </div>
        </main>
      </div>
      <RtBar />
      <DraftDialog />
      <Guide />
      <ToastView />
    </div>
  )
}
