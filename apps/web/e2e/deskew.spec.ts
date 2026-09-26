import { expect, test } from '@playwright/test'
import * as mupdf from 'mupdf'
import { estimateSkew } from '../src/engine/deskew'
import { downloadPdf, openFixture } from './helpers'

/** Угол наклона, который определил алгоритм приложения на сером растре. */
function skewOf(doc: mupdf.PDFDocument, index: number): number {
  const page = doc.loadPage(index)
  const px = page.toPixmap(mupdf.Matrix.scale(1.4, 1.4), mupdf.ColorSpace.DeviceGray, false)
  const est = estimateSkew({ width: px.getWidth(), height: px.getHeight(), data: new Uint8Array(px.getPixels()) }, 10)
  expect(est.confidence).toBeGreaterThan(0.1)
  return -est.angle
}

test('skewed scan pages are straightened in the browser; a straight page is left alone; undo restores', async ({ page }) => {
  await openFixture(page, 'skewed.pdf')
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill('Выровнять скан')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('в браузере')
  await expect(dialog.getByLabel('Искать наклон до, °')).toHaveValue('10')
  await dialog.getByRole('button', { name: 'Применить' }).click()

  await expect(dialog.getByRole('status')).toContainText('Выровнено страниц: 2 из 3')
  const items = dialog.getByRole('list', { name: 'Результаты проверки' }).getByRole('listitem')
  await expect(items).toHaveCount(3)
  await expect(items.nth(0)).toContainText(/Стр\. 1: наклон [−-]?2\.[3-6]\d°, выровнена/)
  await expect(items.nth(1)).toContainText(/Стр\. 2: наклон [−-]?1\.[3-6]\d°, выровнена/)
  await expect(items.nth(2)).toContainText(/Стр\. 3: наклон [−-]?0\.[01]\d°, без изменений/)
  await dialog.getByRole('button', { name: 'Готово' }).click()

  const fixed = await downloadPdf(page)
  expect(fixed.countPages()).toBe(3)
  for (let i = 0; i < 3; i++) expect(Math.abs(skewOf(fixed, i)), `page ${i + 1}`).toBeLessThan(0.3)
  // Поворачивается только содержимое, размеры страницы и изображение скана сохраняются.
  const [w, h] = [fixed.loadPage(0).getBounds()[2], fixed.loadPage(0).getBounds()[3]]
  expect(Math.round(w)).toBe(595)
  expect(Math.round(h)).toBe(842)

  await page.keyboard.press('Control+z')
  const back = await downloadPdf(page)
  expect(Math.abs(skewOf(back, 0))).toBeGreaterThan(2)
})
