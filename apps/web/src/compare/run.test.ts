import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { compareDocuments } from './run'

const open = (name: string) =>
  mupdf.Document.openDocument(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))), 'application/pdf').asPDF()!

describe('compareDocuments on real PDFs', () => {
  const result = compareDocuments(mupdf, open('compare_a.pdf'), open('compare_b.pdf'))
  const summary = result.changes.map((c) => [c.kind, c.aText, c.bText])

  it('aligns pages, detecting the inserted appendix', () => {
    expect(result.pairs).toEqual([
      { a: 0, b: 0 },
      { a: null, b: 1 },
      { a: 1, b: 2 },
    ])
  })

  it('finds text changes in reading order', () => {
    expect(summary).toContainEqual(['replace', '10', '15'])
    expect(summary).toContainEqual(['insert', '', 'Доставка оплачивается покупателем.'])
    expect(summary).toContainEqual(['insert', '', 'Приложение Спецификация товара.'])
    const ids = result.changes.map((c) => c.id)
    expect(ids).toEqual([...ids].sort((x, y) => x - y))
  })

  it('finds the formatting change of the price', () => {
    const f = result.changes.find((c) => c.kind === 'format')
    expect(f).toMatchObject({ bText: '1000 рублей.', format: { size: [12, 14], color: [0, 0xcc0000] } })
  })

  it('finds the changed stamp as a graphics change, and nothing visual inside text', () => {
    const visual = result.changes.filter((c) => c.kind === 'visual')
    expect(visual).toHaveLength(1)
    const [x0, y0, x1, y1] = visual[0].b[0].boxes[0]
    // Квадратный и круглый штампы занимают одну область 400…500 × 600…700.
    expect(x0).toBeGreaterThan(390)
    expect(y0).toBeGreaterThan(590)
    expect(x1).toBeLessThan(510)
    expect(y1).toBeLessThan(710)
  })

  it('in pixel mode, reports text differences as visual regions too', () => {
    const pix = compareDocuments(mupdf, open('compare_a.pdf'), open('compare_b.pdf'), { pixel: true })
    const boxes = pix.changes.filter((c) => c.kind === 'visual').map((c) => c.b[0].boxes[0])
    // Одна область покрывает изменённые строки при y≈96–170 (10 → 15, цена, добавленная строка),
    // другая — штамп.
    expect(boxes.some(([, y0, , y1]) => y0 < 110 && y1 > 150)).toBe(true)
    expect(boxes.some(([x0, y0]) => x0 > 390 && y0 > 590)).toBe(true)
    expect(compareDocuments(mupdf, open('sample.pdf'), open('sample.pdf'), { pixel: true }).changes).toEqual([])
  })

  it('reports no changes for identical documents', () => {
    expect(compareDocuments(mupdf, open('sample.pdf'), open('sample.pdf')).changes).toEqual([])
  })
})

it('applies exclusion rectangles to text, formatting and visual changes', () => {
  const run = (regions: [number, number, number, number][]) =>
    compareDocuments(mupdf, open('compare_a.pdf'), open('compare_b.pdf'), { regions, pixel: true })
  const textOnly = run([[0.6, 0.65, 0.9, 0.9]])
  expect(textOnly.changes.some((c) => c.kind === 'replace')).toBe(true)
  expect(textOnly.changes.some((c) => c.kind === 'visual' && c.a[0].boxes[0][1] > 550)).toBe(false)
  expect(run([[0, 0, 1, 1]]).changes).toEqual([])
})

it('original comparison catches edits that preserve every word', () => {
  const source = open('sample.pdf')
  const current = open('sample.pdf')
  current.findPage(0).put('Rotate', 90)
  current.insertPage(-1, current.addPage([0, 0, 595, 842], 0, {}, ''))
  const note = current.loadPage(1).createAnnotation('Square')
  note.setRect([250, 300, 500, 500])
  note.setBorderWidth(6)
  note.update()
  const result = compareDocuments(mupdf, source, current, { reviewEdits: true })
  expect(result.changes.filter((c) => c.kind === 'visual').map((c) => c.b[0].page)).toEqual([0, 1, 3])
})
