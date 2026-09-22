import { expect, type Page } from '@playwright/test'
import * as mupdf from 'mupdf'
import { fileURLToPath } from 'node:url'

export const fixture = (name: string) => fileURLToPath(new URL(`../../../tests/fixtures/${name}`, import.meta.url))

export async function openFixture(page: Page, name = 'sample.pdf') {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Перетащите PDF/ }).click()
  await (await chooser).setFiles(fixture(name))
  await expect(page.locator('.viewer .page').first()).toBeVisible()
}

/** Скачивает текущий документ и открывает его для проверки в MuPDF под Node.js. */
export async function downloadPdf(page: Page): Promise<mupdf.PDFDocument> {
  const download = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const chunks = await (await (await download).createReadStream()).toArray()
  return mupdf.Document.openDocument(new Uint8Array(Buffer.concat(chunks)), 'application/pdf').asPDF()!
}

/** Переводит координаты страницы index из пунктов PDF в экранные координаты указателя. */
export async function pagePoint(page: Page, index: number, x: number, y: number, width = 595) {
  const box = (await page.locator(`.viewer .page[data-page="${index}"]`).boundingBox())!
  const z = box.width / width
  return [box.x + x * z, box.y + y * z] as const
}

export async function drag(page: Page, index: number, from: [number, number], to: [number, number]) {
  const [x0, y0] = await pagePoint(page, index, ...from)
  const [x1, y1] = await pagePoint(page, index, ...to)
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  await page.mouse.move(x1, y1, { steps: 6 })
  await page.mouse.up()
}
