import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = (name: string) => fileURLToPath(new URL(`../../../tests/fixtures/${name}`, import.meta.url))

async function startCompare(page: Page) {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser', { timeout: 10_000 })
  await page.getByRole('button', { name: /Сравнить два PDF/ }).click()
  await (await chooser).setFiles([fixture('compare_a.pdf'), fixture('compare_b.pdf')])
  await expect(page.getByRole('heading', { name: 'Сравнение PDF' })).toBeVisible()
  await expect(page.getByLabel('Исходный (A)')).toHaveValue(/.+/)
  await page.getByRole('button', { name: 'Сравнить', exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Изменения' })).toBeVisible()
}

const panel = (page: Page) => page.getByRole('complementary', { name: 'Изменения' })

test('finds text, formatting and graphics changes between two revisions', async ({ page }) => {
  await startCompare(page)
  await expect(panel(page).getByRole('heading')).toContainText('5')
  for (const chip of ['Изменено 1', 'Добавлено 2', 'Оформление 1', 'Графика 1']) {
    await expect(panel(page).getByRole('button', { name: chip })).toBeVisible()
  }
  await expect(panel(page).getByText('Доставка оплачивается покупателем.')).toBeVisible()
  await expect(panel(page).getByText('12 → 14 pt')).toBeVisible()
  // На стороне A напротив вставленной страницы приложения оставляем пустое место.
  await expect(page.getByText('Страница добавлена в B')).toBeVisible()
  // Все изменения видны на страницах.
  await expect(page.locator('.mark-replace')).toHaveCount(2)
})

test('navigates changes with the list and keyboard, and filters by kind', async ({ page }) => {
  await startCompare(page)
  const first = page.locator('.mark-active')
  await expect(first).toHaveCount(2) // Текущее изменение обведено с обеих сторон.
  await page.keyboard.press('n')
  await page.keyboard.press('n')
  await expect(panel(page).locator('li button.bg-\\[var\\(--hover\\)\\]')).toHaveCount(1)

  await panel(page).getByRole('button', { name: /Добавлено 2/ }).click() // Скроем вставки.
  await expect(panel(page).getByText('Доставка оплачивается покупателем.')).toHaveCount(0)
  await expect(page.locator('.mark-insert')).toHaveCount(0)
})

test('overlay mode and report export', async ({ page }) => {
  await startCompare(page)
  await page.getByRole('tab', { name: 'Наложение' }).click()
  await expect(page.getByText('A · 1 ↔ B · 1')).toBeVisible()
  await page.getByLabel('Разница').check()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Отчёт' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('compare-compare_a-compare_b.html')
  const html = (await (await file.createReadStream()).toArray()).join('')
  expect(html).toContain('Отчёт о сравнении')
  expect(html).toContain('<del>10</del>')
})

test('marks the result stale after an edit and recomputes', async ({ page }) => {
  await startCompare(page)
  // Изменим документ B в активной вкладке в режиме страниц и вернёмся.
  await page.getByRole('tab', { name: 'Страницы' }).click()
  await page.locator('[draggable=true]').nth(1).click()
  await page.keyboard.press('Delete')
  await page.getByRole('tab', { name: 'Сравнение' }).click()
  await expect(page.getByText('Документы изменились после сравнения.')).toBeVisible()
  await page.getByRole('button', { name: 'Пересчитать' }).click()
  await expect(page.getByText('Страница добавлена в B')).toHaveCount(0)
})

test('identical documents', async ({ page }) => {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Перетащите PDF/ }).click()
  await (await chooser).setFiles(fixture('sample.pdf'))
  await expect(page.locator('.viewer .page').first()).toBeVisible()
  const chooser2 = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Открыть', exact: true }).click()
  await (await chooser2).setFiles(fixture('sample.pdf'))
  await page.getByRole('tab', { name: 'Сравнение' }).click()
  await page.getByRole('button', { name: 'Сравнить', exact: true }).click()
  await expect(page.getByText('Документы совпадают')).toBeVisible()
})
