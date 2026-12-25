import { useEffect, useMemo, useRef, useState } from 'react'
import { hex, minMax } from '../core/binary.ts'
import { itemBytes } from '../core/table.ts'
import { openBuilderAt } from '../store/builder.ts'
import { useProject, useSelectedItem } from '../store/project.ts'
import { Empty } from './Status.tsx'

const ROW = 18
const ascii = (b: number) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')

export function HexView() {
  const bin = useProject(s => s.bin)
  const ref = useProject(s => s.ref)
  const rect = useProject(s => s.rect)
  const cursor = useProject(s => s.hexCursor)
  const from = useProject(s => s.selectionFrom)
  const item = useSelectedItem()
  const box = useRef<HTMLDivElement>(null)
  /** Tombol mouse ditekan di atas sebuah byte, bukan di scrollbar atau panel lain. */
  const dragging = useRef(false)
  const [view, setView] = useState({ top: 0, height: 200 })
  const [nibble, setNibble] = useState('')
  const [goto, setGoto] = useState('')
  /** Rentang byte pilihan: titik awal dan titik yang terakhir digeser. */
  const [range, setRange] = useState<{ anchor: number; head: number } | null>(null)
  const start = range ? Math.min(range.anchor, range.head) : cursor
  const count = range ? Math.abs(range.anchor - range.head) + 1 : 1

  const ofItem = useMemo(() => (item ? itemBytes(item) : new Set<number>()), [item])
  const ofCells = useMemo(() => (item ? itemBytes(item, rect) : new Set<number>()), [item, rect])

  const reveal = (offset: number) => {
    const el = box.current
    if (!el) return
    const y = Math.floor(offset / 16) * ROW
    if (y < el.scrollTop || y > el.scrollTop + el.clientHeight - ROW * 2) el.scrollTop = Math.max(0, y - ROW * 2)
  }

  useEffect(() => {
    const el = box.current
    if (!el) return
    const update = () => setView({ top: el.scrollTop, height: el.clientHeight })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [bin === null])

  // Pilihan dari editor menggerakkan hex viewer; klik di hex tidak.
  useEffect(() => {
    const first = minMax(ofCells)?.[0]
    if (from !== 'editor' || first === undefined) return
    useProject.setState({ hexCursor: first })
    reveal(first)
  }, [ofCells, from])
  useEffect(() => setNibble(''), [cursor])
  useEffect(() => setRange(null), [bin?.length, item?.id])

  if (!bin) return <Empty>Buka file BIN untuk melihat isinya.</Empty>

  const clamp = (offset: number) => Math.min(bin.length - 1, Math.max(0, offset))
  const move = (offset: number) => {
    const o = clamp(offset)
    setRange(null)
    useProject.getState().selectOffset(o)
    reveal(o)
  }
  /** Perluas rentang tanpa mengganti parameter yang dipilih. */
  const extend = (offset: number) => {
    const head = clamp(offset)
    setRange(r => ({ anchor: r?.anchor ?? cursor, head }))
    reveal(head)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16, PageUp: -256, PageDown: 256 }[e.key]
    if (step) { e.preventDefault(); return e.shiftKey ? extend((range?.head ?? cursor) + step) : move(cursor + step) }
    if (e.key === 'Escape') { setRange(null); return setNibble('') }
    if (!/^[0-9a-f]$/i.test(e.key)) return
    e.preventDefault()
    if (!nibble) return setNibble(e.key)
    const value = parseInt(nibble + e.key, 16)
    setNibble('')
    if (value !== bin[cursor]) useProject.getState().commit(`Hex 0x${hex(cursor)}`, [{ offset: cursor, bytes: Uint8Array.of(value) }])
    move(cursor + 1)
  }

  const rows = Math.ceil(bin.length / 16)
  const first = Math.max(0, Math.floor(view.top / ROW) - 4)
  const last = Math.min(rows, Math.ceil((view.top + view.height) / ROW) + 4)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="bar flex-wrap gap-3 text-xs">
        <span className="head">Hex</span>
        <form onSubmit={e => {
          e.preventDefault()
          const n = parseInt(goto.replace(/^0x/i, ''), 16)
          if (Number.isNaN(n) || n >= bin.length) useProject.getState().notify('error', 'Alamat tidak ada di BIN')
          else move(n)
        }}>
          <input className="field num w-28" placeholder="Alamat (hex)" aria-label="Pergi ke alamat hex" value={goto} onChange={e => setGoto(e.target.value)} />
        </form>
        <span className="num" data-testid="hex-status">
          0x{hex(cursor, 6)} = {nibble ? `${nibble.toUpperCase()}_` : hex(bin[cursor] ?? 0, 2)} ({bin[cursor]})
          {ref && ref[cursor] !== bin[cursor] && <span className="text-warn"> referensi {ref[cursor] === undefined ? '—' : hex(ref[cursor], 2)}</span>}
        </span>
        <button className="btn" title="Drag atau Shift+klik untuk memilih rentang byte" onClick={() => openBuilderAt(start, count)}>Buat Parameter dari Pilihan</button>
        {range && <span className="num" data-testid="hex-range">0x{hex(start, 6)}–0x{hex(start + count - 1, 6)} ({count} byte)</span>}
        <span className="ml-auto flex items-center gap-3 text-dim">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-accent" />sel dipilih</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-[#24508a]" />item</span>
          <span className="text-warn underline">beda dari referensi</span>
        </span>
      </div>
      <div ref={box} tabIndex={0} role="application" aria-label="Isi BIN, ketik dua digit hex untuk mengubah byte" onKeyDown={onKey}
        onScroll={e => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
        className="num relative min-h-0 flex-1 overflow-auto text-xs select-none">
        <div style={{ height: rows * ROW }} />
        {Array.from({ length: Math.max(0, last - first) }, (_, k) => {
          const base = (first + k) * 16
          const bytes = [...bin.subarray(base, base + 16)]
          return (
            <div key={base} className="absolute left-0 flex whitespace-pre px-3 leading-[18px]" style={{ top: (first + k) * ROW }}>
              <span className="w-20 text-dim">{hex(base, 6)}</span>
              {bytes.map((b, i) => {
                const o = base + i
                const bg = range && o >= start && o < start + count ? 'bg-ink text-black' : ofCells.has(o) ? 'bg-accent text-black' : ofItem.has(o) ? 'bg-[#24508a]' : ''
                const diff = ref && ref[o] !== b ? `underline ${bg.includes('text-black') ? '' : 'text-warn'}` : ''
                return (
                  <span key={i} data-offset={o}
                    onMouseDown={e => {
                      if (e.button !== 0) return
                      dragging.current = true
                      ;(e.shiftKey ? extend : move)(o)
                    }}
                    onMouseEnter={e => {
                      if (e.buttons !== 1) dragging.current = false
                      else if (dragging.current) extend(o)
                    }}
                    className={`w-6 cursor-pointer text-center ${i === 8 ? 'ml-2' : ''} ${bg} ${diff} ${o === cursor ? 'outline outline-ink' : ''}`}>
                    {hex(b, 2)}
                  </span>
                )
              })}
              <span className="ml-4 text-dim" style={{ marginLeft: bytes.length < 16 ? (16 - bytes.length) * 24 + (bytes.length <= 8 ? 24 : 16) : undefined }}>
                {bytes.map(ascii).join('')}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
