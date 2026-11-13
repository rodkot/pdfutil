import { expect, test } from '@playwright/test'
import { fixture, openFixture } from './helpers'

const report = {
  schemaVersion: 1, profile: '2b', validatorVersion: '1.28.2', status: 'noncompliant', reason: null,
  counts: { passedRules: 140, failedRules: 1, passedChecks: 500, failedChecks: 1 }, truncated: false,
  violations: [{ specification: 'ISO 19005-2:2011', clause: '6.6.2.1', testNumber: '1',
    object: 'PDDocument', description: 'Metadata is required', failedChecks: 1, truncated: false,
    checks: [{ context: 'root/document[0]', message: 'Missing metadata' }] }],
}

test('PDF/A shows reasons and invalidates results when profile changes', async ({ page }) => {
  await page.route('**/api/tools/validatePdfa', (route) => route.fulfill({ json: report }))
  await openFixture(page, 'sample.pdf')
  await page.getByRole('tab', { name: 'Структура', exact: true }).click()
  await page.getByRole('tab', { name: 'PDF/A', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Профиль', exact: true })).toHaveValue('2b')
  await page.getByRole('button', { name: 'Проверить', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'PDF/A-2b: Не соответствует' })).toBeVisible()
  await page.getByText('Не выполнены требования к метаданным', { exact: false }).click()
  await expect(page.getByText('Missing metadata')).toBeVisible()
  await page.keyboard.press('r')
  await expect(page.getByText('Документ или выбранный профиль изменился. Выполните проверку заново.')).toBeVisible()
  await page.getByRole('combobox', { name: 'Профиль', exact: true }).selectOption('2a')
  await expect(page.getByText('Документ или выбранный профиль изменился. Выполните проверку заново.')).toBeVisible()
})

test('PDF/A blocks upload in local-only mode', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pdfutil.privacy', JSON.stringify({ localOnly: true, persist: false })))
  let requests = 0
  await page.route('**/api/tools/validatePdfa', (route) => { requests++; return route.fulfill({ json: report }) })
  await openFixture(page, 'sample.pdf')
  await page.getByRole('tab', { name: 'Структура', exact: true }).click()
  await page.getByRole('tab', { name: 'PDF/A', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Проверить', exact: true })).toBeDisabled()
  expect(requests).toBe(0)
})

test('PDF/A distinguishes service errors from noncompliance', async ({ page }) => {
  await page.route('**/api/tools/validatePdfa', (route) => route.fulfill({ json: { ...report, status: 'incomplete', reason: 'timeout', counts: null, violations: [] } }))
  await openFixture(page, 'sample.pdf')
  await page.getByRole('tab', { name: 'Структура', exact: true }).click()
  await page.getByRole('tab', { name: 'PDF/A', exact: true }).click()
  await page.getByRole('button', { name: 'Проверить', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'PDF/A-2b: Проверка не завершена' })).toBeVisible()
  await expect(page.getByText('Превышено время проверки.')).toBeVisible()
})


test('PDF/A drops an outstanding result when another document is opened', async ({ page }) => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api/tools/validatePdfa', async (route) => {
    await gate
    await route.fulfill({ json: report }).catch(() => {}) // Отправка уже могла прерваться.
  })
  await openFixture(page, 'sample.pdf')
  await page.getByRole('tab', { name: 'Структура', exact: true }).click()
  await page.getByRole('tab', { name: 'PDF/A', exact: true }).click()
  const request = page.waitForRequest('**/api/tools/validatePdfa')
  await page.getByRole('button', { name: 'Проверить', exact: true }).click()
  await request
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Control+o')
  await (await chooser).setFiles(fixture('structure.pdf'))
  await expect(page.getByRole('button', { name: 'structure.pdf', exact: true })).toBeVisible()
  release()
  await expect(page.getByRole('heading', { name: 'PDF/A-2b: Не соответствует' })).toHaveCount(0)
})
