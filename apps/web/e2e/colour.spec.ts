import { expect, test } from '@playwright/test'
import { openFixture } from './helpers'

test('the Colour tab lists ICC profiles, the output intent and spot colours', async ({ page }) => {
  await openFixture(page, 'color.pdf')
  await page.getByRole('tab', { name: 'Структура' }).click()
  await page.getByRole('tab', { name: 'Цвет' }).click()
  const tab = page.getByTestId('colour-tab')
  const profile = tab.locator('[data-icc]').first()
  await expect(profile).toContainText('Adobe RGB')
  await expect(profile).toContainText('Output Intent')
  if ((await profile.getAttribute('open')) === null) await profile.locator('summary').click()
  await expect(profile).toContainText('дисплей')
  await expect(profile).toContainText('RGB → XYZ')
  await expect(profile).toContainText('матрица и кривые')
  await expect(tab.locator('[data-output-intent="GTS_PDFA1"]')).toContainText('AdobeRGB1998')
  await expect(tab).toContainText('PANTONE 300 C')
  await expect(tab).toContainText('DeviceCMYK')
  const download = page.waitForEvent('download')
  await profile.getByRole('button', { name: 'Скачать .icc' }).click()
  const d = await download
  expect(d.suggestedFilename()).toMatch(/\.icc$/)
  const bytes = Buffer.concat(await (await d.createReadStream()).toArray())
  expect(bytes.subarray(36, 40).toString()).toBe('acsp')
})

test('a document without profiles says so', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Структура' }).click()
  await page.getByRole('tab', { name: 'Цвет' }).click()
  await expect(page.getByTestId('colour-tab')).toContainText('нет встроенных ICC-профилей')
})
