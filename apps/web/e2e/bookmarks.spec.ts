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
  await input.fill('Черновик')
  await input.press('Escape')
  await expect(input).toHaveValue('Страница 3')
  await input.fill('   ')
  await input.blur()
  await expect(input).toHaveValue('Страница 3')
  await input.fill('  Реквизиты  ')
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

test('links on a page behave like in a reader: no frame on hover, pointer cursor, click follows, text stays selectable', async ({ page, context }) => {
  await openFixture(page, 'structure.pdf')
  const current = page.getByLabel('Page number')
  const pageEl = page.locator('.viewer .page[data-page="0"]')
  const internal = pageEl.getByRole('button', { name: 'Link to page 2' })
  // В образце ссылки расположены внизу страницы.
  await internal.scrollIntoViewIfNeeded()
  const box = (await internal.boundingBox())!
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2]

  // При наведении меняется только курсор, текст остаётся видимым.
  await page.mouse.move(cx, cy)
  await expect(pageEl).toHaveCSS('cursor', 'pointer')
  await expect(internal).toHaveCSS('outline-style', 'none')
  await expect(internal).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await page.mouse.move(box.x - 40, box.y - 40)
  await expect(pageEl).not.toHaveCSS('cursor', 'pointer')

  // Щелчок открывает ссылку, «Назад» возвращает на прежнее место.
  await page.mouse.click(cx, cy)
  await expect(current).toHaveValue('2')
  await page.getByRole('button', { name: /^Вернуться \(история/ }).click()
  await expect(current).toHaveValue('1')
  await internal.scrollIntoViewIfNeeded()
  expect((await internal.boundingBox())!.y).toBeCloseTo(box.y, -1)

  // Протягивание по строке URL выделяет текст без перехода по ссылке.
  const external = pageEl.getByRole('link', { name: 'https://pdfutil.example' })
  const eb = (await external.boundingBox())!
  const ey = eb.y + eb.height / 2
  await page.mouse.move(eb.x + 1, ey)
  await page.mouse.down()
  await page.mouse.move(eb.x + eb.width * 0.6, ey, { steps: 5 })
  await page.mouse.up()
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toContain('pdfutil')
  expect(context.pages()).toHaveLength(1)

  // Обычный щелчок открывает внешнюю ссылку в новой вкладке без доступа к opener.
  await expect(external).toHaveAttribute('rel', /noopener/)
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  await context.route('https://pdfutil.example/**', (r) => r.fulfill({ body: 'ok' }))
  const popup = context.waitForEvent('page')
  await page.mouse.click(eb.x + eb.width / 2, eb.y + eb.height / 2)
  expect((await popup).url()).toContain('pdfutil.example')
})
