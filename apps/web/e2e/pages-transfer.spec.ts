import { expect, test, type Page } from '@playwright/test'
import type * as mupdf from 'mupdf'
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
