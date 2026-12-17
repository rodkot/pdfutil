import { expect, test } from '@playwright/test'
import { openFixture } from './helpers'

// Собираем нарушения CSP. Политику задаёт nginx. При разработке проверяем только отсутствие запросов к
// другим источникам.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as unknown as { __csp: string[] }).__csp = []
    document.addEventListener('securitypolicyviolation', (e) => (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
  })
})

test('the app works under its content security policy and talks to no other origin', async ({ page, baseURL }) => {
  const foreign: string[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (!['blob:', 'data:'].includes(url.protocol) && url.origin !== new URL(baseURL!).origin) foreign.push(r.url())
  })
  const response = await page.goto('/')
  const csp = response!.headers()['content-security-policy']
  if (csp) {
    expect(csp).toContain("default-src 'self'")
    expect(csp).not.toContain("'unsafe-eval'")
    expect(csp).toContain('chrome-extension://pfhgbfnnjiafkhfdkmpiflachepdcjod/nmcades_plugin_api.js')
    expect(response!.headers()['referrer-policy']).toBe('no-referrer')
    expect(response!.headers()['x-frame-options']).toBe('DENY')
  }
  await openFixture(page)
  // Проверяем отрисовку через WASM в воркере, текстовый слой, ленту миниатюр и правку текста.
  await expect(page.locator('.viewer .page[data-page="0"] .text-layer')).toContainText('Глава 1')
  await page.getByRole('tab', { name: 'Редактирование' }).click()
  await page.getByRole('tab', { name: 'Структура' }).click()
  await expect(page.getByText(/Шрифты/).first()).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([])
  expect(foreign).toEqual([])
})

test('API responses are never cached', async ({ request }) => {
  const r = await request.get('/api/tools')
  expect(r.headers()['cache-control']).toBe('no-store')
})
