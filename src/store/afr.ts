import { create } from 'zustand'
import { readGrid } from '../core/table.ts'
import type { XdfDefinition, XdfTable } from '../core/types.ts'
import {
  afrTables, analyzeAfr, correctedValues, DEFAULT_AFR_OPTIONS, targetReader, tracerOf, type AfrAnalysis, type AfrOptions,
} from '../rt/afr.ts'
import { logDuration, type Log } from '../rt/log.ts'
import { useProject, type ProjectState } from './project.ts'

/** Target tetap, bukan dari tabel. */
export const FIXED = 'fixed'

type HistoryEntry = ProjectState['undoStack'][number]

interface AfrState {
  /** null = tebak dari XDF. */
  fuelId: string | null
  targetId: string | null
  fixedTarget: number
  options: AfrOptions
  /** Koreksi terakhir, untuk mencegah log yang sama diterapkan dua kali. */
  applied: { log: string; fuelId: string; entry: HistoryEntry } | null
  setOptions: (o: Partial<AfrOptions>) => void
}

export const useAfr = create<AfrState>()((set, get) => ({
  fuelId: null, targetId: null, fixedTarget: 13.2, options: DEFAULT_AFR_OPTIONS, applied: null,
  setOptions: o => set({ options: { ...get().options, ...o } }),
}))

/** Sidik jari isi log, agar CSV yang dibuka ulang tetap dikenali. */
const logKey = (l: Log) => [
  l.samples.length, logDuration(l), ...(['rpm', 'tps', 'afr'] as const).map(k => l.samples.reduce((a, s) => a + (s[k] ?? 0), 0).toFixed(3)),
].join('|')

export interface AfrSetup { fuels: XdfTable[]; targets: XdfTable[]; fuel: XdfTable | null; target: XdfTable | null }

/** Pilihan pengguna yang masih ada di XDF, atau tebakan. `target` null = memakai nilai tetap. */
export function resolveAfr(def: XdfDefinition, bin: Uint8Array, s: Pick<AfrState, 'fuelId' | 'targetId'>): AfrSetup {
  const { fuel: fuels, target: targets, fuelGuess } = afrTables(def, bin)
  return {
    fuels, targets,
    fuel: fuels.find(t => t.id === s.fuelId) ?? fuelGuess,
    target: s.targetId === FIXED ? null : targets.find(t => t.id === s.targetId) ?? targets[0] ?? null,
  }
}

export function runAfr(bin: Uint8Array, log: Log, fuel: XdfTable, target: XdfTable | null, s: Pick<AfrState, 'fixedTarget' | 'options'>): AfrAnalysis {
  return analyzeAfr(log.samples, tracerOf(bin, fuel)!, fuel.block.rows, fuel.block.cols,
    target ? targetReader(bin, target) : () => s.fixedTarget, s.options)
}

/** Koreksi dari log ini masih berlaku di tabel; undo membuatnya bisa diterapkan lagi. */
export const isApplied = (applied: AfrState['applied'], undoStack: HistoryEntry[], log: Log, fuel: XdfTable) =>
  !!applied && applied.fuelId === fuel.id && undoStack.includes(applied.entry) && applied.log === logKey(log)

/** Tulis koreksi ke fuel map sebagai satu langkah undo. */
export function applyAfr(log: Log, fuel: XdfTable, analysis: AfrAnalysis) {
  const { bin, undoStack, writeValues, notify } = useProject.getState()
  if (!bin) return
  if (isApplied(useAfr.getState().applied, undoStack, log, fuel)) {
    return notify('warn', 'Koreksi dari log ini sudah diterapkan. Rekam log baru dengan fuel map yang sekarang.')
  }
  const before = undoStack.at(-1)
  writeValues('Koreksi AFR', fuel, 0, 0, correctedValues(readGrid(bin, fuel.block, fuel.conv), analysis.cells))
  const s = useProject.getState()
  const entry = s.undoStack.at(-1)
  if (!entry || entry === before) return
  useAfr.setState({ applied: { log: logKey(log), fuelId: fuel.id, entry } })
  if (s.toast?.kind !== 'warn') notify('info', `Koreksi AFR diterapkan ke ${entry.forward.length} sel ${fuel.title}. Rekam log baru untuk memeriksa hasilnya.`)
}
