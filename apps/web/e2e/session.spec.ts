import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import * as mupdf from 'mupdf'

const fixture = (name: string) => fileURLToPath(new URL(`../../../tests/fixtures/${name}`, import.meta.url))

async function openFixture(page: Page, name = 'sample.pdf') {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Перетащите PDF/ }).click()
  await (await chooser).setFiles(fixture(name))
  await expect(page.locator('.viewer .page').first()).toBeVisible()
}

const firstPageText = (page: Page) => page.locator('.viewer .page[data-page="0"] .text-layer')

test('documents and their edit history survive a reload of the tab', async ({ page }) => {
  await openFixture(page)
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill('обратн')
  await page.keyboard.press('Enter')
  await expect(firstPageText(page)).toContainText('Глава 3')

  await page.reload()
  await expect(page.getByRole('button', { name: 'sample.pdf' })).toBeVisible()
  await expect(firstPageText(page)).toContainText('Глава 3')
  // История также восстановлена. Отмена возвращает исходный порядок.
  await page.getByRole('button', { name: 'Отменить' }).click()
  await expect(firstPageText(page)).toContainText('Глава 1')
})

test('closing a document removes it from the session', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('button', { name: 'Закрыть' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: /Перетащите PDF/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'sample.pdf' })).toHaveCount(0)
})

test('another tab does not see this tab’s documents', async ({ page, context }) => {
  await openFixture(page)
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByRole('button', { name: /Перетащите PDF/ })).toBeVisible()
  await expect(other.getByRole('button', { name: 'sample.pdf' })).toHaveCount(0)
})

test('a locked document asks for the password again after reload and keeps its edits', async ({ page }) => {
  const src = mupdf.Document.openDocument(readFileSync(fixture('sample.pdf')), 'application/pdf').asPDF()!
  const locked = src.saveToBuffer('encrypt=aes-256,user-password=1234,owner-password=o').asUint8Array()
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Перетащите PDF/ }).click()
  await (await chooser).setFiles({ name: 'sample-protected.pdf', mimeType: 'application/pdf', buffer: Buffer.from(locked) })
  await page.getByPlaceholder('Пароль').fill('1234')
  await page.locator('form').getByRole('button', { name: 'Открыть' }).click()
  await expect(page.locator('.viewer .page').first()).toBeVisible()
  await page.getByRole('tab', { name: 'Страницы' }).click()
  await page.locator('[draggable=true]').first().click()
  await page.keyboard.press('Delete')
  await expect(page.locator('[draggable=true]')).toHaveCount(2)

  await page.reload()
  await page.getByRole('button', { name: 'sample-protected.pdf' }).click()
  await page.getByPlaceholder('Пароль').fill('1234')
  await page.locator('form').getByRole('button', { name: 'Открыть' }).click()
  await page.getByRole('tab', { name: 'Страницы' }).click()
  await expect(page.locator('[draggable=true]')).toHaveCount(2)
})

test('Markdown input never enters shared preferences, including legacy settings', async ({ page, context }) => {
  await page.goto('/')
  const key = 'pdfutil.ctool.fromHtml'
  await page.evaluate((key) => {
    localStorage.setItem('pdfutil.privacy', JSON.stringify({ persist: false }))
    localStorage.setItem(key, JSON.stringify({ markdown: 'old private text', size: 13 }))
  }, key)
  await page.reload()
  await expect(page.getByRole('button', { name: /Перетащите PDF/ })).toBeVisible()
  const settings = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key)
  expect(await settings()).toEqual({ size: 13 })
  const openTool = async (p: Page) => {
    await p.keyboard.press('Control+k')
    await p.getByPlaceholder('Найти инструмент…').last().fill('HTML / Markdown → PDF')
    await p.keyboard.press('Enter')
    return p.getByLabel('Или вставьте текст в Markdown')
  }
  const input = await openTool(page)
  await expect(input).toHaveValue('')
  await input.fill('new private text')
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByRole('button', { name: 'markdown.pdf' })).toBeVisible()
  await expect(page.getByRole('dialog')).toBeHidden()
  expect(await settings()).not.toHaveProperty('markdown')
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByRole('button', { name: /Перетащите PDF/ })).toBeVisible()
  await expect(await openTool(other)).toHaveValue('')
})
