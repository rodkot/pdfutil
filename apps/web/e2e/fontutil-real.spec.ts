import { expect, test } from '@playwright/test'
import { openFixture } from './helpers'

// Для ручной проверки с работающим Fontutil задайте FONTUTIL_REAL=1 и передайте VITE_FONTUTIL_URL
// серверу разработки.
test.skip(!process.env.FONTUTIL_REAL, 'needs a running fontutil')

test('real fontutil receives the font', async ({ page, context }) => {
  await openFixture(page, 'structure.pdf')
  await page.getByRole('tab', { name: 'Структура' }).click()
  await page.getByRole('tab', { name: /Шрифты/ }).click()
  page.once('dialog', (d) => void d.accept())
  const popup = context.waitForEvent('page')
  await page.getByRole('button', { name: /Открыть в 127\.0\.0\.1:8765 .*DejaVu/ }).first().click()
  const tab = await popup
  await expect(tab.locator('body')).toContainText('DejaVu', { timeout: 20_000 })
  await tab.screenshot({ path: 'test-results/fontutil-real.png' })
})
