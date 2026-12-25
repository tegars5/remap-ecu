export interface DataFormat {
  bits: 8 | 16 | 32
  signed: boolean
  lsbFirst: boolean
  float: boolean
}

/** Blok data di file. `rowStride`/`colStride` dalam byte. */
export interface DataBlock {
  /** Offset file; base offset XDF sudah diterapkan. */
  address: number
  format: DataFormat
  rows: number
  cols: number
  rowStride: number
  colStride: number
}

export interface Conversion {
  equation: string
  toPhysical: (raw: number) => number
  /** Raw yang paling dekat, sudah dibulatkan dan dibatasi ke rentang format. null = tidak bisa dibalik. */
  toRaw: ((physical: number) => number) | null
  /**
   * Terisi jika hasil bergantung pada posisi sel atau byte lain (persamaan per-sel, variabel tertaut).
   * `toPhysical` dan `toRaw` di atas lalu tidak berlaku; pakai `cellConversions`.
   */
  bind?: (bin: Uint8Array) => (row: number, col: number) => Conversion
  /** Blok lain yang ikut menentukan hasil. */
  deps?: DataBlock[]
}

interface ItemBase {
  id: string
  title: string
  description: string
  categories: string[]
  /** Terisi jika item tidak boleh diedit. */
  readOnlyReason?: string
  /** Persamaannya tidak bisa dihitung, jadi yang tampil adalah nilai raw. */
  rawOnly?: boolean
}

export interface XdfAxis {
  label: string
  units: string
  decimals: number
  count: number
  block?: DataBlock
  conv?: Conversion
  labels?: string[]
  rawOnly?: boolean
}

export interface XdfTable extends ItemBase {
  kind: 'table'
  x: XdfAxis
  y: XdfAxis
  block: DataBlock
  conv: Conversion
  units: string
  decimals: number
}

export interface XdfScalar extends ItemBase {
  kind: 'scalar'
  block: DataBlock
  conv: Conversion
  units: string
  decimals: number
}

export interface XdfFlag extends ItemBase {
  kind: 'flag'
  block: DataBlock
  mask: number
}

export type XdfItem = XdfTable | XdfScalar | XdfFlag

export interface ChecksumDef {
  title: string
  /** null = XDF tidak menyebut algoritma yang dikenal; pengguna harus memilih. */
  algorithm: string | null
  start: number
  /** Inklusif. */
  end: number
  store: number
  lsbFirst: boolean
}

export interface XdfDefinition {
  title: string
  description: string
  items: XdfItem[]
  checksums: ChecksumDef[]
  warnings: string[]
}

/** Perubahan byte pada satu offset. */
export interface Patch {
  offset: number
  bytes: Uint8Array
}
