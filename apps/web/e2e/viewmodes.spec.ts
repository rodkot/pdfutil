import { expect, test } from '@playwright/test'
import { openFixture } from './helpers'

test('two-page layouts put pages side by side', async ({ page }) => {
  await openFixture(page, 'structure.pdf')
  await page.getByLabel('Расположение страниц').selectOption('spread')
  const [a, b] = [page.locator('.viewer .page[data-page="0"]'), page.locator('.viewer .page[data-page="1"]')]
  await expect(b).toBeVisible()
  const [ba, bb] = [(await a.boundingBox())!, (await b.boundingBox())!]
  expect(Math.abs(ba.y - bb.y)).toBeLessThan(2)
  expect(bb.x).toBeGreaterThan(ba.x + ba.width - 1)
  // В режиме книги обложка отображается отдельно.
  await page.getByLabel('Расположение страниц').selectOption('book')
  await expect.poll(async () => (await b.boundingBox())!.y).toBeGreaterThan((await a.boundingBox())!.y + 100)
  // Выбор сохраняется после перезагрузки.
  await page.reload()
  await page.getByRole('button', { name: 'structure.pdf' }).click()
  await expect(page.getByLabel('Расположение страниц')).toHaveValue('book')
})

test('night mode darkens pages', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('button', { name: 'Ночной режим' }).click()
  await expect(page.locator('.viewer')).toHaveClass(/night/)
  const filter = await page.locator('.viewer .page canvas').first().evaluate((c) => getComputedStyle(c).filter)
  expect(filter).toContain('invert')
})

test('presentation shows one page at a time and returns to it', async ({ page }) => {
  await openFixture(page, 'structure.pdf')
  await page.keyboard.press('F5')
  const slide = page.getByRole('dialog', { name: 'Презентация' })
  await expect(slide).toBeVisible()
  await expect(slide.locator('canvas')).toHaveAttribute('data-slide', '0')
  await page.keyboard.press('ArrowRight')
  await expect(slide.locator('canvas')).toHaveAttribute('data-slide', '1')
  await expect(slide).toContainText('2 / 2')
  await page.keyboard.press('ArrowRight') // Остаётся на последней странице.
  await expect(slide.locator('canvas')).toHaveAttribute('data-slide', '1')
  await page.keyboard.press('Escape')
  await expect(slide).toBeHidden()
  await expect(page.getByLabel('Page number')).toHaveValue('2')
})
