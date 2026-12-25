import { blockFits } from '../core/binary.ts'
import { axisValues, readFlag, readGrid } from '../core/table.ts'
import type { XdfDefinition } from '../core/types.ts'
import { DEFAULT_MAPS, type SimMaps } from './simulator.ts'
import { bilinear, locate } from './tracing.ts'

/** Ambil kalibrasi simulator dari sample project, sehingga editan map langsung memengaruhi mesin simulasi. */
export function simMapsFrom(def: XdfDefinition, bin: Uint8Array): SimMaps {
  const find = (title: string) => def.items.find(i => i.title === title && blockFits(i.block, bin.length))
  const lookup = (title: string, fallback: SimMaps['pulse']): SimMaps['pulse'] => {
    const t = find(title)
    if (t?.kind !== 'table') return fallback
    const grid = readGrid(bin, t.block, t.conv)
    const xs = axisValues(bin, t.x)
    const ys = axisValues(bin, t.y)
    return (rpm, tps) => {
      const x = locate(xs, tps)
      const y = locate(ys, rpm)
      return x && y ? bilinear(grid, y, x) : fallback(rpm, tps)
    }
  }
  const scalar = (title: string, fallback: number) => {
    const s = find(title)
    return s?.kind === 'scalar' ? readGrid(bin, s.block, s.conv)[0][0] : fallback
  }
  const cut = find('Decel Fuel Cut')
  const d = DEFAULT_MAPS
  return {
    pulse: lookup('Fuel Map', d.pulse),
    ignition: lookup('Ignition Map', d.ignition),
    revLimit: scalar('Rev Limiter', d.revLimit),
    idle: scalar('Idle Target', d.idle),
    fanOn: scalar('Fan On Temp', d.fanOn),
    fanOff: scalar('Fan Off Temp', d.fanOff),
    decelCut: cut?.kind === 'flag' ? readFlag(bin, cut) : d.decelCut,
  }
}
