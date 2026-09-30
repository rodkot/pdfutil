import { expect, test } from '@playwright/test'
import { openFixture } from './helpers'

/**
 * Word рисует белые прямоугольники под полями. На прозрачном растре сглаженные края серели, когда
 * предумноженный альфа-канал читался как обычный. На непрозрачном растре тёмным должен оставаться
 * только текст.
 */
test('white fills under text leave no grey frames on the page raster', async ({ page }) => {
  await openFixture(page, 'shaded.pdf')
  const canvas = page.locator('.viewer .page[data-page="0"] canvas')
  await expect.poll(() => canvas.evaluate((c) => (c as HTMLCanvasElement).width)).toBeGreaterThan(0)
  await page.waitForTimeout(500)
  const dark = await canvas.evaluate((el) => {
    const c = el as HTMLCanvasElement
    const s = c.width / 595 // Пункты страницы → пиксели растра
    const g = c.getContext('2d')!
    const isDark = (x: number, y: number) => {
      const [r, gg, b, a] = g.getImageData(Math.round(x * s), Math.round(y * s), 1, 1).data
      return a > 0 && (r < 235 || gg < 235 || b < 235)
    }
    let n = 0
    for (let i = 0; i < 3; i++) {
      const y0 = 120 + i * 40 - 14 // Верхняя граница прямоугольника
      const y1 = 120 + i * 40 + 5 // Нижняя граница прямоугольника
      for (let x = 70; x <= 420; x += 2) if (isDark(x, y0) || isDark(x, y1)) n++
      for (let y = y0; y <= y1; y += 1) if (isDark(70, y) || isDark(420, y)) n++
    }
    return n
  })
  expect(dark).toBe(0)
  // Сам текст остаётся видимым.
  await expect(page.locator('.viewer .page[data-page="0"] .text-layer')).toContainText('09.04.01')
})
