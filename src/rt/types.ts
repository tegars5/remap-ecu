export type ChannelKey = 'rpm' | 'tps' | 'afr' | 'ect' | 'volt' | 'pulse' | 'ign'

/** Satu baris data. null = kanal tidak tersedia dari sumbernya. */
export type Sample = { /** Milidetik. */ t: number } & Record<ChannelKey, number | null>

export interface Channel { key: ChannelKey; label: string; unit: string; min: number; max: number; decimals: number; color: string }

export const CHANNELS: Channel[] = [
  { key: 'rpm', label: 'RPM', unit: 'rpm', min: 0, max: 12000, decimals: 0, color: '#3987e5' },
  { key: 'tps', label: 'TPS', unit: '%', min: 0, max: 100, decimals: 1, color: '#d95926' },
  { key: 'afr', label: 'AFR', unit: ':1', min: 10, max: 20, decimals: 2, color: '#199e70' },
  { key: 'ect', label: 'Coolant', unit: '°C', min: 20, max: 130, decimals: 0, color: '#c98500' },
  { key: 'volt', label: 'Aki', unit: 'V', min: 8, max: 16, decimals: 1, color: '#9aa5b1' },
  { key: 'pulse', label: 'Injeksi', unit: 'ms', min: 0, max: 12, decimals: 2, color: '#9aa5b1' },
  { key: 'ign', label: 'Pengapian', unit: '° BTDC', min: -10, max: 50, decimals: 1, color: '#9aa5b1' },
]

export const emptySample = (t: number): Sample =>
  ({ t, rpm: null, tps: null, afr: null, ect: null, volt: null, pulse: null, ign: null })

/** Sumber data live. Implementasikan ini untuk protokol baru. */
export interface DataSource {
  start(emit: (s: Sample) => void, onEnd: (reason: string) => void): Promise<void>
  stop(): Promise<void>
}
