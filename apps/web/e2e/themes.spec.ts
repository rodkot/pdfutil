import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
const fixture = (n: string) => fileURLToPath(new URL(`../../../tests/fixtures/${n}`, import.meta.url))
test.use({ viewport: { width: 1400, height: 900 } })

// Для каждого экрана в обеих темах сохраняем снимок в test-results/themes/ и проверяем контраст
// видимого текста с фактическим фоном. Минимальное отношение равно 3.

/** Текстовые узлы со слишком низким контрастом относительно фона. */
const CONTRAST = () => {
  const lum = (c: string) => {
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(c)
    if (!m) return null
    const [r, g, b] = [m[1], m[2], m[3]].map((v) => { const x = +v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 })
    return { l: 0.2126 * r + 0.7152 * g + 0.0722 * b, a: m[4] === undefined ? 1 : +m[4], rgb: [+m[1], +m[2], +m[3]] }
  }
  const bgOf = (el: Element | null): [number, number, number] => {
    let acc: [number, number, number] | null = null
    let alphaAcc = 0
    while (el) {
      const c = lum(getComputedStyle(el).backgroundColor)
      if (c && c.a > 0) {
        if (!acc) { acc = c.rgb.map((v) => v * c.a) as [number, number, number]; alphaAcc = c.a }
        else { const rest = 1 - alphaAcc; acc = acc.map((v, i) => v + c.rgb[i] * c.a * rest) as [number, number, number]; alphaAcc += c.a * rest }
        if (alphaAcc >= 0.99) break
      }
      el = el.parentElement
    }
    const base: [number, number, number] = [255, 255, 255]
    if (!acc) return base
    const rest = 1 - alphaAcc
    return acc.map((v, i) => v + base[i] * rest) as [number, number, number]
  }
  const L = (rgb: number[]) => { const [r, g, b] = rgb.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const out: string[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const seen = new Set<Element>()
  let n: Node | null
  while ((n = walker.nextNode())) {
    const el = n.parentElement
    if (!el || seen.has(el) || !n.textContent?.trim()) continue
    seen.add(el)
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0 || cs.color === 'rgba(0, 0, 0, 0)') continue
    const fg = lum(cs.color)
    if (!fg || fg.a === 0) continue
    const bg = bgOf(el)
    const fgRgb = fg.a < 1 ? fg.rgb.map((v, i) => v * fg.a + bg[i] * (1 - fg.a)) : fg.rgb
    const [l1, l2] = [L(fgRgb), L(bg)]
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
    const disabled = el.closest('[disabled], .disabled\\:opacity-40:disabled, .opacity-40') || +cs.opacity < 1
    if (ratio < 3 && !disabled) out.push(`${ratio.toFixed(2)} <${el.tagName.toLowerCase()} class="${el.className.toString().slice(0, 60)}"> "${n.textContent!.trim().slice(0, 40)}" fg=${cs.color} bg=rgb(${bg.map(Math.round)})`)
  }
  return out
}

async function shot(page: Page, name: string, theme: string) {
  await page.waitForTimeout(600)
  await page.screenshot({ path: `test-results/themes/${theme}-${name}.png` })
  const issues = await page.evaluate(CONTRAST)
  expect(issues, `${theme} ${name}: low-contrast text`).toEqual([])
}

for (const theme of ['light', 'dark']) {
  test(`theme ${theme}`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('theme', t), theme)
    await page.goto('/')
    await shot(page, 'home', theme)
    await page.getByRole('button', { name: /подробнее/ }).click()
    await shot(page, 'privacy', theme)
    await page.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).click()
    await page.getByRole('button', { name: /Пакетная обработка/ }).click()
    await page.getByLabel('Шаблон…').selectOption('publish')
    await page.getByRole('button', { name: 'Обработать' }).click()
    await shot(page, 'batch', theme)
    await page.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).click()
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: /Перетащите PDF/ }).click()
    await (await chooser).setFiles([fixture('structure.pdf'), fixture('compare_a.pdf'), fixture('compare_b.pdf')])
    await page.getByRole('button', { name: 'structure.pdf' }).click()
    await page.getByRole('tab', { name: 'Вложения' }).click()
    await shot(page, 'viewer', theme)
    await page.getByRole('tab', { name: 'Оглавление' }).click()
    await page.getByRole('button', { name: 'Закладка на эту страницу' }).click()
    await page.getByRole('button', { name: 'Изменить' }).click()
    await shot(page, 'outline-edit', theme)
    await page.getByRole('button', { name: 'Готово' }).click()
    await page.getByRole('button', { name: 'Ночной режим' }).click()
    await shot(page, 'viewer-night', theme)
    await page.getByRole('button', { name: 'Ночной режим' }).click()
    await page.keyboard.press('Control+k')
    await page.getByPlaceholder('Найти инструмент…').fill('Водяной')
    await page.keyboard.press('Enter')
    await shot(page, 'dialog', theme)
    await page.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).click()
    await page.getByRole('tab', { name: 'Аннотации' }).click()
    await shot(page, 'annotate', theme)
    await page.getByRole('tab', { name: 'Формы' }).click()
    await shot(page, 'forms', theme)
    await page.getByRole('tab', { name: 'Подпись' }).click()
    await page.getByRole('button', { name: /Доверенные удостоверяющие центры/ }).click()
    await page.getByRole('button', { name: /Подписи файлов/ }).click()
    await page.getByRole('tab', { name: 'КриптоПро CSP' }).click()
    await shot(page, 'sign', theme)
    await page.getByRole('tab', { name: 'Факсимиле' }).click()
    const sig = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Из файла' }).click()
    await (await sig).setFiles(fixture('signature.png'))
    await page.getByTestId('facsimile-card').waitFor()
    const fl = (await page.getByTestId('facsimile-layer-0').boundingBox())!
    await page.mouse.click(fl.x + fl.width * 0.5, fl.y + fl.height * 0.6)
    await page.getByLabel('страницы по списку').check()
    await shot(page, 'facsimile', theme)
    await page.getByRole('tab', { name: 'Структура' }).click()
    await page.getByRole('tab', { name: 'Цвет' }).click()
    await shot(page, 'structure-colour', theme)
    await page.getByRole('tab', { name: /Шрифты/ }).click()
    await shot(page, 'structure-fonts', theme)
    await page.getByRole('tab', { name: 'Сравнение' }).click()
    await page.getByRole('button', { name: 'Сравнить', exact: true }).click()
    await page.getByRole('complementary', { name: 'Изменения' }).waitFor()
    await shot(page, 'compare', theme)
    await page.getByLabel('Объекты', { exact: true }).check()
    const layer = page.locator('[data-side="a"][data-page="0"]').getByTestId('objects-layer-0')
    const b = (await layer.boundingBox())!
    await page.mouse.click(b.x + b.width * 0.25, b.y + b.height * 0.09)
    await shot(page, 'compare-objects', theme)
    await page.getByRole('tab', { name: 'Структура файла' }).click()
    await shot(page, 'compare-structure', theme)
    await page.getByRole('tab', { name: 'Редактирование' }).click()
    await shot(page, 'edit', theme)
    await page.getByRole('tab', { name: 'Скрытие данных' }).click()
    await shot(page, 'redact', theme)
    await page.getByRole('tab', { name: 'Страницы' }).click()
    await shot(page, 'pages', theme)
  })
}
