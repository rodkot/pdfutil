import { expect, test } from '@playwright/test'
import { downloadPdf, drag, openFixture } from './helpers'

test('comments travel to another copy through XFDF', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Аннотации' }).click()
  await expect(page.locator('.viewer .page[data-page="0"]')).toBeVisible()
  await page.keyboard.press('h')
  await drag(page, 0, [72, 103], [260, 106])
  const panel = page.getByRole('complementary', { name: 'Комментарии' })
  await expect(panel.locator('[data-thread]')).toHaveCount(1)

  const download = page.waitForEvent('download')
  await panel.getByRole('button', { name: 'Экспорт XFDF' }).click()
  const d = await download
  expect(d.suggestedFilename()).toBe('sample.xfdf')
  const xml = Buffer.concat(await (await d.createReadStream()).toArray())
  expect(xml.toString()).toContain('<highlight ')

  // При открытии новой копии файла комментарий появляется снова.
  await page.keyboard.press('Control+z')
  await expect(panel.locator('[data-thread]')).toHaveCount(0)
  const chooser = page.waitForEvent('filechooser')
  await panel.getByRole('button', { name: 'Импорт XFDF' }).click()
  await (await chooser).setFiles({ name: 'sample.xfdf', mimeType: 'application/xml', buffer: xml })
  await expect(panel.locator('[data-thread]')).toHaveCount(1)
  await expect(panel.locator('[data-thread]')).toContainText('Hello world')
  const doc = await downloadPdf(page)
  expect(doc.loadPage(0).getAnnotations().map((a) => a.getType())).toContain('Highlight')
})
