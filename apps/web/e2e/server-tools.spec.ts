import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = (name: string) => fileURLToPath(new URL(`../../../tests/fixtures/${name}`, import.meta.url))

async function openFixture(page: Page, name: string) {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Перетащите PDF/ }).click()
  await (await chooser).setFiles(fixture(name))
  await expect(page.locator('.viewer .page').first()).toBeVisible()
}

async function runTool(page: Page, query: string) {
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill(query)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
}

test('OCR on the server opens a searchable copy in a new tab', async ({ page }) => {
  await openFixture(page, 'scan.pdf')
  await runTool(page, 'OCR')
  await expect(page.getByLabel('Языки распознавания')).toHaveValue('rus, eng')
  await page.getByRole('button', { name: 'Запустить' }).click()
  await expect(page.getByRole('button', { name: 'scan-ocr.pdf' })).toBeVisible({ timeout: 45_000 })
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.locator('.viewer .page[data-page="0"] .text-layer')).toContainText('Акт')
})

test('protect requires a password and the result asks for it', async ({ page }) => {
  await openFixture(page, 'sample.pdf')
  await runTool(page, 'паролем')
  const run = page.getByRole('button', { name: 'Запустить' })
  await expect(run).toBeDisabled()
  await page.getByLabel('Пароль на открытие').fill('1234')
  await run.click()
  await expect(page.getByText('Документ защищён паролем')).toBeVisible({ timeout: 20_000 })
  await page.getByPlaceholder('Пароль').fill('1234')
  await page.locator('form').getByRole('button', { name: 'Открыть' }).click()
  await expect(page.locator('.viewer .page').first()).toBeVisible()
})

test('non-PDF results are offered for download', async ({ page }) => {
  await openFixture(page, 'sample.pdf')
  await runTool(page, 'markdown')
  await page.getByLabel('Формат').selectOption('md')
  await page.getByRole('button', { name: 'Запустить' }).click()
  const link = page.getByRole('link', { name: /sample\.md/ })
  await expect(link).toBeVisible({ timeout: 20_000 })
  const download = page.waitForEvent('download')
  await link.click()
  const text = (await (await (await download).createReadStream()).toArray()).join('')
  expect(text).toContain('# Глава 1. Введение')
})

test('server tool shows a friendly error when the job fails', async ({ page }) => {
  await openFixture(page, 'sample.pdf')
  // Сначала шифруем документ, затем пытаемся открыть его с неверным паролем.
  await runTool(page, 'паролем')
  await page.getByLabel('Пароль на открытие').fill('right')
  await page.getByRole('button', { name: 'Запустить' }).click()
  await page.getByPlaceholder('Пароль').fill('right')
  await page.locator('form').getByRole('button', { name: 'Открыть' }).click()
  await expect(page.locator('.viewer .page').first()).toBeVisible()
  await runTool(page, 'Снять пароль')
  await page.getByLabel('Текущий пароль').fill('wrong')
  await page.getByRole('button', { name: 'Запустить' }).click()
  await expect(page.getByRole('alert')).toContainText('Wrong password', { timeout: 20_000 })
})
