import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { blockFits, hex, minMax, readRaw } from '../core/binary.ts'
import { formatValue, readFlag, readGrid } from '../core/table.ts'
import type { XdfItem, XdfTable } from '../core/types.ts'
import { applyDraft, isolateItem, usesOthers, type AxisDraft, type ItemDraft } from '../core/xdfWrite.ts'
import { closeBuilder, useBuilder } from '../store/builder.ts'
import { blankXdf, useProject } from '../store/project.ts'
import { heat } from './colors.ts'
import { fromForm, toForm, type AxisForm, type DataForm, type DraftForm } from './draftForm.ts'
import { StaticGrid } from './StaticGrid.tsx'

const KINDS: Record<ItemDraft['kind'], string> = { table: 'Tabel', scalar: 'Scalar', flag: 'Flag' }
const AXIS_KINDS: Record<AxisDraft['kind'], string> = {
  index: 'Nomor urut', labels: 'Label manual', data: 'Dari BIN', linked: 'Mengikuti tabel lain',
}
const MAX_PREVIEW = 24

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="flex flex-col gap-1 text-xs text-dim">{label}{children}</label>
}
function Check({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={`flex items-center gap-2 py-1 text-xs ${disabled ? 'opacity-40' : ''}`}>
      <input type="checkbox" className="accent-accent" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} /> {label}
    </label>
  )
}

/** Alamat, tipe, dan persamaan; dipakai oleh item dan axis. */
function DataFields({ form, name, flag, set }: { form: DataForm; name: string; flag?: boolean; set: (f: Partial<DataForm>) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Alamat (hex)"><input className="field num w-28" aria-label={`Alamat ${name}`} value={form.address} onChange={e => set({ address: e.target.value })} /></Field>
      <Field label="Ukuran">
        <select className="field" aria-label={`Ukuran ${name}`} value={form.bits} onChange={e => set({ bits: e.target.value as DataForm['bits'] })}>
          {['8', '16', '32'].map(b => <option key={b} value={b}>{b}-bit</option>)}
        </select>
      </Field>
      <Check label="Little-endian" checked={form.bits !== '8' && form.lsbFirst} disabled={form.bits === '8'} onChange={lsbFirst => set({ lsbFirst })} />
      {!flag && <Check label="Signed" checked={form.signed && !(form.float && form.bits === '32')} disabled={form.float && form.bits === '32'} onChange={signed => set({ signed })} />}
      {!flag && <Check label="Float" checked={form.bits === '32' && form.float} disabled={form.bits !== '32'} onChange={float => set({ float })} />}
      {!flag && (form.equation === null
        ? (
          <div className="flex items-center gap-2 py-1 text-xs">
            Persamaan khusus dari XDF dipertahankan
            <button type="button" className="btn" onClick={() => set({ equation: 'X' })}>Ganti</button>
          </div>
        )
        : <Field label="Persamaan (X = raw)"><input className="field num w-48" aria-label={`Persamaan ${name}`} placeholder="X" value={form.equation} onChange={e => set({ equation: e.target.value })} /></Field>)}
    </div>
  )
}

function AxisFields({ form, name, count, linkable, set }: { form: AxisForm; name: string; count: string; linkable: boolean; set: (f: Partial<AxisForm>) => void }) {
  return (
    <fieldset className="space-y-2 border border-line p-3">
      <legend className="head px-1">{name} ({count || '?'} titik)</legend>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Sumber">
          <select className="field" aria-label={`Sumber ${name}`} value={form.kind} onChange={e => set({ kind: e.target.value as AxisForm['kind'] })}>
            {(Object.keys(AXIS_KINDS) as AxisForm['kind'][]).filter(k => k !== 'linked' || linkable).map(k => <option key={k} value={k}>{AXIS_KINDS[k]}</option>)}
          </select>
        </Field>
        <Field label="Satuan"><input className="field w-24" aria-label={`Satuan ${name}`} placeholder="RPM, TPS %" value={form.units} onChange={e => set({ units: e.target.value })} /></Field>
        {form.kind === 'data' && <Field label="Desimal"><input className="field num w-14" aria-label={`Desimal ${name}`} value={form.decimals} onChange={e => set({ decimals: e.target.value })} /></Field>}
      </div>
      {form.kind === 'data' && <DataFields form={form} name={name} set={set} />}
      {form.kind === 'labels' && (
        <Field label="Label, pisahkan dengan titik koma atau tempel dari spreadsheet">
          <textarea className="field num h-14 w-full" aria-label={`Label ${name}`} value={form.labels} onChange={e => set({ labels: e.target.value })} />
        </Field>
      )}
    </fieldset>
  )
}

/** Potongan kiri atas tabel, agar preview tabel besar tetap ringan. */
function crop(t: XdfTable): XdfTable {
  const rows = Math.min(t.block.rows, MAX_PREVIEW)
  const cols = Math.min(t.block.cols, MAX_PREVIEW)
  const axis = (a: XdfTable['x'], n: number) => ({ ...a, count: n, labels: a.labels?.slice(0, n), block: a.block && { ...a.block, cols: n } })
  return { ...t, block: { ...t.block, rows, cols }, x: axis(t.x, cols), y: axis(t.y, rows) }
}

function Preview({ item, bin }: { item: XdfItem; bin: Uint8Array }) {
  if (!blockFits(item.block, bin.length)) return <p className="text-warn">Sebagian data berada di luar BIN (0x{hex(bin.length)} byte). Periksa alamat dan dimensinya.</p>
  const raw = readRaw(bin, item.block.address, item.block.format)
  if (item.kind === 'flag') {
    return <p className="num text-base">{readFlag(bin, item) ? 'Aktif' : 'Nonaktif'} <span className="text-xs text-dim">byte 0x{hex(raw, item.block.format.bits / 4)}</span></p>
  }
  const shown = item.kind === 'table' ? crop(item) : null
  const grid = readGrid(bin, (shown ?? item).block, item.conv)
  const range = minMax(grid.flat())
  return (
    <>
      {!shown && <p className="num text-base">{formatValue(grid[0][0], item.decimals)} {item.units} <span className="text-xs text-dim">raw {raw} (0x{hex(raw >>> 0)})</span></p>}
      {shown && range && (
        <p className="num mb-2 text-xs text-dim">
          {formatValue(range[0], item.decimals)} … {formatValue(range[1], item.decimals)} {item.units}
          {shown.block.rows * shown.block.cols < item.block.rows * item.block.cols && ` · menampilkan ${shown.block.rows}×${shown.block.cols} dari ${item.block.rows}×${item.block.cols}`}
        </p>
      )}
      {shown && <StaticGrid item={shown} bin={bin} grid={grid} color={v => heat(v, range?.[0] ?? 0, range?.[1] ?? 0)} />}
      {item.readOnlyReason && <p className="mt-2 text-xs text-warn">Akan menjadi read-only: {item.readOnlyReason}</p>}
    </>
  )
}

function DraftEditor({ id, draft: initial }: { id: string | null; draft: ItemDraft }) {
  const bin = useProject(s => s.bin)
  const xdfText = useProject(s => s.xdfText)
  const def = useProject(s => s.def)
  const [form, setForm] = useState<DraftForm>(() => toForm(initial))
  const [failure, setFailure] = useState('')
  const box = useRef<HTMLDialogElement>(null)
  const set = (f: Partial<DraftForm>) => { setFailure(''); setForm(old => ({ ...old, ...f })) }
  const start = useMemo(() => toForm(initial), [initial])
  const changed = JSON.stringify(form) !== JSON.stringify(start)
  const categories = useMemo(() => [...new Set(def?.items.flatMap(i => i.categories))], [def])

  useEffect(() => { box.current?.showModal?.() }, [])

  const base = useMemo(() => xdfText || blankXdf(useProject.getState()), [xdfText])
  const alone = useMemo(() => isolateItem(base, id), [base, id])
  const late = useDeferredValue(form)
  const result = useMemo((): { item?: XdfItem; error?: string } => {
    try {
      const d = fromForm(late, initial)
      // Judul boleh diisi belakangan; preview tetap jalan.
      const from = usesOthers(d) ? { xml: base, id } : alone
      return { item: applyDraft(from.xml, from.id, d.title ? d : { ...d, title: '?' }).item }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [late, initial, base, id, alone])

  const leave = () => { if (!changed || window.confirm('Buang isian definisi ini?')) closeBuilder() }
  const save = () => {
    try {
      useProject.getState().saveItem(id, fromForm(form, initial))
      closeBuilder()
    } catch (e) {
      setFailure((e as Error).message)
    }
  }
  return (
    <dialog ref={box} aria-label={id === null ? 'Parameter baru' : 'Ubah definisi'} onCancel={e => { e.preventDefault(); leave() }}
      className="m-auto max-h-[92vh] w-[min(1100px,96vw)] overflow-hidden border border-line bg-panel p-0 text-ink backdrop:bg-black/60">
      <form className="flex max-h-[92vh] flex-col" onSubmit={e => { e.preventDefault(); save() }}>
        <h2 className="border-b border-line px-4 py-2 text-sm font-semibold">{id === null ? 'Parameter baru' : `Ubah definisi: ${initial.title}`}</h2>
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-4">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Jenis">
              <select className="field" aria-label="Jenis" disabled={id !== null} value={form.kind} onChange={e => set({ kind: e.target.value as ItemDraft['kind'] })}>
                {(Object.keys(KINDS) as ItemDraft['kind'][]).map(k => <option key={k} value={k}>{KINDS[k]}</option>)}
              </select>
            </Field>
            <Field label="Judul"><input className="field w-64" aria-label="Judul" autoFocus value={form.title} onChange={e => set({ title: e.target.value })} /></Field>
            <Field label="Kategori (pisahkan dengan titik koma)">
              <input className="field w-56" aria-label="Kategori" list="draft-categories" value={form.categories} onChange={e => set({ categories: e.target.value })} />
              <datalist id="draft-categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
            </Field>
            <Field label="Keterangan"><input className="field w-64" aria-label="Keterangan" value={form.description} onChange={e => set({ description: e.target.value })} /></Field>
          </div>
          <DataFields form={form} name="data" flag={form.kind === 'flag'} set={set} />
          <div className="flex flex-wrap items-end gap-3">
            {form.kind === 'flag'
              ? <Field label="Mask (hex)"><input className="field num w-24" aria-label="Mask" value={form.mask} onChange={e => set({ mask: e.target.value })} /></Field>
              : (
                <>
                  <Field label="Satuan"><input className="field w-24" aria-label="Satuan" value={form.units} onChange={e => set({ units: e.target.value })} /></Field>
                  <Field label="Desimal"><input className="field num w-14" aria-label="Desimal" value={form.decimals} onChange={e => set({ decimals: e.target.value })} /></Field>
                </>
              )}
            {form.kind === 'table' && (
              <>
                <Field label="Baris (Y)"><input className="field num w-16" aria-label="Baris" value={form.rows} onChange={e => set({ rows: e.target.value })} /></Field>
                <Field label="Kolom (X)"><input className="field num w-16" aria-label="Kolom" value={form.cols} onChange={e => set({ cols: e.target.value })} /></Field>
                <button type="button" className="btn" onClick={() => set({ rows: form.cols, cols: form.rows })}>Tukar baris dan kolom</button>
                <Check label="Data tersusun per kolom" checked={form.columnMajor} onChange={columnMajor => set({ columnMajor })} />
              </>
            )}
          </div>
          {form.kind === 'table' && (
            <div className="grid gap-3 lg:grid-cols-2">
              <AxisFields form={form.x} name="Axis X" count={form.cols} linkable={initial.x.kind === 'linked'} set={x => set({ x: { ...form.x, ...x } })} />
              <AxisFields form={form.y} name="Axis Y" count={form.rows} linkable={initial.y.kind === 'linked'} set={y => set({ y: { ...form.y, ...y } })} />
            </div>
          )}
          <section aria-label="Preview" data-testid="draft-preview" className="overflow-auto border border-line bg-bg p-3">
            <h3 className="head mb-2">Nilai yang terbaca dari BIN</h3>
            {result.error ? <p className="text-warn">{result.error}</p> : !bin ? <p className="text-dim">Buka BIN untuk melihat nilainya.</p> : <Preview item={result.item!} bin={bin} />}
          </section>
        </div>
        <div className="flex items-center gap-3 border-t border-line px-4 py-2">
          {failure && <p role="alert" className="text-xs text-bad">Belum bisa disimpan: {failure}</p>}
          <button type="button" className="btn ml-auto" onClick={leave}>Batal</button>
          <button type="submit" className="btn btn-on">{id === null ? 'Tambahkan ke XDF' : 'Simpan definisi'}</button>
        </div>
      </form>
    </dialog>
  )
}

export function DraftDialog() {
  const open = useBuilder(s => s.open)
  return open && <DraftEditor {...open} />
}
