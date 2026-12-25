/** Model mesin fiktif 150cc yang dipakai bersama oleh sample BIN dan simulator. */

const bell = (x: number, mid: number, width: number) => Math.exp(-(((x - mid) / width) ** 2))

/** Pulse width (ms) yang menghasilkan AFR 14.7. */
export function stoichPulse(rpm: number, tps: number): number {
  const ve = 0.7 + 0.3 * bell(rpm, 7500, 3200)
  const fill = 1 - Math.exp(-(tps + 5) / (12 + rpm / 250))
  return 9 * ve * fill
}

/** AFR target: ekonomis di beban ringan, lebih kaya di bukaan besar. */
export function targetAfr(rpm: number, tps: number): number {
  const load = Math.min(1, Math.max(0, (tps - 20) / 50))
  const idle = rpm < 1800 && tps < 5 ? -0.6 : 0
  return 14.7 + idle - 1.9 * load
}

export function baseIgnition(rpm: number, tps: number): number {
  const advance = 10 + 26 * Math.min(1, Math.max(0, (rpm - 1000) / 5000))
  return advance - 8 * (tps / 100) * (1 - 0.4 * Math.min(1, rpm / 10000))
}
