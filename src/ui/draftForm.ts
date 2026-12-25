import { hex } from '../core/binary.ts'
import type { AxisDraft, ItemDraft } from '../core/xdfWrite.ts'

/** Isi form: angka tetap berupa teks agar ketikan yang belum selesai tidak berubah sendiri. */
export interface DataForm {
  address: string
  bits: '8' | '16' | '32'
  signed: boolean
  lsbFirst: boolean
  float: boolean
  equation: string | null
}
export interface AxisForm extends DataForm {
  kind: AxisDraft['kind']
  units: string
  decimals: string
  labels: string
}
export interface DraftForm extends DataForm {
  kind: ItemDraft['kind']
  title: string
  description: string
  categories: string
  units: string
  decimals: string
  rows: string
  cols: string
  columnMajor: boolean
  mask: string
  x: AxisForm
  y: AxisForm
}

const dataForm = (d: { address: number; bits: 8 | 16 | 32; signed: boolean; lsbFirst: boolean; float: boolean; equation: string | null }): DataForm => ({
  address: `0x${hex(d.address)}`, bits: String(d.bits) as DataForm['bits'], signed: d.signed, lsbFirst: d.lsbFirst, float: d.float, equation: d.equation,
})

function axisForm(a: AxisDraft, item: ItemDraft): AxisForm {
  const data = a.kind === 'data' ? dataForm(a) : { ...dataForm({ ...item, float: false, signed: false, equation: 'X' }), address: '' }
  const labels = a.kind === 'labels' ? a.labels.join(a.labels.some(l => l.includes(';')) ? '\n' : '; ') : ''
  return { ...data, kind: a.kind, units: a.units, decimals: String(a.decimals), labels }
}

export const toForm = (d: ItemDraft): DraftForm => ({
  ...dataForm(d), kind: d.kind, title: d.title, description: d.description, categories: d.categories.join('; '), units: d.units,
  decimals: String(d.decimals), rows: String(d.rows), cols: String(d.cols), columnMajor: d.columnMajor, mask: `0x${hex(d.mask, 2)}`,
  x: axisForm(d.x, d), y: axisForm(d.y, d),
})

function parseHex(s: string, what: string): number {
  if (!/^\s*(0x)?[0-9a-f]+\s*$/i.test(s)) throw new Error(`${what} harus angka hex, misalnya 0x1100`)
  return parseInt(s, 16)
}
function parseWhole(s: string, what: string): number {
  if (!/^\s*\d+\s*$/.test(s)) throw new Error(`${what} harus bilangan bulat`)
  return Number(s)
}
const parseData = (f: DataForm, what: string) => ({
  address: parseHex(f.address, `${what}: alamat`), bits: Number(f.bits) as 8 | 16 | 32, signed: !f.float && f.signed,
  lsbFirst: f.bits !== '8' && f.lsbFirst, float: f.bits === '32' && f.float, equation: f.equation,
})

/** Label dari ketikan atau tempelan spreadsheet. Koma hanya menjadi pemisah jika tidak ada pemisah lain. */
export function parseLabels(s: string, count: number): string[] {
  if (count === 1) return [s.trim()]
  const separator = /[\t\n]/.test(s) ? /[\t\n]/ : s.includes(';') ? ';' : ','
  return s.trim().split(separator).map(l => l.trim())
}

function parseAxis(f: AxisForm, count: number, what: string): AxisDraft {
  const base = { units: f.units.trim(), decimals: parseWhole(f.decimals, `${what}: desimal`) }
  if (f.kind === 'data') return { ...base, kind: 'data', ...parseData(f, what) }
  if (f.kind === 'labels') return { ...base, kind: 'labels', labels: parseLabels(f.labels, count) }
  return { ...base, kind: f.kind }
}

/**
 * Isi form menjadi definisi; melempar error berisi letak kesalahannya. Bagian yang tidak diubah pengguna diambil dari
 * `initial`, agar sekadar membuka dan menyimpan tidak menulis ulang apa pun.
 */
export function fromForm(f: DraftForm, initial: ItemDraft): ItemDraft {
  const base = toForm(initial)
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (same(f, base)) return initial
  const table = f.kind === 'table'
  const rows = table ? parseWhole(f.rows, 'Jumlah baris') : 1
  const cols = table ? parseWhole(f.cols, 'Jumlah kolom') : 1
  const data = parseData(f, 'Data')
  const flag = f.kind === 'flag'
  return {
    ...initial, ...(flag ? { ...data, signed: false, float: false } : data), kind: f.kind, title: f.title.trim(), description: f.description.trim(),
    categories: f.categories === base.categories ? initial.categories : f.categories.split(';').map(c => c.trim()).filter(Boolean),
    units: f.units.trim(), decimals: flag ? 0 : parseWhole(f.decimals, 'Desimal'), rows, cols, columnMajor: table && f.columnMajor,
    mask: flag ? parseHex(f.mask, 'Mask') : 1,
    x: !table || (same(f.x, base.x) && cols === initial.cols) ? initial.x : parseAxis(f.x, cols, 'Axis X'),
    y: !table || (same(f.y, base.y) && rows === initial.rows) ? initial.y : parseAxis(f.y, rows, 'Axis Y'),
  }
}
