import { expect, test } from '@playwright/test'
import { downloadPdf, openFixture } from './helpers'

// Первая загрузка ядра распознавания и языковых моделей занимает время.
test.setTimeout(180_000)

test('a scanned page gets a searchable, selectable text layer without leaving the browser', async ({ page }) => {
  await openFixture(page, 'scan.pdf')
  await expect(page.locator('.text-layer span')).toHaveCount(0)
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))

  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill('Распознать текст')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('в браузере')
  await expect(dialog.getByLabel('Языки')).toHaveValue('rus_eng')
  await dialog.getByRole('button', { name: 'Применить' }).click()

  await expect(dialog.getByRole('status')).toContainText('Распознано страниц: 1 из 1', { timeout: 150_000 })
  const items = dialog.getByRole('list', { name: 'Результаты проверки' }).getByRole('listitem')
  // Образец ровный, поэтому в отчёте нет строки о выравнивании.
  await expect(items.filter({ hasText: 'Выровнен наклон' })).toHaveCount(0)
  await expect(items.filter({ hasText: /Стр\. 1: слов \d+, уверенность \d+%/ })).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Готово' }).click()

  // Все ресурсы загружены с этого сайта без CDN, страница не передавалась через API.
  const origin = new URL(page.url()).origin + '/'
  expect(requests.filter((u) => !u.startsWith(origin))).toEqual([])
  expect(requests).toEqual(expect.arrayContaining([
    origin + 'tessdata/rus.traineddata.gz',
    origin + 'tessdata/eng.traineddata.gz',
  ]))
  expect(requests.filter((u) => u.includes('/api/'))).toEqual([])

  // В просмотрщике появился текстовый слой, слова сохранены в файле.
  await expect.poll(async () => page.locator('.text-layer span').count()).toBeGreaterThanOrEqual(3)
  const doc = await downloadPdf(page)
  const text = doc.loadPage(0).toStructuredText('').asText()
  expect(text).toContain('приёмки')
  expect(text).toContain('12345')
  expect(text).toContain('Invoice')

  // Текстовый слой невидим. На растре остались почти исключительно белый фон и чёрные буквы скана.
  const px = doc.loadPage(0).toPixmap([1, 0, 0, 1, 0, 0], (await import('mupdf')).ColorSpace.DeviceRGB, false)
  const data = px.getPixels()
  let tinted = 0
  for (let i = 0; i < data.length; i += 3) if (Math.abs(data[i] - data[i + 1]) > 40 || Math.abs(data[i + 1] - data[i + 2]) > 40) tinted++
  expect(tinted).toBe(0)

  // При повторном запуске страница с текстом пропускается.
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill('Распознать текст')
  await page.keyboard.press('Enter')
  await dialog.getByRole('button', { name: 'Применить' }).click()
  await expect(dialog.getByRole('status')).toContainText('Распознано страниц: 0 из 1', { timeout: 60_000 })
  await expect(items.filter({ hasText: 'текст уже есть, пропущена' })).toHaveCount(1)
})
