// @vitest-environment jsdom
import { act, Profiler, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { axisValues, readGrid } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { buildBin, buildXdf } from '../sample/buildSample.ts'
import { useProject } from '../store/project.ts'
import { ChecksumPanel } from './ChecksumPanel.tsx'
import { ComparePanel } from './ComparePanel.tsx'
import { EditorPanel } from './EditorPanel.tsx'
import { HEX_MAX, HEX_MIN, useLayout } from './layout.ts'
import { MapGrid } from './MapGrid.tsx'
import { Toolbar } from './Toolbar.tsx'
import { useMapActions } from './useMapActions.ts'

const s = () => useProject.getState()
const fuel = () => s().def!.items.find(i => i.title === 'Fuel Map') as XdfTable
let root: Root
let host: HTMLElement

function Grid() {
  const bin = useProject(p => p.bin)!
  const rect = useProject(p => p.rect)
  const item = fuel()
  const grid = readGrid(bin, item.block, item.conv)
  const actions = useMapActions({ item, bin, grid, xs: axisValues(bin, item.x), ys: axisValues(bin, item.y), rect })
  return <MapGrid item={item} bin={bin} grid={grid} trace={null} actions={actions} />
}
const render = (node: ReactNode) => act(() => root.render(node))
const press = (el: Element, key: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  s().loadProject({ bin: buildBin('tuned'), binName: 't', ref: buildBin('stock'), refName: 's', xml: buildXdf(), xdfName: 'x' })
  s().select(fuel().id)
  s().dismiss()
  Element.prototype.scrollIntoView = () => {}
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
it('ketikan masuk ke sel asalnya walau pilihan berubah dari luar', async () => {
  const { input } = await type('9')
  act(() => s().selectOffset(fuel().block.address + 2 * 17))
  expect(s().rect).toMatchObject({ r0: 1, c0: 1 })
  act(() => (host.querySelector('input') ?? input).blur())
  const g = readGrid(s().bin!, fuel().block, fuel().conv)
  expect(g[0][0]).toBe(9)
  expect(g[1][1]).not.toBe(9)
})
it('panah, Shift, header, dan Ctrl+A mengatur pilihan', async () => {
  await render(<Grid />)
  const grid = host.querySelector<HTMLElement>('[data-testid="map-grid"]')!
  const key = (k: string, o: KeyboardEventInit = {}) => act(() => { grid.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o })) })
  const down = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })) })
  key('ArrowRight'); key('ArrowDown')
  expect(s().rect).toEqual({ r0: 1, c0: 1, r1: 1, c1: 1 })
  key('ArrowLeft', { shiftKey: true })
  expect(s().rect).toEqual({ r0: 1, c0: 0, r1: 1, c1: 1 })
  down(host.querySelectorAll('thead th')[3])
  expect(s().rect).toEqual({ r0: 0, c0: 2, r1: 15, c1: 2 })
  down(host.querySelectorAll('tbody th')[4])
  expect(s().rect).toEqual({ r0: 4, c0: 0, r1: 4, c1: 15 })
  key('a', { ctrlKey: true })
  expect(s().rect).toEqual({ r0: 0, c0: 0, r1: 15, c1: 15 })
})
it('PageUp dan tempel mengubah sel lewat aksi yang sama', async () => {
  await render(<Grid />)
  const grid = host.querySelector<HTMLElement>('[data-testid="map-grid"]')!
  const value = () => readGrid(s().bin!, fuel().block, fuel().conv)[0]
  const before = value()[0]
  press(grid, 'PageUp')
  expect(value()[0]).toBeCloseTo(before + 0.004, 9)
  const paste = (text: string) => act(() => {
    grid.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => text } }))
  })
  paste('2\t3')
  expect(value().slice(0, 2)).toEqual([2, 3])
  s().setRect({ r0: 0, c0: 0, r1: 0, c1: 3 })
  await render(<Grid />)
  paste('5')
  expect(value().slice(0, 4)).toEqual([5, 5, 5, 5])
  paste('abc')
  expect(s().toast).toMatchObject({ kind: 'error' })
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
it('menu File bisa dipakai dengan keyboard dan mengembalikan fokus', async () => {
  await render(<Toolbar />)
  const trigger = host.querySelector<HTMLElement>('[aria-label="Menu File"]')!
  act(() => trigger.focus())
  press(trigger, 'ArrowDown')
  const items = [...host.querySelectorAll('[role=menuitem]')]
  expect(items.map(i => i.textContent)).toEqual(['Buka BIN', 'Buka XDF', 'Muat sample', 'Reset sesi'])
  expect(document.activeElement).toBe(items[0])
  press(items[0], 'ArrowUp')
  expect(document.activeElement).toBe(items[3])
  press(items[3], 'ArrowDown')
  expect(document.activeElement).toBe(items[0])
  press(items[0], 'Escape')
  expect(host.querySelector('[role=menu]')).toBeNull()
  expect(document.activeElement).toBe(trigger)
  press(trigger, 'ArrowDown')
  act(() => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })) })
  expect(host.querySelector('[role=menu]')).toBeNull()
})
it('format ekspor dipilih dari menu', async () => {
  await render(<Toolbar />)
  act(() => host.querySelector<HTMLElement>('[aria-label="Pilihan ekspor"]')!.click())
  const option = (name: string) => [...host.querySelectorAll<HTMLElement>('[role=menuitemradio]')].find(i => i.textContent!.includes(name))!
  expect(option('.bin').ariaChecked ?? option('.bin').getAttribute('aria-checked')).toBe('true')
  act(() => option('.s19').click())
  expect(s().exportFormat).toBe('srec')
  expect(host.querySelector('[role=menu]')).toBeNull()
})
it('panel Hex tertutup secara default dan tingginya dibatasi', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  s().select(s().def!.items.find(i => i.kind === 'scalar')!.id)
  await render(<EditorPanel />)
  const dock = () => host.querySelector('[data-testid="hex-dock"]')
  expect(dock()).toBeNull()
  act(() => [...host.querySelectorAll('button')].find(b => b.textContent === 'Hex')!.click())
  expect(dock()).not.toBeNull()
  act(() => useLayout.getState().setHexHeight(9999))
  expect(useLayout.getState().hexHeight).toBe(HEX_MAX)
  act(() => useLayout.getState().setHexHeight(0))
  expect(useLayout.getState().hexHeight).toBe(HEX_MIN)
  act(() => useLayout.setState({ hexOpen: false, hexHeight: 200 }))
})
