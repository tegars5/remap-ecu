import { useProject } from '../store/project.ts'
import { useRt } from '../store/rt.ts'

async function get(name: string): Promise<Response> {
  const res = await fetch(`${import.meta.env.BASE_URL}samples/${name}`)
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  return res
}

/** `when` diperiksa setelah unduhan selesai, sebelum project diganti. */
export async function loadSampleProject(when = () => true) {
  try {
    const [tuned, stock, xml] = await Promise.all([
      get('demo-tuned.bin').then(r => r.arrayBuffer()),
      get('demo-stock.bin').then(r => r.arrayBuffer()),
      get('demo.xdf').then(r => r.text()),
    ])
    if (!when()) return
    useProject.getState().loadProject({
      bin: new Uint8Array(tuned), binName: 'demo-tuned.bin',
      ref: new Uint8Array(stock), refName: 'demo-stock.bin',
      xml, xdfName: 'demo.xdf',
    })
  } catch (e) {
    useProject.getState().notify('error', `Sample gagal dimuat: ${(e as Error).message}`)
  }
}

export async function loadSampleLog() {
  try {
    useRt.getState().openCsv(await (await get('demo-log.csv')).text(), 'demo-log.csv')
  } catch (e) {
    useProject.getState().notify('error', `Log contoh gagal dimuat: ${(e as Error).message}`)
  }
}
