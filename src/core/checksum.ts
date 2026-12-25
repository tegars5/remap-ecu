import { encodeRaw, readRaw } from './binary.ts'
import type { ChecksumDef, DataFormat, Patch } from './types.ts'

export interface ChecksumAlgorithm {
  id: string
  name: string
  bits: 8 | 16 | 32
  /** `data` adalah region dengan byte tempat checksum disimpan sudah dibuang. */
  compute: (data: Uint8Array, lsbFirst: boolean) => number
}

const sum = (d: Uint8Array) => d.reduce((a, b) => (a + b) >>> 0, 0)

function crc16(d: Uint8Array, init: number): number {
  let crc = init
  for (const b of d) {
    crc ^= b << 8
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff
  }
  return crc
}

function crc32(d: Uint8Array): number {
  let crc = 0xffffffff
  for (const b of d) {
    crc ^= b
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

function wordSum(d: Uint8Array, lsbFirst: boolean): number {
  let total = 0
  for (let i = 0; i < d.length; i += 2) {
    const a = d[i]
    const b = d[i + 1] ?? 0
    total = (total + (lsbFirst ? a | (b << 8) : (a << 8) | b)) & 0xffff
  }
  return total
}

/** Tambahkan entri di sini untuk mendukung algoritma baru. */
export const CHECKSUMS: ChecksumAlgorithm[] = [
  { id: 'sum8', name: 'Sum 8-bit', bits: 8, compute: d => sum(d) & 0xff },
  { id: 'twos8', name: 'Two\'s complement 8-bit (total = 0)', bits: 8, compute: d => -sum(d) & 0xff },
  { id: 'xor8', name: 'XOR 8-bit', bits: 8, compute: d => d.reduce((a, b) => a ^ b, 0) },
  { id: 'sum16', name: 'Sum 16-bit per byte', bits: 16, compute: d => sum(d) & 0xffff },
  { id: 'wordsum16', name: 'Sum 16-bit per word', bits: 16, compute: wordSum },
  { id: 'crc16-ccitt', name: 'CRC-16/CCITT-FALSE', bits: 16, compute: d => crc16(d, 0xffff) },
  { id: 'crc16-xmodem', name: 'CRC-16/XMODEM', bits: 16, compute: d => crc16(d, 0) },
  { id: 'sum32', name: 'Sum 32-bit per byte', bits: 32, compute: sum },
  { id: 'crc32', name: 'CRC-32', bits: 32, compute: crc32 },
]

export interface ChecksumResult {
  stored: number
  computed: number
  bits: number
  valid: boolean
}

function resolve(bin: Uint8Array, def: ChecksumDef) {
  const algo = CHECKSUMS.find(c => c.id === def.algorithm)
  if (!algo) throw new Error('Algoritma checksum belum dipilih')
  const { start, end, store } = def
  if (![start, end, store].every(Number.isInteger) || start < 0 || end < start || end >= bin.length) {
    throw new Error('Region checksum di luar ukuran BIN')
  }
  const size = algo.bits / 8
  if (store < 0 || store + size > bin.length) throw new Error('Alamat simpan checksum di luar ukuran BIN')
  const format: DataFormat = { bits: algo.bits, signed: false, float: false, lsbFirst: def.lsbFirst }
  return { algo, format, size }
}

export function verifyChecksum(bin: Uint8Array, def: ChecksumDef): ChecksumResult {
  const { algo, format, size } = resolve(bin, def)
  let data = bin.subarray(def.start, def.end + 1)
  if (def.store <= def.end && def.store + size > def.start) {
    data = Uint8Array.from([
      ...bin.subarray(def.start, Math.max(def.start, def.store)),
      ...bin.subarray(def.store + size, Math.max(def.store + size, def.end + 1)),
    ])
  }
  const computed = algo.compute(data, def.lsbFirst)
  const stored = readRaw(bin, def.store, format)
  return { stored, computed, bits: algo.bits, valid: stored === computed }
}

export function checksumPatch(bin: Uint8Array, def: ChecksumDef): Patch {
  const { format } = resolve(bin, def)
  return { offset: def.store, bytes: encodeRaw(verifyChecksum(bin, def).computed, format) }
}
