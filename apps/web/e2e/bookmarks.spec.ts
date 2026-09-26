import { expect, test } from '@playwright/test'
import type * as mupdf from 'mupdf'
import { downloadPdf, openFixture } from './helpers'

const shape = (items: ReturnType<mupdf.Document['loadOutline']>): unknown => (items ?? []).map((o) => [o.title, o.page, ...(o.down?.length ? [shape(o.down)] : [])])

test('bookmarks are added, renamed, nested, retargeted and deleted; the file keeps them', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Оглавление' }).click()
  const outline = page.getByTestId('outline')
  await expect(outline.locator('li')).toHaveCount(4)

  // Откроем страницу 3 и добавим закладку.
  await page.getByRole('button', { name: 'Следующая страница' }).click()
  await page.getByRole('button', { name: 'Следующая страница' }).click()
  await expect(page.getByLabel('Page number')).toHaveValue('3')
  await page.getByRole('button', { name: 'Закладка на эту страницу' }).click()
  await expect(outline.locator('li')).toHaveCount(5)
  await expect(outline.locator('[data-outline-title="Страница 3"]')).toBeVisible()

  await page.getByRole('button', { name: 'Изменить' }).click()
  // Переименуем новую закладку.
  const input = outline.locator('[data-outline-title="Страница 3"] input')
  await input.fill('Реквизиты')
  await input.press('Enter')
  await expect(outline.locator('[data-outline-title="Реквизиты"]')).toBeVisible()
  // Вложим закладку в предыдущий узел «Глава 3. Подписи», затем перенесём «Срок» на верхний уровень.
  await page.getByRole('button', { name: 'Вложить в предыдущую: Реквизиты' }).click()
  await page.getByRole('button', { name: 'На уровень выше: Срок' }).click()
  // Перенаправим закладку «Срок» со второй страницы на текущую третью и удалим «Глава 1. Введение».
  await page.getByRole('button', { name: 'Вести на текущую страницу: Срок' }).click()
  await page.getByRole('button', { name: 'Удалить закладку: Глава 1. Введение' }).click()
  await page.getByRole('button', { name: 'Готово' }).click()

  const doc = await downloadPdf(page)
  expect(shape(doc.loadOutline())).toEqual([
    ['Глава 2. Условия', 1],
    ['Срок', 2],
    ['Глава 3. Подписи', 2, [['Реквизиты', 2]]],
  ])
  // Пять правок дают пять шагов отмены. Первая отмена возвращает первую главу.
  await page.keyboard.press('Control+z')
  await expect(outline.locator('[data-outline-title="Глава 1. Введение"]')).toBeVisible()
})

test('jumps are remembered: back and forward walk the history, Alt+arrows too', async ({ page }) => {
  await openFixture(page)
  const current = page.getByLabel('Page number')
  const back = page.getByRole('button', { name: /^Вернуться \(история/ })
  const forward = page.getByRole('button', { name: /^Вперёд \(история/ })
  await expect(back).toBeDisabled()
  await expect(forward).toBeDisabled()

  await page.getByRole('tab', { name: 'Оглавление' }).click()
  await page.getByRole('button', { name: 'Глава 3. Подписи' }).click()
  await expect(current).toHaveValue('3')
  await page.getByRole('button', { name: 'Глава 2. Условия' }).click()
  await expect(current).toHaveValue('2')
  await expect(back).toBeEnabled()

  await back.click()
  await expect(current).toHaveValue('3')
  await back.click()
  await expect(current).toHaveValue('1')
  await expect(back).toBeDisabled()
  await expect(forward).toBeEnabled()
  await forward.click()
  await expect(current).toHaveValue('3')
  await page.keyboard.press('Alt+ArrowRight')
  await expect(current).toHaveValue('2')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(current).toHaveValue('3')
  // Переход по новой ссылке после возврата сбрасывает историю переходов вперёд.
  await page.getByRole('button', { name: 'Глава 2. Условия' }).click()
  await expect(forward).toBeDisabled()
})

test('links drawn on a page are clickable: internal ones jump (and Back returns), external ones open in a new tab', async ({ page }) => {
  await openFixture(page, 'structure.pdf')
  const current = page.getByLabel('Page number')
  const internal = page.locator('.viewer .page[data-page="0"]').getByRole('button', { name: 'Link to page 2' })
  await expect(internal).toBeVisible()
  await internal.click()
  await expect(current).toHaveValue('2')
  await page.getByRole('button', { name: /^Вернуться \(история/ }).click()
  await expect(current).toHaveValue('1')
  const external = page.locator('.viewer .page[data-page="0"]').getByRole('link', { name: 'https://pdfutil.example' })
  await expect(external).toHaveAttribute('href', 'https://pdfutil.example')
  await expect(external).toHaveAttribute('target', '_blank')
  await expect(external).toHaveAttribute('rel', /noopener/)
})
