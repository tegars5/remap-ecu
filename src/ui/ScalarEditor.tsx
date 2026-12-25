import { useEffect, useState } from 'react'
import { blockFits, hex, rawRange, readRaw } from '../core/binary.ts'
import { cellConversions, formatValue, readFlag, readGrid, writeFlag } from '../core/table.ts'
import type { XdfFlag, XdfScalar } from '../core/types.ts'
import { useProject } from '../store/project.ts'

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
  const limits = rawRange(item.block.format).map(toPhysical).sort((a, b) => a - b)
  const refValue = ref ? readGrid(ref, item.block, item.conv)[0][0] : NaN
  return (
    <div className="p-4">
      <form className="flex items-center gap-2" onSubmit={e => { e.preventDefault(); save() }}>
        <input className="field num w-40 text-lg" aria-label={item.title} value={text} disabled={!!item.readOnlyReason}
          onChange={e => setText(e.target.value)} onBlur={save} />
        <span className="text-dim">{item.units}</span>
      </form>
      <dl className="num mt-4 grid w-fit grid-cols-[auto_auto] gap-x-6 gap-y-1 text-xs">
        <dt className="text-dim">Referensi</dt><dd>{formatValue(refValue, item.decimals)}</dd>
        <dt className="text-dim">Raw</dt><dd>{raw} (0x{hex(raw >>> 0)})</dd>
        <dt className="text-dim">Rentang</dt><dd>{limits.map(l => formatValue(l, item.decimals)).join(' … ')}</dd>
        <dt className="text-dim">Persamaan</dt><dd>{item.conv.equation}</dd>
      </dl>
    </div>
  )
}

export function FlagEditor({ item }: { item: XdfFlag }) {
  const bin = useProject(s => s.bin)!
  const ref = useProject(s => s.ref)
  const on = readFlag(bin, item)
  const canRead = !!ref && blockFits(item.block, ref.length)
  return (
    <div className="p-4">
      <label className="flex w-fit cursor-pointer items-center gap-3 text-base">
        <input type="checkbox" className="size-5 accent-accent" checked={on}
          onChange={e => useProject.getState().commit(`${e.target.checked ? 'Aktifkan' : 'Nonaktifkan'}: ${item.title}`, [writeFlag(bin, item, e.target.checked)])} />
        {on ? 'Aktif' : 'Nonaktif'}
      </label>
      <p className="num mt-4 text-xs text-dim">
        Mask 0x{hex(item.mask, 2)} · Referensi: {canRead ? (readFlag(ref, item) ? 'Aktif' : 'Nonaktif') : '—'}
      </p>
    </div>
  )
}
