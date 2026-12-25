// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Rect } from '../core/table.ts'
import type { XdfTable } from '../core/types.ts'
import { Surface3D } from './Surface3D.tsx'
import { positions, selectionPoints, type Point3 } from './surfaceData.ts'

const plotly = vi.hoisted(() => ({
  react: vi.fn(async (_el: unknown, _data: { x: number[] }[]) => {}), restyle: vi.fn(async () => {}), purge: vi.fn(), Plots: { resize: vi.fn() },
}))
vi.mock('plotly.js-gl3d-dist-min', () => ({ default: plotly }))

const axis = { label: 'A', units: '', decimals: 0, count: 3 }
const item = { id: 't', title: 'T', units: '', decimals: 0, x: axis, y: axis } as unknown as XdfTable
const xs = [0, 10, 30]
const ys = [0, 1, 2]
const grid = [[1, 2, 3], [4, 5, 6], [7, 8, 9]]
const cell = (r: number, c: number): Rect => ({ r0: r, c0: c, r1: r, c1: c })
let frames: (() => void)[]
let root: Root
const paint = () => { const run = frames; frames = []; run.forEach(f => f()) }
const show = (rect: Rect, g = grid, live: Point3 | null = null) => act(async () => root.render(<Surface3D item={item} grid={g} xs={xs} ys={ys} rect={rect} live={live} />))

beforeEach(async () => {
  frames = []
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f))
  vi.stubGlobal('cancelAnimationFrame', () => { frames = [] })
  vi.clearAllMocks()
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await show(cell(0, 0))
  await vi.waitFor(() => expect(plotly.react).toHaveBeenCalled())
  await act(async () => paint())
  plotly.react.mockClear()
  plotly.restyle.mockClear()
})
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals() })

it('perubahan pilihan hanya memperbarui trace pilihan, sekali per frame', async () => {
  await show(cell(1, 1))
  await show(cell(1, 2))
  await show({ r0: 1, c0: 1, r1: 1, c1: 2 })
  expect(plotly.restyle).not.toHaveBeenCalled()
  paint()
  expect(plotly.react).not.toHaveBeenCalled()
  expect(plotly.restyle).toHaveBeenCalledTimes(1)
  expect(plotly.restyle).toHaveBeenCalledWith(expect.anything(), { x: [[10, 30]], y: [[1, 1]], z: [[5, 6]] }, [1])
})
it('pembaruan berikutnya menunggu jeda, lalu memakai pilihan terakhir', async () => {
  await show(cell(1, 1))
  paint()
  plotly.restyle.mockClear()
  await show(cell(1, 2))
  await show(cell(2, 2))
  expect(frames).toHaveLength(0)
  await vi.waitFor(() => expect(frames).toHaveLength(1))
  paint()
  expect(plotly.restyle).toHaveBeenCalledTimes(1)
  expect(plotly.restyle).toHaveBeenCalledWith(expect.anything(), { x: [[30]], y: [[2]], z: [[9]] }, [1])
})
it('pilihan dan titik live digambar dalam satu pembaruan, dan titik live bisa hilang', async () => {
  const rect = cell(1, 1)
  await show(rect, grid, { x: 5, y: 1, z: 4 })
  paint()
  expect(plotly.restyle).toHaveBeenCalledTimes(1)
  expect(plotly.restyle).toHaveBeenCalledWith(expect.anything(), { x: [[10], [5]], y: [[1], [1]], z: [[5], [4]] }, [1, 2])
  await show(rect)
  await vi.waitFor(() => expect(frames).toHaveLength(1))
  paint()
  expect(plotly.restyle).toHaveBeenLastCalledWith(expect.anything(), { x: [[]], y: [[]], z: [[]] }, [2])
  expect(plotly.react).not.toHaveBeenCalled()
})
it('perubahan nilai menggambar surface sekali dengan pilihan terbaru', async () => {
  await show(cell(2, 2), grid.map(r => r.map(v => v * 2)))
  paint()
  expect(plotly.react).toHaveBeenCalledTimes(1)
  expect(plotly.react.mock.calls[0][1][1]).toMatchObject({ x: [30], y: [2], z: [18] })
  expect(plotly.restyle).not.toHaveBeenCalled()
})
it('tidak menggambar setelah komponen dilepas', async () => {
  await show(cell(1, 1))
  await act(async () => root.render(null))
  paint()
  expect(plotly.restyle).not.toHaveBeenCalled()
})
it('titik pilihan mengikuti axis dan aman bila pilihan melebihi tabel', () => {
  expect(positions([3, 2, 1])).toEqual([3, 2, 1])
  expect(positions([1, 5, 2])).toEqual([0, 1, 2])
  expect(selectionPoints({ r0: 2, c0: 1, r1: 9, c1: 9 }, xs, ys, grid)).toEqual({ x: [10, 30], y: [2, 2], z: [8, 9] })
})
