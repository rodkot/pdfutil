import { expect, test } from '@playwright/test'

// В новом браузере обзор ещё не пройден. Для остальных тестов конфигурация выставляет tourDone.
test.use({ storageState: { cookies: [], origins: [] } })

test('a first visit starts the tour, which spotlights elements and can be skipped', async ({ page }) => {
  await page.goto('/')
  const tour = page.getByTestId('tour')
  await expect(tour).toHaveAttribute('data-step', 'welcome')
  await expect(page.getByRole('dialog', { name: 'Добро пожаловать в PDFUtil' })).toBeVisible()
  await page.getByRole('button', { name: 'Далее' }).click()
  await expect(tour).toHaveAttribute('data-step', 'drop')
  // Рамка подсветки охватывает область загрузки.
  const spot = (await page.getByTestId('tour-spotlight').boundingBox())!
  const drop = (await page.locator('[data-tour="drop"]').boundingBox())!
  expect(spot.x).toBeLessThanOrEqual(drop.x)
  expect(spot.x + spot.width).toBeGreaterThanOrEqual(drop.x + drop.width)
  await page.getByRole('button', { name: 'Далее' }).click()
  await expect(tour).toHaveAttribute('data-step', 'tools')
  await page.getByRole('button', { name: 'Назад' }).click()
  await expect(tour).toHaveAttribute('data-step', 'drop')
  await page.getByRole('button', { name: 'Пропустить' }).first().click()
  await expect(tour).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('pdfutil.tourDone'))).toBe('1')
  // После пропуска обзор не появляется при следующем посещении. Новому пользователю список обновлений
  // не показывается.
  await page.reload()
  await expect(page.getByRole('button', { name: /Перетащите PDF/ })).toBeVisible()
  await expect(tour).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('the tour can be replayed to the end from the home page', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('tour')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tour')).toHaveCount(0)
  await page.getByRole('button', { name: 'обучение' }).click()
  const tour = page.getByTestId('tour')
  await expect(tour).toHaveAttribute('data-step', 'welcome')
  for (const step of ['drop', 'tools', 'palette', 'privacy', 'modes', 'done']) {
    await page.keyboard.press('ArrowRight')
    await expect(tour).toHaveAttribute('data-step', step)
    if (step === 'modes' || step === 'done') await expect(tour.getByTestId('tour-spotlight')).toHaveCount(0)
  }
  await page.getByRole('button', { name: 'Начать работу' }).click()
  await expect(tour).toHaveCount(0)
})
