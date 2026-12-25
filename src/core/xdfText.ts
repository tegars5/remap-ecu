/** Decode ketat: null jika byte tidak sah atau nama encoding tidak dikenal. */
function decode(bytes: Uint8Array, label: string): string | null {
  try { return new TextDecoder(label, { fatal: true }).decode(bytes) } catch { return null }
}

/**
 * Isi file XDF sebagai teks. Urutannya: BOM, encoding di deklarasi XML, UTF-8, lalu Windows-1252, yaitu encoding yang
 * dipakai editor XDF lama di Windows tanpa menuliskannya di file.
 */
export function decodeXdf(bytes: Uint8Array): string {
  const starts = (...head: number[]) => head.every((b, i) => bytes[i] === b)
  const utf16 = starts(0xff, 0xfe) || starts(0x3c, 0) ? 'utf-16le' : starts(0xfe, 0xff) || starts(0, 0x3c) ? 'utf-16be' : null
  if (utf16) {
    const text = decode(bytes, utf16)
    if (text === null) throw new Error('teks UTF-16 di file ini rusak')
    return text
  }
  const head = String.fromCharCode(...bytes.subarray(0, 256))
  const declared = starts(0xef, 0xbb, 0xbf) ? null : /<\?xml[^>]*\sencoding\s*=\s*["']([\w.-]+)["']/i.exec(head)?.[1]
  // UTF-16 di deklarasi tidak mungkin benar jika deklarasinya terbaca sebagai byte tunggal.
  const label = declared && !/^utf-?16/i.test(declared) ? declared : null
  return (label && decode(bytes, label)) ?? decode(bytes, 'utf-8') ?? new TextDecoder('windows-1252').decode(bytes)
}
