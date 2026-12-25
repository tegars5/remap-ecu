import { create } from 'zustand'
import { applyPatches, blockFits, hex } from '../core/binary.ts'
import { checksumPatch, verifyChecksum } from '../core/checksum.ts'
import type { FileFormat, Layout } from '../core/hexFormats.ts'
import { cellAtOffset, writeCells, type Rect } from '../core/table.ts'
import type { ChecksumDef, Patch, XdfDefinition, XdfItem } from '../core/types.ts'
import { parseXdf } from '../core/xdf.ts'
import { applyDraft, newXdf, removeItem, type ItemDraft } from '../core/xdfWrite.ts'

export type Tab = 'editor' | 'hex' | 'compare' | 'checksum' | 'dashboard' | 'afr'
export interface Toast { kind: 'info' | 'warn' | 'error'; text: string; key: number }

interface XdfFile { xdfText: string; xdfName: string }
interface HistoryEntry { label: string; forward: Patch[]; backward: Patch[]; xdf?: { before: XdfFile; after: XdfFile } }

export interface ProjectState {
  bin: Uint8Array | null
  binName: string
  /** BIN pada saat dibuka atau terakhir diekspor, untuk mendeteksi perubahan. */
  savedBin: Uint8Array | null
  /** Alamat dan celah dari file Intel HEX atau S-Record asal; null untuk file binary. */
  binLayout: Layout | null
  exportFormat: FileFormat
  ref: Uint8Array | null
  refName: string
  refLayout: Layout | null
  /** Referensi berasal dari sample project, bukan file pengguna. */
  refIsSample: boolean
  def: XdfDefinition | null
  /** Isi file XDF; `def` berisi fungsi sehingga tidak bisa disimpan di sesi. */
  xdfText: string
  /** Isi XDF pada saat dibuka atau terakhir diekspor. */
  savedXdf: string
  xdfName: string
  isSample: boolean
  checksums: ChecksumDef[]
  autoChecksum: boolean
  selectedId: string | null
  rect: Rect
  hexCursor: number
  /** Asal pilihan terakhir; hex viewer hanya bergulir jika pilihan datang dari luar. */
  selectionFrom: 'hex' | 'editor'
  undoStack: HistoryEntry[]
  redoStack: HistoryEntry[]
  tab: Tab
  toast: Toast | null

  setTab: (tab: Tab) => void
  notify: (kind: Toast['kind'], text: string) => void
  dismiss: () => void
  loadBin: (bytes: Uint8Array, name: string, layout?: Layout | null) => void
  loadRef: (bytes: Uint8Array, name: string, layout?: Layout | null) => void
  loadXdf: (xml: string, name: string) => void
  loadProject: (p: { bin: Uint8Array; binName: string; ref: Uint8Array; refName: string; xml: string; xdfName: string }) => void
  /** Lanjutkan sesi tersimpan. false jika XDF-nya tidak terbaca; BIN tetap dipulihkan. */
  restore: (s: Session) => boolean
  /** Kosongkan project dan pengaturannya. */
  reset: () => void
  swapRef: () => void
  select: (id: string, rect?: Rect) => void
  setRect: (rect: Rect) => void
  selectOffset: (offset: number) => void
  /** Satu-satunya jalan untuk mengubah BIN. */
  commit: (label: string, patches: Patch[]) => void
  writeValues: (label: string, item: XdfItem, row: number, col: number, values: (number | null)[][]) => void
  /** Tambah (`id` null) atau ubah definisi parameter. Melempar error jika definisinya tidak bisa dipakai. */
  saveItem: (id: string | null, draft: ItemDraft) => void
  deleteItem: (id: string) => void
  undo: () => void
  redo: () => void
  setChecksums: (c: ChecksumDef[]) => void
  setAutoChecksum: (on: boolean) => void
  setExportFormat: (format: FileFormat) => void
  fixChecksums: () => boolean
  markSaved: () => void
  markXdfSaved: () => void
}

/** Bagian project yang bertahan setelah halaman dimuat ulang. Riwayat undo tidak termasuk. */
export const SESSION_KEYS = [
  'bin', 'binName', 'savedBin', 'binLayout', 'exportFormat', 'ref', 'refName', 'refLayout', 'refIsSample', 'xdfText', 'savedXdf', 'xdfName', 'isSample', 'checksums', 'autoChecksum', 'selectedId',
] as const satisfies (keyof ProjectState)[]
export type Session = Pick<ProjectState, (typeof SESSION_KEYS)[number]>

const ORIGIN: Rect = { r0: 0, c0: 0, r1: 0, c1: 0 }
const MAX_HISTORY = 200
let toastKey = 0

const fileState = (bin: Uint8Array, name: string, binLayout: Layout | null = null) => ({
  bin, binName: name, savedBin: bin, binLayout, exportFormat: binLayout?.format ?? 'bin' as const, undoStack: [], redoStack: [], hexCursor: 0,
})
const xdfState = (def: XdfDefinition, xdfText: string, name: string) => ({
  def, xdfText, savedXdf: xdfText, xdfName: name, checksums: def.checksums, selectedId: def.items[0]?.id ?? null, rect: ORIGIN,
  selectionFrom: 'editor' as const,
})

/** XDF dan checksum sample tidak boleh menempel pada BIN pengguna: koreksi otomatis akan menimpa byte yang salah. */
const withoutSample = { def: null, xdfText: '', savedXdf: '', xdfName: '', checksums: [], selectedId: null, rect: ORIGIN, isSample: false, refIsSample: false }
const SAMPLE_REMOVED = 'XDF dan checksum sample dilepas. Buka XDF yang cocok dengan BIN ini.'

const EMPTY = {
  bin: null, binName: '', savedBin: null, binLayout: null, exportFormat: 'bin', ref: null, refName: '', refLayout: null, refIsSample: false, def: null, xdfText: '', savedXdf: '', xdfName: '', isSample: false,
  checksums: [], autoChecksum: true, selectedId: null, rect: ORIGIN, hexCursor: 0, selectionFrom: 'editor',
  undoStack: [], redoStack: [], tab: 'editor', toast: null,
} satisfies Partial<ProjectState>

/** Nama untuk XDF yang dibuat dari BIN tanpa XDF. */
const xdfNameFor = (binName: string) => `${binName.replace(/\.[^.]+$/, '') || 'baru'}.xdf`
export const blankXdf = ({ binName, bin }: Pick<ProjectState, 'binName' | 'bin'>) => newXdf(binName.replace(/\.[^.]+$/, '') || 'XDF baru', bin?.length ?? 0)

/** Ganti definisi tanpa menyentuh BIN dan pengaturan checksum. Pilihan dipertahankan selama itemnya masih ada. */
const redefine = (s: ProjectState, file: XdfFile, def: XdfDefinition | null, select = s.selectedId) => ({
  ...file, def, rect: ORIGIN, selectionFrom: 'editor' as const,
  selectedId: def?.items.some(i => i.id === select) ? select : def?.items[0]?.id ?? null,
})
const withoutXdf = (stack: HistoryEntry[]) => stack.filter(e => !e.xdf)

export const useProject = create<ProjectState>()((set, get) => ({
  ...EMPTY,

  setTab: tab => set({ tab }),
  notify: (kind, text) => set({ toast: { kind, text, key: ++toastKey } }),
  dismiss: () => set({ toast: null }),

  loadBin: (bytes, name, layout = null) => {
    if (!bytes.length) throw new Error('File BIN kosong')
    // File baru menjadi referensi awal sehingga Compare menunjukkan editan sejak dibuka.
    const { isSample, notify } = get()
    set({ ...fileState(bytes, name, layout), ref: bytes, refName: `${name} (asli)`, refLayout: layout, refIsSample: false, ...(isSample && withoutSample) })
    if (isSample) notify('info', SAMPLE_REMOVED)
    warnMisfit(get)
  },
  loadRef: (bytes, name, layout = null) => {
    if (!bytes.length) throw new Error('File BIN kosong')
    set({ ref: bytes, refName: name, refLayout: layout, refIsSample: false })
    const { bin, notify } = get()
    if (bin && bin.length !== bytes.length) {
      notify('warn', `Ukuran referensi (${bytes.length} byte) berbeda dari BIN kerja (${bin.length} byte)`)
    }
  },
  loadXdf: (xml, name) => {
    const def = parseXdf(xml)
    // Riwayat definisi milik XDF lama tidak berlaku lagi.
    set(s => ({ ...xdfState(def, xml, name), isSample: false, undoStack: withoutXdf(s.undoStack), redoStack: withoutXdf(s.redoStack) }))
    if (def.warnings.length) get().notify('warn', `${def.warnings.length} peringatan XDF: ${def.warnings[0]}`)
    warnMisfit(get)
  },
  loadProject: p => {
    const def = parseXdf(p.xml)
    set({ ...fileState(p.bin, p.binName), ...xdfState(def, p.xml, p.xdfName), ref: p.ref, refName: p.refName, refLayout: null, isSample: true, refIsSample: true })
  },
  restore: s => {
    if (s.bin && !(s.bin instanceof Uint8Array)) throw new Error('data sesi rusak')
    let def: XdfDefinition | null = null
    let problem = ''
    try { if (s.xdfText) def = parseXdf(s.xdfText) } catch (e) { problem = (e as Error).message }
    const known = def?.items.some(i => i.id === s.selectedId)
    set({
      ...EMPTY, ...Object.fromEntries(SESSION_KEYS.map(k => [k, s[k] ?? EMPTY[k]])),
      // Sesi dari versi sebelumnya belum menyimpan bagian ini.
      savedXdf: s.savedXdf ?? s.xdfText ?? '',
      def, selectedId: known ? s.selectedId : def?.items[0]?.id ?? null,
    })
    if (problem) get().notify('warn', `XDF dari sesi terakhir tidak bisa dibaca: ${problem}`)
    return !problem
  },
  reset: () => set(EMPTY),
  swapRef: () => {
    const { bin, ref, binName, refName, binLayout, refLayout, isSample, refIsSample, notify } = get()
    if (!bin || !ref) return
    const foreign = isSample && !refIsSample
    set({ ...fileState(ref, refName, refLayout), ref: bin, refName: binName, refLayout: binLayout, ...(foreign && withoutSample) })
    if (foreign) notify('info', SAMPLE_REMOVED)
  },

  select: (id, rect = ORIGIN) => set({ selectedId: id, rect, selectionFrom: 'editor' }),
  setRect: rect => set({ rect, selectionFrom: 'editor' }),
  selectOffset: offset => {
    const { bin, def, selectedId } = get()
    if (!bin || offset < 0 || offset >= bin.length) return
    const items = def?.items ?? []
    const current = items.find(i => i.id === selectedId)
    for (const item of current ? [current, ...items] : items) {
      const cell = cellAtOffset(item.block, offset)
      if (!cell) continue
      set({
        hexCursor: offset, selectionFrom: 'hex', selectedId: item.id,
        rect: { r0: cell.row, r1: cell.row, c0: cell.col, c1: cell.col },
      })
      return
    }
    set({ hexCursor: offset, selectionFrom: 'hex' })
  },

  commit: (label, patches) => {
    const { bin, undoStack } = get()
    if (!bin || !patches.length) return
    const next = applyPatches(bin, patches)
    const backward = patches.map(p => ({ offset: p.offset, bytes: bin.slice(p.offset, p.offset + p.bytes.length) }))
    set({ bin: next, undoStack: remember(undoStack, { label, forward: patches, backward }), redoStack: [] })
  },
  writeValues: (label, item, row, col, values) => {
    const { bin, commit, notify } = get()
    if (!bin || item.kind === 'flag') return
    if (item.readOnlyReason) return notify('error', `Read-only: ${item.readOnlyReason}`)
    try {
      const r = writeCells(bin, item.block, item.conv, row, col, values)
      commit(`${label}: ${item.title}`, r.patches)
      if (r.clipped) notify('warn', `${r.clipped} sel dibatasi ke rentang ${item.block.format.bits}-bit`)
      else if (!r.patches.length) notify('info', 'Tidak ada sel yang berubah (nilai sama atau di bawah resolusi)')
    } catch (e) {
      notify('error', (e as Error).message)
    }
  },
  saveItem: (id, draft) => {
    const s = get()
    const before = { xdfText: s.xdfText, xdfName: s.xdfName }
    const { xml, def, item } = applyDraft(s.xdfText || blankXdf(s), id, draft)
    if (xml === s.xdfText) return
    const after = { xdfText: xml, xdfName: s.xdfName || xdfNameFor(s.binName) }
    const label = `${id === null ? 'Tambah' : 'Ubah'} parameter: ${item.title}`
    set({ ...redefine(s, after, def, item.id), undoStack: remember(s.undoStack, { label, forward: [], backward: [], xdf: { before, after } }), redoStack: [] })
    warnBroken(get, s.def)
  },
  deleteItem: id => {
    const s = get()
    const title = s.def?.items.find(i => i.id === id)?.title
    if (title === undefined) return
    const { xml, def } = removeItem(s.xdfText, id)
    const after = { xdfText: xml, xdfName: s.xdfName }
    set({
      ...redefine(s, after, def), redoStack: [],
      undoStack: remember(s.undoStack, { label: `Hapus parameter: ${title}`, forward: [], backward: [], xdf: { before: { xdfText: s.xdfText, xdfName: s.xdfName }, after } }),
    })
    s.notify('info', `${title} dihapus dari XDF. Tekan Undo untuk mengembalikannya.`)
    warnBroken(get, s.def)
  },
  undo: () => {
    const { bin, undoStack, redoStack } = get()
    const entry = undoStack.at(-1)
    if (!bin || !entry) return
    set({ ...rewind(get(), entry, 'before'), bin: entry.xdf ? bin : applyPatches(bin, entry.backward), undoStack: undoStack.slice(0, -1), redoStack: [...redoStack, entry] })
  },
  redo: () => {
    const { bin, undoStack, redoStack } = get()
    const entry = redoStack.at(-1)
    if (!bin || !entry) return
    set({ ...rewind(get(), entry, 'after'), bin: entry.xdf ? bin : applyPatches(bin, entry.forward), redoStack: redoStack.slice(0, -1), undoStack: [...undoStack, entry] })
  },

  setChecksums: checksums => set({ checksums }),
  setAutoChecksum: autoChecksum => set({ autoChecksum }),
  setExportFormat: exportFormat => set({ exportFormat }),
  fixChecksums: () => {
    const { checksums, notify } = get()
    try {
      // Dua putaran: menyimpan satu checksum bisa mengubah region checksum lain.
      for (let pass = 0; pass < 2; pass++) {
        for (const def of checksums) {
          const bin = get().bin
          if (bin && def.algorithm && !verifyChecksum(bin, def).valid) get().commit('Koreksi checksum', [checksumPatch(bin, def)])
        }
      }
      const bin = get().bin
      if (bin && checksums.some(d => d.algorithm && !verifyChecksum(bin, d).valid)) {
        notify('error', 'Checksum saling bergantung dan tidak bisa dibuat valid bersamaan')
        return false
      }
      return true
    } catch (e) {
      notify('error', (e as Error).message)
      return false
    }
  },
  markSaved: () => set({ savedBin: get().bin }),
  markXdfSaved: () => set({ savedXdf: get().xdfText }),
}))

const remember = (stack: HistoryEntry[], entry: HistoryEntry) => [...stack, entry].slice(-MAX_HISTORY)
const rewind = (s: ProjectState, { xdf }: HistoryEntry, to: 'before' | 'after') =>
  xdf && redefine(s, xdf[to], xdf[to].xdfText ? parseXdf(xdf[to].xdfText) : null)

/** Mengubah satu item bisa merusak item lain yang menautkannya. */
function warnBroken(get: () => ProjectState, before: XdfDefinition | null) {
  const { def, notify } = get()
  const known = new Set(before?.warnings)
  const fresh = def?.warnings.filter(w => !known.has(w)) ?? []
  if (fresh.length) notify('warn', `Peringatan baru pada XDF: ${fresh[0]}${fresh.length > 1 ? ` (dan ${fresh.length - 1} lainnya)` : ''}`)
}

function warnMisfit(get: () => ProjectState) {
  const { bin, def, notify } = get()
  if (!bin || !def) return
  const bad = def.items.filter(i => !blockFits(i.block, bin.length))
  if (bad.length) {
    notify('warn', `${bad.length} item berada di luar BIN (contoh: ${bad[0].title} di 0x${hex(bad[0].block.address)}). XDF mungkin tidak cocok.`)
  }
}

/** Undo bisa menghasilkan array baru dengan isi sama, jadi bandingkan isinya. */
export function isDirty({ bin, savedBin }: Pick<ProjectState, 'bin' | 'savedBin'>): boolean {
  return !!bin && !!savedBin && bin !== savedBin && bin.some((b, i) => b !== savedBin[i])
}

export const isXdfDirty = (s: Pick<ProjectState, 'xdfText' | 'savedXdf'>) => s.xdfText !== s.savedXdf

export const useSelectedItem = () =>
  useProject(s => s.def?.items.find(i => i.id === s.selectedId) ?? null)
