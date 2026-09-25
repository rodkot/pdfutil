import { expect, test } from '@playwright/test'
import { LATEST_RELEASE, RELEASES } from '../src/changelog'

test('a returning visitor sees the releases since their last visit, once', async ({ page }) => {
  // При перезагрузке код выполняется повторно. Задаём начальное значение только при пустом хранилище.
  await page.addInitScript(() => { if (!localStorage.getItem('pdfutil.seenRelease')) localStorage.setItem('pdfutil.seenRelease', '2026-09-23') })
  await page.goto('/')
  const dialog = page.getByRole('dialog', { name: 'Что нового в PDFUtil' })
  await expect(dialog).toBeVisible()
  // Только выпуски после последнего просмотренного.
  await expect(dialog.locator('[data-release]')).toHaveCount(RELEASES.filter((r) => r.id > '2026-09-23').length)
  await expect(dialog.locator('[data-release="2026-09-23"]')).toHaveCount(0)
  await expect(dialog).toContainText('перетаскивать')
  await dialog.getByRole('button', { name: 'Понятно' }).click()
  await expect(dialog).toBeHidden()
  expect(await page.evaluate(() => localStorage.getItem('pdfutil.seenRelease'))).toBe(LATEST_RELEASE)
  await page.reload()
  await expect(page.getByRole('button', { name: /Перетащите PDF/ })).toBeVisible()
  await expect(dialog).toHaveCount(0)
})

test('a first visit shows nothing but remembers the release; the notes open on demand', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: /Перетащите PDF/ })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('pdfutil.seenRelease'))).toBe(LATEST_RELEASE)
  await page.getByRole('button', { name: 'что нового' }).click()
  const dialog = page.getByRole('dialog', { name: 'Что нового в PDFUtil' })
  await expect(dialog.locator('[data-release]')).toHaveCount(RELEASES.length)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})
