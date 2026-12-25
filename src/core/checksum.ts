import { encodeRaw, readRaw } from './binary.ts'
import type { ChecksumDef, DataFormat, Patch } from './types.ts'

export interface ChecksumAlgorithm {
  id: string
  name: string
  bits: 8 | 16 | 32
  /** `parts` adalah potongan region secara berurutan, tanpa byte tempat checksum disimpan. */
  compute: (parts: Uint8Array[], lsbFirst: boolean) => number
}

function sum(parts: Uint8Array[]): number {
  let total = 0
  for (const d of parts) for (let i = 0; i < d.length; i++) total = (total + d[i]) >>> 0
  return total
}

function xor(parts: Uint8Array[]): number {
  let total = 0
  for (const d of parts) for (let i = 0; i < d.length; i++) total ^= d[i]
  return total
}

const crcTable = (step: (byte: number) => number) => Uint32Array.from({ length: 256 }, (_, i) => step(i))

const CRC16 = crcTable(byte => {
  let crc = byte << 8
  for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff
  return crc
})

const CRC32 = crcTable(byte => {
  let crc = byte
  for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  return crc
})

function crc16(parts: Uint8Array[], init: number): number {
  let crc = init
  for (const d of parts) for (let i = 0; i < d.length; i++) crc = ((crc << 8) & 0xffff) ^ CRC16[(crc >>> 8) ^ d[i]]
  return crc
}

function crc32(parts: Uint8Array[]): number {
  let crc = 0xffffffff
  for (const d of parts) for (let i = 0; i < d.length; i++) crc = (crc >>> 8) ^ CRC32[(crc ^ d[i]) & 0xff]
  return (crc ^ 0xffffffff) >>> 0
}

/** Pasangan byte dihitung menyambung antarpotongan, seolah-olah datanya satu array. */
function wordSum(parts: Uint8Array[], lsbFirst: boolean): number {
  let total = 0
  let low = lsbFirst
  for (const d of parts) {
    for (let i = 0; i < d.length; i++) {
      total = (total + (low ? d[i] : d[i] << 8)) & 0xffff
      low = !low
    }
  }
  return total
}

/** Tambahkan entri di sini untuk mendukung algoritma baru. */
export const CHECKSUMS: ChecksumAlgorithm[] = [
  { id: 'sum8', name: 'Sum 8-bit', bits: 8, compute: d => sum(d) & 0xff },
  { id: 'twos8', name: 'Two\'s complement 8-bit (total = 0)', bits: 8, compute: d => -sum(d) & 0xff },
  { id: 'xor8', name: 'XOR 8-bit', bits: 8, compute: xor },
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
  const overlaps = def.store <= def.end && def.store + size > def.start
  const parts = overlaps
    ? [bin.subarray(def.start, Math.max(def.start, def.store)), bin.subarray(def.store + size, Math.max(def.store + size, def.end + 1))]
    : [bin.subarray(def.start, def.end + 1)]
  const computed = algo.compute(parts, def.lsbFirst)
  const stored = readRaw(bin, def.store, format)
  return { stored, computed, bits: algo.bits, valid: stored === computed }
}

export function checksumPatch(bin: Uint8Array, def: ChecksumDef): Patch {
  const { format } = resolve(bin, def)
  return { offset: def.store, bytes: encodeRaw(verifyChecksum(bin, def).computed, format) }
}
