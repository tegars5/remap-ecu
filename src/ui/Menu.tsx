import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Icon, type IconName } from './Icon.tsx'

interface Props {
  /** Nama untuk pembaca layar. */
  label: string
  trigger: ReactNode
  children: ReactNode
  className?: string
  disabled?: boolean
  /** Buka ke atas, untuk bar di tepi bawah. */
  up?: boolean
  align?: 'left' | 'right'
}

/** Menu tombol: panah, Home, dan End berpindah; Escape menutup dan mengembalikan fokus. */
export function Menu({ label, trigger, children, className = '', disabled, up, align = 'left' }: Props) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const items = () => [...box.current!.querySelectorAll<HTMLButtonElement>('[role^=menuitem]:not(:disabled)')]
  const close = () => { setOpen(false); button.current?.focus() }

  useEffect(() => {
    if (!open) return
    items()[0]?.focus()
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const onKey = (e: KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true) }
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); return close() }
    if (e.key === 'Tab') return setOpen(false)
    const all = items()
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    const next = { ArrowDown: (at + 1) % all.length, ArrowUp: (at <= 0 ? all.length : at) - 1, Home: 0, End: all.length - 1 }[e.key]
    if (next !== undefined) { e.preventDefault(); all[next]?.focus() }
  }

  return (
    <div ref={box} className="relative inline-flex shrink-0" onKeyDown={onKey}>
      <button ref={button} type="button" className={`btn ${className}`} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}
        disabled={disabled} onClick={() => setOpen(!open)}>{trigger}</button>
      {open && (
        <div role="menu" aria-label={label} onClick={e => { if ((e.target as Element).closest('[role^=menuitem]')) close() }}
          className={`absolute z-50 min-w-48 rounded-lg border border-edge bg-elevated p-1 shadow-xl shadow-black/50 ${up ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} ${align === 'right' ? 'right-0' : 'left-0'}`}>
          {children}
        </div>
      )}
    </div>
  )
}

export function MenuItem({ icon, children, checked, disabled, onSelect }: {
  icon?: IconName; children: ReactNode; /** Diisi untuk pilihan eksklusif. */ checked?: boolean; disabled?: boolean; onSelect: () => void
}) {
  const shown = checked === undefined ? icon : checked ? 'check' : undefined
  return (
    <button type="button" role={checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={checked} tabIndex={-1} disabled={disabled} onClick={onSelect}
      className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs whitespace-nowrap hover:bg-line focus-visible:bg-line disabled:pointer-events-none disabled:opacity-40">
      {shown ? <Icon name={shown} className="size-3.5 text-dim" /> : <span className="size-3.5" />}
      <span>{children}</span>
    </button>
  )
}
export const MenuHeading = ({ children }: { children: ReactNode }) => <p className="head px-2.5 pt-2 pb-1">{children}</p>
export const MenuLine = () => <div role="separator" className="my-1 border-t border-edge" />
