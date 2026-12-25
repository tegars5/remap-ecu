// @vitest-environment jsdom
import { act, Profiler, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readGrid } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { buildBin, buildXdf } from '../sample/buildSample.ts'
import { useProject } from '../store/project.ts'
import { ChecksumPanel } from './ChecksumPanel.tsx'
import { ComparePanel } from './ComparePanel.tsx'
import { MapGrid } from './MapGrid.tsx'
import { Toolbar } from './Toolbar.tsx'

const s = () => useProject.getState()
const fuel = () => s().def!.items.find(i => i.title === 'Fuel Map') as XdfTable
let root: Root
let host: HTMLElement

function Grid() {
  const bin = useProject(p => p.bin)!
  return <MapGrid item={fuel()} bin={bin} grid={readGrid(bin, fuel().block, fuel().conv)} trace={null} />
}
const render = (node: ReactNode) => act(() => root.render(node))
const press = (el: Element, key: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  s().loadProject({ bin: buildBin('tuned'), binName: 't', ref: buildBin('stock'), refName: 's', xml: buildXdf(), xdfName: 'x' })
  s().select(fuel().id)
  s().dismiss()
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

async function type(key: string) {
  await render(<Grid />)
  const grid = host.querySelector<HTMLElement>('[data-testid="map-grid"]')!
  act(() => grid.focus())
  press(grid, key)
  return { grid, input: host.querySelector('input')! }
}

it('Escape membatalkan ketikan tanpa mengubah BIN', async () => {
  const before = s().bin
  const { grid, input } = await type('9')
  expect(input.value).toBe('9')
  press(input, 'Escape')
  expect(host.querySelector('input')).toBeNull()
  expect(s().bin).toBe(before)
  expect(s().undoStack).toHaveLength(0)
  expect(document.activeElement).toBe(grid)
})
it('Enter menyimpan tepat sekali tanpa pesan keliru', async () => {
  const write = vi.spyOn(s(), 'writeValues')
  const { input } = await type('9')
  press(input, 'Enter')
  expect(write).toHaveBeenCalledTimes(1)
  expect(readGrid(s().bin!, fuel().block, fuel().conv)[0][0]).toBe(9)
  expect(s().undoStack).toHaveLength(1)
  expect(s().toast).toBeNull()
  write.mockRestore()
})
it('kehilangan fokus tetap menyimpan ketikan', async () => {
  const { input } = await type('9')
  act(() => input.blur())
  expect(s().undoStack).toHaveLength(1)
})
it('salin dari grid lalu tempel tidak mengubah byte walau tampilan dibulatkan', async () => {
  s().loadXdf(buildXdf().replaceAll('<decimalpl>3</decimalpl>', '<decimalpl>1</decimalpl>'), 'x')
  s().setRect({ r0: 0, c0: 0, r1: 15, c1: 15 })
  await render(<Grid />)
  const before = s().bin
  let text = ''
  const fire = (name: string) => act(() => {
    const clipboardData = { setData: (_: string, t: string) => { text = t }, getData: () => text }
    host.querySelector('[data-testid="map-grid"]')!.dispatchEvent(Object.assign(new Event(name, { bubbles: true, cancelable: true }), { clipboardData }))
  })
  fire('copy')
  expect(text.split('\n')).toHaveLength(16)
  fire('paste')
  expect(s().bin).toBe(before)
})
it.each([['Toolbar', Toolbar], ['ComparePanel', ComparePanel], ['ChecksumPanel', ChecksumPanel]])(
  '%s tidak dirender ulang saat pilihan sel berubah', async (_, Panel) => {
    const onRender = vi.fn()
    await render(<Profiler id="p" onRender={onRender}><Panel /></Profiler>)
    onRender.mockClear()
    act(() => s().setRect({ r0: 1, c0: 1, r1: 3, c1: 3 }))
    expect(onRender).not.toHaveBeenCalled()
  })
