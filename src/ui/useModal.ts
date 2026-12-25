import { useEffect, useRef } from 'react'

/** Buka `<dialog>` sebagai modal dan fokuskan elemen bertanda `data-focus`; `showModal` selalu memilih elemen pertama. */
export function useModal() {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal?.()
    ref.current?.querySelector<HTMLElement>('[data-focus]')?.focus()
  }, [])
  return ref
}
