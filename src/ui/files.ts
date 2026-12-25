import { isDirty, useProject } from '../store/project.ts'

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
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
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

export const confirmDiscard = () =>
  !isDirty(useProject.getState()) || window.confirm('Perubahan pada BIN belum diekspor. Lanjutkan dan buang perubahan?')

export function exportBin() {
  const s = useProject.getState()
  if (!s.bin) return
  if (s.autoChecksum && !s.fixChecksums()) return
  const { bin, binName, markSaved, notify, checksums } = useProject.getState()
  const name = `${binName.replace(/\.bin$/i, '').replace(/-edit$/, '')}-edit.bin`
  download(name, bin as Uint8Array<ArrayBuffer>)
  markSaved()
  const known = checksums.some(c => c.algorithm)
  if (!known) notify('warn', `${name} diekspor TANPA koreksi checksum karena algoritmanya belum diatur`)
  else if (!s.autoChecksum) notify('warn', `${name} diekspor; koreksi checksum otomatis sedang nonaktif`)
  else notify('info', `${name} diekspor, checksum sudah dikoreksi`)
}
