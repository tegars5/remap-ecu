import type { ReactNode } from 'react'

const DOT = { good: 'bg-good', warn: 'bg-warn', bad: 'bg-bad', idle: 'bg-dim', accent: 'bg-accent' }
export type Tone = keyof typeof DOT

export const Dot = ({ tone }: { tone: Tone }) => <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${DOT[tone]}`} />

/** Pesan di tengah panel yang belum punya isi. */
export function Empty({ children, tone = 'text-dim' }: { children: ReactNode; tone?: string }) {
  return <div className="grid h-full place-items-center p-6"><p className={`max-w-md text-center leading-relaxed ${tone}`}>{children}</p></div>
}
