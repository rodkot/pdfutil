import { expect, test, type Page } from '@playwright/test'
import * as mupdf from 'mupdf'
import { readFileSync } from 'node:fs'
import { downloadPdf, fixture } from './helpers'

const pageText = (doc: mupdf.PDFDocument, i: number) => doc.loadPage(i).toStructuredText('').asText()

async function runTool(page: Page, query: string) {
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill(query)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toContainText('в браузере')
}

test('pages from a file land at a chosen place; pages move between tabs', async ({ page }) => {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Перетащите PDF/ }).click()
  await (await chooser).setFiles([fixture('sample.pdf'), fixture('compare_a.pdf')])
  await expect(page.getByRole('button', { name: 'compare_a.pdf' })).toBeVisible()
  await page.getByRole('button', { name: 'sample.pdf' }).click()
  await expect(page.locator('.viewer .page').first()).toBeVisible()

  // Вставляем страницу 2 из compare_b.pdf («Приложение») за первой страницей sample.pdf.
  await runTool(page, 'Вставить страницы из файла')
  const dialog = page.getByRole('dialog')
  const pick = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: 'Выберите файлы' }).click()
  await (await pick).setFiles(fixture('compare_b.pdf'))
  await dialog.getByLabel('Страницы из файла').fill('2')
  await dialog.getByLabel('Куда вставить').selectOption('after')
  await dialog.getByRole('button', { name: 'Применить' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('tab', { name: 'Страницы', selected: true })).toBeVisible()
  let doc = await downloadPdf(page)
  expect(doc.countPages()).toBe(4)
  expect(pageText(doc, 0)).toContain('Hello world')
  expect(pageText(doc, 1)).toContain('Приложение')
  expect(pageText(doc, 2)).toContain('Глава 2')

  // Операция отменяется одним действием.
  await page.keyboard.press('Control+z')
  expect((await downloadPdf(page)).countPages()).toBe(3)

  // Перенесём первую страницу sample.pdf в начало compare_a.pdf.
  await runTool(page, 'Перенести страницы')
  await dialog.getByLabel('Страницы', { exact: true }).fill('1')
  await dialog.getByLabel('Вкладка-получатель').selectOption({ label: 'compare_a.pdf' })
  await dialog.getByLabel('Куда в получателе').selectOption('start')
  await dialog.getByLabel('Действие').selectOption('move')
  await dialog.getByRole('button', { name: 'Применить' }).click()
  await expect(dialog.getByRole('status')).toContainText('Перемещено страниц: 1 в «compare_a.pdf»')
  await dialog.getByRole('button', { name: 'Готово' }).click()
  doc = await downloadPdf(page)
  expect(doc.countPages()).toBe(2)
  expect(pageText(doc, 0)).toContain('Глава 2')

  await page.getByRole('button', { name: 'compare_a.pdf' }).click()
  doc = await downloadPdf(page)
  expect(doc.countPages()).toBe(3)
  expect(pageText(doc, 0)).toContain('Hello world')
  expect(pageText(doc, 1)).toContain('Договор поставки')

  // Перенос всех страниц запрещён, последняя остаётся в исходнике.
  await page.getByRole('button', { name: 'sample.pdf' }).click()
  await runTool(page, 'Перенести страницы')
  await dialog.getByLabel('Страницы', { exact: true }).fill('1-2')
  await dialog.getByLabel('Действие').selectOption('move')
  await dialog.getByRole('button', { name: 'Применить' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Нельзя переместить все страницы')
})

for (const encrypted of [true, false]) {
  test(`move ${encrypted ? 'an unlocked page' : 'a form with notes and links'} and replay the transfer`, async ({ page }) => {
    const input = encrypted ? 'sample.pdf' : 'structure.pdf'
    const src = mupdf.Document.openDocument(readFileSync(fixture(input)), 'application/pdf').asPDF()!
    if (!encrypted) {
      const note = src.loadPage(0).createAnnotation('Text')
      note.setContents('Review this')
      note.update()
    }
    const options = encrypted ? 'encrypt=aes-256,user-password=1234,owner-password=owner' : 'compress'
    const source = Buffer.from(src.saveToBuffer(options).asUint8Array())
    await page.goto('/')
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: /Перетащите PDF/ }).click()
    await (await chooser).setFiles([
      { name: 'target.pdf', mimeType: 'application/pdf', buffer: readFileSync(fixture('compare_a.pdf')) },
      { name: input, mimeType: 'application/pdf', buffer: source },
    ])
    await page.getByRole('button', { name: input }).click()
    if (encrypted) {
      await page.getByPlaceholder('Пароль').fill('1234')
      await page.locator('form').getByRole('button', { name: 'Открыть' }).click()
    }
    await expect(page.locator('.viewer .page').first()).toBeVisible()
    await runTool(page, 'Перенести страницы')
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Страницы', { exact: true }).fill('1')
    await dialog.getByLabel('Куда в получателе').selectOption('start')
    await dialog.getByLabel('Действие').selectOption('move')
    await dialog.getByRole('button', { name: 'Применить' }).click()
    await expect(dialog.getByRole('status')).toContainText('Перемещено страниц: 1')
    await dialog.getByRole('button', { name: 'Готово' }).click()
    const remaining = await downloadPdf(page)
    if (encrypted) {
      expect(remaining.needsPassword()).toBe(true)
      expect(remaining.authenticatePassword('1234')).toBeGreaterThan(0)
      expect(pageText(remaining, 0)).toContain('Глава 2')
    }
    expect(remaining.countPages()).toBe(src.countPages() - 1)
    const check = async () => {
      await page.getByRole('button', { name: 'target.pdf' }).click()
      const dest = await downloadPdf(page)
      expect(dest.countPages()).toBe(3)
      expect(pageText(dest, 0)).toContain(encrypted ? 'Hello world' : 'Анкета')
      if (!encrypted) {
        const first = dest.loadPage(0)
        expect(first.getWidgets()).toHaveLength(8)
        expect(first.getAnnotations().map((a) => a.getContents())).toContain('Review this')
        expect(first.getLinks()).toHaveLength(2)
        expect(first.getLinks()[1].getURI()).toContain('structure.pdf#page=2')
      }
    }
    await check()
    await page.reload()
    await check()
  })
}
