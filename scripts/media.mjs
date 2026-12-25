// Buat ulang GIF dan screenshot README dari hasil build: `npm run build && npm run media`.
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import gifenc from 'gifenc'
import { GUIDE_KEY, launch, serve } from './browser.mjs'

const { GIFEncoder, quantize, applyPalette } = gifenc
const OUT = 'docs/media'
const [W, H] = [1440, 900]
/** Lebar GIF; tingginya mengikuti. */
const GIF_W = 960
const GIF_H = (GIF_W * H) / W

mkdirSync(OUT, { recursive: true })
const server = await serve(4181)
const browser = await launch()
const canvas = await browser.newPage()
const page = await browser.newPage()
await page.setViewport({ width: W, height: H })
await page.evaluateOnNewDocument(k => localStorage.setItem(k, '1'), GUIDE_KEY)
await page.goto(server.url)
await page.waitForSelector('[data-testid="surface"] canvas')
const wait = ms => new Promise(r => setTimeout(r, ms))
await wait(1200)

const click = async (text, scope = 'body') => {
  const h = await page.waitForFunction((t, s) => [...document.querySelectorAll(`${s} button`)].find(b => b.textContent.trim() === t || [...b.children].some(c => c.textContent === t)), {}, text, scope)
  await h.asElement().click()
}
const center = async sel => { const b = await (await page.waitForSelector(sel)).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
const png = name => page.screenshot({ path: `${OUT}/${name}.png` })

const frames = []
/** Simpan satu frame yang tampil selama `delay` ms. */
const frame = async delay => {
  const b64 = await page.screenshot({ encoding: 'base64' })
  frames.push({ b64, delay })
}

// Gambar pratinjau tautan, 1200×630.
await page.setViewport({ width: 1600, height: 840, deviceScaleFactor: 0.75 })
/** Tombol Hex di editor, bukan tab dengan nama yang sama. */
const toggleHex = () => page.$$eval('main button[aria-pressed]', all => all.find(b => b.textContent === 'Hex').click())
await toggleHex()
await wait(1200)
await page.screenshot({ path: 'public/preview.png' })
await toggleHex()
await page.setViewport({ width: W, height: H })
await wait(1200)

// 1. Edit fuel map.
await frame(1200)
const [x0, y0] = await center('[data-cell="5,4"]')
const [x1, y1] = await center('[data-cell="9,8"]')
await page.mouse.move(x0, y0)
await page.mouse.down()
for (const t of [0.35, 0.7, 1]) { await page.mouse.move(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t); await wait(150); await frame(160) }
await page.mouse.up()
await click('Terapkan')
await wait(300)
await frame(700)
for (let i = 0; i < 4; i++) { await click('Terapkan'); await wait(250); await frame(350) }
await frame(700)
await click('Undo'); await click('Undo'); await click('Undo'); await click('Undo'); await click('Undo')

// 2. Simulator dan tracing.
await page.select('select[aria-label="Mode simulator"]', 'pull')
await click('Mulai')
await page.waitForSelector('[data-trace="main"]')
await click('Rekam')
for (let i = 0; i < 14; i++) { await wait(260); await frame(220) }
await png('tracing')
await click('Dashboard', '[role=tablist]')
await wait(1500)
for (let i = 0; i < 8; i++) { await wait(220); await frame(220) }
await png('dashboard')
page.once('dialog', d => void d.accept())
await click('Berhenti')

// 3. Koreksi AFR dari log contoh; map stock memuat kesalahan yang disengaja.
await click('Compare', '[role=tablist]')
await click('Tukar')
await click('Log contoh')
await page.waitForFunction(() => document.body.innerText.includes('demo-log.csv'))
await click('Koreksi AFR', '[role=tablist]')
await page.waitForSelector('[data-marked]')
await wait(300)
await frame(2200)
await png('afr')

// 4. Parameter baru dari byte yang dipilih.
await click('Hex', '[role=tablist]')
await page.type('input[aria-label="Pergi ke alamat hex"]', '1300')
await page.keyboard.press('Enter')
const at = async o => center(`[data-offset="${o}"]`)
await page.$eval("[aria-label^=\"Isi BIN\"]", e => { e.scrollTop = (0x130 - 2) * 18 })
await page.waitForSelector(`[data-offset="${0x13ff}"]`)
const [a, b] = [await at(0x1300), await at(0x13ff)]
await page.mouse.move(...a)
await page.mouse.down()
for (const t of [0.4, 1]) { await page.mouse.move(b[0], a[1] + (b[1] - a[1]) * t); await wait(100); await frame(300) }
await page.mouse.up()
await click('Buat Parameter dari Pilihan')
await page.waitForSelector('dialog[open]')
await page.type('dialog [aria-label="Judul"]', 'Ignition Map 2')
await page.$eval('dialog [aria-label="Persamaan data"]', e => e.select())
await page.keyboard.type('X*0.5-10')
await wait(400)
await frame(2600)
await png('builder')

/** PNG menjadi piksel RGBA seukuran GIF. */
const pixels = async b64 => Buffer.from(await canvas.evaluate(async (src, w, h) => {
  const img = new Image()
  img.src = `data:image/png;base64,${src}`
  await img.decode()
  const c = new OffscreenCanvas(w, h)
  const g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, 0, 0, w, h)
  const d = g.getImageData(0, 0, w, h).data
  let s = ''
  for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768))
  return btoa(s)
}, b64, GIF_W, GIF_H), 'base64')

const gif = GIFEncoder()
let shown = null
for (const { b64, delay } of frames) {
  const rgba = await pixels(b64)
  const palette = quantize(rgba, 255)
  const index = applyPalette(rgba, palette)
  const transparent = palette.length
  // Piksel yang tidak berubah dibuat transparan sehingga ukuran file jauh lebih kecil.
  if (shown) {
    for (let p = 0; p < index.length; p++) {
      const q = p * 4
      if (Math.abs(rgba[q] - shown[q]) + Math.abs(rgba[q + 1] - shown[q + 1]) + Math.abs(rgba[q + 2] - shown[q + 2]) < 6) {
        index[p] = transparent
        rgba[q] = shown[q]; rgba[q + 1] = shown[q + 1]; rgba[q + 2] = shown[q + 2]
      }
    }
  }
  gif.writeFrame(index, GIF_W, GIF_H, { palette: [...palette, [0, 0, 0]], delay, transparent: !!shown, transparentIndex: transparent, dispose: 1 })
  shown = rgba
}
gif.finish()
writeFileSync(`${OUT}/demo.gif`, gif.bytes())
console.log(`${frames.length} frame, ${(statSync(`${OUT}/demo.gif`).size / 1e6).toFixed(1)} MB`)
await browser.close()
await server.close()
process.exit(0)
