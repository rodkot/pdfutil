import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { listAnnots, listWidgets, textQuads, type AnnotSpec } from './annots'
import { applyOp, type Op } from './ops'

const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))))
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, 'application/pdf').asPDF()!
const ctx = { open, lib: mupdf }

/** Применяем операции, сохраняем и открываем заново, как при скачивании файла пользователем. */
function run(ops: Op[], name = 'sample.pdf') {
  const doc = open(bytes(name))
  for (const op of ops) applyOp(doc, op, ctx)
  return open(doc.saveToBuffer('garbage').asUint8Array().slice())
}

const annots = (doc: mupdf.PDFDocument, page = 0) => listAnnots(doc.loadPage(page), page)
const widgets = (doc: mupdf.PDFDocument, page = 0) => listWidgets(doc.loadPage(page))
const add = (annot: Partial<AnnotSpec> & Pick<AnnotSpec, 'id' | 'kind'>, page = 0): Op => ({ type: 'addAnnot', page, annot: annot as AnnotSpec })

describe('annotations', () => {
  it('highlights text found by selection points and reports the marked text', () => {
    const doc = open(bytes('sample.pdf'))
    const quads = textQuads(doc.loadPage(0), [72, 100], [200, 105])
    expect(quads.length).toBeGreaterThan(0)
    const out = run([add({ id: 'h1', kind: 'highlight', quads, color: [1, 1, 0], author: 'Тест', contents: 'важно' })])
    const [a] = annots(out)
    expect(a).toMatchObject({ id: 'h1', kind: 'highlight', author: 'Тест', contents: 'важно', color: [1, 1, 0] })
    expect(a.markedText).toContain('Hello world')
  })

  it('creates every kind with its geometry and style', () => {
    const out = run([
      add({ id: 'n', kind: 'note', rect: [500, 60, 520, 80], contents: 'Заметка' }),
      add({ id: 'f', kind: 'freetext', rect: [72, 300, 300, 340], contents: 'Текстовый блок', fontSize: 16, color: [0, 0, 1] }),
      add({ id: 's', kind: 'square', rect: [72, 400, 200, 480], color: [1, 0, 0], fill: [1, 0.9, 0.9], width: 2, opacity: 0.5 }),
      add({ id: 'c', kind: 'circle', rect: [220, 400, 300, 480], color: [0, 0.6, 0] }),
      add({ id: 'l', kind: 'arrow', line: [[72, 520], [300, 560]], color: [0, 0, 0], width: 1.5 }),
      add({ id: 'i', kind: 'ink', ink: [[[100, 600], [150, 620], [200, 600]]], color: [0, 0, 1], width: 3 }),
      add({ id: 't', kind: 'stamp', rect: [350, 600, 500, 650], stamp: 'Approved' }),
    ])
    const byId = Object.fromEntries(annots(out).map((a) => [a.id, a]))
    expect(Object.keys(byId).sort()).toEqual(['c', 'f', 'i', 'l', 'n', 's', 't'])
    expect(byId.n).toMatchObject({ kind: 'note', contents: 'Заметка', rect: [500, 60, 520, 80] })
    expect(byId.f).toMatchObject({ kind: 'freetext', fontSize: 16, color: [0, 0, 1], contents: 'Текстовый блок' })
    expect(byId.s).toMatchObject({ kind: 'square', width: 2, opacity: 0.5, resizable: true })
    expect(byId.s.fill?.map((v) => Math.round(v * 10) / 10)).toEqual([1, 0.9, 0.9])
    expect(byId.l.kind).toBe('arrow')
    expect(byId.i).toMatchObject({ kind: 'ink', resizable: false })
  })

  it('moves, restyles and edits annotations by id', () => {
    const out = run([
      add({ id: 's', kind: 'square', rect: [72, 400, 200, 480], color: [1, 0, 0] }),
      add({ id: 'i', kind: 'ink', ink: [[[100, 600], [200, 600]]] }),
      { type: 'updateAnnot', page: 0, id: 's', patch: { move: [10, 20], color: [0, 0, 1], contents: 'сдвинут' } },
      { type: 'updateAnnot', page: 0, id: 'i', patch: { move: [0, 50] } },
      { type: 'updateAnnot', page: 0, id: 's', patch: { rect: [82, 420, 300, 600] } },
    ])
    const byId = Object.fromEntries(annots(out).map((a) => [a.id, a]))
    expect(byId.s).toMatchObject({ rect: [82, 420, 300, 600], color: [0, 0, 1], contents: 'сдвинут' })
    expect(byId.i.bounds[1]).toBeGreaterThan(640)
  })

  it('threads replies and deletes them with their comment', () => {
    const withReply = run([
      add({ id: 'q', kind: 'note', rect: [500, 60, 520, 80], contents: 'Вопрос?' }),
      add({ id: 'r', kind: 'note', replyTo: 'q', contents: 'Ответ' }),
    ])
    expect(annots(withReply).find((a) => a.id === 'r')?.replyTo).toBe('q')
    const deleted = run([
      add({ id: 'q', kind: 'note', rect: [500, 60, 520, 80] }),
      add({ id: 'r', kind: 'note', replyTo: 'q' }),
      { type: 'deleteAnnot', page: 0, id: 'q' },
    ])
    expect(annots(deleted)).toEqual([])
  })

  it('addresses annotations without /NM by object number', () => {
    const base = run([add({ id: 'x', kind: 'square', rect: [10, 10, 50, 50] })])
    base.loadPage(0).getAnnotations()[0].getObject().delete('NM')
    const [a] = annots(base)
    expect(a.id).toMatch(/^#\d+$/)
    applyOp(base, { type: 'deleteAnnot', page: 0, id: a.id }, ctx)
    expect(annots(base)).toEqual([])
  })

  it('keeps display-space geometry on rotated pages', () => {
    const out = run([
      { type: 'rotate', pages: [0], delta: 90 },
      add({ id: 's', kind: 'square', rect: [100, 50, 300, 150] }),
    ])
    const [x0, y0, x1, y1] = annots(out)[0].rect!.map(Math.round)
    expect([x0, y0, x1, y1]).toEqual([100, 50, 300, 150])
    // После поворота страница альбомная. Ширина прямоугольника на экране больше высоты, как при
    // рисовании.
    const [, , w, h] = out.loadPage(0).getBounds()
    expect(w).toBeGreaterThan(h)
  })

  it('replays deterministically (undo/redo and session restore rely on it)', () => {
    const ops: Op[] = [add({ id: 'a', kind: 'square', rect: [10, 10, 50, 50] }), add({ id: 'b', kind: 'note', rect: [60, 60, 80, 80] })]
    const strip = (d: mupdf.PDFDocument) => annots(d).map(({ modified: _m, ...rest }) => rest)
    expect(strip(run(ops))).toEqual(strip(run(ops)))
  })
})

describe('form fields', () => {
  it('lists widgets with their parameters', () => {
    const w = widgets(open(bytes('structure.pdf')))
    const byName = (n: string) => w.filter((x) => x.name === n)
    expect(byName('full_name')[0]).toMatchObject({ kind: 'text', value: 'Иван Петров', maxLen: 40, required: true, fontSize: 11 })
    expect(byName('comment')[0]).toMatchObject({ multiline: true })
    expect(byName('id')[0]).toMatchObject({ readOnly: true })
    expect(byName('city')[0]).toMatchObject({ kind: 'combo', options: ['Москва', 'Казань', 'Самара'] })
    expect(byName('delivery').map((x) => x.onState)).toEqual(['courier', 'pickup'])
  })

  it('fills every kind of field (Cyrillic included) and keeps it after saving', () => {
    const out = run(
      [
        { type: 'setField', name: 'full_name', value: 'Пётр Сидоров' },
        { type: 'setField', name: 'agree', value: 'Off' },
        { type: 'setField', name: 'delivery', value: 'courier' },
        { type: 'setField', name: 'city', value: 'Самара' },
        { type: 'setField', name: 'tags', value: 'C' },
      ],
      'structure.pdf',
    )
    const w = widgets(out)
    const v = (n: string) => w.find((x) => x.name === n)!.value
    expect([v('full_name'), v('agree'), v('delivery'), v('city'), v('tags')]).toEqual(['Пётр Сидоров', 'Off', 'courier', 'Самара', 'C'])
    // Новое значение должно быть видно и в других программах. Извлечение текста пропускает виджеты,
    // поэтому для проверки встраиваем копию в страницу.
    out.bake(false, true)
    expect(out.loadPage(0).toStructuredText('').asText()).toContain('Пётр Сидоров')
  })

  it('applies a batch of values as one op', () => {
    const out = run([{ type: 'batch', label: 'import', ops: [{ type: 'setField', name: 'full_name', value: 'A' }, { type: 'setField', name: 'id', value: 'B' }] }], 'structure.pdf')
    expect(widgets(out).filter((x) => x.kind === 'text').map((x) => x.value)).toEqual(['A', '', 'B'])
  })

  it('rejects unknown fields', () => {
    expect(() => run([{ type: 'setField', name: 'nope', value: 'x' }], 'structure.pdf')).toThrow(/not found/)
  })

  it('resetting a document without a form is a no-op', () => {
    expect(() => run([{ type: 'resetForm' }])).not.toThrow()
  })

  it('resets the form', () => {
    const out = run([{ type: 'setField', name: 'full_name', value: 'X' }, { type: 'resetForm' }], 'structure.pdf')
    expect(widgets(out).find((x) => x.name === 'full_name')?.value).toBe('')
  })

  it('creates new fields in a document without a form, and fills them', () => {
    const out = run([
      { type: 'addField', page: 0, field: { kind: 'text', name: 'email', rect: [72, 300, 300, 322], fontSize: 12, required: true } },
      { type: 'addField', page: 0, field: { kind: 'checkbox', name: 'subscribe', rect: [72, 330, 86, 344] } },
      { type: 'addField', page: 0, field: { kind: 'combo', name: 'plan', rect: [72, 360, 200, 380], options: ['Базовый', 'Про'] } },
      { type: 'setField', name: 'email', value: 'user@example.com' },
      { type: 'setField', name: 'subscribe', value: 'Yes' },
      { type: 'setField', name: 'plan', value: 'Про' },
    ])
    const w = widgets(out)
    expect(w.map((x) => [x.name, x.kind, x.value])).toEqual([
      ['email', 'text', 'user@example.com'],
      ['subscribe', 'checkbox', 'Yes'],
      ['plan', 'combo', 'Про'],
    ])
    expect(w[0].required).toBe(true)
  })

  it('flattens fields into page content', () => {
    const out = run([{ type: 'setField', name: 'full_name', value: 'Впечатано' }, { type: 'flatten', annots: false, widgets: true }], 'structure.pdf')
    expect(widgets(out)).toEqual([])
    expect(out.loadPage(0).toStructuredText('').asText()).toContain('Впечатано')
  })
})
