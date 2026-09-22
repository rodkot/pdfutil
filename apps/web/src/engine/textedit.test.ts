import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { applyOp, type Op } from './ops'
import { detectAlign, findPattern, parseToUnicode, planFont, replaceEdits, similarBaseFont, textBlocks, toUnicodeCMap, wrapText, type TextBlock, type TextEdit } from './textedit'

const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))))
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, 'application/pdf').asPDF()!
const ctx = { open, lib: mupdf }

function run(ops: Op[], name = 'sample.pdf') {
  const doc = open(bytes(name))
  for (const op of ops) applyOp(doc, op, ctx)
  // Намеренно включаем устранение дубликатов при сохранении. Раньше оно приводило к потере повторных
  // правок, см. textedit.ts.
  return open(doc.saveToBuffer('garbage=deduplicate,compress').asUint8Array().slice())
}
const pageText = (doc: mupdf.PDFDocument, i = 0) => doc.loadPage(i).toStructuredText('').asText()
const blocks = (doc: mupdf.PDFDocument, i = 0) => textBlocks(doc.loadPage(i), i)

/** Строит операцию замены текста блока, которую отправляет редактор. */
function editOf(b: TextBlock, text: string, patch: Partial<TextEdit> = {}): Op {
  return {
    type: 'editText',
    page: Number(b.id.split(':')[0]),
    edit: { region: b.bbox, text, origin: b.lines[0].origin, width: b.lines.length > 1 ? b.bbox[2] - b.bbox[0] : 0, lineHeight: b.lineHeight, align: b.align, style: b.style, ...patch },
  }
}

describe('helpers', () => {
  it('parses ToUnicode bfchar and bfrange (incl. array form)', () => {
    const map = parseToUnicode(`
      2 beginbfchar
      <0003> <0020>
      <0010> <0416>
      endbfchar
      2 beginbfrange
      <0020> <0022> <0041>
      <0030> <0031> [<0431> <0432>]
      endbfrange`)
    expect(map.get(0x20)).toBe(3)
    expect(map.get(0x416)).toBe(0x10)
    expect([map.get(0x41), map.get(0x42), map.get(0x43)]).toEqual([0x20, 0x21, 0x22])
    expect([map.get(0x431), map.get(0x432)]).toEqual([0x30, 0x31])
  })

  it('wraps words to width, keeps paragraphs, splits overlong words', () => {
    const m = (s: string) => s.length // Одна единица на символ
    expect(wrapText('aa bb cc dd', 5, m)).toEqual(['aa bb', 'cc dd'])
    expect(wrapText('one\ntwo three', 7, m)).toEqual(['one', 'two', 'three'])
    expect(wrapText('abcdefghij', 4, m)).toEqual(['abcd', 'efgh', 'ij'])
    expect(wrapText('no wrap at all', 0, m)).toEqual(['no wrap at all'])
  })

  it('builds a ToUnicode CMap that round-trips through the parser', () => {
    const cmap = toUnicodeCMap(new Map([[0x15a, 0x416], [3, 32], [0x200, 0x1f600]]))
    const back = parseToUnicode(cmap)
    expect(back.get(0x416)).toBe(0x15a)
    expect(back.get(32)).toBe(3)
    expect(back.get(0x1f600)).toBe(0x200) // За пределами основной многоязычной плоскости символ кодируется суррогатной парой.
  })

  it('picks a similar standard font', () => {
    expect(similarBaseFont('ABCDEF+TimesNewRomanPS-BoldMT')).toBe('Times-Bold')
    expect(similarBaseFont('Arial-ItalicMT')).toBe('Helvetica-Oblique')
    expect(similarBaseFont('DejaVu Sans Mono')).toBe('Courier')
    expect(similarBaseFont('PT Serif')).toBe('Times-Roman')
    expect(similarBaseFont('DejaVu Sans Book')).toBe('Helvetica')
    expect(similarBaseFont('Whatever', { serif: true, bold: true })).toBe('Times-Bold')
  })

  it('detects alignment', () => {
    const l = (x0: number, x1: number) => ({ bbox: [x0, 0, x1, 10] as [number, number, number, number] })
    expect(detectAlign([l(72, 300), l(72, 250)])).toBe('left')
    expect(detectAlign([l(100, 300), l(150, 250), l(180, 220)])).toBe('center')
    expect(detectAlign([l(100, 300), l(150, 300), l(200, 300)])).toBe('right')
  })
})

describe('textBlocks', () => {
  it('returns paragraphs with style, baseline origin and line height', () => {
    const b = blocks(open(bytes('sample.pdf')))
    expect(b.map((x) => x.text)).toEqual(['Глава 1. Введение', 'Hello world. Это тестовый документ PDFUtil.', 'Первая страница.'])
    expect(b[0].style).toMatchObject({ size: 20, color: [0, 0, 0] })
    expect(b[0].style.font).toMatch(/DejaVu/)
    expect(b[1].lines[0].origin.map(Math.round)).toEqual([72, 108])
    expect(b[1].mixed).toBe(false)
  })
})

describe('editText', () => {
  it('replaces a line, reusing the embedded font when it has every glyph', () => {
    const doc = open(bytes('sample.pdf'))
    const [, line] = blocks(doc)
    const text = 'Это документ.' // Все символы уже встречаются на странице в этом шрифте.
    expect(planFont(mupdf, doc.loadPage(0), line.style, text)).toMatchObject({ substituted: false, used: line.style.font })
    const out = run([editOf(line, text)])
    expect(pageText(out)).toContain('Это документ.')
    expect(pageText(out)).not.toContain('Hello world')
    // Соседние абзацы не изменились.
    expect(pageText(out)).toContain('Глава 1. Введение')
    expect(pageText(out)).toContain('Первая страница.')
    // Программа шрифта та же. При записи используется внутреннее имя шрифта.
    expect(blocks(out).find((b) => b.text === 'Это документ.')?.style.font).toMatch(/DejaVu/)
  })

  it('substitutes a similar font when a glyph is missing from the subset, and says which', () => {
    const doc = open(bytes('sample.pdf'))
    const [, line] = blocks(doc)
    const plan = planFont(mupdf, doc.loadPage(0), line.style, 'Щука и ёж')
    expect(plan).toMatchObject({ substituted: true, used: 'Helvetica' })
    expect(plan.missing).toContain('Щ')
    const out = run([editOf(line, 'Щука и ёж')])
    expect(pageText(out)).toContain('Щука и ёж')
  })

  it('keeps position, size and colour of the edited text', () => {
    const [, line] = blocks(open(bytes('sample.pdf')))
    const out = run([editOf(line, 'Новый текст', { style: { ...line.style, color: [0.8, 0, 0] } })])
    const edited = blocks(out).find((b) => b.text === 'Новый текст')!
    expect(edited.lines[0].origin.map(Math.round)).toEqual([72, 108])
    expect(edited.style.size).toBe(12)
    expect(edited.style.color.map((v) => Math.round(v * 10) / 10)).toEqual([0.8, 0, 0])
  })

  it('wraps a paragraph to its width with its line height, and aligns', () => {
    const [, line] = blocks(open(bytes('sample.pdf')))
    const long = 'Это длинный абзац, который не помещается в одну строку и должен переноситься по ширине блока.'
    const out = run([editOf(line, long, { width: 200, lineHeight: 15 })])
    const lines = blocks(out).filter((b) => /абзац|помещается|переноситься|блока/.test(b.text)).flatMap((b) => b.lines)
    expect(lines.length).toBeGreaterThan(2)
    for (const l of lines) expect(l.bbox[2]).toBeLessThanOrEqual(72 + 200 + 1)
    expect(Math.round(lines[1].origin[1] - lines[0].origin[1])).toBe(15)

    const centered = run([editOf(line, 'Центр', { width: 400, align: 'center' })])
    const c = blocks(centered).find((b) => b.text === 'Центр')!
    expect(Math.abs((c.bbox[0] + c.bbox[2]) / 2 - (72 + 200))).toBeLessThan(2)
  })

  it('keeps a line re-set in another font as its own paragraph', () => {
    const doc = open(bytes('sample.pdf'))
    const [, , last] = blocks(doc)
    applyOp(doc, editOf(last, 'Щука — первая!', { style: { font: 'Times-Bold', size: 16, color: [0, 0, 0] } }), ctx)
    const texts = blocks(doc).map((b) => b.text)
    expect(texts).toContain('Щука — первая!')
    expect(texts).toContain('Hello world. Это тестовый документ PDFUtil.')
  })

  it('deletes text when the new text is empty', () => {
    const [, line] = blocks(open(bytes('sample.pdf')))
    const out = run([editOf(line, '')])
    expect(pageText(out)).not.toContain('Hello world')
    expect(pageText(out)).toContain('Первая страница.')
  })

  it('adds new text at a point', () => {
    const out = run([{ type: 'editText', page: 1, edit: { text: 'Добавлено', origin: [300, 400], width: 0, lineHeight: 17, align: 'left', style: { font: 'Times-Bold', size: 14, color: [0, 0, 1] } } }])
    const b = blocks(out, 1).find((x) => x.text === 'Добавлено')!
    expect(b.style.font).toMatch(/Times.*Bold|Bold/)
    expect(b.lines[0].origin.map(Math.round)).toEqual([300, 400])
  })

  it('edits correctly on a rotated page', () => {
    const rotated = run([{ type: 'rotate', pages: [0], delta: 90 }])
    const doc = open(rotated.saveToBuffer('').asUint8Array().slice())
    const [, line] = blocks(doc)
    applyOp(doc, editOf(line, 'Повёрнуто'), ctx)
    const b = blocks(doc).find((x) => x.text === 'Повёрнуто')!
    // То же положение на экране, что у заменённой строки.
    expect(b.lines[0].origin.map(Math.round)).toEqual(line.lines[0].origin.map(Math.round))
  })

  it('supports several edits on one page and replays deterministically', () => {
    const doc = open(bytes('sample.pdf'))
    const [title, line] = blocks(doc)
    const ops: Op[] = [editOf(title, 'Раздел 1'), editOf(line, 'Первая правка')]
    const a = run(ops)
    const b = run(ops)
    expect(pageText(a)).toBe(pageText(b))
    expect(pageText(a)).toContain('Раздел 1')
    expect(pageText(a)).toContain('Первая правка')
  })

  it('shrinks output with font subsetting on save', () => {
    const [, line] = blocks(open(bytes('sample.pdf')))
    const doc = run([editOf(line, 'Щука')]) // Подключается полный шрифт Helvetica.
    const full = doc.saveToBuffer('garbage=deduplicate,compress').asUint8Array().length
    doc.subsetFonts()
    const small = doc.saveToBuffer('garbage=deduplicate,compress').asUint8Array()
    expect(small.length).toBeLessThan(full)
    expect(pageText(open(small.slice()))).toContain('Щука')
  })
})

describe('find and replace', () => {
  it('matches case-insensitively and by whole word (Unicode-aware)', () => {
    expect('Договор договора ДОГОВОР'.match(findPattern('договор', {}))).toHaveLength(3)
    expect('Договор договора ДОГОВОР'.match(findPattern('договор', { wholeWord: true }))).toHaveLength(2)
    expect('Договор договора'.match(findPattern('Договор', { caseSensitive: true, wholeWord: true }))).toHaveLength(1)
    expect('a.b axb'.match(findPattern('a.b', {}))).toHaveLength(1) // Буквальная строка без регулярного выражения
  })

  it('replaces across pages via line edits', () => {
    const doc = open(bytes('sample.pdf'))
    const ops: Op[] = []
    let count = 0
    for (let i = 0; i < doc.countPages(); i++) {
      const r = replaceEdits(blocks(doc, i), 'договор', 'контракт')
      count += r.count
      ops.push(...r.edits.map((edit) => ({ type: 'editText' as const, page: i, edit })))
    }
    expect(count).toBe(2)
    const out = run(ops)
    const text = pageText(out, 1)
    expect(text).toContain('Вторая страница с текстом для поиска: контракт.')
    expect(text).toContain('Срок действия контракта — 12 месяцев.')
    expect(text).not.toMatch(/договор/i)
    expect(pageText(out, 0)).toContain('Hello world') // Страница без правок
  })
})
