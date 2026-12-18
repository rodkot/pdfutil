import { expect, test, type Page } from '@playwright/test'
import { Document, Font, PDFDocument } from 'mupdf'

function revision(name: string, offset: number, scan: boolean, length: number) {
  const pdf = new PDFDocument()
  try {
    const font = pdf.addSimpleFont(new Font('Helvetica'))
    const pages = scan ? [Array.from({ length: 16 }, (_, i) =>
      (42 + i % 4 * 20 + offset) + ' ' + (90 + i * 34) + ' ' + (190 + i % 7 * 28) + ' 9 re f').join('\n')]
      : Array.from({ length }, (_, i) => 'BT /F1 18 Tf ' + (60 + (i === 0 || i === length - 1 ? offset : 0)) + ' 560 Td (Page ' + (i + 1) + ') Tj ET')
    for (const content of pages) pdf.insertPage(-1, pdf.addPage([0, 0, 500, 700], 0, { Font: { F1: font } }, content))
    return { name, mimeType: 'application/pdf', buffer: Buffer.from(pdf.saveToBuffer('').asUint8Array()) }
  } finally { pdf.destroy() }
}

async function open(page: Page, offset = 20, scan = false, length = 3) {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Сравнить два PDF/ }).click()
  await (await chooser).setFiles([revision('До.pdf', 0, scan, length), revision('После.pdf', offset, scan, length)])
  await expect(page.getByLabel('Исходный (A)')).toHaveValue(/.+/)
}

const compare = (page: Page) => page.getByRole('button', { name: 'Сравнить', exact: true }).click()
const tool = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('указывает соответствующую точку и увеличивает оба фрагмента, отключает стрелки', async ({ page }) => {
  await open(page)
  await compare(page)
  const row = page.locator('[data-row="0"]')
  await expect(row.locator('[data-movement]')).toHaveCount(2)
  await tool(page, 'Стрелки перемещения').click()
  await expect(row.locator('[data-movement]')).toHaveCount(0)
  await tool(page, 'Парный курсор').click()
  await tool(page, 'Двойная лупа').click()
  const papers = row.locator('canvas[data-paper]')
  await expect.poll(() => papers.evaluateAll((nodes) => nodes.every((n) => (n as HTMLCanvasElement).height > 150))).toBe(true)
  const a = (await papers.first().boundingBox())!, b = (await papers.last().boundingBox())!
  await page.mouse.move(a.x + a.width * 0.19, a.y + a.height * 0.19)
  await expect(row.locator('[data-crosshair]')).toHaveCount(2)
  const point = (await row.locator('[data-crosshair]').last().boundingBox())!
  expect(Math.abs(point.x + point.width / 2 - b.x - b.width * 0.19)).toBeLessThan(2)
  expect(Math.abs(point.y + point.height / 2 - b.y - b.height * 0.19)).toBeLessThan(2)
  const lenses = row.locator('[data-loupe]')
  await expect(lenses).toHaveCount(2)
  expect(await lenses.evaluateAll((nodes) => nodes.every((n) => {
    const c = n as HTMLCanvasElement
    return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((value, i) => i % 4 === 3 && value > 0)
  }))).toBe(true)
  await expect.poll(() => lenses.evaluateAll((nodes) => Math.min(...nodes.map((n) => Number((n as HTMLCanvasElement).dataset.sourceWidth))))).toBeGreaterThan(a.width * 2)
  await page.screenshot({ path: test.info().outputPath('pair.png') })
  await page.mouse.move(1, 1)
  await expect(lenses).toHaveCount(0)
})

test('допуск в миллиметрах подавляет небольшие сдвиги', async ({ page }) => {
  await open(page, 2)
  await page.getByLabel('Единицы допуска').selectOption('mm')
  await page.getByLabel('Допуск сдвига').fill('1')
  await compare(page)
  await expect(page.getByText('Документы совпадают')).toBeVisible()
  await tool(page, 'Другие файлы').click()
  await page.getByLabel('Единицы допуска').selectOption('pt')
  await page.getByLabel('Допуск сдвига').fill('1')
  await compare(page)
  await expect(tool(page, 'Вёрстка 2')).toBeVisible()
})

test('карта, изменённые страницы, группы, рецензии и выгрузка PDF работают вместе', async ({ page }) => {
  await open(page)
  await compare(page)
  const map = page.getByRole('navigation', { name: 'Карта изменений' })
  await expect(map.getByRole('button')).toHaveCount(2)
  await page.getByLabel('Только изменённые страницы').check()
  await expect(page.locator('[data-side="a"][data-page="1"]')).toHaveCount(0)
  await page.getByLabel('Группировать похожие').check()
  const group = page.locator('summary').filter({ hasText: '× 2' })
  await group.click()
  await expect(page.locator('[data-id="0"]')).toBeHidden()
  await group.click()
  await expect(page.locator('[data-id="0"]')).toBeVisible()
  await page.getByLabel('Статус проверки').selectOption('checked')
  await map.getByRole('button').last().click()
  await expect(page.locator('[data-side="b"][data-page="2"] .mark-active')).toBeInViewport()
  const status = page.getByLabel('Статус проверки')
  await expect(status).toHaveValue('pending')
  await status.selectOption('accepted')
  await page.getByLabel('Комментарий').fill('Поля согласованы <тест>')
  const download = page.waitForEvent('download')
  await tool(page, 'Скачать PDF').click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.pdf$/)
  await file.saveAs(test.info().outputPath('review.pdf'))
  const pdf = Document.openDocument(Buffer.concat(await (await file.createReadStream()).toArray()), 'application/pdf')
  try {
    expect(pdf.countPages()).toBe(4)
    const journal = pdf.loadPage(3).toStructuredText().asText()
    expect(journal).toContain('Проверено')
    expect(journal).toContain('Допустимо')
    expect(journal).toContain('Поля согласованы <тест>')
  } finally { pdf.destroy() }
  await tool(page, 'Вёрстка 2').click()
  await expect(map).toHaveCount(0)
  await expect(page.locator('[data-row]')).toHaveCount(0)
  await tool(page, 'Вёрстка 2').click()
  await page.getByLabel('Только изменённые страницы').uncheck()
  await expect(page.locator('[data-side="a"][data-page="1"]')).toHaveCount(1)
})

test('выравнивание общего сдвига действует на графику, наложение и пиксели', async ({ page }) => {
  await open(page, 10, true)
  await page.getByLabel('Выровнять сканы').check()
  await compare(page)
  await expect(page.getByText('Выровнено пар — 1')).toBeVisible()
  await page.getByRole('tab', { name: 'Наложение' }).click()
  await expect(page.locator('.compare canvas').last()).not.toHaveCSS('transform', 'none')
  await page.getByRole('tab', { name: 'Пиксели' }).click()
  await expect(page.getByTestId('pixel-stats')).toContainText('изменено')
  const ratio = await page.getByTestId('pixel-stats').innerText()
  expect(Number(ratio.match(/изменено <?([\d.]+)%/)![1])).toBeLessThan(0.5)
})

test('карта переносит к последней паре длинного документа и обратно после фильтрации', async ({ page }) => {
  await open(page, 20, false, 40)
  await compare(page)
  const map = page.getByRole('navigation', { name: 'Карта изменений' })
  const last = page.locator('[data-side="a"][data-page="39"] .mark-active')
  await expect(page.locator('[data-side="a"][data-page="39"]')).toHaveCount(0)
  await map.getByRole('button').last().click()
  await expect(last).toBeInViewport()
  await page.getByLabel('Только изменённые страницы').check()
  await expect(page.locator('[data-row]')).toHaveCount(2)
  await expect(last).toBeInViewport()
  await map.getByRole('button').first().click()
  await expect(page.locator('[data-side="b"][data-page="0"] .mark-active')).toBeInViewport()
})
