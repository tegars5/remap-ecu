import { applyPatches, encodeRaw, hex } from '../core/binary.ts'
import { checksumPatch } from '../core/checksum.ts'
import type { ChecksumDef, DataFormat } from '../core/types.ts'
import { baseIgnition, stoichPulse, targetAfr } from '../rt/engineModel.ts'
import { toCsv } from '../rt/log.ts'
import { DEFAULT_MAPS, EcuSimulator } from '../rt/simulator.ts'
import type { Sample } from '../rt/types.ts'

/** ECU fiktif 32 KB, big-endian. Bukan salinan ECU produksi. */
const SIZE = 0x8000
const RPM = [1000, 1500, 2000, 2500, 3000, 3500, 4000, 5000, 6000, 7000, 8000, 9000, 9500, 10000, 10500, 11000]
const TPS = [0, 2, 5, 8, 12, 16, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100]
const ECT = [-20, 0, 20, 40, 60, 80, 90, 100, 110, 120]
const VOLT = [8, 9, 10, 11, 12, 13, 14, 15]

const U8: DataFormat = { bits: 8, signed: false, lsbFirst: false, float: false }
const S8: DataFormat = { ...U8, signed: true }
const U16: DataFormat = { ...U8, bits: 16 }

const ADDR = {
  id: 0x0100, rpmAxis: 0x1000, tpsAxis: 0x1020, ectAxis: 0x1030,
  fuel: 0x1100, ignition: 0x1300, afr: 0x1400, deadTime: 0x1500, ectCorr: 0x1510,
  revLimit: 0x1600, idle: 0x1602, fanOn: 0x1604, fanOff: 0x1605, injector: 0x1606, flags: 0x1610,
}

/** Stock dibuat terlalu irit di putaran tengah dan terlalu kaya di putaran atas. */
const stockError = (rpm: number, tps: number) =>
  rpm >= 9000 ? 1.07 : rpm >= 3000 && rpm <= 7000 && tps >= 12 ? 0.93 : 1

export const SAMPLE_CHECKSUM: ChecksumDef = {
  title: 'Checksum utama', algorithm: 'wordsum16', start: 0, end: SIZE - 1, store: SIZE - 2, lsbFirst: false,
}

export function buildBin(variant: 'stock' | 'tuned'): Uint8Array<ArrayBuffer> {
  const tuned = variant === 'tuned'
  const bin = new Uint8Array(SIZE).fill(0xff)
  // Area "kode" berisi byte acak semu yang selalu sama.
  let seed = 0x1234
  for (let i = 0x2000; i < 0x7000; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    bin[i] = seed >>> 16
  }
  const put = (offset: number, f: DataFormat, values: number[]) =>
    values.forEach((v, i) => bin.set(encodeRaw(Math.round(v), f), offset + (i * f.bits) / 8))
  const map = (fn: (rpm: number, tps: number) => number) => RPM.flatMap(r => TPS.map(t => fn(r, t)))

  bin.set(new TextEncoder().encode('REMAP-DEMO 150FI  SW:0001  NOT FOR FLASHING'), ADDR.id)
  put(ADDR.rpmAxis, U16, RPM)
  put(ADDR.tpsAxis, U8, TPS.map(t => t / 0.5))
  put(ADDR.ectAxis, S8, ECT)
  put(ADDR.fuel, U16, map((r, t) => {
    const ideal = (stoichPulse(r, t) * 14.7) / targetAfr(r, t)
    return (ideal * (tuned ? 1 : stockError(r, t))) / 0.004
  }))
  put(ADDR.ignition, U8, map((r, t) => {
    const extra = tuned && r >= 4000 && r <= 9000 && t >= 40 ? 1.5 : 0
    return (baseIgnition(r, t) + extra + 10) / 0.5
  }))
  put(ADDR.afr, U8, map((r, t) => (targetAfr(r, t) - 8) / 0.05))
  put(ADDR.deadTime, U8, VOLT.map(v => (2.6 - 0.24 * (v - 8) + 0.008 * (v - 8) ** 2) / 0.02))
  put(ADDR.ectCorr, U8, [60, 45, 30, 18, 8, 0, 0, 2, 5, 9].map(v => v / 0.5))
  put(ADDR.revLimit, U16, [tuned ? 11200 : 10500])
  put(ADDR.idle, U16, [1400])
  put(ADDR.fanOn, U8, [(tuned ? 95 : 100) + 40])
  put(ADDR.fanOff, U8, [90 + 40])
  put(ADDR.injector, U16, [1250])
  // bit0 closed loop, bit1 decel fuel cut, bit2 fan, bit3 shift light
  put(ADDR.flags, U8, [tuned ? 0b1101 : 0b0111])
  return applyPatches(bin, [checksumPatch(bin, SAMPLE_CHECKSUM)]) as Uint8Array<ArrayBuffer>
}

export function buildXdf(): string {
  const embed = (addr: number, bits: number, rows = 1, cols = 1, flags = 0) =>
    `<EMBEDDEDDATA mmedtypeflags="0x${hex(flags, 2)}" mmedaddress="0x${hex(addr, 4)}" mmedelementsizebits="${bits}"` +
    ` mmedrowcount="${rows}" mmedcolcount="${cols}" mmedmajorstridebits="0" mmedminorstridebits="0" />`
  const math = (eq: string) => `<MATH equation="${eq}"><VAR id="X" /></MATH>`
  let id = 0x100
  const head = (title: string, desc: string, cat: number, tag: string) =>
    `  <${tag} uniqueid="0x${hex(id++)}">\n    <title>${title}</title>\n    <description>${desc}</description>\n` +
    `    <CATEGORYMEM index="0" category="${cat}" />\n`
  const axis = (which: string, title: string, units: string, count: number, body: string, dec = 0) =>
    `    <XDFAXIS id="${which}"><title>${title}</title><units>${units}</units><indexcount>${count}</indexcount>` +
    `<decimalpl>${dec}</decimalpl>${body}</XDFAXIS>\n`
  const rpm = axis('y', 'Engine Speed', 'RPM', 16, embed(ADDR.rpmAxis, 16) + math('X'))
  const tps = axis('x', 'Throttle Position', 'TPS %', 16, embed(ADDR.tpsAxis, 8) + math('X*0.5'))
  const map = (title: string, desc: string, cat: number, addr: number, bits: number, units: string, eq: string, dec: number) =>
    head(title, desc, cat, 'XDFTABLE') + tps + rpm +
    `    <XDFAXIS id="z">${embed(addr, bits, 16, 16)}<units>${units}</units><decimalpl>${dec}</decimalpl>${math(eq)}</XDFAXIS>\n  </XDFTABLE>\n`
  const curve = (title: string, desc: string, cat: number, x: string, cols: number, addr: number, units: string, eq: string, dec: number) =>
    head(title, desc, cat, 'XDFTABLE') + x + axis('y', '', '', 1, '') +
    `    <XDFAXIS id="z">${embed(addr, 8, 1, cols)}<units>${units}</units><decimalpl>${dec}</decimalpl>${math(eq)}</XDFAXIS>\n  </XDFTABLE>\n`
  const constant = (title: string, desc: string, cat: number, addr: number, bits: number, units: string, eq: string, dec = 0) =>
    head(title, desc, cat, 'XDFCONSTANT') +
    `    ${embed(addr, bits)}<units>${units}</units><decimalpl>${dec}</decimalpl>${math(eq)}\n  </XDFCONSTANT>\n`
  const flag = (title: string, desc: string, cat: number, mask: number) =>
    head(title, desc, cat, 'XDFFLAG') + `    ${embed(ADDR.flags, 8)}<mask>0x${hex(mask, 2)}</mask>\n  </XDFFLAG>\n`
  const volts = VOLT.map((v, i) => `<LABEL index="${i}" value="${v}" />`).join('')

  return `<?xml version="1.0" encoding="UTF-8"?>
<XDFFORMAT version="1.60">
  <XDFHEADER>
    <flags>0x1</flags>
    <deftitle>Remap Demo 150FI</deftitle>
    <description>ECU fiktif untuk latihan. Jangan di-flash ke motor.</description>
    <BASEOFFSET offset="0" subtract="0" />
    <DEFAULTS datasizeinbits="8" sigdigits="2" outputtype="1" signed="0" lsbfirst="0" float="0" />
    <REGION type="0xFFFFFFFF" startaddress="0x0" size="0x${hex(SIZE)}" regioncolor="0x0" regionflags="0x0" name="Binary" desc="" />
    <CATEGORY index="0x0" name="Fuel" />
    <CATEGORY index="0x1" name="Ignition" />
    <CATEGORY index="0x2" name="Limits &amp; Idle" />
    <CATEGORY index="0x3" name="Cooling" />
    <CATEGORY index="0x4" name="Switches" />
  </XDFHEADER>
` +
    map('Fuel Map', 'Durasi dasar injektor per siklus.', 1, ADDR.fuel, 16, 'ms', 'X*0.004', 3) +
    map('AFR Target', 'Target rasio udara dan bahan bakar.', 1, ADDR.afr, 8, 'AFR', 'X*0.05+8', 2) +
    curve('Injector Dead Time', 'Kompensasi waktu buka injektor terhadap tegangan aki.', 1,
      axis('x', 'Battery', 'V', 8, volts), 8, ADDR.deadTime, 'ms', 'X*0.02', 2) +
    curve('Coolant Fuel Correction', 'Tambahan bahan bakar berdasarkan suhu coolant.', 1,
      axis('x', 'Coolant Temp', 'degC', 10, embed(ADDR.ectAxis, 8, 1, 1, 1) + math('X')), 10, ADDR.ectCorr, '%', 'X*0.5', 1) +
    constant('Injector Flow', 'Debit injektor.', 1, ADDR.injector, 16, 'cc/min', 'X/10', 1) +
    map('Ignition Map', 'Timing pengapian sebelum TMA.', 2, ADDR.ignition, 8, 'deg BTDC', 'X*0.5-10', 1) +
    constant('Rev Limiter', 'Putaran saat bahan bakar diputus.', 3, ADDR.revLimit, 16, 'RPM', 'X') +
    constant('Idle Target', 'Putaran langsam yang dituju.', 3, ADDR.idle, 16, 'RPM', 'X') +
    constant('Fan On Temp', 'Suhu kipas mulai menyala.', 4, ADDR.fanOn, 8, 'degC', 'X-40') +
    constant('Fan Off Temp', 'Suhu kipas berhenti.', 4, ADDR.fanOff, 8, 'degC', 'X-40') +
    flag('O2 Closed Loop', 'Koreksi bahan bakar dari sensor O2.', 5, 0x01) +
    flag('Decel Fuel Cut', 'Putus bahan bakar saat deselerasi.', 5, 0x02) +
    flag('Fan Control', 'Kendali kipas radiator oleh ECU.', 5, 0x04) +
    flag('Shift Light', 'Lampu indikator pindah gigi.', 5, 0x08) +
    `  <XDFCHECKSUM uniqueid="0x${hex(id++)}">
    <title>${SAMPLE_CHECKSUM.title}</title>
    <REGION>
      <datastart>0x0</datastart>
      <dataend>0x${hex(SAMPLE_CHECKSUM.end)}</dataend>
      <storeaddress>0x${hex(SAMPLE_CHECKSUM.store)}</storeaddress>
      <remapalgorithm>${SAMPLE_CHECKSUM.algorithm}</remapalgorithm>
    </REGION>
  </XDFCHECKSUM>
</XDFFORMAT>
`
}

/** Log 75 detik dari motor dengan map stock: berkendara di jalan lalu dyno pull. */
export function buildLog(): string {
  const sim = new EcuSimulator(42)
  const maps = { ...DEFAULT_MAPS, pulse: (r: number, t: number) => DEFAULT_MAPS.pulse(r, t) * stockError(r, t) }
  const samples: Sample[] = []
  for (let i = 0; i < 1500; i++) {
    sim.mode = i < 100 ? 'idle' : i < 900 ? 'street' : 'pull'
    const s = sim.step(50, maps)
    if (i % 2 === 0) samples.push(s)
  }
  return toCsv(samples.map(s => ({ ...s, t: s.t - samples[0].t })))
}
