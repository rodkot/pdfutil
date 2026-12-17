import { expect, test } from '@playwright/test'
import { downloadPdf, openFixture, pagePoint } from './helpers'

const block = (page: import('@playwright/test').Page, text: string) => page.locator(`[data-block="${text}"]`)
const editor = (page: import('@playwright/test').Page) => page.getByLabel('Текст', { exact: true })
const text = async (page: import('@playwright/test').Page, i = 0) => (await downloadPdf(page)).loadPage(i).toStructuredText('').asText()

test.beforeEach(async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Редактирование' }).click()
})

test('edit a paragraph in place, keeping the embedded font when possible', async ({ page }) => {
  await block(page, 'Hello world. Это тестовый документ PDFUtil.').click()
  await expect(editor(page)).toBeFocused()
  await expect(editor(page)).toHaveValue('Hello world. Это тестовый документ PDFUtil.')
  await editor(page).fill('Это документ.') // Все глифы есть в подмножестве шрифта.
  await expect(page.getByRole('combobox', { name: 'Шрифт' })).toHaveValue(/DejaVu/)
  await expect(page.getByText(/будет использован/)).toHaveCount(0)
  await editor(page).press('Enter') // В однострочном поле Enter применяет изменения.
  await expect(block(page, 'Это документ.')).toHaveCount(1)
  const t = await text(page)
  expect(t).toContain('Это документ.')
  expect(t).not.toContain('Hello world')
  expect(t).toContain('Первая страница.')
})

test('warns about a substituted font, changes style, and undo restores the original', async ({ page }) => {
  await block(page, 'Первая страница.').click()
  await editor(page).fill('Щука — первая!')
  await expect(page.getByText(/нет символов .*Щ.* будет использован Helvetica/)).toBeVisible()
  await page.getByRole('combobox', { name: 'Шрифт' }).selectOption('Times-Bold')
  await page.getByLabel('Кегль').fill('16')
  await expect(editor(page)).toHaveCSS('font-weight', '700')
  await expect(editor(page)).toHaveCSS('font-family', /Times New Roman/)
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(block(page, 'Щука — первая!')).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(block(page, 'Первая страница.')).toHaveCount(1)
  await page.keyboard.press('Control+Shift+Z')
  const doc = await downloadPdf(page)
  const fonts: string[] = []
  doc.loadPage(0).toStructuredText('').walk({ onChar: (c, _o, f, size) => c === 'Щ' && fonts.push(`${f.getName()}@${Math.round(size)}`) })
  expect(fonts[0]).toMatch(/Times.*Bold@16|Bold.*@16/)
})

test('Esc cancels; clicking elsewhere applies', async ({ page }) => {
  await block(page, 'Первая страница.').click()
  await editor(page).fill('Не сохранится')
  await editor(page).press('Escape')
  await expect(editor(page)).toHaveCount(0)
  await expect(block(page, 'Первая страница.')).toHaveCount(1)

  await block(page, 'Первая страница.').click()
  await editor(page).fill('Сохранится')
  const [x, y] = await pagePoint(page, 0, 400, 400)
  await page.mouse.click(x, y)
  await expect(block(page, 'Сохранится')).toHaveCount(1)
})

test('add new text by clicking on the page', async ({ page }) => {
  await page.getByRole('button', { name: 'Добавить текст' }).click()
  await page.getByRole('combobox', { name: 'Шрифт' }).selectOption('Courier')
  const [x, y] = await pagePoint(page, 0, 100, 300)
  await page.mouse.click(x, y)
  await editor(page).fill('Новая строка')
  await editor(page).press('Enter')
  await page.getByRole('button', { name: 'Правка текста' }).click()
  await expect(block(page, 'Новая строка')).toHaveCount(1)
  expect(await text(page)).toContain('Новая строка')
})

test('find and replace across the document as one undo step', async ({ page }) => {
  await page.getByRole('button', { name: 'Найти и заменить' }).click()
  await page.getByLabel('Найти').fill('договор')
  await page.getByLabel('Заменить на').fill('контракт')
  await expect(page.getByRole('button', { name: 'Заменить все (2)' })).toBeEnabled()
  await page.getByRole('button', { name: 'Заменить все (2)' }).click()
  await expect(page.getByText('Заменено: 2')).toBeVisible()
  const t = await text(page, 1)
  expect(t).toContain('поиска: контракт.')
  expect(t).toContain('действия контракта')
  await page.keyboard.press('Control+z')
  expect(await text(page, 1)).toContain('поиска: договор.')
})
