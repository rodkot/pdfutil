import { expect, test, type Page } from '@playwright/test'
import * as mupdf from 'mupdf'
import { fileURLToPath } from 'node:url'

const fixture = (name: string) => fileURLToPath(new URL(`../../../tests/fixtures/${name}`, import.meta.url))

async function openFixture(page: Page, name = 'sample.pdf') {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Перетащите PDF/ }).click()
  await (await chooser).setFiles(fixture(name))
  await expect(page.locator('.viewer .page').first()).toBeVisible()
}

/** Возвращает истину, когда на холсте страницы есть небелые пиксели. */
async function canvasPainted(page: Page, index: number) {
  return page.locator(`.viewer .page[data-page="${index}"] canvas`).evaluate((c: HTMLCanvasElement) => {
    if (!c.width) return false
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] < 200) return true
    return false
  })
}

test('opens a PDF, renders pages, shows outline and metadata', async ({ page }) => {
  await openFixture(page)
  await expect.poll(() => canvasPainted(page, 0)).toBe(true)
  await expect(page.getByText('/ 3')).toBeVisible()
  // Невидимый слой содержит текст для выделения и копирования.
  await expect(page.locator('.viewer .page[data-page="0"] .text-layer')).toContainText('Глава 1. Введение')

  await page.getByRole('tab', { name: 'Оглавление' }).click()
  await page.getByRole('button', { name: 'Глава 3. Подписи' }).click()
  await expect(page.getByLabel('Page number')).toHaveValue('3')

  await page.getByRole('tab', { name: 'Свойства' }).click()
  await expect(page.getByRole('complementary').getByRole('definition').first()).toHaveText('Тестовый документ')
})

test('searches text case-insensitively and highlights hits', async ({ page }) => {
  await openFixture(page)
  await page.keyboard.press('Control+f')
  await page.getByPlaceholder('Поиск в документе').fill('ДОГОВОР')
  await expect(page.getByText('2 совпадений')).toBeVisible()
  await expect(page.locator('.hl-active')).toHaveCount(1)
  await expect(page.getByLabel('Page number')).toHaveValue('2')
})

test('thumbnail and grid rows follow scrolling through a long PDF', async ({ page }) => {
  const pdf = new mupdf.PDFDocument()
  for (let i = 0; i < 72; i++) pdf.insertPage(-1, pdf.addPage([0, 0, 595, 842], 0, {}, ''))
  const buffer = Buffer.from(pdf.saveToBuffer('').asUint8Array())
  pdf.destroy()
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Перетащите PDF/ }).click()
  await (await chooser).setFiles({ name: 'long.pdf', mimeType: 'application/pdf', buffer })

  const sidebar = page.locator('.sidebar')
  await expect(sidebar.getByRole('button', { name: '1', exact: true })).toBeVisible()
  const last = sidebar.getByRole('button', { name: '72', exact: true })
  await expect(last).toHaveCount(0)
  await sidebar.locator('.overflow-auto').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await last.click()
  await expect(page.getByLabel('Page number')).toHaveValue('72')

  await page.getByRole('tab', { name: 'Страницы', exact: true }).click()
  const cards = page.locator('[draggable=true]')
  await expect(cards.first()).toHaveText('1')
  await cards.first().evaluate((el) => {
    const grid = el.closest('.overflow-auto')!
    grid.scrollTo(0, grid.scrollHeight)
  })
  await expect(cards.last()).toHaveText('72')
  await expect(cards.first()).not.toHaveText('1')
})

test('page operations with undo/redo and download', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Страницы' }).click()
  await page.getByText('Выбрать все').click()
  await expect(page.getByText('Выбрано: 3')).toBeVisible()

  // Выделим и удалим только первую страницу.
  await page.locator('[draggable=true]').first().click()
  await page.keyboard.press('Delete')
  await expect(page.locator('[draggable=true]')).toHaveCount(2)

  await page.keyboard.press('Control+z')
  await expect(page.locator('[draggable=true]')).toHaveCount(3)
  await page.keyboard.press('Control+Shift+Z')
  await expect(page.locator('[draggable=true]')).toHaveCount(2)

  // Продублируем и повернём страницу с помощью панели инструментов.
  await page.locator('[draggable=true]').first().click()
  await page.getByTitle(/Дублировать страницы/).click()
  await expect(page.locator('[draggable=true]')).toHaveCount(3)
  await page.getByTitle(/Повернуть по часовой/).click()

  const download = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const file = await download
  expect(file.suggestedFilename()).toBe('sample.pdf')
  const buf = await (await file.createReadStream()).toArray()
  expect(Buffer.concat(buf).subarray(0, 5).toString()).toBe('%PDF-')
})

test('drag and drop reorders pages', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Страницы' }).click()
  const cards = page.locator('[draggable=true]')
  await cards.nth(2).dragTo(cards.nth(0), { targetPosition: { x: 5, y: 50 } })
  await page.getByRole('tab', { name: 'Просмотр' }).click()
  await expect(page.locator('.viewer .page[data-page="0"] .text-layer')).toContainText('Глава 3')
})

test('command palette runs tools', async ({ page }) => {
  await openFixture(page)
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Найти инструмент…').fill('обратн')
  await page.keyboard.press('Enter')
  await expect(page.locator('.viewer .page[data-page="0"] .text-layer')).toContainText('Глава 3')
})

test('page rasters are never stretched, also right after a rotation', async ({ page }) => {
  await openFixture(page)
  const canvas = page.locator('.viewer .page[data-page="0"] canvas')
  const ratios = () => canvas.evaluate((c: HTMLCanvasElement) => {
    const r = c.getBoundingClientRect()
    return { px: c.width / c.height, css: r.width / r.height, fit: getComputedStyle(c).objectFit }
  })
  // На медленных машинах дождёмся первого растра перед измерением.
  await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(0)
  const before = await ratios()
  expect(before.fit).toBe('contain')
  expect(Math.abs(before.px - before.css)).toBeLessThan(0.01)
  await page.keyboard.press('r')
  // После поворота область сразу становится альбомной. При отрисовке должны сохраняться пропорции
  // изображения.
  await expect.poll(async () => (await ratios()).css).toBeGreaterThan(1)
  await expect.poll(async () => Math.abs((await ratios()).px - (await ratios()).css)).toBeLessThan(0.01)
})

test('on a narrow screen the page keeps its shape and fits the width', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 890 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'ru-RU' })
  const page = await ctx.newPage()
  await openFixture(page, 'scan.pdf')
  const box = page.locator('.viewer .page[data-page="0"]')
  await expect.poll(async () => {
    const r = (await box.boundingBox())!
    return Math.abs(r.width / r.height - 595 / 842)
  }).toBeLessThan(0.01)
  const r = (await box.boundingBox())!
  expect(r.width).toBeLessThanOrEqual(412)
  expect(r.width).toBeGreaterThan(300)
  await ctx.close()
})
