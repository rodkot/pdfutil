import { expect, test } from '@playwright/test'
import { openFixture, pagePoint } from './helpers'

// Для расположенных внизу изображения и ссылок нужно достаточно высокое окно.
test.use({ viewport: { width: 1280, height: 1000 } })

const details = (page: import('@playwright/test').Page) => page.getByTestId('object-details')

test.beforeEach(async ({ page }) => {
  await openFixture(page, 'structure.pdf')
  await page.getByRole('tab', { name: 'Структура' }).click()
  await expect(page.getByRole('tab', { name: 'На странице' })).toHaveAttribute('aria-selected', 'true')
})

test('hovering highlights an object and shows its metadata; clicking pins it', async ({ page }) => {
  const [x, y] = await pagePoint(page, 0, 110, 78) // Заголовок «Анкета»
  await page.mouse.move(x, y)
  await expect(details(page)).toContainText('Анкета')
  await expect(details(page)).toContainText('под курсором')
  await expect(details(page)).toContainText('20 pt')
  await expect(details(page)).toContainText(/DejaVu/)
  await page.mouse.click(x, y)
  await expect(page.getByTestId('selected-object')).toBeVisible()
  // После закрепления перемещение указателя не меняет сведения об объекте.
  const [ex, ey] = await pagePoint(page, 0, 500, 500)
  await page.mouse.move(ex, ey)
  await expect(details(page)).toContainText('Анкета')
  await expect(details(page)).not.toContainText('под курсором')
})

test('images show pixel size and resolution, and open in the object browser', async ({ page }) => {
  const [x, y] = await pagePoint(page, 0, 450, 640)
  await page.mouse.click(x, y)
  await expect(details(page)).toContainText('40 × 32')
  // Размеры изображения и объём в байтах имеют одинаковую русскую подпись, но расположены в разных
  // строках.
  await expect(details(page).locator('dt').filter({ hasText: /^Размер$/ })).toHaveCount(2)
  await expect(details(page)).toContainText('29')
  await details(page).getByRole('button', { name: /Открыть объект/ }).click()
  await expect(page.getByRole('tab', { name: 'Объекты' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('/Image').first()).toBeVisible()
})

test('kind filters and links', async ({ page }) => {
  await page.getByRole('button', { name: /^Текст \d+/ }).click() // Скрыть текст
  const [x, y] = await pagePoint(page, 0, 110, 756) // Текст ссылки
  await page.mouse.click(x, y)
  await expect(details(page)).toContainText('Ссылки')
  await expect(details(page)).toContainText('https://pdfutil.example')
  const [ix, iy] = await pagePoint(page, 0, 110, 776) // Внутренняя ссылка
  await page.mouse.click(ix, iy)
  await expect(details(page)).toContainText('страница 2')
  await details(page).getByRole('button', { name: 'Перейти' }).click()
  await expect(page.getByLabel('Page number')).toHaveValue('2')
})
