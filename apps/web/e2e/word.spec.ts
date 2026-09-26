import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'
import { openFixture } from './helpers'

test('PDF → Word runs in the browser and yields a .docx with headings and text', async ({ page }) => {
  await openFixture(page)
  const api: string[] = []
  page.on('request', (r) => r.url().includes('/api/') && api.push(r.url()))
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill('PDF → Word')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('в браузере')
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Применить' }).click()
  const d = await download
  expect(d.suggestedFilename()).toBe('sample.docx')
  const bytes = new Uint8Array(Buffer.concat(await (await d.createReadStream()).toArray()))
  const files = unzipSync(bytes)
  const xml = new TextDecoder().decode(files['word/document.xml'])
  expect(xml).toContain('Глава 1. Введение')
  expect(xml).toContain('Hello world. Это тестовый документ PDFUtil.')
  expect(xml).toMatch(/w:pStyle w:val="Heading1"/)
  expect((xml.match(/<w:br w:type="page"\/>/g) ?? []).length).toBe(2)
  expect(api).toEqual([])
})
