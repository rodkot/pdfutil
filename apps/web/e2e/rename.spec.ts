import { expect, test } from '@playwright/test'
import { openFixture } from './helpers'

test('a document is renamed from its tab; the name is used for downloads and survives a reload', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('button', { name: 'sample.pdf' }).dblclick()
  const input = page.getByLabel('Имя документа')
  await expect(input).toHaveValue('sample')
  await input.fill('договор поставки')
  await input.press('Enter')
  await expect(page.getByRole('button', { name: 'договор поставки.pdf' })).toBeVisible()
  await expect(page.getByLabel('Имя документа')).toHaveCount(0)

  const download = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  expect((await download).suggestedFilename()).toBe('договор поставки.pdf')

  await page.reload()
  await expect(page.getByRole('button', { name: 'договор поставки.pdf' })).toBeVisible()
})

test('F2 renames the active document; Escape cancels', async ({ page }) => {
  await openFixture(page)
  await page.keyboard.press('F2')
  const input = page.getByLabel('Имя документа')
  await input.fill('черновик')
  await input.press('Escape')
  await expect(page.getByRole('button', { name: 'sample.pdf' })).toBeVisible()
  await page.keyboard.press('F2')
  await page.getByLabel('Имя документа').fill('отчёт.pdf')
  await page.getByLabel('Имя документа').press('Enter')
  await expect(page.getByRole('button', { name: 'отчёт.pdf' })).toBeVisible()
})
