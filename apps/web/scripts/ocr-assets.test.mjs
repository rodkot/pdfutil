import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { prepareOcrAssets } from './ocr-assets.mjs'

let dir
const model = lang => join(dir, 'tessdata', `${lang}.traineddata.gz`)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pdfutil-ocr-'))
  mkdirSync(join(dir, 'tessdata'))
  for (const lang of ['rus', 'eng']) {
    copyFileSync(new URL(`../public/tessdata/${lang}.traineddata.gz`, import.meta.url), model(lang))
  }
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Сеть недоступна') }))
})

afterEach(() => {
  const fetchMock = globalThis.fetch
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
  expect(fetchMock).not.toHaveBeenCalled()
})

it('готовит воркер и ядро из npm с моделями из репозитория без доступа к сети', () => {
  prepareOcrAssets(dir)
  expect(existsSync(join(dir, 'tesseract', 'worker.min.js'))).toBe(true)
  expect(existsSync(join(dir, 'tesseract', 'core', 'tesseract-core-lstm.wasm'))).toBe(true)
})

it('при отсутствии модели подсказывает команду восстановления из Git', () => {
  rmSync(model('eng'))
  expect(() => prepareOcrAssets(dir)).toThrow('git restore --source=HEAD -- apps/web/public/tessdata/eng.traineddata.gz')
})

it('отклоняет повреждённый архив до копирования воркера', () => {
  writeFileSync(model('rus'), 'повреждённый архив')
  expect(() => prepareOcrAssets(dir)).toThrow('rus.traineddata.gz')
  expect(existsSync(join(dir, 'tesseract'))).toBe(false)
})

it('проверяет содержимое модели даже в исправном gzip', () => {
  writeFileSync(model('eng'), gzipSync('другие данные'))
  expect(() => prepareOcrAssets(dir)).toThrow('eng.traineddata.gz')
})
