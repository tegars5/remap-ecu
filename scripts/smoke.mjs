// Uji alur utama di Chrome/Edge headless terhadap hasil `npm run build`, atau server development dengan `--dev`.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'
import { parseSRecord, toImage, toSRecord } from '../src/core/hexFormats.ts'
import { GUIDE_KEY, launch, serve } from './browser.mjs'

mkdirSync('.smoke', { recursive: true })
const server = await serve(4179, process.argv.includes('--dev'))
const { url } = server
const browser = await launch()
const errors = []
let failed = 0
const TIMEOUT = 30000
const check = (name, ok, info = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'OK   ' : 'GAGAL'} ${name} ${ok ? '' : info}`)
}
/** Tunggu sampai `test` benar; false bila waktunya habis. Kesalahan (misalnya elemen belum ada) dianggap belum benar. */
async function until(test) {
  for (const end = Date.now() + TIMEOUT; Date.now() < end; await new Promise(r => setTimeout(r, 50))) {
    if (await Promise.resolve().then(test).catch(() => false)) return true
  }
  return false
}
/** Untuk hasil yang datang belakangan. Hal yang tidak boleh terjadi tetap diperiksa dengan `check`. */
const eventually = async (name, test, info = () => '') => {
  const ok = await until(test)
  check(name, ok, ok ? '' : await Promise.resolve().then(info).catch(e => e.message))
}

/** Unggah lewat tombol di header dan arahkan unduhan ke `.smoke/`. */
async function useFiles({ page, click, wait }) {
  const cdp = await page.createCDPSession()
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: resolve('.smoke'), browserContextId: page.browserContext().id })
  return async (button, file) => {
    const [chooser] = await Promise.all([page.waitForFileChooser(), click(button, 'header')])
    await chooser.accept([resolve(file)])
    await wait(300)
  }
}

/** Tiap skenario mendapat konteks browser sendiri sehingga bisa berjalan bersamaan. */
async function open(name) {
  const page = await (await browser.createBrowserContext()).newPage()
  await page.setViewport({ width: 1440, height: 900 })
  page.on('pageerror', e => errors.push(`${name}: ${e.stack ?? e.message}`))
  page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`) })
  page.setDefaultTimeout(TIMEOUT)
  if (name !== 'guide') await page.evaluateOnNewDocument(k => localStorage.setItem(k, '1'), GUIDE_KEY)
  await page.goto(url)
  await page.waitForSelector('[data-cell="0,0"]')
  return {
    page,
    shot: n => page.screenshot({ path: `.smoke/${n}.png` }),
    click: async (text, scope = 'body') => {
      const h = await page.waitForFunction((t, s) => [...document.querySelectorAll(`${s} button`)]
        .find(b => b.textContent.trim() === t || [...b.children].some(c => c.textContent === t)), {}, text, scope)
      await h.asElement().click()
    },
    cell: (r, c) => page.$eval(`[data-cell="${r},${c}"]`, e => e.textContent),
    body: () => page.$eval('body', e => e.innerText),
    wait: ms => new Promise(r => setTimeout(r, ms)),
  }
}

const scenarios = {
  async guide({ page, shot, click, body, wait }) {
    const isOpen = () => page.evaluate(() => !!document.querySelector('dialog[open]'))
    await page.waitForSelector('dialog[open]')
    check('panduan tampil untuk pengunjung baru', (await body()).includes('Jangan flash sample ke motor'))
    check('fokus awal di tombol mulai', (await page.evaluate(() => document.activeElement.textContent)) === 'Mulai mencoba')
    await shot('guide')
    await click('Mulai mencoba')
    check('panduan bisa ditutup', !(await isOpen()))
    await page.reload()
    await page.waitForSelector('[data-cell="0,0"]')
    await wait(500)
    check('panduan tidak muncul lagi', !(await isOpen()))
    await click('Panduan', 'header')
    await eventually('panduan bisa dibuka lagi', isOpen)
    await page.keyboard.press('Escape')
    await wait(100)
    check('Escape menutup panduan', !(await isOpen()))
  },
  async editor({ page, shot, click, cell, body, wait }) {
    await eventually('sample dimuat otomatis', async () => (await body()).includes('demo-tuned.bin'))
    await eventually('checksum sample valid', async () => (await body()).includes('Checksum: valid'))
    await page.waitForSelector('[data-testid="surface"] canvas')
    await wait(800)
    await shot('editor')

    const before = await cell(2, 2)
    await page.click('[data-cell="2,2"]')
    await page.keyboard.type('4.2')
    await page.keyboard.press('Enter')
    await eventually('ketik nilai mengubah sel', async () => (await cell(2, 2)) === '4.200', () => cell(2, 2))
    await eventually('checksum menjadi tidak cocok', async () => (await body()).includes('perlu koreksi'))
    await eventually('hex mengikuti sel', async () => (await page.$eval('[data-testid="hex-status"]', e => e.textContent)).startsWith('0x001144'))
    await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control')
    await eventually('undo mengembalikan sel', async () => (await cell(2, 2)) === before)

    const from = await (await page.$('[data-cell="4,4"]')).boundingBox()
    const to = await (await page.$('[data-cell="6,8"]')).boundingBox()
    await page.mouse.move(from.x + 5, from.y + 5)
    await page.mouse.down()
    await page.mouse.move(to.x + 5, to.y + 5, { steps: 6 })
    await page.mouse.up()
    await eventually('drag memilih 3×5 sel', async () => (await body()).includes('3×5 sel'))
    const v = Number(await cell(5, 6))
    await click('Terapkan')
    check('operasi % pada pilihan', Math.abs(Number(await cell(5, 6)) - v * 1.02) < 0.005)
    const ends = [Number(await cell(5, 4)), Number(await cell(5, 8))]
    await page.click('[aria-label="Interpolasi H"]')
    // Kolom 4, 6, dan 8 berada di TPS 12, 20, dan 30.
    check('interpolasi horizontal', Math.abs(Number(await cell(5, 6)) - (ends[0] + (ends[1] - ends[0]) * (20 - 12) / (30 - 12))) < 0.006)

    const rough = await cell(5, 6)
    await page.click('[data-cell="5,6"]')
    await page.keyboard.type('9')
    await page.keyboard.press('Enter')
    await click('Haluskan')
    check('smoothing meredam lonjakan', Number(await cell(5, 6)) < 8 && Number(await cell(5, 6)) > Number(rough), await cell(5, 6))

    const kept = await cell(2, 2)
    await page.click('[data-cell="2,2"]')
    await page.keyboard.type('9.9')
    await page.keyboard.press('Escape')
    check('Escape membatalkan ketikan', (await cell(2, 2)) === kept, await cell(2, 2))
  },
  async panels({ page, shot, click, body, wait }) {
    await click('Rev Limiter', 'nav')
    await page.waitForSelector('input[aria-label="Rev Limiter"]')
    await eventually('scalar terbaca', async () => (await page.$eval('input[aria-label="Rev Limiter"]', e => e.value)) === '11200')
    await click('Shift Light', 'nav')
    await eventually('flag tampil', async () => (await body()).includes('Mask 0x08'))
    await click('Coolant Fuel Correction', 'nav')
    await wait(200)
    await shot('curve')

    await click('Compare', '[role=tablist]')
    await click('Fuel Map', 'nav')
    await wait(200)
    await shot('compare')
    await eventually('compare menampilkan item berbeda', async () => /Item berbeda \(6\)/i.test(await body()))
    await click('Hex', '[role=tablist]')
    await wait(200)
    await shot('hex')
    await click('Checksum', '[role=tablist]')
    await click('Koreksi checksum')
    await eventually('koreksi checksum', async () => (await body()).includes('Checksum: valid'))
    await shot('checksum')
  },
  async rt({ page, shot, click, body, wait }) {
    const rpm = () => page.$eval('[data-testid="readouts"]', e => Number(/RPM (\d+)/.exec(e.textContent)?.[1]))
    await page.select('select[aria-label="Mode simulator"]', 'pull')
    await click('Mulai')
    await page.waitForSelector('[data-trace="main"]')
    await click('Rekam')
    const seen = new Set()
    for (let i = 0; i < 12; i++) {
      seen.add(await page.$eval('[data-trace="main"]', e => e.dataset.cell))
      await wait(250)
    }
    check('sel tracing berpindah mengikuti mesin', seen.size >= 3, [...seen].join(' '))
    await eventually('simulator mengirim RPM', async () => (await rpm()) > 600)
    await shot('tracing')
    const line = await page.evaluate(() => ['Tambah', 'Grafik'].map(n => [...document.querySelectorAll('main button')].find(b => b.ariaLabel === n || b.textContent === n).offsetTop))
    check('toolbar tabel tetap satu baris saat tracing', line[0] === line[1], line.join(' '))
    await click('Dashboard', '[role=tablist]')
    await wait(1500)
    await shot('dashboard-live')
    await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Selesai rekam')).click())
    await eventually('rekaman menjadi log', async () => /rekaman-\d+\.csv/.test(await body()))
    await click('Berhenti')
    await click('Putar')
    await wait(400)
    await eventually('playback rekaman', async () => (await page.$eval('[data-testid="rt-status"]', e => e.textContent)) === 'Playback')
    let asked = ''
    page.once('dialog', d => { asked = d.message(); void d.accept() })
    await click('Log contoh')
    await page.waitForFunction(() => document.body.innerText.includes('demo-log.csv'))
    check('rekaman yang belum diekspor meminta konfirmasi', asked.includes('Rekaman belum diekspor'), asked)
    const box = await (await page.$('[data-testid="strips"]')).boundingBox()
    await page.mouse.click(box.x + 152 + (box.width - 152) * 0.7, box.y + 40)
    await wait(200)
    const pos = Number(await page.$eval('input[aria-label="Posisi log"]', e => e.value))
    check('klik grafik memindahkan posisi log', Math.abs(pos / 74900 - 0.7) < 0.02, pos)
    await shot('dashboard-log')
    await click('Editor', '[role=tablist]')
    await eventually('tracing mengikuti log', async () => !!(await page.$('[data-trace="main"]')))
  },
  async session({ page, click, cell, body, wait }) {
    const saved = p => p.waitForFunction(() => document.querySelector('[data-testid="session-status"]')?.textContent === 'Sesi tersimpan')
    const type = async (p, at, text) => {
      await p.click(`[data-cell="${at}"]`)
      await p.keyboard.type(text)
      await p.keyboard.press('Enter')
      await wait(50)
      await saved(p)
    }
    let asked = 0
    page.on('dialog', d => { asked++; void d.accept() })
    await saved(page)
    await type(page, '2,2', '4.2')
    await click('Checksum', '[role=tablist]')
    await page.select('section select', 'crc16-ccitt')
    await wait(50)
    await saved(page)
    await page.reload()
    await page.waitForSelector('[data-cell="2,2"]')
    await eventually('editan pulih setelah halaman dimuat ulang', async () => (await cell(2, 2)) === '4.200', () => cell(2, 2))
    check('sesi tersimpan tidak memicu peringatan keluar', asked === 0)
    await click('Checksum', '[role=tablist]')
    await eventually('konfigurasi checksum pulih', async () => (await page.$eval('section select', e => e.value)) === 'crc16-ccitt')
    await click('Editor', '[role=tablist]')

    // Tab kedua menulis terakhir, lalu tab pertama hanya mengganti pilihan parameter.
    const other = await page.browserContext().newPage()
    await other.setViewport({ width: 1440, height: 900 })
    await other.goto(url)
    await other.waitForSelector('[data-cell="2,2"]')
    await saved(other)
    await type(other, '2,2', '6')
    await other.close()
    await page.bringToFront()
    await click('AFR Target', 'nav')
    await wait(50)
    await saved(page)
    await page.reload()
    await page.waitForSelector('[data-cell="2,2"]')
    await click('Fuel Map', 'nav')
    await wait(100)
    await eventually('sesi dua tab tidak tercampur', async () => (await cell(2, 2)) === '4.200', () => cell(2, 2))

    await click('Reset sesi')
    await page.waitForFunction(() => document.querySelector('[data-cell="2,2"]')?.textContent !== '4.200')
    await eventually('reset meminta konfirmasi dan kembali ke sample', async () => asked === 1 && (await body()).includes('Checksum: valid'))
    await wait(50)
    await saved(page)
    await page.reload()
    await page.waitForSelector('[data-cell="2,2"]')
    check('sesi lama tidak muncul lagi setelah reset', (await cell(2, 2)) !== '4.200' && !(await body()).includes('(diubah)'))
  },
  async afr({ page, shot, click, body, wait }) {
    const at = (r, c) => page.evaluate((y, x) => document.querySelectorAll('[data-testid="afr-grid"] tbody tr')[y].querySelectorAll('td')[x].textContent, r, c)
    await click('Compare', '[role=tablist]')
    await click('Tukar')
    await click('Log contoh')
    await page.waitForFunction(() => document.body.innerText.includes('demo-log.csv'))
    await click('Koreksi AFR', '[role=tablist]')
    await page.waitForSelector('[data-marked]')
    // Map stock sengaja dibuat 7% terlalu irit di 5000 rpm dan 7% terlalu kaya di 10000 rpm.
    const [lean, rich] = [Number(await at(7, 5)), Number(await at(13, 15))]
    check('usulan koreksi sesuai kesalahan map stock', Math.abs(lean - 7.5) < 0.5 && Math.abs(rich + 6.5) < 0.5, `${lean} ${rich}`)
    await shot('afr')
    await click('Fuel map baru')
    const preview = await at(7, 5)
    await click('Terapkan ke Fuel Map')
    await wait(100)
    await eventually('koreksi diterapkan sesuai preview', async () => (await at(7, 5)) === preview && /Koreksi AFR diterapkan ke \d+ sel/.test(await body()), () => at(7, 5))
    const locked = () => page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Terapkan ke')).disabled)
    check('log yang sama tidak bisa diterapkan dua kali', await locked())
    await click('Undo')
    await wait(50)
    await eventually('undo mengembalikan koreksi', async () => !(await locked()) && !(await body()).includes('(diubah)'))
  },
  async builder(ctx) {
    const { page, click, cell, body, wait, shot } = ctx
    const out = resolve('.smoke/demo-stock-edit.xdf')
    rmSync(out, { force: true })
    const fill = async (label, value) => {
      const box = await page.waitForSelector(`dialog [aria-label="${label}"]`)
      await box.evaluate(e => e.select())
      await page.keyboard.type(value)
    }
    const saved = () => page.waitForFunction(() => document.querySelector('[data-testid="session-status"]')?.textContent === 'Sesi tersimpan')
    const upload = await useFiles(ctx)
    await upload('Buka BIN', 'public/samples/demo-stock.bin')
    await eventually('BIN tanpa XDF', async () => !(await page.$('[data-cell]')))
    await click('Hex', '[role=tablist]')
    // Drag memilih 32 byte, lalu Shift+klik memperluasnya menjadi seluruh fuel map (0x1100–0x12FF).
    await page.type('input[aria-label="Pergi ke alamat hex"]', '1100')
    await page.keyboard.press('Enter')
    await page.waitForSelector('[data-offset="4383"]')
    const at = async o => { const b = await (await page.waitForSelector(`[data-offset="${o}"]`)).boundingBox(); return [b.x + 8, b.y + 8] }
    await page.mouse.move(...await at(0x1100))
    await page.mouse.down()
    await page.mouse.move(...await at(0x111f), { steps: 5 })
    await page.mouse.up()
    const range = () => page.$eval('[data-testid="hex-range"]', e => e.textContent)
    await eventually('drag memilih rentang byte', async () => (await range()).includes('0x001100–0x00111F (32 byte)'), () => range())
    await page.keyboard.down('Shift')
    await page.mouse.click(...await at(0x12ff))
    await page.keyboard.up('Shift')
    await eventually('Shift+klik memperluas rentang', async () => (await range()).includes('(512 byte)'), () => range())
    await click('Buat Parameter dari Pilihan')
    await page.waitForSelector('dialog[open]')
    await eventually('fokus awal di judul', async () => (await page.evaluate(() => document.activeElement.ariaLabel)) === 'Judul')
    const value = l => page.$eval(`dialog [aria-label="${l}"]`, e => e.value)
    check('alamat, ukuran, dan dimensi ditebak', [await value('Alamat data'), await value('Ukuran data'), await value('Baris'), await value('Kolom')].join() === '0x1100,16,16,16')
    await fill('Judul', 'Fuel °Uji')
    await fill('Persamaan data', 'X*')
    await page.waitForFunction(() => document.querySelector('[data-testid="draft-preview"]').innerText.includes('tidak lengkap'))
    await click('Tambahkan ke XDF', 'dialog')
    check('persamaan salah tidak bisa disimpan', !!(await page.$('dialog[open] [role=alert]')))
    await fill('Persamaan data', 'X*0.004')
    await fill('Desimal', '3')
    await page.select('dialog [aria-label="Sumber Axis Y"]', 'data')
    await fill('Alamat Axis Y', '1000')
    await fill('Satuan Axis Y', 'RPM')
    const first = (readFileSync('public/samples/demo-stock.bin').readUInt16BE(0x1100) * 0.004).toFixed(3)
    await page.waitForFunction(v => document.querySelector('[data-testid="draft-preview"] td')?.textContent === v, {}, first)
    await shot('builder')
    await click('Tambahkan ke XDF', 'dialog')
    await page.waitForFunction(() => !document.querySelector('dialog'))
    await click('Editor', '[role=tablist]')
    await page.waitForSelector('[data-cell="0,0"]')
    await eventually('parameter pertama membuat XDF baru', async () => (await cell(0, 0)) === first && (await body()).includes('demo-stock.xdf') && (await body()).includes('(XDF diubah)'))
    await click('Ubah definisi')
    await fill('Judul', 'Fuel Uji °2')
    await click('Simpan definisi', 'dialog')
    await page.waitForFunction(() => !document.querySelector('dialog'))
    await click('Hapus definisi')
    check('hapus definisi', !(await page.$eval('nav', e => e.innerText)).includes('Fuel Uji'))
    await click('Undo')
    await wait(500)
    await saved()
    await page.reload()
    await page.waitForSelector('[data-cell="0,0"]')
    await eventually('definisi pulih dari undo dan sesi', async () => (await page.$eval('nav', e => e.innerText)).includes('Fuel Uji °2') && (await cell(0, 0)) === first)
    await useFiles(ctx)
    await click('Ekspor XDF')
    await until(() => existsSync(out))
    await wait(200)
    await eventually('XDF diekspor', async () => existsSync(out) && !(await body()).includes('(XDF diubah)'))
    await upload('Buka XDF', out)
    await eventually('XDF hasil ekspor terbaca kembali', async () => (await body()).includes('demo-stock-edit.xdf') && (await page.$eval('nav', e => e.innerText)).includes('Fuel Uji °2') && (await cell(0, 0)) === first && !(await body()).includes('peringatan XDF'))
  },
  async formats(ctx) {
    const { page, click, cell, body, wait, shot } = ctx
    const out = resolve('.smoke/motor-edit.s19')
    rmSync(out, { force: true })
    const rom = new Uint8Array(0x140).fill(0xff)
    rom.set([4, 0, 0, 0x20, 0, 0x3f, 5], 0x100)
    rom.set([25, 50, 50, 106], 0x110)
    rom.set([40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150], 0x120)
    rom.set([100, 200], 0x130)
    const ranges = [{ start: 0x100, end: 0x107 }, { start: 0x110, end: 0x114 }, { start: 0x120, end: 0x12c }, { start: 0x130, end: 0x132 }]
    const text = toSRecord(rom, { format: 'srec', base: 0x8000, ranges, entry: null, header: [] })
    writeFileSync('.smoke/motor.s19', text)
    writeFileSync('.smoke/rusak.s19', text.replace('0400', '0401'))
    const upload = await useFiles(ctx)
    let asked = ''
    page.once('dialog', d => { asked = d.message(); void d.accept(d.defaultValue()) })
    await upload('Buka BIN', '.smoke/motor.s19')
    await eventually('S-Record dibuka setelah menanyakan alamat awal', async () => asked.includes('0x8100–0x8131') && (await body()).includes('motor.s19'), async () => asked)
    await upload('Buka XDF', 'src/core/fixtures/motronic-1252.xdf')
    await eventually('XDF Windows-1252 terbaca', async () => (await page.$eval('nav', e => e.innerText)).includes('Zündung – Vollast'))
    await click('Zündung – Vollast', 'nav')
    await wait(200)
    await eventually('persamaan per-sel tampil', async () => [await cell(0, 0), await cell(0, 2), await cell(1, 0), await cell(1, 1)].join() === '10.00,30.00,30.00,80.00', () => cell(0, 2))
    await shot('per-sel')
    await upload('Buka BIN', '.smoke/rusak.s19')
    await eventually('S-Record rusak ditolak dan project tetap utuh', async () => /Gagal membuka rusak\.s19: baris 2/.test(await body()) && (await cell(0, 0)) === '10.00', () => body())
    await page.click('[data-cell="0,2"]')
    await page.keyboard.type('40')
    await page.keyboard.press('Enter')
    await click('RPM Axis', 'nav')
    await wait(100)
    await eventually('tabel kumulatif tampil sebagai read-only', async () => (await cell(0, 0)) === '1000' && (await body()).includes('dihitung dari sel lain'))
    await click('Ekspor BIN')
    await until(() => existsSync(out))
    await wait(200)
    const saved = toImage(parseSRecord(readFileSync(out, 'latin1')), 0x8000)
    const diff = [...rom.keys()].filter(i => (saved.bin[i] ?? 0xff) !== rom[i])
    check('ekspor S-Record mempertahankan alamat dan hanya mengubah sel yang diedit', diff.join() === String(0x122) && saved.bin[0x122] === 80
      && JSON.stringify(saved.layout.ranges) === JSON.stringify(ranges), `${diff} ${JSON.stringify(saved.layout.ranges)}`)
  },
  async files(ctx) {
    const { page, click, cell, body, wait } = ctx
    const out = resolve('.smoke/demo-stock-edit.bin')
    rmSync(out, { force: true })
    writeFileSync('.smoke/rusak.xdf', '<XDFFORMAT><broken')
    const upload = await useFiles(ctx)
    await upload('Buka BIN', 'public/samples/demo-stock.bin')
    await eventually('BIN dibuka dari disk', async () => (await body()).includes('demo-stock.bin'))
    await eventually('XDF sample dilepas dari BIN pengguna', async () => !(await page.$('[data-cell]')) && (await body()).includes('Checksum: belum diatur'))
    await upload('Buka XDF', 'public/samples/demo.xdf')
    await page.waitForSelector('[data-cell="0,0"]')
    await upload('Buka XDF', '.smoke/rusak.xdf')
    await eventually('XDF rusak ditolak dengan pesan', async () => /Error: Gagal membuka rusak\.xdf/.test(await body()))
    check('project tetap utuh setelah XDF gagal', !!(await cell(0, 0)))
    await page.click('[data-cell="0,0"]')
    await page.keyboard.type('2')
    await page.keyboard.press('Enter')
    await click('Ekspor BIN')
    await until(() => existsSync(out))
    await wait(200)
    const a = readFileSync('public/samples/demo-stock.bin')
    const b = readFileSync(out)
    const diff = [...a.keys()].filter(i => a[i] !== b[i])
    // Hanya dua byte sel dan dua byte checksum yang boleh berubah.
    check('ekspor hanya mengubah sel dan checksum', a.length === b.length && b.readUInt16BE(0x1100) === 500
      && diff.length > 1 && diff.every(i => [0x1100, 0x1101, 0x7ffe, 0x7fff].includes(i)), diff.join(' '))
    let sum = 0
    for (let i = 0; i < 0x7ffe; i += 2) sum = (sum + b.readUInt16BE(i)) & 0xffff
    check('checksum hasil ekspor benar', sum === b.readUInt16BE(0x7ffe))
  },
}

// Terlalu banyak halaman sekaligus membuat mesin kecil, seperti runner CI, kehabisan CPU dan uji gagal acak.
const queue = Object.entries(scenarios)
const worker = async () => {
  for (let next; (next = queue.shift());) {
    const [name, run] = next
    // Dialog yang tidak dijawab membuat halaman menunggu selamanya.
    let timer
    const late = new Promise((_, no) => { timer = setTimeout(no, 90000, new Error('melewati 90 detik')) })
    try { await Promise.race([open(name).then(run), late]) } catch (e) { check(`skenario ${name}`, false, e.message) }
    clearTimeout(timer)
  }
}
await Promise.all(Array.from({ length: Math.max(1, Math.floor(availableParallelism() / 2)) }, worker))
check('tidak ada error di konsol', errors.length === 0, errors.join('\n'))
await browser.close()
await server.close()
process.exit(failed ? 1 : 0)
