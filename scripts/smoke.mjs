// Uji alur utama di Chrome/Edge headless terhadap hasil `npm run build`.
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'

const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(p => p && existsSync(p))
if (!executablePath) throw new Error('Chrome/Edge tidak ditemukan. Atur CHROME_PATH.')

mkdirSync('.smoke', { recursive: true })
const server = await preview({ preview: { port: 4179, strictPort: false } })
const url = server.resolvedUrls.local[0]
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--enable-unsafe-swiftshader', '--window-size=1440,900'] })
const errors = []
let failed = 0
const check = (name, ok, info = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'OK   ' : 'GAGAL'} ${name} ${ok ? '' : info}`)
}


/** Tiap skenario mendapat konteks browser sendiri sehingga bisa berjalan bersamaan. */
async function open(name) {
  const page = await (await browser.createBrowserContext()).newPage()
  await page.setViewport({ width: 1440, height: 900 })
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`))
  page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`) })
  page.setDefaultTimeout(10000)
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
  async editor({ page, shot, click, cell, body, wait }) {
    check('sample dimuat otomatis', (await body()).includes('demo-tuned.bin'))
    check('checksum sample valid', (await body()).includes('Checksum: valid'))
    await page.waitForSelector('[data-testid="surface"] canvas')
    await wait(800)
    await shot('editor')

    const before = await cell(2, 2)
    await page.click('[data-cell="2,2"]')
    await page.keyboard.type('4.2')
    await page.keyboard.press('Enter')
    check('ketik nilai mengubah sel', (await cell(2, 2)) === '4.200', await cell(2, 2))
    check('checksum menjadi tidak cocok', (await body()).includes('perlu koreksi'))
    check('hex mengikuti sel', (await page.$eval('[data-testid="hex-status"]', e => e.textContent)).startsWith('0x001144'))
    await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control')
    check('undo mengembalikan sel', (await cell(2, 2)) === before)

    const from = await (await page.$('[data-cell="4,4"]')).boundingBox()
    const to = await (await page.$('[data-cell="6,8"]')).boundingBox()
    await page.mouse.move(from.x + 5, from.y + 5)
    await page.mouse.down()
    await page.mouse.move(to.x + 5, to.y + 5, { steps: 6 })
    await page.mouse.up()
    check('drag memilih 3×5 sel', (await body()).includes('3×5 sel'))
    const v = Number(await cell(5, 6))
    await click('Terapkan')
    check('operasi % pada pilihan', Math.abs(Number(await cell(5, 6)) - v * 1.02) < 0.005)
    const ends = [Number(await cell(5, 4)), Number(await cell(5, 8))]
    await click('Interpolasi H')
    check('interpolasi horizontal', Math.abs(Number(await cell(5, 6)) - (ends[0] + ends[1]) / 2) < 0.006)
  },
  async panels({ page, shot, click, body, wait }) {
    await click('Rev Limiter', 'nav')
    await page.waitForSelector('input[aria-label="Rev Limiter"]')
    check('scalar terbaca', (await page.$eval('input[aria-label="Rev Limiter"]', e => e.value)) === '11200')
    await click('Shift Light', 'nav')
    check('flag tampil', (await body()).includes('Mask 0x08'))
    await click('Coolant Fuel Correction', 'nav')
    await wait(200)
    await shot('curve')

    await click('Compare', '[role=tablist]')
    await click('Fuel Map', 'nav')
    await wait(200)
    await shot('compare')
    check('compare menampilkan item berbeda', /Item berbeda \(6\)/i.test(await body()))
    await click('Hex', '[role=tablist]')
    await wait(200)
    await shot('hex')
    await click('Checksum', '[role=tablist]')
    await click('Koreksi checksum')
    check('koreksi checksum', (await body()).includes('Checksum: valid'))
    await shot('checksum')
  },
}

await Promise.all(Object.entries(scenarios).map(async ([name, run]) => {
  try { await run(await open(name)) } catch (e) { check(`skenario ${name}`, false, e.message) }
}))
check('tidak ada error di konsol', errors.length === 0, errors.join('\n'))
await browser.close()
await server.close()
process.exit(failed ? 1 : 0)
