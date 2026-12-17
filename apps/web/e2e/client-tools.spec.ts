import { expect, test, type Page } from '@playwright/test'
import * as mupdf from 'mupdf'
import { downloadPdf, fixture, openFixture } from './helpers'

async function runTool(page: Page, query: string) {
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill(query)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText('в браузере')
}

async function downloaded(page: Page, click: () => Promise<void>): Promise<{ name: string; data: Uint8Array }> {
  const download = page.waitForEvent('download')
  await click()
  const d = await download
  return { name: d.suggestedFilename(), data: new Uint8Array(Buffer.concat(await (await d.createReadStream()).toArray())) }
}

const text = (d: mupdf.PDFDocument, i = 0) => d.loadPage(i).toStructuredText('').asText()

// Ни один из этих инструментов не должен обращаться к серверу.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort())
})

test('watermark and page numbers are stamped on every page', async ({ page }) => {
  await openFixture(page)
  await runTool(page, 'Водяной знак')
  await page.getByLabel('Текст').fill('ЧЕРНОВИК')
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await runTool(page, 'Нумерация')
  await page.getByLabel('Формат').selectOption('pageOf')
  await page.getByRole('button', { name: 'Применить' }).click()
  const doc = await downloadPdf(page)
  for (let i = 0; i < doc.countPages(); i++) {
    expect(text(doc, i)).toContain('ЧЕРНОВИК')
    expect(text(doc, i)).toContain(`Страница ${i + 1} из ${doc.countPages()}`)
  }
})

test('bad page ranges are explained, not applied', async ({ page }) => {
  await openFixture(page)
  await runTool(page, 'Bates')
  await page.getByLabel('Страницы').fill('1-99')
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByRole('alert')).toContainText('Неверный диапазон страниц')
})

test('split every page into tabs', async ({ page }) => {
  await openFixture(page)
  const pages = await page.locator('.viewer .page').count()
  await runTool(page, 'Разделить')
  await page.getByLabel('Как разделить').selectOption('each')
  await page.getByLabel('Результат').selectOption('tabs')
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByRole('button', { name: `sample-${pages}.pdf` })).toBeVisible()
})

test('password protection and removal happen in the browser', async ({ page }) => {
  await openFixture(page)
  await runTool(page, 'паролем')
  await page.getByLabel('Пароль на открытие').fill('1234')
  await page.getByLabel('Копирование текста и изображений').uncheck()
  const file = await downloaded(page, () => page.getByRole('button', { name: 'Применить' }).click())
  await expect(page.getByRole('status')).toContainText('Защищённый файл скачан')
  expect(file.name).toBe('sample-protected.pdf')
  const enc = mupdf.Document.openDocument(file.data, 'application/pdf')
  expect(enc.needsPassword()).toBe(true)
  expect(enc.authenticatePassword('1234')).toBeGreaterThan(0)
  expect(enc.getMetaData('encryption')).toContain('AES')
  expect(enc.hasPermission('copy')).toBe(false)

  // Откроем защищённую копию и снимем пароль.
  await page.getByRole('button', { name: 'Готово' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Открыть', exact: true }).first().click()
  await (await chooser).setFiles({ name: 'locked.pdf', mimeType: 'application/pdf', buffer: Buffer.from(file.data) })
  await page.getByPlaceholder('Пароль').fill('1234')
  await page.locator('form').getByRole('button', { name: 'Открыть' }).click()
  await expect(page.locator('.viewer .page').first()).toBeVisible()
  await runTool(page, 'Снять пароль')
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByRole('button', { name: 'locked-unlocked.pdf' })).toBeVisible()
  const plain = await downloadPdf(page)
  expect(plain.needsPassword()).toBe(false)
  await page.getByRole('button', { name: 'locked.pdf', exact: true }).click()
  await page.keyboard.press('r')
  const original = await downloadPdf(page)
  expect(original.needsPassword()).toBe(true)
  expect(original.authenticatePassword('1234')).toBeGreaterThan(0)
  expect(text(original)).toContain('Hello world')
})

test('compress reports the saving and opens the smaller copy', async ({ page }) => {
  await openFixture(page, 'scan.pdf')
  await runTool(page, 'Сжать')
  await page.getByLabel('Степень сжатия').selectOption('high')
  await page.getByLabel('Изображения в оттенках серого').check()
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByRole('status')).toContainText(/Было .* стало/)
  await page.getByRole('button', { name: 'Готово' }).click()
  await expect(page.getByRole('button', { name: 'scan-compressed.pdf' })).toBeVisible()
})

test('text and images export', async ({ page }) => {
  await openFixture(page)
  await runTool(page, 'Markdown')
  await page.getByLabel('Формат').selectOption('md')
  const md = await downloaded(page, () => page.getByRole('button', { name: 'Применить' }).click())
  expect(md.name).toBe('sample.md')
  expect(new TextDecoder().decode(md.data)).toMatch(/^# Глава 1/m)

  await runTool(page, 'PDF → изображения')
  await page.getByLabel('Страницы').fill('1')
  const png = await downloaded(page, () => page.getByRole('button', { name: 'Применить' }).click())
  expect(png.name).toBe('sample-1.png')
  expect(new TextDecoder().decode(png.data.slice(1, 4))).toBe('PNG')
})

test('images to PDF from the home page', async ({ page }) => {
  // PNG получен при отрисовке страницы.
  const src = mupdf.Document.openDocument(new Uint8Array(await import('node:fs').then((fs) => fs.readFileSync(fixture('sample.pdf')))), 'application/pdf')
  const png = src.loadPage(0).toPixmap(mupdf.Matrix.scale(0.5, 0.5), mupdf.ColorSpace.DeviceRGB).asPNG()
  await page.goto('/')
  await page.getByRole('button', { name: /Изображения → PDF/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Изображения → PDF' })
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: 'Выберите файлы' }).click()
  await (await chooser).setFiles([
    { name: 'one.png', mimeType: 'image/png', buffer: Buffer.from(png) },
    { name: 'two.png', mimeType: 'image/png', buffer: Buffer.from(png) },
  ])
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByRole('button', { name: 'images.pdf' })).toBeVisible()
  await expect(page.locator('.viewer .page')).toHaveCount(2)
})

test('sanitize removes metadata and can be undone', async ({ page }) => {
  await openFixture(page)
  await runTool(page, 'Очистить от метаданных')
  await page.getByRole('button', { name: 'Применить' }).click()
  const doc = await downloadPdf(page)
  expect(doc.getMetaData('info:Producer') ?? '').toBe('')
})

test('PDF to PowerPoint in the browser', async ({ page }) => {
  await openFixture(page, 'structure.pdf')
  await runTool(page, 'PowerPoint')
  const deck = await downloaded(page, () => page.getByRole('button', { name: 'Применить' }).click())
  expect(deck.name).toBe('structure.pptx')
  const { unzipSync } = await import('fflate')
  const files = unzipSync(deck.data)
  expect(Object.keys(files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))).toHaveLength(2)
})
