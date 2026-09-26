import { expect, test, type Page } from '@playwright/test'
import { openFixture } from './helpers'

async function runTool(page: Page, query: string) {
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill(query)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
}

test('OCR on the server warns about the upload and opens a searchable copy', async ({ page }) => {
  await openFixture(page, 'scan.pdf')
  await runTool(page, 'на сервере (ocrmypdf)')
  await expect(page.getByRole('dialog')).toContainText('файл будет передан по HTTPS')
  await expect(page.getByLabel('Языки распознавания')).toHaveValue('rus, eng')
  await page.getByRole('button', { name: 'Отправить и выполнить' }).click()
  await expect(page.getByRole('button', { name: 'scan-ocr.pdf' })).toBeVisible({ timeout: 45_000 })
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.locator('.viewer .page[data-page="0"] .text-layer')).toContainText('Акт')
})

test('server tool shows a friendly error when the job fails', async ({ page }) => {
  await openFixture(page, 'sample.pdf')
  await runTool(page, 'PDF/A')
  await page.route('**/api/tools/pdfa', (route) => route.fulfill({ status: 422, contentType: 'application/json', body: '{"detail":"Broken input"}' }))
  await page.getByRole('button', { name: 'Отправить и выполнить' }).click()
  await expect(page.getByRole('alert')).toContainText('Broken input')
})

test('browser-only mode blocks every server tool and request', async ({ page }) => {
  let requests = 0
  await page.route('**/api/tools/**', (route) => {
    requests++
    return route.abort()
  })
  await page.goto('/')
  await page.getByRole('button', { name: /подробнее/ }).click()
  await page.getByLabel(/Только в браузере/).check()
  await page.keyboard.press('Escape')
  // Серверные инструменты недоступны на главном экране, а локальное распознавание работает…
  await expect(page.getByRole('button', { name: /Office → PDF/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: /Распознать текст \(OCR\)/ })).toBeEnabled()
  // …и в палитре команд.
  await openFixture(page, 'scan.pdf')
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill('ocrmypdf')
  await expect(page.getByRole('option', { name: /ocrmypdf/ })).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Конфиденциальность' })).toContainText('Только в браузере')
  expect(requests).toBe(0)
  // Настройка сохраняется при перезагрузке.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Конфиденциальность' })).toContainText('Только в браузере')
})

test('PDF to Excel on the server offers the workbook', async ({ page }) => {
  await openFixture(page, 'sample.pdf')
  await runTool(page, 'Excel')
  await page.getByLabel('Что извлекать').selectOption('text')
  await page.getByRole('button', { name: 'Отправить и выполнить' }).click()
  await expect(page.getByRole('link', { name: /sample\.xlsx/ })).toBeVisible({ timeout: 20_000 })
})
