/**
 * Кладёт в public/ всё для локального OCR без обращения к CDN — воркер tesseract.js, ядра LSTM для
 * WebAssembly и сжатые модели tessdata_fast. Пропускает имеющиеся файлы. Запускается перед dev и
 * build.
 */
import { createRequire } from 'node:module'
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const require = createRequire(import.meta.url)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public', 'tesseract')
const tessdata = join(root, 'public', 'tessdata')
mkdirSync(join(out, 'core'), { recursive: true })
mkdirSync(tessdata, { recursive: true })

const copy = (from, to) => {
  if (existsSync(to) && statSync(to).size === statSync(from).size) return
  copyFileSync(from, to)
  console.log('ocr-assets: copied', to.replace(root, ''))
}

copy(require.resolve('tesseract.js/dist/worker.min.js'), join(out, 'worker.min.js'))
const coreDir = dirname(require.resolve('tesseract.js-core/package.json'))
for (const f of readdirSync(coreDir)) if (/-lstm\.wasm(\.js)?$/.test(f)) copy(join(coreDir, f), join(out, 'core', f))

const LANGS = (process.env.PDFUTIL_OCR_LANGS ?? 'rus,eng').split(',')
const SOURCE = process.env.PDFUTIL_TESSDATA_URL ?? 'https://github.com/tesseract-ocr/tessdata_fast/raw/main'
for (const lang of LANGS) {
  const file = join(tessdata, `${lang}.traineddata.gz`)
  if (existsSync(file) && statSync(file).size > 100_000) continue
  const url = `${SOURCE}/${lang}.traineddata`
  console.log('ocr-assets: downloading', url)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  writeFileSync(file, gzipSync(Buffer.from(await res.arrayBuffer())))
  console.log('ocr-assets: wrote', file.replace(root, ''), statSync(file).size, 'bytes')
}
