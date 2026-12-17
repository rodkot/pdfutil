import { expect, test } from '@playwright/test'
import * as mupdf from 'mupdf'
import { inspectPage } from '../test/inspectPage'
import { downloadPdf, drag, fixture, openFixture } from './helpers'
import { readFileSync } from 'node:fs'

test('attachments: list, add, download and remove', async ({ page }) => {
  await openFixture(page, 'structure.pdf')
  await page.getByRole('tab', { name: 'Вложения' }).click()
  const list = page.locator('[data-attachment]')
  await expect(list).toHaveCount(1)
  const existing = (await list.first().getAttribute('data-attachment'))!

  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Вложить файлы' }).click()
  await (await chooser).setFiles({ name: 'заметка.txt', mimeType: 'text/plain', buffer: Buffer.from('секрет') })
  await expect(list).toHaveCount(2)

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать заметка.txt' }).click()
  const text = Buffer.concat(await (await (await download).createReadStream()).toArray()).toString()
  expect(text).toBe('секрет')

  await page.getByRole('button', { name: `Удалить ${existing}` }).click()
  await expect(list).toHaveCount(1)
  const doc = await downloadPdf(page)
  expect(Object.keys(doc.getEmbeddedFiles())).toEqual(['заметка.txt'])
})

test('layers can be hidden and the state is saved', async ({ page }) => {
  await openFixture(page, 'structure.pdf')
  await page.getByRole('tab', { name: 'Слои' }).click()
  const box = page.getByRole('checkbox').first()
  // Слой в образце изначально скрыт. После включения на странице появляется текст.
  await expect(box).not.toBeChecked()
  await expect(page.locator('.viewer .page[data-page="0"] .text-layer')).not.toContainText('Hidden layer text')
  await box.click()
  await expect(box).toBeChecked()
  const doc = await downloadPdf(page)
  const off = doc.getTrailer().get('Root').get('OCProperties').get('D').get('OFF')
  expect(off.isArray() ? off.length : 0).toBe(0)
  expect(doc.loadPage(0).toStructuredText('').asText()).toContain('Hidden layer text')
})

test('insert an image by dragging a box in edit mode', async ({ page }) => {
  const src = mupdf.Document.openDocument(readFileSync(fixture('sample.pdf')), 'application/pdf')
  const png = src.loadPage(0).toPixmap(mupdf.Matrix.scale(0.2, 0.2), mupdf.ColorSpace.DeviceRGB).asPNG()
  await openFixture(page)
  await page.getByRole('tab', { name: 'Редактирование' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Изображение' }).click()
  await (await chooser).setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(png) })
  await expect(page.getByRole('button', { name: 'Изображение' })).toHaveAttribute('aria-pressed', 'true')
  await drag(page, 0, [300, 500], [500, 700])
  await expect(page.getByRole('button', { name: 'Изображение' })).toHaveAttribute('aria-pressed', 'false')
  const doc = await downloadPdf(page)
  let images = 0
  inspectPage(doc.loadPage(0), new mupdf.Device({ fillImage: () => void images++ }))
  expect(images).toBe(1)
})
