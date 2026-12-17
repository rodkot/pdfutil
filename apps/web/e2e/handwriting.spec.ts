import { expect, test } from '@playwright/test'
import { downloadPdf, drag, openFixture } from './helpers'

test.use({ viewport: { width: 1280, height: 1000 } })

test('draw a signature on the pad and place it on the page', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Аннотации' }).click()
  await expect(page.locator('.viewer .page[data-page="0"]')).toBeVisible()
  const pad = page.getByRole('dialog', { name: 'Нарисуйте подпись' })
  await page.keyboard.press('g')
  await expect(pad).toBeVisible()
  await pad.getByRole('button', { name: 'Отмена' }).click()
  await expect(pad).toBeHidden()
  await expect(page.getByRole('button', { name: 'Подпись от руки' })).toHaveAttribute('aria-pressed', 'false')

  await page.getByRole('button', { name: 'Подпись от руки' }).click()
  await expect(pad).toBeVisible()
  const done = pad.getByRole('button', { name: 'Готово' })
  await expect(done).toBeDisabled()

  const area = (await pad.getByLabel('Поле для подписи').boundingBox())!
  await page.mouse.move(area.x + 40, area.y + area.height * 0.7)
  await page.mouse.down()
  for (const [fx, fy] of [[0.2, 0.3], [0.35, 0.7], [0.5, 0.3], [0.7, 0.6]]) await page.mouse.move(area.x + area.width * fx, area.y + area.height * fy, { steps: 5 })
  await page.mouse.up()
  await done.click()
  await expect(pad).toBeHidden()
  await expect(page.getByRole('button', { name: 'Подпись от руки' })).toHaveAttribute('aria-pressed', 'true')

  await drag(page, 0, [350, 650], [520, 710])
  const doc = await downloadPdf(page)
  const ink = doc.loadPage(0).getAnnotations().filter((a) => a.getType() === 'Ink')
  expect(ink).toHaveLength(1)
  const [x0, y0, x1, y1] = ink[0].getBounds()
  expect(x0).toBeGreaterThanOrEqual(340)
  expect(x1).toBeLessThanOrEqual(530)
  expect(y0).toBeGreaterThanOrEqual(640)
  expect(y1).toBeLessThanOrEqual(720)
})
