// Chrome/Edge headless dan server hasil build, dipakai smoke test dan pembuat media README.
import { existsSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { createServer, preview } from 'vite'

export const GUIDE_KEY = 'remap-ecu:guide'

/** Hasil build disajikan di sub-path seperti di GitHub Pages. */
export async function serve(port, dev = false) {
  const server = dev ? await (await createServer({ server: { port } })).listen() : await preview({ base: '/remap-ecu/', preview: { port } })
  return { url: server.resolvedUrls.local[0], close: () => server.close() }
}

export function launch() {
  const executablePath = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find(p => p && existsSync(p))
  if (!executablePath) throw new Error('Chrome/Edge tidak ditemukan. Atur CHROME_PATH.')
  // Runner CI membatasi sandbox Chrome; halaman yang dibuka hanya build kita sendiri.
  const args = ['--enable-unsafe-swiftshader', '--window-size=1440,900', ...(process.env.CI ? ['--no-sandbox'] : [])]
  return puppeteer.launch({ executablePath, headless: true, args })
}
