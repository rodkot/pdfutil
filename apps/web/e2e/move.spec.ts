import { expect, test } from '@playwright/test'
import * as mupdf from 'mupdf'
import { inspectPage } from '../test/inspectPage'
import { downloadPdf, openFixture, pagePoint } from './helpers'

test.use({ viewport: { width: 1280, height: 1000 } })

/** Границы слов на странице с поиском по тексту. */
function wordBox(doc: mupdf.PDFDocument, page: number, word: string): number[] | null {
  let found: number[] | null = null
  doc.loadPage(page).toStructuredText('').walk({
    onChar: (c, _o, _f, _s, q) => {
      if (found || c !== word[0]) return
      found = [Math.min(q[0], q[4]), Math.min(q[1], q[3])]
    },
  })
  return found
}

test('a paragraph can be dragged to a new place in edit mode', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Редактирование' }).click()
  const block = page.locator('[data-block^="Hello world"]')
  await expect(block).toBeVisible()
  const box = (await block.boundingBox())!
  const [, y100] = await pagePoint(page, 0, 0, 100)
  const [, y200] = await pagePoint(page, 0, 0, 200)
  const shift = y200 - y100 // 100 пунктов в экранных пикселях
  await page.mouse.move(box.x + 10, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 10, box.y + box.height / 2 + shift / 2, { steps: 4 })
  await page.mouse.move(box.x + 10, box.y + box.height / 2 + shift, { steps: 4 })
  await page.mouse.up()
  // При перетаскивании редактор не открылся, абзац сместился вниз примерно на 100 пунктов.
  await expect(page.locator('textarea')).toHaveCount(0)
  // После перетаскивания слой временно исчезает при перерисовке страницы.
  await expect.poll(async () => (await block.boundingBox())?.y).toBeGreaterThan(box.y + shift * 0.8)
  const doc = await downloadPdf(page)
  const pos = wordBox(doc, 0, 'Hello')!
  expect(pos[1]).toBeGreaterThan(190)
  expect(pos[1]).toBeLessThan(210)
})

test('an image can be dragged in edit mode', async ({ page }) => {
  await openFixture(page, 'structure.pdf')
  await page.getByRole('tab', { name: 'Редактирование' }).click()
  const image = page.locator('[data-image]').first()
  await expect(image).toBeVisible()
  const box = (await image.boundingBox())!
  const [x100] = await pagePoint(page, 0, 100, 0)
  const [x300] = await pagePoint(page, 0, 300, 0)
  const shift = x300 - x100 // 200 пунктов
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 - shift, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await image.boundingBox())?.x).toBeLessThan(box.x - shift * 0.8)
  const doc = await downloadPdf(page)
  const boxes: number[][] = []
  inspectPage(doc.loadPage(0), new mupdf.Device({ fillImage: (_i, ctm) => boxes.push([ctm[4], ctm[0]]) }))
  expect(boxes).toHaveLength(1)
  expect(boxes[0][0]).toBeCloseTo(400 - 200, -1) // Исходная координата изображения в образце равна x=400.
  expect(boxes[0][1]).toBeCloseTo(100, -1) // Ширина сохранилась.
})
