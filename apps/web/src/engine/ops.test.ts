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

  it('rotates only the chosen duplicate, including after repeated copies', () => {
    const doc = run([
      { type: 'rearrange', order: [0, 0, 0, 1, 1, 2] },
      { type: 'rotate', pages: [1, 4], delta: 90 },
    ])
    const pages = Array.from({ length: 6 }, (_, i) => doc.findPage(i))
    expect(new Set(pages.map((p) => p.asIndirect())).size).toBe(6)
    expect(pages.map((p) => p.getInheritable('Rotate').asNumber())).toEqual([0, 90, 0, 0, 90, 0])
  })

  it('retains editable fields, grouped widgets, notes and remapped destinations', () => {
    const source = open(fixture('structure.pdf'))
    applyOp(source, { type: 'setField', name: 'full_name', value: 'Test' }, ctx)
    const note = source.loadPage(0).createAnnotation('Text')
    note.setContents('Copied note')
    note.update()
    const data = source.saveToBuffer('').asUint8Array().slice()
    const doc = run([{ type: 'insertFrom', at: 1, data, pages: [1, 0] }])
    const page = doc.loadPage(2)
    expect(page.getAnnotations().map((a) => a.getContents())).toContain('Copied note')
    expect(page.getWidgets()).toHaveLength(8)
    expect(doc.getTrailer().get('Root', 'AcroForm', 'Fields').length).toBe(7)
    expect(page.getWidgets()[0].getValue()).toBe('Test')
    expect(page.getWidgets().filter((w) => w.getName() === 'delivery')).toHaveLength(2)
    expect(page.getLinks()[0].getURI()).toContain('https://')
    expect(doc.resolveLink(page.getLinks()[1])).toBe(1)
    applyOp(doc, { type: 'setField', name: 'full_name', value: 'Updated' }, ctx)
    expect(page.getWidgets()[0].getValue()).toBe('Updated')
  })

  it('rejects a locked page before it can be inserted as blank content', () => {
    const data = open(fixture('sample.pdf')).saveToBuffer('encrypt=aes-256,user-password=test').asUint8Array().slice()
    const target = open(fixture('compare_a.pdf'))
    expect(() => applyOp(target, { type: 'insertFrom', at: 0, data, pages: [0] }, ctx)).toThrow(/locked/)
    expect(target.countPages()).toBe(2)
    expect(firstLine(target, 0)).toContain('Договор поставки')
  })

  it('keeps duplicate form fields independent', () => {
    const doc = run([{ type: 'rearrange', order: [0, 0, 1] }], 'structure.pdf')
    const name = doc.loadPage(1).getWidgets()[0].getName()
    expect(name).not.toBe('full_name')
    applyOp(doc, { type: 'setField', name, value: 'Copy' }, ctx)
    expect(doc.loadPage(0).getWidgets()[0].getValue()).not.toBe('Copy')
    expect(doc.resolveLink(doc.loadPage(1).getLinks()[1])).toBe(2)
  })

  it('resolves named link destinations into the transferred pages', () => {
    const src = open(fixture('structure.pdf'))
    const action = src.findPage(0).get('Annots', 9, 'A')
    src.getTrailer().get('Root').put('Dests', { Appendix: action.get('D') })
    action.put('D', src.newName('Appendix'))
    const data = src.saveToBuffer('').asUint8Array().slice()
    const doc = run([{ type: 'insertFrom', at: 1, data }])
    expect(doc.resolveLink(doc.loadPage(1).getLinks()[1])).toBe(2)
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
