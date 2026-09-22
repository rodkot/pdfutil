import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = (name: string) => fileURLToPath(new URL(`../../../tests/fixtures/${name}`, import.meta.url))

async function openStructure(page: Page) {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Перетащите PDF/ }).click()
  await (await chooser).setFiles(fixture('structure.pdf'))
  await expect(page.locator('.viewer .page').first()).toBeVisible()
  await page.getByRole('tab', { name: 'Структура' }).click()
  // Первой открывается вкладка «На странице». Здесь проверяем вкладки всего документа.
  await page.getByRole('tab', { name: /Документ/ }).click()
  await expect(page.getByRole('tab', { name: /Документ/ })).toHaveAttribute('aria-selected', 'true')
}

test('document tab shows properties, layers, attachments and scripts', async ({ page }) => {
  await openStructure(page)
  await expect(page.getByText('Структура', { exact: true }).last()).toBeVisible() // Заголовок из словаря Info
  await expect(page.getByText('Водяной знак')).toBeVisible()
  await expect(page.getByText('readme.txt')).toBeVisible()
  await expect(page.getByText("app.alert('hi')")).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать readme.txt' }).click()
  const text = (await (await (await download).createReadStream()).toArray()).join('')
  expect(text).toBe('Вложение')
})

test('fonts tab tells embedded from non-embedded fonts and downloads the program', async ({ page }) => {
  await openStructure(page)
  await page.getByRole('tab', { name: /Шрифты/ }).click()
  const dejavu = page.getByRole('row', { name: /DejaVu Sans/ })
  await expect(dejavu).toContainText('подмножество')
  await expect(dejavu).toContainText('TrueType')
  await expect(dejavu).toContainText('Identity-H')
  await expect(page.getByRole('row', { name: /^.*Helvetica.*WinAnsiEncoding/ }).first()).toContainText('стандартный')

  const download = page.waitForEvent('download')
  await dejavu.getByRole('button', { name: /Скачать шрифт/ }).click()
  expect((await download).suggestedFilename()).toMatch(/^DejaVu.*\.ttf$/)
})

test('fields tab lists text field parameters and shows a field on the page', async ({ page }) => {
  await openStructure(page)
  await page.getByRole('tab', { name: /Поля форм/ }).click()
  const row = page.getByRole('row', { name: /full_name/ })
  await expect(row).toContainText('Текст')
  await expect(row).toContainText('Иван Петров')
  await expect(row).toContainText('11 pt')
  await expect(row).toContainText('обязательное')
  await expect(row).toContainText('max 40')
  await expect(page.getByRole('row', { name: /comment/ })).toContainText('авторазмер')
  await expect(page.getByRole('row', { name: /comment/ })).toContainText('многострочное')
  await expect(page.getByRole('row', { name: /delivery/ })).toContainText('Переключатель')

  await row.click() // Развернуть
  await expect(page.getByText('Фамилия и имя')).toBeVisible()
  await page.getByRole('button', { name: 'Показать на странице full_name' }).click()
  await expect(page.locator('.viewer .hl-active')).toBeVisible()
})

test('object browser walks from the trailer to page content', async ({ page }) => {
  await openStructure(page)
  await page.getByRole('tab', { name: /Объекты/ }).click()
  await page.getByRole('row', { name: /\/Root/ }).click()
  await expect(page.getByText(/\/Catalog/).first()).toBeVisible()
  await page.getByRole('row', { name: /\/Pages/ }).click()
  await page.getByRole('row', { name: /\/Kids/ }).click()
  await page.getByRole('row', { name: /\[0\]/ }).click()
  await page.getByRole('row', { name: /\/Contents/ }).click()
  // PyMuPDF добавляет поток на каждую правку, поэтому /Contents содержит массив потоков.
  await page.getByRole('row', { name: /\[0\].*stream/ }).click()
  await expect(page.getByText('Раскодированный:')).toBeVisible()
  await page.getByRole('button', { name: /Назад/ }).click()
  await page.getByRole('row', { name: /\[1\].*stream/ }).click()
  await expect(page.locator('pre.code')).toContainText('Tf')
})
