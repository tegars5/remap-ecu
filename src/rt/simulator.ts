import { baseIgnition, stoichPulse, targetAfr } from './engineModel.ts'
import { emptySample, type DataSource, type Sample } from './types.ts'

/** Data kalibrasi yang dipakai simulator; berasal dari BIN bila sample project aktif. */
export interface SimMaps {
  pulse: (rpm: number, tps: number) => number
  ignition: (rpm: number, tps: number) => number
  revLimit: number
  idle: number
  fanOn: number
  fanOff: number
  decelCut: boolean
}

export const DEFAULT_MAPS: SimMaps = {
  pulse: (r, t) => (stoichPulse(r, t) * 14.7) / targetAfr(r, t),
  ignition: baseIgnition,
  revLimit: 10500, idle: 1400, fanOn: 100, fanOff: 90, decelCut: true,
}

export type SimMode = 'street' | 'pull' | 'idle' | 'manual'
export const SIM_MODES: Record<SimMode, string> = {
  street: 'Jalan raya', pull: 'Dyno pull', idle: 'Langsam', manual: 'Gas manual',
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Simulator deterministik: seed dan urutan langkah yang sama menghasilkan data yang sama. */
export class EcuSimulator {
  mode: SimMode = 'street'
  manualTps = 0
  private seed: number
  private t = 0
  private rpm = 1400
  private tps = 0
  private ect = 72
  private afr = 14.7
  private fan = false
  private cutUntil = 0
  private goal = 0
  private goalUntil = 0
  private pulling = false

  constructor(seed = 1) { this.seed = seed }

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return this.seed / 2 ** 32
  }
  private noise(amp: number) { return (this.random() - 0.5) * 2 * amp }

  private throttleGoal(m: SimMaps): number {
    if (this.mode === 'idle') return 0
    if (this.mode === 'manual') return clamp(this.manualTps, 0, 100)
    if (this.mode === 'pull') {
      // Dari 3000 rpm gas penuh sampai limiter, lalu tutup gas dan ulangi.
      if (this.pulling && this.rpm > m.revLimit - 150) this.pulling = false
      else if (!this.pulling && this.rpm < 3000) this.pulling = true
      return this.pulling ? 100 : 0
    }
    if (this.t >= this.goalUntil) {
      const p = this.random()
      this.goal = p < 0.2 ? 0 : p < 0.75 ? 8 + this.random() * 32 : 45 + this.random() * 55
      this.goalUntil = this.t + 1200 + this.random() * 2800
    }
    return this.goal
  }

  step(dtMs: number, m: SimMaps = DEFAULT_MAPS): Sample {
    const dt = clamp(dtMs, 1, 250) / 1000
    this.t += dtMs
    const goal = this.throttleGoal(m)
    this.tps += (goal - this.tps) * (1 - Math.exp(-dt / 0.12))
    if (this.tps < 0.05) this.tps = 0

    const steady = m.idle + (m.revLimit * 1.08 - m.idle) * (this.tps / 100) ** 0.6
    const tau = steady > this.rpm ? 2.2 : 1.1
    this.rpm += (steady - this.rpm) * (1 - Math.exp(-dt / tau)) + this.noise(12)
    if (this.rpm >= m.revLimit) this.cutUntil = this.t + 80
    const limiter = this.t < this.cutUntil
    if (limiter) this.rpm -= 2500 * dt
    this.rpm = clamp(this.rpm, 600, 15000)

    const decel = m.decelCut && this.tps < 1 && this.rpm > m.idle + 1200
    const cut = limiter || decel
    const pulse = cut ? 0 : m.pulse(this.rpm, this.tps)
    const mixture = pulse > 0 ? clamp((14.7 * stoichPulse(this.rpm, this.tps)) / pulse, 10, 20) : 20
    this.afr += (mixture - this.afr) * (1 - Math.exp(-dt / 0.15))

    if (this.ect >= m.fanOn) this.fan = true
    else if (this.ect <= m.fanOff) this.fan = false
    const heat = 0.5 + 1.6 * (this.tps / 100) * (this.rpm / 10000) + this.rpm / 20000
    const cooling = Math.max(0, this.ect - 82) * 0.04 + (this.fan ? 0.9 : 0)
    this.ect += (heat - cooling) * dt

    return {
      ...emptySample(this.t),
      rpm: Math.round(this.rpm), tps: +this.tps.toFixed(1),
      afr: +clamp(this.afr + this.noise(0.08), 10, 20).toFixed(2),
      ect: +this.ect.toFixed(1), volt: +(this.fan ? 13.7 : 14.1 + this.noise(0.05)).toFixed(2),
      pulse: +pulse.toFixed(3), ign: +m.ignition(this.rpm, this.tps).toFixed(1),
    }
  }
}

export class SimulatorSource implements DataSource {
  private timer: ReturnType<typeof setInterval> | undefined
  private sim: EcuSimulator
  private maps: () => SimMaps
  constructor(sim: EcuSimulator, maps: () => SimMaps) { this.sim = sim; this.maps = maps }

  async start(emit: (s: Sample) => void) {
    let last = performance.now()
    this.timer = setInterval(() => {
      const now = performance.now()
      emit(this.sim.step(now - last, this.maps()))
      last = now
    }, 50)
  }
  async stop() { clearInterval(this.timer) }
}
