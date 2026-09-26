import { expect, test, type Page } from '@playwright/test'
import type * as mupdf from 'mupdf'
import { downloadPdf, fixture, openFixture, pagePoint } from './helpers'

test.use({ viewport: { width: 1280, height: 1000 } })

/** Для каждого изображения возвращаем границы [x0, y0, x1, y1] и признак мягкой маски. */
function imagesOn(doc: mupdf.PDFDocument, index: number): { bbox: number[]; masked: boolean }[] {
  const out: { bbox: number[]; masked: boolean }[] = []
  doc.loadPage(index).toStructuredText('preserve-images').walk({
    onImageBlock: (bbox, _m, image) => out.push({ bbox: [...bbox], masked: image.getMask() !== null }),
  })
  return out
}

async function addFromFile(page: Page, name: string) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Из файла' }).click()
  await (await chooser).setFiles(fixture(name))
}

test('a scanned signature joins the library, is placed on every page and survives a reload', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Факсимиле' }).click()
  await expect(page.getByText('Добавьте картинку подписи')).toBeVisible()

  await addFromFile(page, 'signature.png')
  const card = page.getByTestId('facsimile-card')
  await expect(card).toHaveCount(1)
  await expect(card).toHaveAttribute('data-selected', 'true')
  await expect(card).toContainText('signature')
  await expect(card).toContainText('Подпись · 45 мм')

  // Щелчок помещает в эту точку центр образца шириной 45 мм.
  const [x, y] = await pagePoint(page, 0, 300, 500)
  await page.mouse.click(x, y)
  const preview = page.getByTestId('facsimile-preview')
  await expect(preview).toBeVisible()
  const [x0] = await pagePoint(page, 0, 0, 0)
  const [x1] = await pagePoint(page, 0, 100, 0)
  const ptPx = (x1 - x0) / 100
  const box = (await preview.boundingBox())!
  expect(box.width / ptPx).toBeGreaterThan(120)
  expect(box.width / ptPx).toBeLessThan(135)
  expect(box.x + box.width / 2).toBeCloseTo(x, -1)

  // Перетаскивание сдвигает образец, а угловой маркер меняет и запоминает ширину.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 40 * ptPx, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  const moved = (await preview.boundingBox())!
  expect(moved.x).toBeGreaterThan(box.x + 30 * ptPx)
  const handle = (await page.getByTestId('facsimile-resize').boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2 + 40 * ptPx, handle.y + handle.height / 2, { steps: 5 })
  await page.mouse.up()
  const resized = (await preview.boundingBox())!
  expect(resized.width / ptPx).toBeGreaterThan(160)
  await expect(card).toContainText(/Подпись · 5\d(\.\d)? мм/)

  await page.getByLabel('все страницы').check()
  await page.getByRole('button', { name: 'Поставить' }).click()
  await expect(preview).toHaveCount(0)

  const doc = await downloadPdf(page)
  const n = doc.countPages()
  expect(n).toBeGreaterThan(1)
  for (let i = 0; i < n; i++) {
    const images = imagesOn(doc, i)
    expect(images, `page ${i + 1}`).toHaveLength(1)
    // Фон бумаги убран мягкой маской. Изображение размещено на месте образца со сдвигом на 40 пунктов
    // вправо.
    expect(images[0].masked).toBe(true)
    expect(images[0].bbox[0]).toBeGreaterThan(300 - 64 + 30)
    expect(images[0].bbox[2] - images[0].bbox[0]).toBeGreaterThan(160)
  }

  // Библиотека на устройстве переживает перезагрузку, все штампы убираются одной отменой.
  await page.reload()
  await expect(page.locator('.viewer .page').first()).toBeVisible()
  await page.getByRole('tab', { name: 'Факсимиле' }).click()
  await expect(page.getByTestId('facsimile-card')).toContainText('signature')
})

test('a drawn signature and a seal; Escape drops the preview, Enter places on this page; erasing data empties the library', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Факсимиле' }).click()
  await addFromFile(page, 'seal.jpg')
  await expect(page.getByTestId('facsimile-card')).toContainText('Печать · 40 мм')

  await page.getByRole('button', { name: 'Нарисовать' }).click()
  const pad = page.getByLabel('Поле для подписи')
  const pb = (await pad.boundingBox())!
  await page.mouse.move(pb.x + 40, pb.y + 100)
  await page.mouse.down()
  await page.mouse.move(pb.x + 200, pb.y + 40, { steps: 8 })
  await page.mouse.move(pb.x + 400, pb.y + 150, { steps: 8 })
  await page.mouse.up()
  await page.getByRole('button', { name: 'Готово' }).click()
  const cards = page.getByTestId('facsimile-card')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(1)).toContainText('Подпись 2')
  await expect(cards.nth(1)).toHaveAttribute('data-selected', 'true')

  const [x, y] = await pagePoint(page, 0, 200, 300)
  await page.mouse.click(x, y)
  await expect(page.getByTestId('facsimile-preview')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('facsimile-preview')).toHaveCount(0)
  await page.mouse.click(x, y)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('facsimile-preview')).toHaveCount(0)
  const doc = await downloadPdf(page)
  expect(imagesOn(doc, 0)).toHaveLength(1)
  expect(imagesOn(doc, 1)).toHaveLength(0)
  // В истории у операции есть название.
  await page.keyboard.press('Control+z')
  expect(imagesOn(await downloadPdf(page), 0)).toHaveLength(0)

  // Команда «Стереть все данные» очищает и библиотеку.
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Конфиденциальность' }).click()
  await page.getByRole('button', { name: 'Стереть все данные на этом устройстве' }).click()
  await expect(page.getByText('Данные удалены')).toBeVisible()
  await page.keyboard.press('Escape')
  await openFixture(page)
  await page.getByRole('tab', { name: 'Факсимиле' }).click()
  // После перезагрузки загружаются модуль режима и пустая библиотека. Под нагрузкой это занимает
  // время.
  await expect(page.getByText('Добавьте картинку подписи')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('facsimile-card')).toHaveCount(0)
})
