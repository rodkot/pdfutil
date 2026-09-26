import { expect, test } from '@playwright/test'
import { fixture } from './helpers'

test('the app, the PDF engine and OCR data work without a network once loaded', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: /Перетащите PDF/ })).toBeVisible()
  // Манифест позволяет установить приложение.
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /manifest/)
  await page.evaluate(() => navigator.serviceWorker.ready)
  // Откроем документ при доступной сети, чтобы сервис-воркер закэшировал модули движка и WebAssembly.
  let chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Перетащите PDF/ }).click()
  await (await chooser).setFiles(fixture('sample.pdf'))
  await expect(page.locator('.viewer .page').first()).toBeVisible()
  await page.reload()
  await expect(page.locator('.viewer .page').first()).toBeVisible({ timeout: 15_000 })
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForTimeout(1000)

  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.viewer .page').first()).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => page.locator('.viewer .page[data-page="0"] canvas').evaluate((c) => (c as HTMLCanvasElement).width)).toBeGreaterThan(0)
  // Благодаря локальному движку новый документ открывается и отображается без сети.
  chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Открыть', exact: true }).click()
  await (await chooser).setFiles(fixture('compare_a.pdf'))
  await expect(page.getByRole('button', { name: 'compare_a.pdf' })).toBeVisible()
  await expect(page.locator('.viewer .page[data-page="0"] .text-layer')).toContainText('Договор', { timeout: 20_000 })
  await context.setOffline(false)
})
