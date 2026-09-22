import { expect, test } from '@playwright/test'
import { downloadPdf, drag, openFixture, pagePoint } from './helpers'

const panel = (page: import('@playwright/test').Page) => page.getByRole('complementary', { name: 'Комментарии' })

test.beforeEach(async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Аннотации' }).click()
  const author = panel(page).getByPlaceholder('Ваше имя')
  await author.fill('Рецензент')
  await author.blur() // При вводе текста горячие клавиши инструментов отключены.
})

test('highlight text, comment on it, reply, and keep it in the saved PDF', async ({ page }) => {
  await page.keyboard.press('h')
  await expect(page.getByRole('button', { name: 'Выделение' })).toHaveAttribute('aria-pressed', 'true')
  await drag(page, 0, [72, 103], [260, 106])
  const thread = panel(page).locator('[data-thread]').first()
  await expect(thread).toContainText('Hello world')
  await expect(thread).toContainText('Рецензент')

  await thread.getByLabel('Комментарий').fill('Проверить формулировку')
  await thread.getByLabel('Комментарий').blur()
  await thread.getByLabel('Ответить').first().fill('Согласен')
  await thread.getByLabel('Ответить').first().press('Enter')
  await expect(thread).toContainText('Согласен')

  const doc = await downloadPdf(page)
  const annots = doc.loadPage(0).getAnnotations()
  const hl = annots.find((a) => a.getType() === 'Highlight')!
  expect(hl.getContents()).toBe('Проверить формулировку')
  expect(hl.getAuthor()).toBe('Рецензент')
  const reply = annots.find((a) => !a.getObject().get('IRT').isNull())!
  expect(reply.getContents()).toBe('Согласен')
})

test('draw shapes, move and resize one, delete another, undo', async ({ page }) => {
  await page.getByRole('button', { name: 'Прямоугольник' }).click()
  await drag(page, 0, [300, 300], [400, 360])
  await page.getByRole('button', { name: 'Эллипс' }).click()
  await drag(page, 0, [100, 400], [180, 460])
  await expect(page.locator('.annot-hit')).toHaveCount(2)

  // Перетащим прямоугольник инструментом выделения.
  await page.keyboard.press('v')
  const rect = page.locator('[data-kind="square"]')
  await drag(page, 0, [350, 330], [350, 430])
  await expect.poll(async () => (await rect.boundingBox())!.y).toBeGreaterThan((await pagePoint(page, 0, 0, 380))[1])
  // Изменим размер за нижний правый маркер.
  const before = (await rect.boundingBox())!
  const handle = rect.locator('.annot-handle.h2')
  const hb = (await handle.boundingBox())!
  await page.mouse.move(hb.x + 4, hb.y + 4)
  await page.mouse.down()
  await page.mouse.move(hb.x + 60, hb.y + 40, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await rect.boundingBox())!.width).toBeGreaterThan(before.width + 30)

  // Delete должен удалить эллипс, оставив страницу на месте.
  await page.locator('[data-kind="circle"]').click()
  await page.keyboard.press('Delete')
  await expect(page.locator('.annot-hit')).toHaveCount(1)
  await expect(page.getByText('/ 3')).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(page.locator('.annot-hit')).toHaveCount(2)
})

test('text box: type in place; note, arrow, pen and stamp are created', async ({ page }) => {
  await page.keyboard.press('t')
  const [x, y] = await pagePoint(page, 0, 300, 300)
  await page.mouse.click(x, y)
  await page.getByLabel('text').fill('Внимание!')
  await page.getByLabel('text').press('Control+Enter')
  await expect(page.locator('[data-kind="freetext"]')).toHaveAttribute('title', 'Внимание!')

  await page.keyboard.press('n')
  const [nx, ny] = await pagePoint(page, 0, 520, 80)
  await page.mouse.click(nx, ny)
  // У новой заметки сразу открывается поле комментария.
  const comment = page.getByRole('complementary', { name: 'Комментарии' }).getByLabel('Комментарий')
  await expect(comment).toBeFocused()
  await comment.fill('Уточнить сроки')
  await comment.blur()
  await page.keyboard.press('a')
  // Остаёмся в видимой части страницы при стандартной высоте окна 720 пикселей.
  await drag(page, 0, [100, 380], [250, 420])
  await page.keyboard.press('p')
  await drag(page, 0, [100, 440], [200, 460])
  await page.getByRole('button', { name: 'Штамп' }).click()
  await page.getByRole('menuitem', { name: 'Черновик' }).click()
  const [sx, sy] = await pagePoint(page, 0, 350, 420)
  await page.mouse.click(sx, sy)

  for (const kind of ['freetext', 'note', 'arrow', 'ink', 'stamp']) await expect(page.locator(`[data-kind="${kind}"]`)).toHaveCount(1)
  const types = (await downloadPdf(page)).loadPage(0).getAnnotations().map((a) => a.getType()).sort()
  expect(types).toEqual(['FreeText', 'Ink', 'Line', 'Stamp', 'Text'])
})

test('annotations survive a reload of the tab', async ({ page }) => {
  await page.keyboard.press('q')
  await drag(page, 0, [300, 300], [400, 360])
  await expect(page.locator('[data-kind="square"]')).toHaveCount(1)
  await page.reload()
  await page.getByRole('tab', { name: 'Аннотации' }).click()
  await expect(page.locator('[data-kind="square"]')).toHaveCount(1)
})
