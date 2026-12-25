// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import type { ChecksumDef } from '../core/types.ts'
import { useRt } from '../store/rt.ts'
import { confirmDiscardLog, exportNotice } from './files.ts'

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
