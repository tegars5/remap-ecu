// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import type { ChecksumDef } from '../core/types.ts'
import { toIntelHex, toSRecord } from '../core/hexFormats.ts'
import { useProject } from '../store/project.ts'
import { useRt } from '../store/rt.ts'
import { confirmDiscardLog, encodeImage, exportName, exportNotice, pickFile, readImage } from './files.ts'

afterEach(() => vi.restoreAllMocks())
const sum = (algorithm: string | null): ChecksumDef => ({ title: '', algorithm, start: 0, end: 1, store: 2, lsbFirst: false })

it('pesan ekspor hanya menyatakan checksum dikoreksi jika semuanya diatur', () => {
  expect(exportNotice('a.bin', [sum('sum8'), sum('crc32')], true)).toMatchObject({ kind: 'info', text: expect.stringContaining('sudah dikoreksi') })
  const partial = exportNotice('a.bin', [sum('sum8'), sum(null)], true)
  expect(partial.kind).toBe('warn')
  expect(partial.text).toContain('1 dari 2')
  expect(exportNotice('a.bin', [], true).text).toContain('TANPA koreksi')
  expect(exportNotice('a.bin', [sum(null)], true).text).toContain('TANPA koreksi')
  expect(exportNotice('a.bin', [sum('sum8')], false)).toMatchObject({ kind: 'warn', text: expect.stringContaining('nonaktif') })
})
it('meminta konfirmasi hanya bila ada rekaman yang belum diekspor', () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
  useRt.setState({ recording: false, logUnsaved: false })
  expect(confirmDiscardLog()).toBe(true)
  expect(ask).not.toHaveBeenCalled()
  useRt.setState({ logUnsaved: true })
  expect(confirmDiscardLog()).toBe(false)
  useRt.setState({ logUnsaved: false, recording: true })
  expect(confirmDiscardLog()).toBe(false)
  useRt.setState({ recording: false })
})

const upload = (data: BlobPart, name: string) => Object.assign(new Blob([data]), { name, arrayBuffer: async () => new TextEncoder().encode(String(data)).buffer }) as unknown as File
const rom = Uint8Array.from({ length: 64 }, (_, i) => i)
const layout = { format: 'srec' as const, base: 0x8000, ranges: [{ start: 0, end: 64 }], entry: null, header: [] }

it('impor meminta alamat awal hanya bila data tidak mulai dari 0', async () => {
  const ask = vi.fn((_: string, suggestion: string): string | null => suggestion)
  expect([...(await readImage(upload(toIntelHex(rom), 'a.hex'), ask))!.bin]).toEqual([...rom])
  expect(ask).not.toHaveBeenCalled()
  const image = (await readImage(upload(toSRecord(rom, layout), 'a.s19'), ask))!
  expect(ask).toHaveBeenCalledWith(expect.stringContaining('0x8000–0x803F'), '0x8000')
  expect(image.layout).toEqual(layout)
  expect(encodeImage(image.bin, 'srec', image.layout)).toBe(toSRecord(rom, layout))
  expect((await readImage(upload(toSRecord(rom, layout), 'a.s19'), () => '7FF0'))!.bin).toHaveLength(80)
  expect(await readImage(upload(toSRecord(rom, layout), 'a.s19'), () => null)).toBeNull()
  await expect(readImage(upload(toSRecord(rom, layout), 'a.s19'), () => 'abc xyz')).rejects.toThrow(/alamat awal/)
})
it('nama ekspor mengikuti format', () => {
  expect([exportName('a.hex', 'hex'), exportName('a-edit.bin', 'srec'), exportName('a.S19', 'bin'), exportName('a.ori', 'bin')])
    .toEqual(['a-edit.hex', 'a-edit.s19', 'a-edit.bin', 'a.ori-edit.bin'])
})
it('format ekspor mengikuti file yang dibuka, termasuk setelah ditukar dengan referensi', () => {
  const p = useProject.getState
  p().loadBin(rom, 'a.s19', layout)
  expect([p().exportFormat, p().binLayout, p().refLayout]).toEqual(['srec', layout, layout])
  p().loadRef(rom.slice(), 'b.bin')
  p().swapRef()
  expect([p().exportFormat, p().binLayout, p().refLayout]).toEqual(['bin', null, layout])
  p().reset()
})
it('pemilih file tetap di dokumen selama terbuka dan dibersihkan setelahnya', async () => {
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
  const inputs = () => document.querySelectorAll<HTMLInputElement>('input[type=file]')
  void pickFile('.bin')
  // Pemilih lama yang ditinggalkan tidak menumpuk.
  const picked = pickFile('.xdf')
  expect(click).toHaveBeenCalledTimes(2)
  expect(inputs()).toHaveLength(1)
  expect(inputs()[0].accept).toBe('.xdf')
  inputs()[0].dispatchEvent(new Event('cancel'))
  await expect(picked).resolves.toBeNull()
  expect(inputs()).toHaveLength(0)
})
