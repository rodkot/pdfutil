import { expect, test } from '@playwright/test'
import { openFixture } from './helpers'

test.skip(!process.env.FONTUTIL_PROD, 'production hand-off check')

test('production fontutil receives the font from production PDFUtil', async ({ page, context }) => {
  await openFixture(page, 'structure.pdf')
  await page.getByRole('tab', { name: 'Структура' }).click()
  await page.getByRole('tab', { name: /Шрифты/ }).click()
  page.once('dialog', (d) => void d.accept())
  const popup = context.waitForEvent('page')
  await page.getByRole('button', { name: /Открыть в fontutil\.example .*DejaVu/ }).first().click()
  const tab = await popup
  await expect(tab.locator('body')).toContainText('DejaVu', { timeout: 30_000 })
})
