import type { CompareResult } from './diff'
import { buildReport, type ReportLabels } from './report'

const labels: ReportLabels = {
  title: 'Сравнение', base: 'Исходный', revised: 'Изменённый', generated: 'Создан', total: 'Всего', page: 'Страница',
  noChanges: 'Нет отличий', was: 'Было', now: 'Стало',
  kind: { insert: 'Добавлено', delete: 'Удалено', replace: 'Изменено', format: 'Оформление', layout: 'Вёрстка', visual: 'Графика' },
}

describe('buildReport', () => {
  const result: CompareResult = {
    pairs: [{ a: 0, b: 0 }],
    changes: [
      { id: 0, kind: 'replace', a: [{ page: 0, boxes: [] }], b: [{ page: 0, boxes: [] }], aText: '10', bText: '<script>alert(1)</script>' },
      { id: 1, kind: 'format', a: [{ page: 0, boxes: [] }], b: [{ page: 0, boxes: [] }], aText: 'x', bText: 'x', format: { size: [12, 14], color: [0, 0xcc0000] } },
      { id: 2, kind: 'layout', a: [{ page: 0, boxes: [] }], b: [{ page: 0, boxes: [] }], aText: '<label>', bText: '<label>', shift: [-8, -5.5] },
    ],
  }
  const html = buildReport(result, { a: 'a.pdf', b: 'b "new".pdf' }, labels, (_s, p) => String(p + 1), { date: new Date(0) })

  it('escapes document text', () => {
    expect(html).not.toContain('<script>alert')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('b &quot;new&quot;.pdf')
  })

  it('lists changes with pages and formatting details', () => {
    expect(html).toContain('<del>10</del>')
    expect(html).toContain('12 pt → 14 pt')
    expect(html).toContain('#cc0000')
    expect(html).toContain('<td class="nw">1 → 1</td>')
  })

  it('показывает направление сдвига и экранирует текст перемещённого фрагмента', () => {
    expect(html).toContain('Вёрстка')
    expect(html).toContain('&lt;label&gt;')
    expect(html).toContain('← 8 pt · ↑ 5.5 pt')
  })

  it('says so when there are no differences', () => {
    expect(buildReport({ pairs: [], changes: [] }, { a: 'a', b: 'b' }, labels, () => '1')).toContain('<p>Нет отличий</p>')
  })
})

it('экранирует комментарии рецензента в HTML', () => {
  const html = buildReport({ pairs: [], changes: [{ id: 0, kind: 'visual', a: [], b: [], aText: '', bText: '' }] },
    { a: 'A', b: 'B' }, labels, () => '', {
      reviews: { 0: { status: 'checked', comment: '<img onerror="test">' } },
      statuses: { checked: 'Проверено', accepted: 'Допустимо', pending: 'Не проверено', error: 'Ошибка' },
    })
  expect(html).toContain('Проверено')
  expect(html).toContain('&lt;img onerror=&quot;test&quot;&gt;')
  expect(html).not.toContain('<img onerror')
})
