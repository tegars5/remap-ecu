import { create } from 'zustand'

export const VIEWS = { both: 'Keduanya', grid: 'Tabel', chart: 'Grafik' } as const
export type MapView = keyof typeof VIEWS

/** Tinggi panel Hex di editor (px). Batas atas setengah area kerja dijaga oleh CSS. */
export const HEX_MIN = 120
export const HEX_MAX = 480
const clampHex = (h: number) => Math.round(Math.min(HEX_MAX, Math.max(HEX_MIN, h)))

/** Susunan editor; bertahan saat berpindah tab dan parameter, tetapi bukan bagian dari project. */
export const useLayout = create<{
  view: MapView
  hexOpen: boolean
  hexHeight: number
  setView: (view: MapView) => void
  toggleHex: () => void
  setHexHeight: (h: number) => void
}>()(set => ({
  view: 'both',
  hexOpen: false,
  hexHeight: 200,
  setView: view => set({ view }),
  toggleHex: () => set(s => ({ hexOpen: !s.hexOpen })),
  setHexHeight: h => set({ hexHeight: clampHex(h) }),
}))
