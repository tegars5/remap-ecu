import { writeFileSync } from 'node:fs'
import { buildBin, buildXdf } from '../src/sample/buildSample.ts'

const out = new URL('../public/samples/', import.meta.url)
writeFileSync(new URL('demo-stock.bin', out), buildBin('stock'))
writeFileSync(new URL('demo-tuned.bin', out), buildBin('tuned'))
writeFileSync(new URL('demo.xdf', out), buildXdf())
console.log('Sample dibuat di public/samples')
