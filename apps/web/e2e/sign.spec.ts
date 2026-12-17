import * as mupdf from 'mupdf'
import { readSignatures } from '../src/sign/prepare'
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { drag, fixture, openFixture } from './helpers'

async function loadCertificate(page: Page, name = 'certs/rsa-aes.p12') {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Выбрать сертификат/ }).click()
  await (await chooser).setFiles(fixture(name))
}

const download = async (page: Page) => {
  const d = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  return Buffer.concat(await (await (await d).createReadStream()).toArray())
}

test('sign with a visible signature; the result verifies here and in poppler', async ({ page }, info) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Подпись' }).click()
  await expect(page.getByText('Документ не подписан.')).toBeVisible()

  await loadCertificate(page)
  await page.getByLabel('Пароль к сертификату').fill('wrong')
  await page.getByRole('button', { name: 'Открыть', exact: true }).last().click()
  await expect(page.getByRole('alert')).toHaveText('Неверный пароль')
  await page.getByLabel('Пароль к сертификату').fill('test')
  await page.getByRole('button', { name: 'Открыть', exact: true }).last().click()
  await expect(page.getByTestId('certificate')).toContainText('Иван Тестов')

  await page.getByRole('button', { name: 'Указать место на странице' }).click()
  await drag(page, 0, [320, 330], [540, 390])
  await expect(page.getByText('Место выбрано на странице 1')).toBeVisible()
  await page.getByPlaceholder('Причина').fill('Согласовано')
  await page.getByLabel(/метку времени/).uncheck() // Тестам не нужен доступ к сети.
  await page.getByRole('button', { name: 'Подписать', exact: true }).click()

  await expect(page.getByRole('button', { name: 'sample-signed.pdf' })).toBeVisible()
  const sig = page.locator('[data-signature]')
  await expect(sig).toHaveAttribute('data-status', 'valid')
  await sig.getByRole('button').first().click()
  await expect(sig).toContainText('Согласовано')
  await expect(sig).toContainText('самоподписанный')

  // Неизменённый подписанный документ скачивается с точным сохранением исходных байтов.
  const bytes = await download(page)
  const path = info.outputPath('signed.pdf')
  writeFileSync(path, bytes)
  try {
    execFileSync('which', ['pdfsig'])
  } catch {
    return
  }
  let out = ''
  try {
    out = execFileSync('pdfsig', [path]).toString()
  } catch (e) {
    out = String((e as { stdout?: Buffer }).stdout)
  }
  expect(out).toContain('Signature is Valid.')
})

test('edits after signing are appended: the signature stays intact but is flagged', async ({ page }) => {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Подпись' }).click()
  await loadCertificate(page, 'certs/ec.p12')
  await page.getByLabel('Пароль к сертификату').fill('test')
  await page.getByRole('button', { name: 'Открыть', exact: true }).last().click()
  await page.getByLabel('Невидимая подпись').check()
  await page.getByLabel(/метку времени/).uncheck()
  await page.getByRole('button', { name: 'Подписать', exact: true }).click()
  await expect(page.locator('[data-signature]')).toHaveAttribute('data-status', 'valid')

  // После поворота, скачивания и повторного открытия подпись исходной редакции проходит проверку, а
  // приложение сообщает о дополнении документа.
  await page.getByRole('tab', { name: 'Страницы' }).click()
  await page.locator('[draggable=true]').nth(1).click()
  await page.keyboard.press('r')
  const bytes = await download(page)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Открыть', exact: true }).first().click()
  const tmp = test.info().outputPath('edited-signed.pdf')
  writeFileSync(tmp, bytes)
  await (await chooser).setFiles(tmp)
  await page.getByRole('tab', { name: 'Подпись' }).click()
  await expect(page.locator('[data-signature]')).toHaveAttribute('data-status', 'modified')
})

async function signInvisible(page: Page) {
  await page.getByRole('tab', { name: 'Подпись' }).click()
  await loadCertificate(page, 'certs/ec.p12')
  await page.getByLabel('Пароль к сертификату').fill('test')
  await page.getByRole('button', { name: 'Открыть', exact: true }).last().click()
  await page.getByLabel('Невидимая подпись').check()
  await page.getByLabel(/метку времени/).uncheck()
  await page.getByRole('button', { name: 'Подписать', exact: true }).click()
  await expect(page.locator('[data-signature]')).toHaveAttribute('data-status', 'valid')
}

async function redact(page: Page) {
  await page.getByRole('tab', { name: 'Скрытие данных' }).click()
  await page.getByRole('button', { name: 'Найти и пометить' }).click()
  await page.getByLabel('Слово или фраза').fill('договор')
  await page.getByRole('button', { name: 'Найти', exact: true }).click()
  await page.getByRole('button', { name: 'Пометить выбранные (2)' }).click()
  await page.getByRole('button', { name: 'Применить редактуру' }).click()
  await expect(page.getByRole('dialog')).toContainText('Прежние цифровые подписи')
  await page.getByRole('button', { name: 'Удалить данные' }).click()
  await expect(page.getByRole('status')).toHaveText('Пометок: 0')
}

for (const first of ['sign', 'redact']) {
  test(`redacted exports exclude the original revision when starting with ${first}`, async ({ page }) => {
    await openFixture(page)
    if (first === 'sign') await signInvisible(page)
    const original = await download(page)
    await redact(page)
    if (first === 'redact') await signInvisible(page)
    const bytes = await download(page)
    expect(bytes.includes(original)).toBe(false)
    expect(bytes.includes(readFileSync(fixture('sample.pdf')))).toBe(false)
    const doc = mupdf.Document.openDocument(bytes, 'application/pdf').asPDF()!
    expect(readSignatures(doc)).toHaveLength(first === 'sign' ? 0 : 1)
    expect(doc.loadPage(1).toStructuredText('').asText()).not.toMatch(/договор/i)
    if (first === 'redact') {
      const baseline = bytes.subarray(0, bytes.indexOf('%%EOF') + 5)
      const previous = mupdf.Document.openDocument(baseline, 'application/pdf').asPDF()!
      expect(previous.loadPage(1).toStructuredText('').asText()).not.toMatch(/договор/i)
    }
  })
}
