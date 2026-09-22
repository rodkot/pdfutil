import { expect, test } from '@playwright/test'
import { downloadPdf, drag, openFixture } from './helpers'

test('mark text and an area, review, apply: data is gone from the file', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Скрытие данных' }).click()
  await page.getByRole('button', { name: 'Текст', exact: true }).click()
  await drag(page, 0, [72, 103], [140, 106]) // Тестовый текст «Hello world»
  await expect(page.getByRole('status')).toHaveText('Пометок: 1')
  await page.getByRole('button', { name: 'Область', exact: true }).click()
  await drag(page, 0, [60, 125], [300, 140]) // "Первая страница."
  await expect(page.getByRole('status')).toHaveText('Пометок: 2')

  // До применения метку можно снять.
  const mark = page.locator('[data-redact]').last()
  await mark.hover()
  await mark.getByRole('button', { name: 'Снять пометку' }).click()
  await expect(page.getByRole('status')).toHaveText('Пометок: 1')

  await page.getByRole('button', { name: 'Применить редактуру' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить данные' }).click()
  await expect(page.getByRole('status')).toHaveText('Пометок: 0')

  const doc = await downloadPdf(page)
  const text = doc.loadPage(0).toStructuredText('').asText()
  expect(text).not.toContain('Hello world')
  expect(text).toContain('Первая страница.')
  expect(doc.getMetaData('info:Title')).toBeFalsy() // Метаданные также удалены.
})

test('find personal data by text search and mark all matches', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Скрытие данных' }).click()
  await page.getByRole('button', { name: 'Найти и пометить' }).click()
  await page.getByLabel('Слово или фраза').fill('договор')
  await page.getByRole('button', { name: 'Найти', exact: true }).click()
  await expect(page.getByText('Найдено: 2')).toBeVisible()
  await page.getByRole('button', { name: 'Пометить выбранные (2)' }).click()
  await expect(page.getByRole('status')).toHaveText('Пометок: 2')
  await page.getByRole('button', { name: 'Применить редактуру' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить данные' }).click()
  const t = (await downloadPdf(page)).loadPage(1).toStructuredText('').asText()
  expect(t).not.toMatch(/договор/i)
  expect(t).toContain('Срок действия')
})
