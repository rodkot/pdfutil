import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = (name: string) => fileURLToPath(new URL(`../../../tests/fixtures/${name}`, import.meta.url))

async function startCompare(page: Page) {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser', { timeout: 10_000 })
  await page.getByRole('button', { name: /Сравнить два PDF/ }).click()
  await (await chooser).setFiles([fixture('compare_a.pdf'), fixture('compare_b.pdf')])
  await expect(page.getByRole('heading', { name: 'Сравнение PDF' })).toBeVisible()
  await expect(page.getByLabel('Исходный (A)')).toHaveValue(/.+/)
  await page.getByRole('button', { name: 'Сравнить', exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Изменения' })).toBeVisible()
}

const panel = (page: Page) => page.getByRole('complementary', { name: 'Изменения' })

test('«Рядом» выделяет старое и новое положение строки, фильтрует и экспортирует сдвиг', async ({ page }) => {
  const { PDFDocument, Font } = await import('mupdf')
  const revision = (name: string, x: number, y: number) => {
    const pdf = new PDFDocument()
    try {
      const font = pdf.addSimpleFont(new Font('Helvetica'))
      pdf.insertPage(-1, pdf.addPage([0, 0, 500, 700], 0, { Font: { F1: font } },
        `BT /F1 14 Tf ${x} ${700 - y} Td (Same line) Tj ET`))
      return { name, mimeType: 'application/pdf', buffer: Buffer.from(pdf.saveToBuffer('').asUint8Array()) }
    } finally {
      pdf.destroy()
    }
  }
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Сравнить два PDF/ }).click()
  await (await chooser).setFiles([revision('a.pdf', 50, 100), revision('b.pdf', 74, 116)])
  const layout = page.getByLabel('Учитывать расположение текста')
  await expect(layout).toBeChecked()
  const run = page.getByRole('button', { name: 'Сравнить', exact: true })
  await run.click()
  await expect(page.getByRole('tab', { name: 'Рядом' })).toHaveAttribute('aria-selected', 'true')
  const chip = panel(page).getByRole('button', { name: 'Вёрстка 1' })
  await expect(chip).toBeVisible()
  await expect(panel(page).locator('li')).toHaveCount(1)
  await expect(panel(page)).toContainText('Same line')
  await expect(panel(page)).toContainText('→ 24 pt · ↓ 16 pt')
  for (const [side, x] of [['a', 50], ['b', 74]] as const) {
    const cell = page.locator(`[data-side="${side}"][data-page="0"]`)
    const mark = cell.locator('.mark-layout.mark-active')
    await expect(mark).toBeVisible()
    await expect(mark).toHaveCSS('outline-style', 'solid')
    const paper = (await cell.locator('canvas').boundingBox())!
    const box = (await mark.boundingBox())!
    expect(Math.abs((box.x - paper.x) * 500 / paper.width - x)).toBeLessThan(5)
  }
  await chip.click()
  await expect(page.locator('.mark-layout')).toHaveCount(0)
  await chip.click()
  await expect(page.locator('.mark-layout')).toHaveCount(2)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Отчёт' }).click()
  const report = Buffer.concat(await (await (await download).createReadStream()).toArray()).toString()
  expect(report).toContain('Вёрстка')
  expect(report).toContain('→ 24 pt · ↓ 16 pt')
  await page.getByRole('button', { name: 'Другие файлы' }).click()
  await layout.uncheck()
  await run.click()
  await expect(panel(page)).toContainText('Документы совпадают')
})

test('finds text, formatting and graphics changes between two revisions', async ({ page }) => {
  await startCompare(page)
  await expect(panel(page).getByRole('heading')).toContainText('5')
  for (const chip of ['Изменено 1', 'Добавлено 2', 'Оформление 1', 'Графика 1']) {
    await expect(panel(page).getByRole('button', { name: chip })).toBeVisible()
  }
  await expect(panel(page).getByText('Доставка оплачивается покупателем.')).toBeVisible()
  await expect(panel(page).getByText('12 → 14 pt')).toBeVisible()
  // На стороне A напротив вставленной страницы приложения оставляем пустое место.
  await expect(page.getByText('Страница добавлена в B')).toBeVisible()
  // Все изменения видны на страницах.
  await expect(page.locator('.mark-replace')).toHaveCount(2)
})

test('navigates changes with the list and keyboard, and filters by kind', async ({ page }) => {
  await startCompare(page)
  const first = page.locator('.mark-active')
  await expect(first).toHaveCount(2) // Текущее изменение обведено с обеих сторон.
  await page.keyboard.press('n')
  await page.keyboard.press('n')
  await expect(panel(page).locator('li button.bg-\\[var\\(--hover\\)\\]')).toHaveCount(1)

  await panel(page).getByRole('button', { name: /Добавлено 2/ }).click() // Скроем вставки.
  await expect(panel(page).getByText('Доставка оплачивается покупателем.')).toHaveCount(0)
  await expect(page.locator('.mark-insert')).toHaveCount(0)
})

test('overlay mode and report export', async ({ page }) => {
  await startCompare(page)
  await page.getByRole('tab', { name: 'Наложение' }).click()
  await expect(page.getByText('A · 1 ↔ B · 1')).toBeVisible()
  await page.getByLabel('Разница').check()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Отчёт' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('compare-compare_a-compare_b.html')
  const html = (await (await file.createReadStream()).toArray()).join('')
  expect(html).toContain('Отчёт о сравнении')
  expect(html).toContain('<del>10</del>')
})

test('marks the result stale after an edit and recomputes', async ({ page }) => {
  await startCompare(page)
  // Изменим документ B в активной вкладке в режиме страниц и вернёмся.
  await page.getByRole('tab', { name: 'Страницы' }).click()
  await page.locator('[draggable=true]').nth(1).click()
  await page.keyboard.press('Delete')
  await page.getByRole('tab', { name: 'Сравнение' }).click()
  await expect(page.getByText('Документы изменились после сравнения.')).toBeVisible()
  await page.getByRole('button', { name: 'Пересчитать' }).click()
  await expect(page.getByText('Страница добавлена в B')).toHaveCount(0)
})

test('identical documents', async ({ page }) => {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Перетащите PDF/ }).click()
  await (await chooser).setFiles(fixture('sample.pdf'))
  await expect(page.locator('.viewer .page').first()).toBeVisible()
  const chooser2 = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Открыть', exact: true }).click()
  await (await chooser2).setFiles(fixture('sample.pdf'))
  await page.getByRole('tab', { name: 'Сравнение' }).click()
  await page.getByRole('button', { name: 'Сравнить', exact: true }).click()
  await expect(page.getByText('Документы совпадают')).toBeVisible()
  await page.getByRole('tab', { name: 'Пиксели' }).click()
  await expect(page.getByTestId('pixel-stats').first()).toContainText('изменено 0% пикселей')
})

test('pixel-by-pixel view: heat map, share of changed pixels, sensitivity', async ({ page }) => {
  await startCompare(page)
  await page.getByRole('tab', { name: 'Пиксели' }).click()
  const stats = page.getByTestId('pixel-stats').first()
  await expect(stats).toContainText(/изменено [\d.]+% пикселей/)
  const pct = async () => Number((await stats.innerText()).match(/изменено ([\d.<]+)%/)![1].replace('<', ''))
  await expect.poll(pct).toBeGreaterThan(0)
  const before = await pct()
  // При минимальной чувствительности слабые различия сглаживания не учитываются.
  await page.getByLabel('Чувствительность').fill('1')
  await expect.poll(pct).toBeLessThan(before)
  // На тепловой карте есть пиксели цвета добавлений.
  const hasGreen = await page.getByTestId('pixel-canvas').first().evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    for (let i = 0; i < d.length; i += 4) if (d[i] === 0 && d[i + 1] === 160 && d[i + 2] === 80) return true
    return false
  })
  expect(hasGreen).toBe(true)
})

test('pixel mode lists text differences as visual changes', async ({ page }) => {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser', { timeout: 10_000 })
  await page.getByRole('button', { name: /Сравнить два PDF/ }).click()
  await (await chooser).setFiles([fixture('compare_a.pdf'), fixture('compare_b.pdf')])
  await page.getByLabel(/Попиксельно/).check()
  await page.getByRole('button', { name: 'Сравнить', exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Изменения' }).getByRole('button', { name: 'Графика 2' })).toBeVisible()
})

test('structure view lists differences in properties and pages', async ({ page }) => {
  await startCompare(page)
  await page.getByRole('tab', { name: 'Структура файла' }).click()
  const view = page.getByTestId('structure-diff')
  await expect(view.getByRole('status')).toBeVisible()
  // По умолчанию видны только изменения. При показе всех элементов строк становится больше.
  const rows = view.locator('tr[data-status]')
  const changedRows = await rows.count()
  await view.getByLabel('Показать и совпадающее').check()
  await expect.poll(() => rows.count()).toBeGreaterThan(changedRows)
  await expect(view.getByRole('region', { name: 'Шрифты' })).toBeVisible()
})

test('object inspection in side-by-side view pairs objects across the two documents', async ({ page }) => {
  await startCompare(page)
  await page.getByLabel('Объекты', { exact: true }).check()
  const panel = page.getByRole('complementary', { name: 'Объекты страниц' })
  await expect(panel).toContainText('Наведите на текст')
  // Щелчок по первому фрагменту текста на странице A выделяет соответствующий фрагмент на B.
  const cellA = page.locator('[data-side="a"][data-page="0"]')
  const layerA = cellA.getByTestId('objects-layer-0')
  const box = (await layerA.boundingBox())!
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.09)
  await expect(cellA.getByTestId('selected-object')).toBeVisible()
  await expect(page.locator('[data-side="b"][data-page="0"]').getByTestId('selected-object')).toBeVisible()
  const details = panel.getByTestId('object-details')
  await expect(details).toHaveCount(2)
  await expect(details.first()).toContainText('Шрифт')
  await expect(panel.locator('p').first()).toContainText(/Отличаются свойства|Свойства объектов совпадают/)
  // После отключения снова виден список изменений.
  await page.getByLabel('Объекты', { exact: true }).uncheck()
  await expect(page.getByRole('complementary', { name: 'Изменения' })).toBeVisible()
})


for (const closed of ['compare_a.pdf', 'compare_b.pdf']) {
  test(`closing ${closed} clears comparison before a replacement is selected`, async ({ page }) => {
    await startCompare(page)
    // У третьего файла тоже нулевая версия. Совпадения номеров недостаточно для принятия устаревшего
    // результата.
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Открыть', exact: true }).click()
    await (await chooser).setFiles(fixture('sample.pdf'))
    const tabs = page.getByRole('navigation', { name: 'Documents' })
    await expect(tabs.getByRole('button', { name: 'sample.pdf', exact: true })).toBeVisible()
    await page.getByRole('tab', { name: 'Просмотр', exact: true }).click()
    await tabs.locator('div').filter({ has: page.getByRole('button', { name: closed, exact: true }) })
      .getByRole('button', { name: 'Закрыть', exact: true }).click()
    await page.getByRole('tab', { name: 'Сравнение', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Сравнение PDF' })).toBeVisible()
    await expect(panel(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Отчёт', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Сравнить', exact: true })).toBeEnabled()
    await page.getByRole('button', { name: 'Сравнить', exact: true }).click()
    await expect(panel(page)).toBeVisible()
  })
}

test('renaming a compared file preserves the comparison result', async ({ page }) => {
  await startCompare(page)
  await page.getByRole('navigation', { name: 'Documents' }).getByRole('button', { name: 'compare_b.pdf', exact: true }).dblclick()
  await page.getByLabel('Имя документа').fill('revised')
  await page.getByLabel('Имя документа').press('Enter')
  await expect(page.getByRole('button', { name: 'revised.pdf', exact: true })).toBeVisible()
  await expect(panel(page)).toBeVisible()
  await expect(page.getByText('Документы изменились после сравнения.')).toHaveCount(0)
})
