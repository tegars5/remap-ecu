// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readGrid } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { buildBin, buildXdf } from '../sample/buildSample.ts'
import { isDirty, useProject, type Session } from './project.ts'
import { createAutosave, useSession, type SessionStorage } from './session.ts'

const s = () => useProject.getState()
const status = () => useSession.getState().status
const fuel = () => s().def!.items.find(i => i.title === 'Fuel Map') as XdfTable

/** Seperti IndexedDB, menolak data yang tidak bisa di-clone (misalnya fungsi di `def`). */
class Memory implements SessionStorage {
  saved: Session | null = null
  writes = 0
  fail = false
  gate: Promise<void> = Promise.resolve()
  read = async () => this.saved
  write = async (x: Session) => {
    // jsdom memakai realm sendiri, jadi hasil clone dibungkus ulang sebagai Uint8Array milik test.
    const copy = Object.fromEntries(Object.entries(structuredClone(x)).map(([k, v]) => [k, ArrayBuffer.isView(v) ? Uint8Array.from(v as Uint8Array) : v])) as unknown as Session
    await this.gate
    if (this.fail) throw new Error('kuota penuh')
    this.writes++
    this.saved = copy
  }
  clear = async () => { this.saved = null }
}
let db: Memory
let stop: () => void
let auto: ReturnType<typeof createAutosave>

beforeEach(() => {
  vi.useFakeTimers()
  s().reset()
  s().loadProject({ bin: buildBin('tuned'), binName: 't.bin', ref: buildBin('stock'), refName: 's.bin', xml: buildXdf(), xdfName: 'x.xdf' })
  s().dismiss()
  useSession.setState({ status: 'idle' })
  db = new Memory()
  auto = createAutosave(db, 100)
  stop = auto.start()
})
afterEach(() => { stop(); vi.useRealTimers() })

it('sesi memulihkan BIN, referensi, XDF, checksum, dan status perubahan', async () => {
  s().writeValues('Set', fuel(), 0, 0, [[4]])
  s().setChecksums([{ ...s().checksums[0], algorithm: 'crc32', end: 99 }])
  s().setAutoChecksum(false)
  s().select(s().def!.items[3].id)
  const before = s()
  await auto.flush()
  s().reset()
  expect(s().bin).toBeNull()
  expect(s().autoChecksum).toBe(true)

  expect(s().restore(db.saved!)).toBe(true)
  for (const k of ['bin', 'binName', 'savedBin', 'ref', 'refName', 'xdfName', 'xdfText', 'checksums', 'autoChecksum', 'selectedId', 'isSample', 'refIsSample'] as const) {
    expect(s()[k], k).toEqual(before[k])
  }
  expect(readGrid(s().bin!, fuel().block, fuel().conv)[0][0]).toBe(4)
  expect(isDirty(s())).toBe(true)
  expect(s().undoStack).toEqual([])
})
it('perubahan beruntun ditulis sekali, dan perubahan di luar sesi tidak ditulis', async () => {
  await vi.advanceTimersByTimeAsync(100)
  expect(db.writes).toBe(1)
  for (let v = 1; v <= 5; v++) s().writeValues('Set', fuel(), 0, 0, [[v]])
  expect(status()).toBe('pending')
  await vi.advanceTimersByTimeAsync(100)
  expect(db.writes).toBe(2)
  expect(status()).toBe('saved')
  s().setRect({ r0: 1, c0: 1, r1: 2, c1: 2 })
  s().setTab('hex')
  await vi.advanceTimersByTimeAsync(500)
  expect(db.writes).toBe(2)
})
it('edit saat penulisan berlangsung tetap tersimpan', async () => {
  let release!: () => void
  db.gate = new Promise(r => { release = r })
  const done = auto.flush()
  s().writeValues('Set', fuel(), 0, 0, [[7]])
  release()
  await done
  await vi.advanceTimersByTimeAsync(100)
  expect(db.saved!.bin).toEqual(s().bin)
  expect(status()).toBe('saved')
})
it('gagal menyimpan dilaporkan sekali dan pulih pada perubahan berikutnya', async () => {
  db.fail = true
  await auto.flush()
  expect(status()).toBe('error')
  expect(s().toast).toMatchObject({ kind: 'warn', text: expect.stringContaining('kuota penuh') })
  s().dismiss()
  s().writeValues('Set', fuel(), 0, 0, [[4]])
  await auto.flush()
  expect(s().toast).toBeNull()
  expect(status()).toBe('error')
  db.fail = false
  s().writeValues('Set', fuel(), 0, 0, [[5]])
  await auto.flush()
  expect(status()).toBe('saved')
  expect(db.saved!.bin).toEqual(s().bin)
})
it('reset menghapus sesi tersimpan', async () => {
  await auto.flush()
  expect(db.saved).not.toBeNull()
  s().reset()
  await auto.flush()
  expect(db.saved).toBeNull()
})
it('XDF yang tidak terbaca tidak menghalangi pemulihan BIN', async () => {
  await auto.flush()
  s().reset()
  expect(s().restore({ ...db.saved!, xdfText: '<rusak' })).toBe(false)
  expect(s().bin).toEqual(buildBin('tuned'))
  expect(s().def).toBeNull()
  expect(s().toast?.kind).toBe('warn')
})
it('data sesi yang rusak ditolak tanpa mengubah project', () => {
  const before = s().bin
  expect(() => s().restore({ bin: 'bukan byte' } as unknown as Session)).toThrow(/rusak/)
  expect(s().bin).toBe(before)
})
