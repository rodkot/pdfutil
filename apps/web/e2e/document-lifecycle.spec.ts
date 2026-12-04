import { expect, test, type Page } from '@playwright/test'
import { fixture, openFixture } from './helpers'

async function openAnother(page: Page, name: string) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Открыть', exact: true }).click()
  await (await chooser).setFiles(fixture(name))
  await expect(page.getByRole('navigation', { name: 'Documents' }).getByRole('button', { name, exact: true })).toBeVisible()
}

test('closing the active file does not transfer selected pages to the next file', async ({ page }) => {
  await openFixture(page, 'structure.pdf')
  await openAnother(page, 'sample.pdf')
  await page.getByRole('tab', { name: 'Страницы', exact: true }).click()
  await page.locator('[draggable=true]').nth(2).click()
  await expect(page.getByText('Выбрано: 1', { exact: true })).toBeVisible()
  const tabs = page.getByRole('navigation', { name: 'Documents' })
  await tabs.locator('div').filter({ has: page.getByRole('button', { name: 'sample.pdf', exact: true }) })
    .getByRole('button', { name: 'Закрыть', exact: true }).click()
  await expect(page.getByText('Выбрано: 0', { exact: true })).toBeVisible()
  await expect(page.locator('[draggable=true]')).toHaveCount(2)
})

test('search highlights do not carry over when the search panel is hidden', async ({ page }) => {
  await openFixture(page, 'sample.pdf')
  await page.keyboard.press('Control+f')
  await page.getByPlaceholder('Поиск в документе').fill('ДОГОВОР')
  await expect(page.locator('.hl').first()).toBeVisible()
  await page.getByRole('tab', { name: 'Миниатюры', exact: true }).click()
  await openAnother(page, 'structure.pdf')
  await expect(page.locator('.hl')).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Documents' }).getByRole('button', { name: 'sample.pdf', exact: true }).click()
  await page.keyboard.press('Control+f')
  await expect(page.getByPlaceholder('Поиск в документе')).toHaveValue('ДОГОВОР')
  await expect(page.locator('.hl').first()).toBeVisible()
})

test('a replacement edit remains unsaved after undoing a downloaded revision and reloading', async ({ page }) => {
  await openFixture(page, 'sample.pdf')
  const tab = page.getByRole('navigation', { name: 'Documents' }).getByRole('button', { name: /sample.pdf/ })
  await page.keyboard.press('r')
  await expect(tab).toContainText('●')
  const download = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  await download
  await expect(tab).not.toContainText('●')
  await page.keyboard.press('Control+z')
  await expect(tab).toContainText('●')
  await page.keyboard.press('Shift+r')
  await expect(page.getByRole('button', { name: 'Повторить', exact: true })).toBeDisabled()
  await expect(tab).toContainText('●')
  await page.reload()
  await expect(tab).toBeVisible()
  await expect(tab).toContainText('●')
})
