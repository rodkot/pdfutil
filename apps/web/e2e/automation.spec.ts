import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import * as mupdf from 'mupdf'
import { fixture, openFixture } from './helpers'

async function palette(page: Page, query: string) {
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill(query)
  await page.keyboard.press('Enter')
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/tools/**', (route) => route.abort())
})

test('accessibility check reports what is missing', async ({ page }) => {
  await openFixture(page)
  await palette(page, 'доступности')
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByRole('status')).toContainText('Не выполнено требований')
  const report = page.getByRole('list', { name: 'Результаты проверки' })
  await expect(report.locator('[data-status="fail"]').first()).toBeVisible()
  await expect(report).toContainText('Не указан язык документа')
})

test('Markdown text becomes a PDF', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /HTML \/ Markdown/ }).click()
  await page.getByLabel('Или вставьте текст в Markdown').fill('# Протокол\n\n- пункт один\n- пункт два\n\n| a | b |\n|---|---|\n| 1 | 2 |')
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByRole('button', { name: 'markdown.pdf' })).toBeVisible()
  await expect(page.locator('.viewer .page[data-page="0"] .text-layer')).toContainText('Протокол')
})

test('batch: two files through watermark and page numbers into a ZIP', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Пакетная обработка/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Пакетная обработка' })
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: 'Добавить PDF' }).click()
  await (await chooser).setFiles([fixture('sample.pdf'), fixture('structure.pdf')])
  await dialog.getByLabel('Добавить шаг…').selectOption('watermark')
  await dialog.getByLabel('Текст').fill('КОПИЯ')
  await dialog.getByLabel('Добавить шаг…').selectOption('pageNumbers')
  await expect(dialog.locator('[data-step]')).toHaveCount(2)
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Обработать' }).click()
  const d = await download
  expect(d.suggestedFilename()).toBe('processed.zip')
  const files = unzipSync(new Uint8Array(Buffer.concat(await (await d.createReadStream()).toArray())))
  expect(Object.keys(files).sort()).toEqual(['sample.pdf', 'structure.pdf'])
  const doc = mupdf.Document.openDocument(files['structure.pdf'], 'application/pdf')
  const text = doc.loadPage(1).toStructuredText('').asText()
  expect(text).toContain('КОПИЯ')
  expect(text).toMatch(/(^|\n)2(\n|$)/)
  await expect(dialog.locator('li[data-status="done"]')).toHaveCount(2)
})

test('batch refuses server steps in browser-only mode and wants protection last', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /подробнее/ }).click()
  await page.getByLabel(/Только в браузере/).check()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Пакетная обработка/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Пакетная обработка' })
  await dialog.getByLabel('Шаблон…').selectOption('archive')
  await dialog.getByRole('button', { name: 'Обработать' }).click()
  await expect(dialog.getByRole('alert')).toContainText('серверные шаги')
  await dialog.getByLabel('Шаблон…').selectOption('publish')
  await dialog.locator('[data-step="protect"]').getByRole('button', { name: 'Выше' }).click()
  await dialog.getByRole('button', { name: 'Обработать' }).click()
  await expect(dialog.getByRole('alert')).toContainText('последним шагом')
})
