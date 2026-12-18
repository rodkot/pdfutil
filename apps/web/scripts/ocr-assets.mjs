/** Проверяет модели из Git и готовит локальные файлы Tesseract перед запуском и сборкой. */
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const require = createRequire(import.meta.url)

// Сверяем распакованные данные, чтобы результат не зависел от настроек gzip.
const models = {
  rus: 'e16e5e036cce1d9ec2b00063cf8b54472625b9e14d893a169e2b0dedeb4df225',
  eng: '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2',
}

function checkModels(publicDir) {
  for (const [lang, expected] of Object.entries(models)) {
    const name = `${lang}.traineddata.gz`
    try {
      const data = gunzipSync(readFileSync(join(publicDir, 'tessdata', name)))
      if (createHash('sha256').update(data).digest('hex') !== expected) {
        throw new Error('Контрольная сумма SHA-256 не совпадает')
      }
    } catch (cause) {
      throw new Error(
        `Не удалось проверить модель OCR ${name}. Восстановите файл из корня проекта командой\n` +
        `git restore --source=HEAD -- apps/web/public/tessdata/${name}`,
        { cause },
      )
    }
  }
}

function copy(from, to) {
  if (existsSync(to) && statSync(to).size === statSync(from).size) return
  copyFileSync(from, to)
}

export function prepareOcrAssets(publicDir) {
  checkModels(publicDir)
  const out = join(publicDir, 'tesseract')
  mkdirSync(join(out, 'core'), { recursive: true })
  copy(require.resolve('tesseract.js/dist/worker.min.js'), join(out, 'worker.min.js'))
  const coreDir = dirname(require.resolve('tesseract.js-core/package.json'))
  for (const f of readdirSync(coreDir)) {
    if (/-lstm\.wasm(\.js)?$/.test(f)) copy(join(coreDir, f), join(out, 'core', f))
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  prepareOcrAssets(join(import.meta.dirname, '..', 'public'))
  console.log('OCR — русская и английская модели проверены локально.')
}
