import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { applyOp, type Op } from './ops'

const fixture = (name: string) =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))))

const open = (bytes: Uint8Array) => mupdf.Document.openDocument(bytes, 'application/pdf').asPDF()!
const ctx = { open, lib: mupdf }

function firstLine(doc: mupdf.PDFDocument, i: number): string {
  const page = doc.loadPage(i)
  const text = page.toStructuredText('').asText().split('\n')[0]
  page.destroy()
  return text
}

function run(ops: Op[], name = 'sample.pdf') {
  const doc = open(fixture(name))
  for (const op of ops) applyOp(doc, op, ctx)
  // Проверяем PDF после сохранения и повторного открытия, чтобы исключить зависимость от состояния в
  // памяти.
  return open(doc.saveToBuffer('garbage').asUint8Array().slice())
}

describe('applyOp', () => {
  it('rotates pages and accumulates rotation', () => {
    const doc = run([
      { type: 'rotate', pages: [0], delta: 90 },
      { type: 'rotate', pages: [0], delta: 270 },
      { type: 'rotate', pages: [1], delta: 90 },
    ])
    expect(doc.findPage(0).getInheritable('Rotate').asNumber()).toBe(0)
    expect(doc.findPage(1).getInheritable('Rotate').asNumber()).toBe(90)
    const [x0, y0, x1, y1] = doc.loadPage(1).getBounds()
    expect([x1 - x0, y1 - y0]).toEqual([842, 595])
  })

  it('deletes pages regardless of order and duplicates', () => {
    const doc = run([{ type: 'delete', pages: [0, 2, 0] }])
    expect(doc.countPages()).toBe(1)
    expect(firstLine(doc, 0)).toContain('Глава 2')
  })

  it('reorders, extracts and duplicates via rearrange', () => {
    const doc = run([{ type: 'rearrange', order: [2, 0, 0] }])
    expect(doc.countPages()).toBe(3)
    expect([0, 1, 2].map((i) => firstLine(doc, i).slice(0, 7))).toEqual(['Глава 3', 'Глава 1', 'Глава 1'])
  })

  it('inserts blank pages and pages from another file', () => {
    const doc = run([
      { type: 'insertBlank', at: 1, width: 300, height: 400 },
      { type: 'insertFrom', at: 0, data: fixture('compare_a.pdf'), pages: [1] },
    ])
    expect(doc.countPages()).toBe(5)
    expect(firstLine(doc, 0)).toContain('Ответственность')
    const [, , w, h] = doc.loadPage(2).getBounds()
    expect([w, h]).toEqual([300, 400])
  })

  it('crops pages and sets metadata', () => {
    const doc = run([
      { type: 'crop', pages: [0], box: [0, 0, 300, 300] },
      { type: 'setMeta', key: 'info:Title', value: 'Новый' },
    ])
    const [x0, y0, x1, y1] = doc.loadPage(0).getBounds()
    expect([x1 - x0, y1 - y0]).toEqual([300, 300])
    expect(doc.getMetaData('info:Title')).toBe('Новый')
  })
})
