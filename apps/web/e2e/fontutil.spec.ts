import { expect, test } from '@playwright/test'
import { openFixture } from './helpers'

// Заглушка Fontutil поддерживает тот же протокол передачи.
const FAKE = `<!doctype html><title>fontutil</title><body><p id="got">waiting</p><script>
window.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'pdfutil:font') document.getElementById('got').textContent = e.data.name + ' ' + e.data.data.byteLength + ' ' + e.origin + ' map:' + (e.data.glyphUnicode ? e.data.glyphUnicode.length : 'none')
})
window.opener.postMessage({ type: 'fontutil:ready' }, '*')
</script></body>`

test('an embedded font opens in fontutil after confirmation', async ({ page, context }) => {
  await context.route('https://fontutil.example/**', (route) => route.fulfill({ contentType: 'text/html', body: FAKE }))
  await openFixture(page, 'structure.pdf')
  await page.getByRole('tab', { name: 'Структура' }).click()
  await page.getByRole('tab', { name: /Шрифты/ }).click()
  const button = page.getByRole('button', { name: /Открыть в fontutil\.example .*DejaVu/ }).first()
  page.once('dialog', (d) => {
    expect(d.message()).toContain('ToUnicode')
    expect(d.message()).toMatch(/сам документ не передаётся/iu)
    void d.accept()
  })
  const popup = context.waitForEvent('page')
  await button.click()
  const tab = await popup
  // У встроенного DejaVu есть CID и ToUnicode, поэтому передаём также пары глифов и кодов символов.
  await expect(tab.locator('#got')).toContainText(/DejaVu.*\.ttf \d{3,} https?:\/\/\S+ map:\d{3,}/)
})

test('the button is disabled in browser-only mode', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /подробнее/ }).click()
  await page.getByLabel(/Только в браузере/).check()
  await page.keyboard.press('Escape')
  await openFixture(page, 'structure.pdf')
  await page.getByRole('tab', { name: 'Структура' }).click()
  await page.getByRole('tab', { name: /Шрифты/ }).click()
  await expect(page.getByRole('button', { name: /Открыть в fontutil/ }).first()).toBeDisabled()
})
