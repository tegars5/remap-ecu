import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { verifyChecksum } from '../core/checksum.ts'
import { FORMATS, type FileFormat } from '../core/hexFormats.ts'
import { decodeXdf } from '../core/xdfText.ts'
import { isDirty, isXdfDirty, useProject } from '../store/project.ts'
import { useSession, type SessionStatus } from '../store/session.ts'
import { confirmDiscard, exportBin, exportXdf, IMAGE_FILES, openWith, readBytes, readImage } from './files.ts'
import { openGuide } from './Guide.tsx'
import { Icon } from './Icon.tsx'
import { Menu, MenuHeading, MenuItem, MenuLine } from './Menu.tsx'
import { loadSampleProject } from './sample.ts'
import { resetSession } from './session.ts'
import { Dot, type Tone } from './Status.tsx'

function ChecksumBadge() {
  const bin = useProject(s => s.bin)
  const defs = useProject(s => s.checksums)
  const setTab = useProject(s => s.setTab)
  const state = useMemo((): { text: string; tone: Tone } => {
    const known = defs.filter(d => d.algorithm)
    if (!bin || !known.length) return { text: 'Checksum: belum diatur', tone: 'idle' }
    try {
      const bad = known.filter(d => !verifyChecksum(bin, d).valid).length
      return bad ? { text: 'Checksum: perlu koreksi', tone: 'warn' } : { text: 'Checksum: valid', tone: 'good' }
    } catch {
      return { text: 'Checksum: region salah', tone: 'bad' }
    }
  }, [bin, defs])
  return <button className="pill cursor-pointer hover:border-edge hover:bg-elevated" title="Buka tab Checksum" onClick={() => setTab('checksum')}><Dot tone={state.tone} />{state.text}</button>
}

const SESSION: Record<SessionStatus, [string, Tone]> = {
  idle: ['', 'idle'], pending: ['Menyimpan sesi…', 'idle'], saved: ['Sesi tersimpan', 'good'], error: ['Sesi tidak tersimpan', 'warn'],
}

function SessionStatus() {
  const [text, tone] = SESSION[useSession(s => s.status)]
  // Lebar minimum menjaga tombol di sebelahnya tidak bergeser setiap kali sesi disimpan.
  return <span role="status" data-testid="session-status" className={`pill min-w-32 ${text ? '' : 'invisible'}`}>{text && <Dot tone={tone} />}{text}</span>
}

const openBin = () => openWith(IMAGE_FILES, async f => {
  const image = await readImage(f)
  const s = useProject.getState()
  if (image && confirmDiscard({ xdf: s.isSample })) s.loadBin(image.bin, f.name, image.layout)
})
const openXdf = () => openWith('.xdf,.xml', async f => {
  const text = decodeXdf(await readBytes(f))
  if (confirmDiscard({ bin: false, xdf: true })) useProject.getState().loadXdf(text, f.name)
})

export function Toolbar() {
  const s = useProject(useShallow(p => ({
    bin: p.bin, savedBin: p.savedBin, binName: p.binName, xdfName: p.xdfName, undoStack: p.undoStack, redoStack: p.redoStack,
    undo: p.undo, redo: p.redo, hasXdf: !!p.def, xdfDirty: isXdfDirty(p), exportFormat: p.exportFormat, setExportFormat: p.setExportFormat,
  })))
  const dirty = useMemo(() => isDirty({ bin: s.bin, savedBin: s.savedBin }), [s.bin, s.savedBin])
  const undoLabel = s.undoStack.at(-1)?.label
  const redoLabel = s.redoStack.at(-1)?.label
  return (
    <header className="flex min-h-11 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5 lg:flex-nowrap">
      <h1 className="mr-2 flex shrink-0 items-center gap-2 text-sm font-bold tracking-wide">
        <span aria-hidden="true" className="grid size-6 place-items-center rounded-md bg-accent/15 text-accent"><Icon name="log" /></span>
        <span>REMAP<span className="text-accent">ECU</span></span>
      </h1>
      <Menu label="Menu File" trigger={<><Icon name="folder" /><span>File</span><Icon name="chevron" className="size-3 text-dim" /></>}>
        <MenuItem icon="folder" onSelect={openBin}>Buka BIN</MenuItem>
        <MenuItem icon="file" onSelect={openXdf}>Buka XDF</MenuItem>
        <MenuLine />
        <MenuItem icon="layers" onSelect={() => { if (confirmDiscard({ xdf: true })) void loadSampleProject() }}>Muat sample</MenuItem>
        <MenuItem icon="reset" onSelect={() => void resetSession()}>Reset sesi</MenuItem>
      </Menu>
      <div className="flex shrink-0">
        <button className="btn btn-ghost btn-icon" aria-label="Undo" disabled={!s.undoStack.length} title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Undo (Ctrl+Z)'} onClick={s.undo}><Icon name="undo" /></button>
        <button className="btn btn-ghost btn-icon" aria-label="Redo" disabled={!s.redoStack.length} title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Y)` : 'Redo (Ctrl+Y)'} onClick={s.redo}><Icon name="redo" /></button>
      </div>
      <span className="divider" />
      <p className="num min-w-0 flex-1 truncate px-1 text-xs text-dim" title={[s.binName, s.xdfName].filter(Boolean).join(' · ')}>
        <span className="text-ink">{s.binName || 'Belum ada BIN'}</span>{dirty && <span className="text-accent"> (diubah)</span>}
        {s.xdfName && ` · ${s.xdfName}`}{s.xdfDirty && <span className="text-accent"> (XDF diubah)</span>}
      </p>
      <SessionStatus />
      <ChecksumBadge />
      <button className="btn btn-ghost" onClick={openGuide}><Icon name="help" />Panduan</button>
      <div className="flex shrink-0">
        <button className="btn btn-primary rounded-r-none" title={`Format: ${FORMATS[s.exportFormat].label}`} disabled={!s.bin} onClick={exportBin}><Icon name="download" /><span>Ekspor BIN</span></button>
        <Menu label="Pilihan ekspor" align="right" className="btn-primary rounded-l-none border-l-black/25 px-1.5" disabled={!s.bin && !s.hasXdf} trigger={<Icon name="chevron" className="size-3" />}>
          <MenuItem icon="file" disabled={!s.hasXdf} onSelect={exportXdf}>Ekspor XDF</MenuItem>
          <MenuLine />
          <MenuHeading>Format BIN</MenuHeading>
          {(Object.keys(FORMATS) as FileFormat[]).map(k => (
            <MenuItem key={k} checked={k === s.exportFormat} disabled={!s.bin} onSelect={() => s.setExportFormat(k)}>{FORMATS[k].label}</MenuItem>
          ))}
        </Menu>
      </div>
    </header>
  )
}
