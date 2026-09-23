import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import * as mupdf from 'mupdf'
import { fixture } from './helpers'

/** Имитирует Ctrl+V с переданным текстом и файлами. */
async function paste(page: Page, text: string, files: { name: string; type: string; base64: string }[] = []) {
  await page.evaluate(({ text, files }) => {
    const dt = new DataTransfer()
    if (text) dt.setData('text/plain', text)
    for (const f of files) {
      const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))
      dt.items.add(new File([bytes], f.name, { type: f.type }))
    }
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, { text, files })
}

test('a PDF pasted as base64 text opens', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText(/вставьте из буфера обмена/)).toBeVisible()
  const b64 = readFileSync(fixture('sample.pdf')).toString('base64')
  await paste(page, `data:application/pdf;base64,${b64}`)
  await expect(page.getByRole('button', { name: 'clipboard.pdf' })).toBeVisible()
  await expect(page.locator('.viewer .page[data-page="0"] .text-layer')).toContainText('Глава 1')
})

test('a pasted PDF file and pasted images open; plain text is reported', async ({ page }) => {
  await page.goto('/')
  await paste(page, '', [{ name: 'договор.pdf', type: 'application/pdf', base64: readFileSync(fixture('sample.pdf')).toString('base64') }])
  await expect(page.getByRole('button', { name: 'договор.pdf' })).toBeVisible()

  const src = mupdf.Document.openDocument(readFileSync(fixture('sample.pdf')), 'application/pdf')
  const png = Buffer.from(src.loadPage(0).toPixmap(mupdf.Matrix.scale(0.3, 0.3), mupdf.ColorSpace.DeviceRGB).asPNG()).toString('base64')
  await paste(page, '', [{ name: 'shot.png', type: 'image/png', base64: png }, { name: 'shot2.png', type: 'image/png', base64: png }])
  await expect(page.getByRole('button', { name: 'clipboard.pdf' })).toBeVisible()
  await expect(page.locator('.viewer .page')).toHaveCount(2)

  await paste(page, 'просто какой-то текст из письма')
  await expect(page.getByRole('alert')).toContainText('не похож на base64')
})

test('pasting inside a text field is left alone', async ({ page }) => {
  await page.goto('/')
  const search = page.getByPlaceholder('Найти инструмент…')
  await search.focus()
  const b64 = readFileSync(fixture('sample.pdf')).toString('base64')
  await page.evaluate((text) => {
    const dt = new DataTransfer()
    dt.setData('text/plain', text)
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, b64)
  await page.waitForTimeout(500)
  await expect(page.getByRole('button', { name: 'clipboard.pdf' })).toHaveCount(0)
})
