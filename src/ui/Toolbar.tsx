import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { verifyChecksum } from '../core/checksum.ts'
import { FORMATS, type FileFormat } from '../core/hexFormats.ts'
import { decodeXdf } from '../core/xdfText.ts'
import { isDirty, isXdfDirty, useProject } from '../store/project.ts'
import { useSession } from '../store/session.ts'
import { confirmDiscard, exportBin, exportXdf, IMAGE_FILES, openWith, readBytes, readImage } from './files.ts'
import { openGuide } from './Guide.tsx'
import { loadSampleProject } from './sample.ts'
import { resetSession } from './session.ts'

function ChecksumBadge() {
  const bin = useProject(s => s.bin)
  const defs = useProject(s => s.checksums)
  const setTab = useProject(s => s.setTab)
  const state = useMemo(() => {
    const known = defs.filter(d => d.algorithm)
    if (!bin || !known.length) return { text: 'Checksum: belum diatur', cls: 'text-dim' }
    try {
      const bad = known.filter(d => !verifyChecksum(bin, d).valid).length
      return bad ? { text: 'Checksum: perlu koreksi', cls: 'text-warn' } : { text: 'Checksum: valid', cls: 'text-good' }
    } catch {
      return { text: 'Checksum: region salah', cls: 'text-bad' }
    }
  }, [bin, defs])
  return <button className={`btn ${state.cls}`} onClick={() => setTab('checksum')}>{state.text}</button>
}

const SESSION = { idle: '', pending: 'Menyimpan sesi…', saved: 'Sesi tersimpan', error: 'Sesi tidak tersimpan' }

function SessionStatus() {
  const status = useSession(s => s.status)
  return <span role="status" data-testid="session-status" className={`text-xs ${status === 'error' ? 'text-warn' : 'text-dim'}`}>{SESSION[status]}</span>
}

export function Toolbar() {
  const s = useProject(useShallow(p => ({
    bin: p.bin, savedBin: p.savedBin, binName: p.binName, xdfName: p.xdfName, undoStack: p.undoStack, redoStack: p.redoStack,
    undo: p.undo, redo: p.redo, loadBin: p.loadBin, loadXdf: p.loadXdf,
    hasXdf: !!p.def, xdfDirty: isXdfDirty(p), exportFormat: p.exportFormat, setExportFormat: p.setExportFormat,
  })))
  const dirty = useMemo(() => isDirty({ bin: s.bin, savedBin: s.savedBin }), [s.bin, s.savedBin])
  return (
    <header className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
      <h1 className="mr-2 text-sm font-bold tracking-wide">REMAP<span className="text-accent">ECU</span></h1>
      <button className="btn" onClick={() => openWith(IMAGE_FILES, async f => {
        const image = await readImage(f)
        if (image && confirmDiscard({ xdf: useProject.getState().isSample })) s.loadBin(image.bin, f.name, image.layout)
      })}>Buka BIN</button>
      <button className="btn" onClick={() => openWith('.xdf,.xml', async f => {
        const text = decodeXdf(await readBytes(f))
        if (confirmDiscard({ bin: false, xdf: true })) s.loadXdf(text, f.name)
      })}>Buka XDF</button>
      <button className="btn" onClick={() => confirmDiscard({ xdf: true }) && loadSampleProject()}>Muat sample</button>
      <button className="btn" title="Hapus sesi tersimpan dan mulai ulang dari sample" onClick={() => void resetSession()}>Reset sesi</button>
      <button className="btn" disabled={!s.bin} onClick={exportBin}>Ekspor BIN</button>
      <select className="field" aria-label="Format ekspor" disabled={!s.bin} value={s.exportFormat} onChange={e => s.setExportFormat(e.target.value as FileFormat)}>
        {(Object.keys(FORMATS) as FileFormat[]).map(k => <option key={k} value={k}>{FORMATS[k].label}</option>)}
      </select>
      <button className="btn" disabled={!s.hasXdf} onClick={exportXdf}>Ekspor XDF</button>
      <span className="mx-1 h-5 border-l border-line" />
      <button className="btn" disabled={!s.undoStack.length} title={s.undoStack.at(-1)?.label} onClick={s.undo}>Undo</button>
      <button className="btn" disabled={!s.redoStack.length} title={s.redoStack.at(-1)?.label} onClick={s.redo}>Redo</button>
      <div className="ml-auto flex items-center gap-3">
        <span className="num text-xs text-dim">
          {s.binName || 'Belum ada BIN'}{dirty && <span className="text-accent"> (diubah)</span>}
          {s.xdfName && ` · ${s.xdfName}`}{s.xdfDirty && <span className="text-accent"> (XDF diubah)</span>}
        </span>
        <SessionStatus />
        <button className="btn" onClick={openGuide}>Panduan</button>
        <ChecksumBadge />
      </div>
    </header>
  )
}
