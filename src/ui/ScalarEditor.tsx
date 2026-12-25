import { useEffect, useState, type ReactNode } from 'react'
import { blockFits, hex, rawRange, readRaw } from '../core/binary.ts'
import { cellConversions, formatValue, readFlag, readGrid, writeFlag } from '../core/table.ts'
import type { XdfFlag, XdfScalar } from '../core/types.ts'
import { useProject } from '../store/project.ts'
import { Dot } from './Status.tsx'

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="card min-w-0 px-4 py-3">
      <dt className="head">{label}</dt>
      <dd className="num mt-1.5 text-sm break-words">{children}</dd>
    </div>
  )
}

const Page = ({ children }: { children: ReactNode }) => <div className="mx-auto max-w-3xl space-y-3 p-6">{children}</div>
const Differs = ({ children }: { children: ReactNode }) => <span className="pill text-warn"><Dot tone="warn" />{children}</span>
const Same = () => <span className="pill text-dim"><Dot tone="good" />sama</span>

export function ScalarEditor({ item }: { item: XdfScalar }) {
  const bin = useProject(s => s.bin)!
  const ref = useProject(s => s.ref)
  const raw = readRaw(bin, item.block.address, item.block.format)
  const { toPhysical } = cellConversions(bin, item.conv)(0, 0)
  const value = toPhysical(raw)
  const shown = formatValue(value, item.decimals)
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown, item, bin])

  const save = () => {
    if (text.trim() === shown) return
    const v = Number(text.replace(',', '.'))
    if (!text.trim() || !Number.isFinite(v)) {
      useProject.getState().notify('error', 'Masukkan angka yang valid')
      return setText(shown)
    }
    useProject.getState().writeValues('Set', item, 0, 0, [[v]])
  }
  const [lo, hi] = rawRange(item.block.format).map(toPhysical).sort((a, b) => a - b)
  const refValue = ref ? readGrid(ref, item.block, item.conv)[0][0] : NaN
  const change = value - refValue
  const at = (v: number) => `${Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100))}%`
  const scaled = Number.isFinite(hi - lo) && hi > lo && Number.isFinite(value)
  return (
    <Page>
      <section className="card p-5">
        <h3 className="head">Nilai saat ini</h3>
        <form className="mt-2 flex items-baseline gap-3" onSubmit={e => { e.preventDefault(); save() }}>
          <input className="num w-60 rounded-md border border-line bg-bg px-3 py-1.5 text-3xl font-semibold transition-colors hover:border-edge disabled:opacity-60" aria-label={item.title}
            value={text} disabled={!!item.readOnlyReason} onChange={e => setText(e.target.value)} onBlur={save} />
          <span className="text-lg text-dim">{item.units}</span>
          {!item.readOnlyReason && <span className="ml-auto text-xs text-dim">Enter untuk menyimpan</span>}
        </form>
        <div className="mt-6">
          {scaled && (
            <div className="relative h-1.5 rounded-full bg-elevated" aria-hidden="true">
              <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: at(value) }} />
              {Number.isFinite(refValue) && change !== 0 && <div className="absolute -inset-y-1 w-0.5 rounded-full bg-ink" title="Referensi" style={{ left: at(refValue) }} />}
            </div>
          )}
          <p className="num mt-2 flex justify-between text-xs text-dim">
            <span>Min {formatValue(lo, item.decimals)}</span><span>Maks {formatValue(hi, item.decimals)}</span>
          </p>
        </div>
      </section>
      <dl className="grid grid-cols-3 gap-3">
        <Metric label="Referensi">
          <span className="flex flex-wrap items-center gap-2">
            {formatValue(refValue, item.decimals)} {Number.isFinite(refValue) && item.units}
            {Number.isFinite(change) && (change === 0 ? <Same /> : <Differs>{change > 0 ? '+' : ''}{formatValue(change, item.decimals)}</Differs>)}
          </span>
        </Metric>
        <Metric label="Raw">{raw} <span className="text-dim">(0x{hex(raw >>> 0)})</span></Metric>
        <Metric label="Persamaan">{item.conv.equation}</Metric>
      </dl>
    </Page>
  )
}

export function FlagEditor({ item }: { item: XdfFlag }) {
  const bin = useProject(s => s.bin)!
  const ref = useProject(s => s.ref)
  const on = readFlag(bin, item)
  const refOn = ref && blockFits(item.block, ref.length) ? readFlag(ref, item) : null
  return (
    <Page>
      <label className="card flex cursor-pointer items-center gap-4 p-5 hover:border-edge">
        <input type="checkbox" role="switch" className="peer sr-only" checked={on}
          onChange={e => useProject.getState().commit(`${e.target.checked ? 'Aktifkan' : 'Nonaktifkan'}: ${item.title}`, [writeFlag(bin, item, e.target.checked)])} />
        <span aria-hidden="true" className="flex h-6 w-11 rounded-full border border-edge bg-elevated p-0.5 transition-colors peer-checked:border-accent peer-checked:bg-accent peer-checked:*:translate-x-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
          <span className="size-4.5 rounded-full bg-ink transition-transform" />
        </span>
        <span className="text-xl font-semibold">{on ? 'Aktif' : 'Nonaktif'}</span>
      </label>
      <dl className="grid grid-cols-2 gap-3">
        <Metric label="Referensi">
          <span className="flex items-center gap-2">{refOn === null ? '—' : <>{refOn ? 'Aktif' : 'Nonaktif'}{refOn === on ? <Same /> : <Differs>beda</Differs>}</>}</span>
        </Metric>
        <Metric label="Bit">Mask 0x{hex(item.mask, 2)}</Metric>
      </dl>
    </Page>
  )
}
