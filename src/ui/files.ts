import { hex } from '../core/binary.ts'
import { FORMATS, parseAddressed, suggestBase, toImage, toIntelHex, toSRecord, type FileFormat, type Layout } from '../core/hexFormats.ts'
import type { ChecksumDef } from '../core/types.ts'
import { withChecksums, xdfFileText } from '../core/xdfWrite.ts'
import { isDirty, isXdfDirty, useProject, type Toast } from '../store/project.ts'
import { hasUnsavedLog, useRt } from '../store/rt.ts'

const MAX_BYTES = 32 * 1024 * 1024

export function download(name: string, data: BlobPart, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.hidden = true
    const done = (file: File | null) => { input.remove(); resolve(file) }
    input.onchange = () => done(input.files?.[0] ?? null)
    input.oncancel = () => done(null)
    // Di luar dokumen, browser boleh membuang elemen ini selagi pemilih file terbuka dan pilihan pengguna hilang.
    document.body.querySelector('input[data-picker]')?.remove()
    input.dataset.picker = ''
    document.body.append(input)
    input.click()
  })
}

/** Buka file lalu jalankan `use`; semua kegagalan tampil sebagai notifikasi. */
export async function openWith(accept: string, use: (f: File) => Promise<void>) {
  const file = await pickFile(accept)
  if (!file) return
  try {
    if (file.size > MAX_BYTES) throw new Error('ukuran file melebihi 32 MB')
    await use(file)
  } catch (e) {
    useProject.getState().notify('error', `Gagal membuka ${file.name}: ${(e as Error).message}`)
  }
}

export const readBytes = async (f: File) => new Uint8Array(await f.arrayBuffer())

export const IMAGE_FILES = '.bin,.ori,.mod,.rom,.hex,.ihex,.ihx,.s19,.s28,.s37,.srec,.mot'

/**
 * Baca BIN, Intel HEX, atau S-Record. Bila datanya tidak mulai dari alamat 0, pengguna menentukan alamat byte pertama,
 * karena offset di XDF dihitung dari sana. null = dibatalkan.
 */
export async function readImage(f: File, ask: (text: string, suggestion: string) => string | null = (t, s) => window.prompt(t, s)): Promise<{ bin: Uint8Array; layout: Layout | null } | null> {
  const bytes = await readBytes(f)
  const parsed = parseAddressed(bytes, f.name)
  if (!parsed) return { bin: bytes, layout: null }
  const first = parsed.segments[0].address
  const last = parsed.segments.at(-1)!
  let base = 0
  if (first > 0) {
    const answer = ask(`Data di ${f.name} berada di alamat 0x${hex(first)}–0x${hex(last.address + last.bytes.length - 1)}. Alamat mana yang menjadi offset 0 di BIN?`, `0x${hex(suggestBase(parsed))}`)
    if (answer === null) return null
    base = /^(0x)?[0-9a-f]+$/i.test(answer.trim()) ? parseInt(answer, 16) : NaN
  }
  return toImage(parsed, base)
}

/** `xdf`: apakah tindakan ini juga mengganti XDF. */
export function confirmDiscard({ bin = true, xdf = false } = {}) {
  const s = useProject.getState()
  const lost = [bin && isDirty(s) && 'BIN', xdf && isXdfDirty(s) && 'definisi XDF'].filter(Boolean)
  return !lost.length || window.confirm(`Perubahan pada ${lost.join(' dan ')} belum diekspor. Lanjutkan dan buang perubahan?`)
}

export const confirmDiscardLog = () =>
  !hasUnsavedLog(useRt.getState()) || window.confirm('Rekaman belum diekspor ke CSV. Lanjutkan dan buang rekaman?')

/** Pesan setelah ekspor; "sudah dikoreksi" hanya jika semua checksum punya algoritma. */
export function exportNotice(name: string, checksums: ChecksumDef[], auto: boolean): Pick<Toast, 'kind' | 'text'> {
  const unset = checksums.filter(c => !c.algorithm).length
  if (unset === checksums.length) return { kind: 'warn', text: `${name} diekspor TANPA koreksi checksum karena algoritmanya belum diatur` }
  if (!auto) return { kind: 'warn', text: `${name} diekspor; koreksi checksum otomatis sedang nonaktif` }
  if (unset) return { kind: 'warn', text: `${name} diekspor, tetapi ${unset} dari ${checksums.length} checksum TIDAK dikoreksi karena algoritmanya belum diatur` }
  return { kind: 'info', text: `${name} diekspor, checksum sudah dikoreksi` }
}

export function encodeImage(bin: Uint8Array, format: FileFormat, layout: Layout | null): BlobPart {
  if (format === 'hex') return toIntelHex(bin, layout)
  if (format === 'srec') return toSRecord(bin, layout)
  return bin as Uint8Array<ArrayBuffer>
}

export const exportName = (name: string, format: FileFormat) =>
  `${name.replace(/\.(bin|hex|ihex|ihx|s19|s28|s37|srec|mot)$/i, '').replace(/-edit$/, '')}-edit.${FORMATS[format].ext}`

export function exportBin() {
  const s = useProject.getState()
  if (!s.bin) return
  if (s.autoChecksum && !s.fixChecksums()) return
  const { bin, binName, binLayout, exportFormat, markSaved, notify, checksums } = useProject.getState()
  const name = exportName(binName, exportFormat)
  try {
    download(name, encodeImage(bin!, exportFormat, binLayout))
  } catch (e) {
    return notify('error', `Gagal mengekspor ${name}: ${(e as Error).message}`)
  }
  markSaved()
  const { kind, text } = exportNotice(name, checksums, s.autoChecksum)
  notify(kind, text)
}

export function exportXdf() {
  const { def, xdfText, xdfName, checksums, markXdfSaved, notify } = useProject.getState()
  if (!def) return
  const name = `${xdfName.replace(/\.(xdf|xml)$/i, '').replace(/-edit$/, '')}-edit.xdf`
  try {
    download(name, xdfFileText(withChecksums(xdfText, checksums)), 'application/xml')
  } catch (e) {
    return notify('error', `Gagal mengekspor ${name}: ${(e as Error).message}`)
  }
  markXdfSaved()
  notify('info', `${name} diekspor`)
}
