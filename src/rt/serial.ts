import { decodeObd, LineParser, OBD_PIDS, type ObdPid } from './protocol.ts'
import { emptySample, type DataSource, type Sample } from './types.ts'

/** Aliran teks dua arah, dipisah dari Web Serial agar bisa diuji. */
export interface ByteLink {
  /** null = koneksi ditutup. */
  read(): Promise<string | null>
  write(text: string): Promise<void>
  close(): Promise<void>
}

export const serialSupported = () => typeof navigator !== 'undefined' && 'serial' in navigator

export async function openSerial(baudRate: number): Promise<ByteLink> {
  const port = await navigator.serial.requestPort()
  await port.open({ baudRate, bufferSize: 4096 })
  const reader = port.readable!.getReader()
  const writer = port.writable!.getWriter()
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  return {
    read: async () => {
      const { value, done } = await reader.read()
      return done ? null : decoder.decode(value, { stream: true })
    },
    write: text => writer.write(encoder.encode(text)),
    close: async () => {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
      writer.releaseLock()
      await port.close().catch(() => {})
    },
  }
}

const now = () => performance.now()

/** Logger yang terus mengirim baris teks (Arduino/ESP32, wideband controller, dsb.). */
export class StreamSource implements DataSource {
  private stopped = false
  private link: ByteLink
  constructor(link: ByteLink) { this.link = link }

  async start(emit: (s: Sample) => void, onEnd: (reason: string) => void) {
    const parser = new LineParser()
    let buffer = ''
    const loop = async () => {
      while (!this.stopped) {
        const chunk = await this.link.read()
        if (chunk === null) break
        const lines = (buffer + chunk).split(/\r\n|\r|\n/)
        buffer = lines.pop()!.slice(-4096)
        for (const line of lines) {
          const s = parser.parse(line, now())
          if (s) emit(s)
        }
      }
      if (!this.stopped) onEnd('Koneksi serial terputus')
    }
    loop().catch(e => { if (!this.stopped) onEnd(`Koneksi serial gagal: ${(e as Error).message}`) })
  }
  async stop() {
    this.stopped = true
    await this.link.close()
  }
}

class TimeoutError extends Error {}

/** Timeout berturut-turut, tanpa satu pun jawaban di antaranya, sebelum adapter dianggap mati. */
const MAX_TIMEOUTS = 4
/** Putaran gagal berturut-turut sebelum satu PID berhenti diminta, supaya tidak memperlambat PID lain. */
const MAX_MISSES = 3

/** Adapter ELM327: minta PID OBD-II satu per satu. */
export class ElmSource implements DataSource {
  private stopped = false
  private buffer = ''
  private closed = false
  private timeouts = 0
  private wake: (() => void) | null = null
  private link: ByteLink
  private timeoutMs: number
  constructor(link: ByteLink, timeoutMs = 2000) { this.link = link; this.timeoutMs = timeoutMs }

  private async pump() {
    try {
      for (;;) {
        const chunk = await this.link.read()
        if (chunk === null) break
        this.buffer += chunk
        this.wake?.()
      }
    } catch { /* ditangani sebagai koneksi tertutup */ }
    this.closed = true
    this.wake?.()
  }

  private async command(cmd: string, timeoutMs = this.timeoutMs): Promise<string> {
    this.buffer = ''
    await this.link.write(`${cmd}\r`)
    const deadline = now() + timeoutMs
    while (!this.buffer.includes('>')) {
      if (this.closed) throw new Error('koneksi terputus')
      const left = deadline - now()
      if (left <= 0) throw new TimeoutError(`adapter tidak menjawab "${cmd}"`)
      await this.data(left)
    }
    this.timeouts = 0
    return this.buffer
  }

  /** Tunggu data berikutnya, paling lama `ms`. */
  private async data(ms: number) {
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, ms)
      this.wake = () => { clearTimeout(timer); resolve() }
    })
    this.wake = null
  }

  /**
   * Setelah timeout, jawaban lama bisa datang terlambat dan tertukar dengan perintah berikutnya. CR menghentikan
   * perintah yang masih berjalan (atau mengulang yang terakhir); semua keluarannya dibuang sampai adapter hening.
   */
  private async resync() {
    await this.command('')
    for (;;) {
      this.buffer = ''
      await this.data(this.timeoutMs / 10)
      if (!this.buffer || this.closed) return
    }
  }

  /** Minta satu PID dengan satu kali percobaan ulang. undefined = tetap timeout, null = tidak ada data. */
  private async query(p: ObdPid, timeoutMs = this.timeoutMs): Promise<number | null | undefined> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return decodeObd(await this.command(`01${p.pid}`, timeoutMs), p)
      } catch (e) {
        this.tolerate(e)
      }
      try { await this.resync() } catch (e) { this.tolerate(e) }
    }
    return undefined
  }

  /** Teruskan error, kecuali timeout yang belum melewati batas. */
  private tolerate(e: unknown) {
    if (!(e instanceof TimeoutError) || ++this.timeouts >= MAX_TIMEOUTS) throw e
  }

  async start(emit: (s: Sample) => void, onEnd: (reason: string) => void) {
    void this.pump()
    for (const c of ['ATZ', 'ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATSP0']) await this.command(c)
    // Permintaan pertama memicu pencarian protokol, jadi diberi waktu lebih lama.
    let pids: ObdPid[] = []
    for (const p of OBD_PIDS) {
      if (typeof await this.query(p, this.timeoutMs * 5) === 'number') pids.push(p)
    }
    if (!pids.some(p => p.channel === 'rpm')) {
      throw new Error('ECU tidak memberi data RPM lewat OBD-II. Pastikan kontak ON; motor ini mungkin memakai protokol pabrikan.')
    }
    const misses = new Map<ObdPid, number>()
    const loop = async () => {
      while (!this.stopped) {
        const s = emptySample(0)
        for (const p of pids) {
          const value = await this.query(p)
          s[p.channel] = value ?? null
          misses.set(p, value === undefined ? (misses.get(p) ?? 0) + 1 : 0)
        }
        pids = pids.filter(p => p.channel === 'rpm' || misses.get(p)! < MAX_MISSES)
        s.t = now()
        if (!this.stopped) emit(s)
      }
    }
    loop().catch(e => { if (!this.stopped) onEnd(`ELM327: ${(e as Error).message}`) })
  }
  async stop() {
    this.stopped = true
    await this.link.close()
  }
}
