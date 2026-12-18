import { expect, it } from 'vitest'
import { compareWords, type Change, type Word } from './diff'
import { changedPairs, clusterMarkers, groupChanges, toPoints, visibleRows } from './review'

it('переводит миллиметры в пункты и применяет допуск по обеим осям', () => {
  const word: Word = { text: 'Счёт', page: 0, box: [10, 14, 24, 26], font: 'F1', size: 12, color: 0 }
  const count = (tolerance: number) => compareWords([word], [{ ...word, origin: [10.5, 16] }], 1, 1, { layout: true, tolerance }).changes.length
  expect(count(toPoints(1, 'mm'))).toBe(0)
  expect(count(toPoints(2, 'pt'))).toBe(0)
  expect(count(toPoints(1, 'pt'))).toBe(1)
  expect(toPoints(-12, 'mm')).toBe(0)
})

const change: Change = { id: 0, kind: 'layout', aText: 'A', bText: 'A', a: [{ page: 0, boxes: [] }], b: [{ page: 2, boxes: [] }], shift: [8, 2] }

it('группирует одинаковые переносы и оформление без потери отдельных записей', () => {
  const format: Change = { ...change, kind: 'format', shift: undefined, format: { size: [10, 12] }, id: 1 }
  const list: Change[] = [change, format, { ...change, id: 2 }, { ...format, id: 3 }, { ...change, shift: [10, 2], id: 4 }]
  expect(groupChanges(list, true).map((g) => g.map((c) => c.id))).toEqual([[0, 2], [1, 3], [4]])
  expect(groupChanges(list, false).flat()).toEqual(list)
})

it('сохраняет обе страницы переноса и непарную страницу', () => {
  const pairs = [{ a: 0, b: 0 }, { a: 1, b: 1 }, { a: 2, b: 2 }, { a: null, b: 3 }]
  expect(changedPairs(pairs, [change])).toEqual([pairs[0], pairs[2], pairs[3]])
  expect(changedPairs(pairs, [])).toEqual([pairs[3]])
})

it('объединяет перекрывающиеся метки карты в порядке просмотра и разделяет при увеличении', () => {
  const markers = [20, 10, 500].map((offset, id) => ({ offset, change: { ...change, id } }))
  const groups = clusterMarkers(markers, 1000, 400)
  expect(groups.map((g) => g.changes.map((c) => c.id))).toEqual([[1, 0], [2]])
  expect(groups[1].position).toBe(0.5)
  expect(clusterMarkers(markers, 1000, 1200)).toHaveLength(3)
})

it('отрисовывает видимые строки разной высоты и запас вокруг них при переходах по карте', () => {
  const rows = Array.from({ length: 1000 }, (_, index) => ({ index, start: 24 + index * 600 + index % 2 * 50 }))
  expect(visibleRows(rows, 0, 640)).toEqual(rows.slice(0, 3))
  expect(visibleRows(rows, 300050, 720)).toEqual(rows.slice(498, 504))
  expect(visibleRows(rows, 599600, 500)).toEqual(rows.slice(-3))
  expect(visibleRows([], 0, 960)).toEqual([])
})
