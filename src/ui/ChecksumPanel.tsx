import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { hex } from '../core/binary.ts'
import { CHECKSUMS, verifyChecksum } from '../core/checksum.ts'
import type { ChecksumDef } from '../core/types.ts'
import { useProject } from '../store/project.ts'
import { Icon } from './Icon.tsx'
import { Dot, Empty } from './Status.tsx'

function HexField({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <label className="flex flex-col gap-1 text-xs text-dim">{label}
      <input className="field num w-28" value={text ?? `0x${hex(value)}`} onChange={e => setText(e.target.value)}
        onBlur={() => {
          const n = parseInt((text ?? '').replace(/^0x/i, ''), 16)
          if (text !== null && !Number.isNaN(n)) onChange(n)
          setText(null)
        }} />
    </label>
  )
}

function Entry({ def, bin, refBin, update, remove }: {
  def: ChecksumDef; bin: Uint8Array; refBin: Uint8Array | null; update: (d: ChecksumDef) => void; remove: () => void
}) {
  const check = (b: Uint8Array) => {
    try { return verifyChecksum(b, def) } catch (e) { return (e as Error).message }
  }
  const r = check(bin)
  const refResult = refBin ? check(refBin) : null
  const suspicious = refResult && typeof refResult !== 'string' && !refResult.valid
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">{def.title}</h2>
        <button className="btn btn-danger" onClick={remove}><Icon name="trash" />Hapus</button>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-dim">Algoritma
          <select className="field" value={def.algorithm ?? ''} onChange={e => update({ ...def, algorithm: e.target.value || null })}>
            <option value="">Pilih algoritma</option>
            {CHECKSUMS.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <HexField label="Awal" value={def.start} onChange={start => update({ ...def, start })} />
        <HexField label="Akhir (inklusif)" value={def.end} onChange={end => update({ ...def, end })} />
        <HexField label="Alamat simpan" value={def.store} onChange={store => update({ ...def, store })} />
        <label className="flex items-center gap-2 py-1 text-xs">
          <input type="checkbox" className="accent-accent" checked={def.lsbFirst} onChange={e => update({ ...def, lsbFirst: e.target.checked })} /> Little-endian
        </label>
      </div>
      <p className="num mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3" data-testid="checksum-result">
        {typeof r === 'string' ? <span className="text-warn">{r}</span> : (
          <>Tersimpan 0x{hex(r.stored, r.bits / 4)} · Dihitung 0x{hex(r.computed, r.bits / 4)}
            <span className="pill"><Dot tone={r.valid ? 'good' : 'warn'} />{r.valid ? 'Valid' : 'Tidak cocok'}</span></>
        )}
      </p>
      {suspicious && <p className="mt-1 text-xs text-warn">BIN referensi juga tidak cocok. Kemungkinan algoritma atau region salah; periksa sebelum mengoreksi.</p>}
    </section>
  )
}

export function ChecksumPanel() {
  const s = useProject(useShallow(p => ({
    bin: p.bin, ref: p.ref, checksums: p.checksums, autoChecksum: p.autoChecksum,
    fixChecksums: p.fixChecksums, setChecksums: p.setChecksums, setAutoChecksum: p.setAutoChecksum, notify: p.notify,
  })))
  const { bin, checksums } = s
  if (!bin) return <Empty>Buka file BIN terlebih dahulu.</Empty>
  return (
    <div className="h-full space-y-3 overflow-auto p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={!checksums.some(c => c.algorithm)}
          onClick={() => s.fixChecksums() && s.notify('info', 'Checksum sudah valid')}>Koreksi checksum</button>
        <button className="btn" onClick={() => s.setChecksums([...checksums, {
          title: `Checksum ${checksums.length + 1}`, algorithm: null, start: 0, end: bin.length - 1, store: Math.max(0, bin.length - 2), lsbFirst: false,
        }])}>Tambah checksum</button>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" className="accent-accent" checked={s.autoChecksum} onChange={e => s.setAutoChecksum(e.target.checked)} />
          Koreksi otomatis saat ekspor
        </label>
      </div>
      {!checksums.length && <p className="text-dim">XDF ini tidak mendefinisikan checksum. Tambahkan jika Anda tahu algoritma dan region ECU-nya.</p>}
      {checksums.map((def, i) => (
        <Entry key={i} def={def} bin={bin} refBin={s.ref}
          update={d => s.setChecksums(checksums.map((c, k) => (k === i ? d : c)))}
          remove={() => s.setChecksums(checksums.filter((_, k) => k !== i))} />
      ))}
    </div>
  )
}
