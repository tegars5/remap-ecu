// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import { verifyChecksum } from '../core/checksum.ts'
import { readGrid } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { buildBin, buildXdf } from '../sample/buildSample.ts'
import { isDirty, useProject } from './project.ts'

const s = () => useProject.getState()
const fuel = () => s().def!.items.find(i => i.title === 'Fuel Map') as XdfTable

beforeEach(() => {
  s().dismiss()
  s().loadProject({ bin: buildBin('tuned'), binName: 't', ref: buildBin('stock'), refName: 's', xml: buildXdf(), xdfName: 'x' })
})

it('edit, undo, dan redo mengembalikan byte yang tepat', () => {
  const before = s().bin!
  s().writeValues('Set', fuel(), 0, 0, [[4, 5]])
  expect(readGrid(s().bin!, fuel().block, fuel().conv)[0].slice(0, 2)).toEqual([4, 5])
  expect(isDirty(s())).toBe(true)
  const after = s().bin!
  s().undo()
  expect(s().bin).toEqual(before)
  expect(isDirty(s())).toBe(false)
  s().redo()
  expect(s().bin).toEqual(after)
})
it('koreksi checksum bisa di-undo dan hanya mengubah alamat simpan', () => {
  s().writeValues('Set', fuel(), 0, 0, [[4]])
  const def = s().checksums[0]
  expect(verifyChecksum(s().bin!, def).valid).toBe(false)
  expect(s().fixChecksums()).toBe(true)
  expect(verifyChecksum(s().bin!, def).valid).toBe(true)
  s().undo()
  expect(verifyChecksum(s().bin!, def).valid).toBe(false)
})
it('memilih byte memilih sel pemiliknya', () => {
  s().selectOffset(fuel().block.address + 2 * 17)
  expect(s().selectedId).toBe(fuel().id)
  expect(s().rect).toEqual({ r0: 1, c0: 1, r1: 1, c1: 1 })
  expect(s().selectionFrom).toBe('hex')
})
it('BIN yang terlalu kecil memunculkan peringatan dan menolak penulisan', () => {
  s().loadBin(new Uint8Array(16), 'kecil.bin')
  expect(s().toast?.kind).toBe('warn')
  s().writeValues('Set', fuel(), 0, 0, [[4]])
  expect(s().toast?.kind).toBe('error')
  expect(s().undoStack).toHaveLength(0)
})
