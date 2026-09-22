import { expect, test } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { downloadPdf, drag, openFixture } from './helpers'
import { listWidgets } from '../src/engine/annots'

const field = (page: import('@playwright/test').Page, name: string) => page.locator(`[data-field="${name}"]`)

test('fill every kind of field and get the values in the saved PDF', async ({ page }) => {
  await openFixture(page, 'structure.pdf')
  await page.getByRole('tab', { name: 'Формы' }).click()
  await expect(page.getByText('Полей: 7')).toBeVisible()
  await expect(field(page, 'id')).toBeDisabled() // Только для чтения

  await field(page, 'full_name').fill('Мария Иванова')
  await field(page, 'full_name').press('Tab')
  await field(page, 'comment').fill('Строка 1\nСтрока 2')
  await field(page, 'comment').blur()
  await field(page, 'agree').uncheck()
  await page.getByRole('radio', { name: /courier/ }).check()
  await field(page, 'city').selectOption('Самара')
  await field(page, 'tags').selectOption('C')

  const doc = await downloadPdf(page)
  const values = Object.fromEntries(listWidgets(doc.loadPage(0)).map((w) => [w.name, w.value]))
  expect(values).toMatchObject({ full_name: 'Мария Иванова', comment: 'Строка 1\nСтрока 2', agree: 'Off', delivery: 'courier', city: 'Самара', tags: 'C' })

  // Одна отмена возвращает значение одного поля.
  await page.keyboard.press('Control+z')
  await expect(field(page, 'tags')).toHaveValue('B')
})

test('export, reset and import form data', async ({ page }, info) => {
  await openFixture(page, 'structure.pdf')
  await page.getByRole('tab', { name: 'Формы' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Экспорт данных' }).click()
  const json = JSON.parse((await (await (await download).createReadStream()).toArray()).join(''))
  expect(json).toMatchObject({ full_name: 'Иван Петров', city: 'Казань', delivery: 'pickup' })

  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Сбросить' }).click()
  await expect(field(page, 'full_name')).toHaveValue('')

  const file = info.outputPath('data.json')
  writeFileSync(file, JSON.stringify({ ...json, full_name: 'Из файла', unknown_field: 1 }))
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Импорт данных' }).click()
  await (await chooser).setFiles(file)
  await expect(field(page, 'full_name')).toHaveValue('Из файла')
  await expect(page.getByRole('status')).toContainText('Не найдены поля: unknown_field')
  // Весь импорт отменяется одним действием.
  await page.keyboard.press('Control+z')
  await expect(field(page, 'full_name')).toHaveValue('')
  void readFileSync
})

test('create fields on a plain document, fill them, flatten', async ({ page }) => {
  await openFixture(page, 'sample.pdf')
  await page.getByRole('tab', { name: 'Формы' }).click()
  await expect(page.getByText(/нет полей/)).toBeVisible()

  await page.getByRole('button', { name: /Добавить поле/ }).click()
  await page.getByRole('menuitem', { name: 'Текстовое поле' }).click()
  await drag(page, 0, [72, 300], [300, 322])
  await page.getByLabel('Имя поля').fill('email')
  await page.getByLabel('Обязательное').check()
  await page.getByRole('button', { name: 'Создать' }).click()
  await expect(field(page, 'email')).toBeVisible()

  await page.getByRole('button', { name: /Добавить поле/ }).click()
  await page.getByRole('menuitem', { name: 'Выпадающий список' }).click()
  await drag(page, 0, [72, 340], [200, 360])
  await page.getByLabel('Имя поля').fill('email')
  await page.getByLabel('Варианты').fill('Базовый\nПро')
  await page.getByRole('button', { name: 'Создать' }).click()
  await expect(page.getByText('Поле с таким именем уже есть')).toBeVisible()
  await page.getByLabel('Имя поля').fill('plan')
  await page.getByRole('button', { name: 'Создать' }).click()

  await field(page, 'email').fill('user@example.com')
  await field(page, 'email').blur()
  await field(page, 'plan').selectOption('Про')

  const filled = await downloadPdf(page)
  expect(listWidgets(filled.loadPage(0)).map((w) => [w.name, w.value, w.required])).toEqual([
    ['email', 'user@example.com', true],
    ['plan', 'Про', false],
  ])

  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Впечатать поля' }).click()
  await expect(field(page, 'email')).toHaveCount(0)
  const flat = await downloadPdf(page)
  expect(listWidgets(flat.loadPage(0))).toEqual([])
  expect(flat.loadPage(0).toStructuredText('').asText()).toContain('user@example.com')
})
