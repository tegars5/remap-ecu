import { create } from 'zustand'
import { useModal } from './useModal.ts'

const KEY = 'remap-ecu:guide'
const useGuide = create<{ open: boolean }>()(() => ({ open: false }))

export const openGuide = () => useGuide.setState({ open: true })
/** Tampilkan sekali untuk pengunjung baru. Tanpa localStorage (mode privat ketat) panduan dilewati agar tidak muncul terus. */
export function openGuideOnce() {
  try { if (!localStorage.getItem(KEY)) openGuide() } catch { /* panduan tetap bisa dibuka dari toolbar */ }
}
function closeGuide() {
  try { localStorage.setItem(KEY, '1') } catch { /* lihat openGuideOnce */ }
  useGuide.setState({ open: false })
}

const STEPS: [string, string][] = [
  ['Edit map', 'Di Fuel Map, drag beberapa sel, isi angka, lalu Terapkan. Grafik 3D ikut berubah; tekan Hex untuk melihat byte-nya.'],
  ['Jalankan mesin', 'Di bar bawah pilih Dyno pull, lalu Mulai. Sel yang sedang dipakai mesin disorot oranye.'],
  ['Baca log', 'Di menu Log bar bawah pilih Log contoh, lalu buka Koreksi AFR untuk melihat sel yang terlalu irit atau terlalu kaya.'],
  ['Bandingkan dan ekspor', 'Compare menunjukkan bedanya dengan map standar. Ekspor BIN mengoreksi checksum otomatis.'],
]

function GuideDialog() {
  const box = useModal()
  return (
    <dialog ref={box} aria-label="Panduan singkat" onCancel={e => { e.preventDefault(); closeGuide() }}
      className="m-auto w-[min(560px,94vw)] rounded-xl border border-edge bg-panel p-6 text-ink backdrop:bg-black/60">
      <h2 className="text-base font-semibold">Editor map ECU motor di browser</h2>
      <p className="mt-2 text-dim">Sample ECU fiktif sudah terbuka, jadi semua fitur bisa langsung dicoba. File Anda diproses di browser ini dan tidak dikirim ke server.</p>
      <ol className="mt-4 space-y-3">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="flex gap-3">
            <span className="num grid size-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[11px] text-accent">{i + 1}</span>
            <p><strong>{title}.</strong> <span className="text-dim">{text}</span></p>
          </li>
        ))}
      </ol>
      <p className="mt-5 rounded-lg border border-warn/25 bg-warn/10 px-3 py-2 text-warn">Jangan flash sample ke motor. Hasil edit untuk ECU sungguhan harus diperiksa di dyno.</p>
      <p lang="en" className="mt-4 border-t border-line pt-3 text-xs text-dim">
        The interface is in Indonesian. <a className="text-accent underline" href="https://github.com/tegars5/remap-ecu#readme" target="_blank" rel="noreferrer">Read the English guide on GitHub</a>.
      </p>
      <div className="mt-4 flex justify-end"><button className="btn btn-primary" data-focus onClick={closeGuide}>Mulai mencoba</button></div>
    </dialog>
  )
}

export function Guide() {
  return useGuide(s => s.open) && <GuideDialog />
}
