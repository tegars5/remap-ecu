// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import { emptyDraft, readDraft } from '../core/xdfWrite.ts'
import { buildBin, buildXdf, SAMPLE_CHECKSUM } from '../sample/buildSample.ts'
import { fromForm, parseLabels, toForm } from '../ui/draftForm.ts'
import { confirmDiscard } from '../ui/files.ts'
import { openBuilder, openBuilderAt, useBuilder } from './builder.ts'
import { isXdfDirty, SESSION_KEYS, useProject, type Session } from './project.ts'

const s = () => useProject.getState()
const titles = () => s().def?.items.map(i => i.title)
const scalar = (title: string, address = 0) => emptyDraft({ title, address })

beforeEach(() => { s().reset(); vi.restoreAllMocks() })

it('parameter pertama membuat XDF baru, dan undo mengembalikan keadaan tanpa XDF', () => {
  s().loadBin(buildBin('stock'), 'motor.bin')
  s().saveItem(null, scalar('A'))
  expect([titles(), s().xdfName, isXdfDirty(s())]).toEqual([['A'], 'motor.xdf', true])
  expect(s().selectedId).toBe(s().def!.items[0].id)
  s().undo()
  expect([s().def, s().xdfText, s().xdfName, isXdfDirty(s())]).toEqual([null, '', '', false])
  s().redo()
  expect(titles()).toEqual(['A'])
})
it('undo definisi dan byte berjalan dalam satu riwayat', () => {
  s().loadBin(buildBin('stock'), 'a.bin')
  s().saveItem(null, scalar('A'))
  const before = s().bin
  s().commit('byte', [{ offset: 0, bytes: Uint8Array.of(9) }])
  s().deleteItem(s().selectedId!)
  expect(titles()).toEqual([])
  s().undo()
  expect([titles(), s().bin![0]]).toEqual([['A'], 9])
  s().undo()
  expect([titles(), s().bin]).toEqual([['A'], before])
})
it('mengubah definisi mempertahankan pengaturan checksum pengguna', () => {
  s().loadBin(buildBin('stock'), 'a.bin')
  s().loadXdf(buildXdf(), 'x.xdf')
  const mine = [{ ...SAMPLE_CHECKSUM, algorithm: 'crc32' }]
  s().setChecksums(mine)
  const id = s().selectedId!
  s().saveItem(id, { ...readDraft(s().xdfText, id), title: 'Lain' })
  expect([s().checksums, s().def!.items[0].title, s().selectedId]).toEqual([mine, 'Lain', id])
})
it('definisi yang salah ditolak dan tidak mengubah apa pun', () => {
  s().loadBin(buildBin('stock'), 'a.bin')
  s().saveItem(null, scalar('A'))
  const before = s()
  expect(() => s().saveItem(null, { ...scalar('B'), equation: 'X*' })).toThrow()
  expect(s()).toBe(before)
})
it('menghapus item yang ditautkan memberi peringatan', () => {
  s().loadBin(buildBin('stock'), 'a.bin')
  s().saveItem(null, scalar('A'))
  s().saveItem(null, { ...scalar('B', 1), equation: `X*THAT(${Number(s().selectedId)};0;0;FALSE)` })
  s().deleteItem(s().def!.items[0].id)
  expect(s().toast).toMatchObject({ kind: 'warn', text: expect.stringContaining('yang ditautkan tidak ada') })
})
it('membuka XDF lain membuang riwayat definisi, bukan riwayat byte', () => {
  s().loadBin(buildBin('stock'), 'a.bin')
  s().saveItem(null, scalar('A'))
  s().commit('byte', [{ offset: 0, bytes: Uint8Array.of(9) }])
  s().loadXdf(buildXdf(), 'x.xdf')
  expect(s().undoStack.map(e => e.label)).toEqual(['byte'])
})
it('definisi yang diedit pulih dari sesi beserta statusnya, termasuk sesi versi lama', () => {
  s().loadBin(buildBin('stock'), 'a.bin')
  s().saveItem(null, scalar('A'))
  const saved = structuredClone(Object.fromEntries(SESSION_KEYS.filter(k => !/bin$|^ref$/i.test(k)).map(k => [k, s()[k]]))) as unknown as Session
  s().reset()
  expect(s().restore(saved)).toBe(true)
  expect([titles(), isXdfDirty(s())]).toEqual([['A'], true])
  s().markXdfSaved()
  expect(isXdfDirty(s())).toBe(false)
  s().restore({ ...saved, savedXdf: undefined as unknown as string })
  expect(isXdfDirty(s())).toBe(false)
})
it('konfirmasi hanya menyebut yang akan hilang', () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
  s().loadBin(buildBin('stock'), 'a.bin')
  s().saveItem(null, scalar('A'))
  expect(confirmDiscard()).toBe(true)
  expect(confirmDiscard({ xdf: true })).toBe(false)
  expect(ask.mock.calls[0][0]).toContain('definisi XDF')
})
it('dialog diisi dari pilihan byte atau dari item', () => {
  s().loadBin(buildBin('stock'), 'a.bin')
  s().loadXdf(buildXdf(), 'x.xdf')
  openBuilderAt(0x1100, 512)
  expect(useBuilder.getState().open).toMatchObject({ id: null, draft: { address: 0x1100, bits: 16, rows: 16, cols: 16, categories: ['Fuel'] } })
  openBuilder(s().selectedId)
  expect(useBuilder.getState().open).toMatchObject({ id: s().selectedId, draft: { title: 'Fuel Map', equation: 'X*0.004' } })
})

it('form tanpa perubahan mengembalikan definisi asal, dan perubahan hanya mengenai bagiannya', () => {
  const xml = buildXdf()
  s().loadXdf(xml, 'x')
  for (const { id } of s().def!.items) {
    const d = readDraft(xml, id)
    expect(fromForm(toForm(d), d)).toBe(d)
    expect(fromForm({ ...toForm(d), title: 'Z' }, d)).toEqual({ ...d, title: 'Z' })
  }
})
it('isian form yang salah menyebut kolomnya', () => {
  const d = scalar('A')
  for (const [over, reason] of [[{ address: 'zz' }, /alamat/], [{ decimals: '1.5' }, /Desimal/], [{ kind: 'table', rows: '' }, /baris/], [{ kind: 'flag', mask: '' }, /Mask/]] as const) {
    expect(() => fromForm({ ...toForm(d), ...over }, d)).toThrow(reason)
  }
})
it('label axis menerima titik koma, koma, dan tempelan spreadsheet', () => {
  expect(parseLabels('8; 9,5; 10', 3)).toEqual(['8', '9,5', '10'])
  expect(parseLabels('8,9,10', 3)).toEqual(['8', '9', '10'])
  expect(parseLabels('8\t9\t10', 3)).toEqual(['8', '9', '10'])
  expect(parseLabels('a, b', 1)).toEqual(['a, b'])
})
