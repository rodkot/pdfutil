import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { findTextMatches, listAnnots, REDACT_PATTERNS, type AnnotSpec } from './annots'
import { applyOp, type Op } from './ops'
import { textBlocks } from './textedit'

const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))))
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, 'application/pdf').asPDF()!
const ctx = { open, lib: mupdf }
function run(ops: Op[], name = 'sample.pdf') {
  const doc = open(bytes(name))
  for (const op of ops) applyOp(doc, op, ctx)
  return open(doc.saveToBuffer('garbage=compact').asUint8Array().slice())
}
const text = (d: mupdf.PDFDocument, i = 0) => d.loadPage(i).toStructuredText('').asText()
const mark = (page: number, spec: Partial<AnnotSpec>): Op => ({ type: 'addAnnot', page, annot: { id: `r${Math.random()}`, kind: 'redact', ...spec } as AnnotSpec })
const apply: Op = { type: 'applyRedactions', boxes: true, images: 'pixels' }

describe('redaction', () => {
  it('marks are reviewable annotations until applied', () => {
    const doc = run([mark(0, { rect: [60, 90, 400, 115] })])
    expect(listAnnots(doc.loadPage(0), 0).map((a) => a.kind)).toEqual(['redact'])
    expect(text(doc)).toContain('Hello world') // Пока ничего не удалено.
  })

  it('removes text under an area for good (not just covered)', () => {
    const doc = run([mark(0, { rect: [60, 90, 400, 115] }), apply])
    expect(text(doc)).not.toContain('Hello world')
    expect(text(doc)).toContain('Первая страница.')
    // Глифы исчезли также из исходных потоков содержимого.
    expect(listAnnots(doc.loadPage(0), 0)).toEqual([])
  })

  it('removes exactly the matched text', () => {
    const src = open(bytes('sample.pdf'))
    const [m] = findTextMatches(src.loadPage(1), 1, /договор(?!\p{L})/u) // Граница слова \b в JavaScript ориентирована на ASCII.
    expect(m.text).toBe('договор')
    const doc = run([mark(1, { quads: m.quads }), apply])
    expect(text(doc, 1)).not.toContain('поиска: договор')
    expect(text(doc, 1)).toContain('Срок действия договора') // Другое вхождение сохранено.
  })

  it('rewrites image pixels under the mark', () => {
    const before = open(bytes('scan.pdf'))
    let imgBefore = new Uint8Array()
    before.findPage(0).get('Resources').get('XObject').forEach((x) => {
      if (x.isStream()) imgBefore = x.readRawStream().asUint8Array().slice()
    })
    expect(imgBefore.length).toBeGreaterThan(0)
    const doc = run([mark(0, { rect: [50, 50, 300, 150] }), { type: 'applyRedactions', boxes: false, images: 'pixels' }], 'scan.pdf')
    let changed = false
    doc.findPage(0).get('Resources').get('XObject').forEach((x) => {
      if (!x.isStream()) return
      const raw = x.readRawStream().asUint8Array()
      changed ||= raw.length !== imgBefore.length || raw.some((v, i) => v !== imgBefore[i])
    })
    expect(changed).toBe(true)
  })

  it('finds personal data by pattern', () => {
    const t = (s: string, re: RegExp) => s.match(new RegExp(re.source, 'gu'))
    expect(t('пишите: ivan.petrov@mail.ru или a@b.рф', REDACT_PATTERNS.email)).toEqual(['ivan.petrov@mail.ru', 'a@b.рф'])
    expect(t('тел. +7 (913) 123-45-67, 8 913 123 45 67', REDACT_PATTERNS.phone)).toHaveLength(2)
    expect(t('карта 4276 3801 2345 6789', REDACT_PATTERNS.card)).toEqual(['4276 3801 2345 6789'])
    expect(t('СНИЛС 112-233-445 95', REDACT_PATTERNS.snils)).toEqual(['112-233-445 95'])
    expect(t('паспорт 45 06 123456', REDACT_PATTERNS.passport)).toEqual(['45 06 123456'])
    expect(t('ИНН 7707083893', REDACT_PATTERNS.inn)).toEqual(['ИНН 7707083893'])
    expect(t('сервер 192.168.1.10', REDACT_PATTERNS.ip)).toEqual(['192.168.1.10'])
  })

  it('text edits never apply pending redact marks by accident', () => {
    const doc = open(bytes('sample.pdf'))
    applyOp(doc, mark(0, { rect: [60, 250, 300, 290] }), ctx) // В другой части страницы
    const [, , last] = textBlocks(doc.loadPage(0), 0)
    applyOp(doc, { type: 'editText', page: 0, edit: { region: last.bbox, text: 'Изменено', origin: last.lines[0].origin, width: 0, lineHeight: 14, align: 'left', style: { font: 'Helvetica', size: 12, color: [0, 0, 0] } } }, ctx)
    expect(listAnnots(doc.loadPage(0), 0).map((a) => a.kind)).toEqual(['redact'])
  })

  it('strips metadata', () => {
    const doc = run([{ type: 'stripMetadata' }])
    expect(doc.getMetaData('info:Title')).toBeFalsy()
    expect(doc.getMetaData('info:Author')).toBeFalsy()
  })
})
