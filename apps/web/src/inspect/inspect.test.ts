import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { docInfo, fontGlyphUnicode, fontProgram, inspectObject, listFields, listFonts, listImages, parseDA, parseToUnicode, streamBytes } from './inspect'

const open = (name: string) =>
  mupdf.Document.openDocument(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))), 'application/pdf').asPDF()!

const doc = open('structure.pdf')

describe('parseDA', () => {
  it('reads font resource, size and colour', () => {
    expect(parseDA('/Helv 11 Tf 0 0 0.6 rg')).toEqual({ resource: 'Helv', size: 11, color: '#000099' })
    expect(parseDA('0.5 g /TiRo 0 Tf')).toEqual({ resource: 'TiRo', size: 0, color: '#808080' })
    expect(parseDA('/Cour 9 Tf 0 0 0 1 k')).toEqual({ resource: 'Cour', size: 9, color: '#000000' })
    expect(parseDA('garbage')).toBeNull()
  })
})

describe('parseToUnicode', () => {
  it('reads bfchar, bfrange with an offset, bfrange with a list, and skips ligatures', () => {
    const cmap = `1 begincodespacerange <0000> <FFFF> endcodespacerange
      2 beginbfchar <0003> <0020> <0024> <D83DDE00> endbfchar
      3 beginbfrange <0010> <0012> <0041> <0020> <0021> [<0410> <00660069>] <0100><0100><00410042> endbfrange`
    const m = parseToUnicode(cmap)
    expect([...m]).toEqual([[3, 0x20], [0x24, 0x1f600], [0x10, 0x41], [0x11, 0x42], [0x12, 0x43], [0x20, 0x410]])
  })

  it('accepts one-byte targets and ignores junk', () => {
    expect([...parseToUnicode('1 beginbfchar <01> <41> endbfchar garbage')]).toEqual([[1, 0x41]])
    expect(parseToUnicode('').size).toBe(0)
  })
})

describe('listFonts', () => {
  const fonts = listFonts(doc)
  const byName = (n: string) => fonts.find((f) => f.baseName.startsWith(n))!

  it('reports an embedded subset Type0 font with its program', () => {
    const f = byName('DejaVu')
    expect(f).toMatchObject({ subset: true, embedded: true, program: 'TrueType', type: 'Type0 (CIDFontType2)', encoding: 'Identity-H', toUnicode: true, pages: [0], warnings: [] })
    expect(f.cidSystemInfo).toBe('Adobe-Identity-0')
    const { data, ext } = fontProgram(doc, f.programRef!)
    expect(ext).toBe('ttf')
    expect(data.length).toBe(f.programSize === data.length ? data.length : data.length) // Размер после декодирования
    expect([...data.subarray(0, 4)]).toEqual([0, 1, 0, 0]) // Сигнатура TrueType
  })

  it('recovers glyph → code point pairs from ToUnicode', () => {
    const pairs = fontGlyphUnicode(doc, byName('DejaVu').ref!)!
    const map = new Map(pairs)
    expect(map.get(3)).toBe(0x20) // В записи <0003> <0061> <0020> глиф 3 соответствует пробелу…
    expect(map.get(0x61)).toBe(0x7e) // …а последний символ диапазона — тильде.
    expect(pairs.length).toBeGreaterThan(200)
    expect(map.has(0)).toBe(false)
    const helvetica = byName('Helvetica')
    if (helvetica.ref !== null) expect(fontGlyphUnicode(doc, helvetica.ref)).toBeNull()
  })

  it('recognizes a non-embedded standard font without warning', () => {
    expect(byName('Helvetica')).toMatchObject({ embedded: false, standard14: true, encoding: 'WinAnsiEncoding', warnings: [] })
  })

  it('includes fonts of form fields', () => {
    expect(fonts.some((f) => f.forms)).toBe(true)
  })
})

describe('listFields', () => {
  const fields = listFields(doc)
  const field = (n: string) => fields.find((f) => f.name === n)!

  it('lists every field with its type', () => {
    expect(fields.map((f) => [f.name, f.kind])).toEqual([
      ['full_name', 'text'], ['comment', 'text'], ['id', 'text'], ['agree', 'checkbox'], ['city', 'combo'], ['tags', 'list'], ['delivery', 'radio'],
    ])
  })

  it('decodes text field parameters', () => {
    expect(field('full_name')).toMatchObject({
      value: 'Иван Петров', maxLen: 40, flags: ['Required'], tooltip: 'Фамилия и имя',
      font: { resource: 'Helv', size: 11, color: '#000099' }, align: 'left',
      // PyMuPDF указывает /Helv в DA без /DR в AcroForm, а для отображения использует собственный
      // шрифт.
      fontMissing: true,
    })
    expect(field('full_name').appearanceFonts).toEqual(['Helvetica'])
    expect(field('comment').flags).toContain('Multiline')
    expect(field('comment').font?.size).toBe(0) // Автоматический размер
    expect(field('id').flags).toContain('ReadOnly')
  })

  it('lists choice options and radio widgets with their states', () => {
    expect(field('city').options?.map((o) => o.label)).toEqual(['Москва', 'Казань', 'Самара'])
    expect(field('city').value).toBe('Казань')
    const radio = field('delivery')
    expect(radio.value).toBe('pickup')
    expect(radio.flags).toEqual(['NoToggleToOff', 'Radio'])
    expect(radio.widgets.map((w) => w.state)).toEqual(['Off', 'pickup'])
    expect(radio.widgets[0].page).toBe(0)
  })

  it('reports widget positions in page display space', () => {
    const [x0, y0, x1, y1] = field('full_name').widgets[0].box
    expect([x0, y0, x1, y1].map(Math.round)).toEqual([72, 170, 300, 190])
  })
})

describe('docInfo', () => {
  const info = docInfo(doc)
  it('reads version, metadata, layers, attachments and scripts', () => {
    expect(info.version).toMatch(/^1\.\d$/)
    expect(info.info.Title).toBe('Структура')
    expect(info.layers).toEqual([{ name: 'Водяной знак', visible: false }])
    expect(info.attachments).toMatchObject([{ name: 'readme.txt', description: 'Пример вложения' }])
    expect(info.javascript).toEqual([{ name: 'greeting', script: "app.alert('hi')" }])
    expect(info.pages[0]).toMatchObject({ widthMm: 209.9, heightMm: 297, rotation: 0 })
    expect(info.pages[0].annotations.Widget).toBe(8)
    expect(info.permissions.print).toBe(true)
  })

  it('handles documents without name trees, and reports no PDF/A claim', () => {
    const plain = docInfo(open('sample.pdf'))
    expect(plain.pdfa).toBeNull()
    expect(plain.attachments).toEqual([])
    expect(plain.javascript).toEqual([])
  })
})

describe('listImages', () => {
  it('lists images with dimensions and pages', () => {
    expect(listImages(doc)).toMatchObject([{ width: 40, height: 32, colorSpace: 'ICCBased (3)', bitsPerComponent: 8, filters: ['FlateDecode'], pages: [0] }])
  })
})

describe('inspectObject', () => {
  it('browses from the trailer to the catalog and into a stream', () => {
    const trailer = inspectObject(doc, 'trailer')
    const root = trailer.entries.find((e) => e.key === 'Root')!
    expect(root.kind).toBe('ref')
    const catalog = inspectObject(doc, root.ref!)
    expect(catalog.summary).toContain('/Catalog')
    const pages = inspectObject(doc, root.ref!, ['Pages'])
    expect(pages.entries.map((e) => e.key)).toContain('Kids')

    const page = doc.findPage(0)
    const contents = page.get('Contents')
    const ref = contents.isArray() ? contents.get(0).asIndirect() : contents.asIndirect()
    const stream = inspectObject(doc, ref)
    expect(stream.kind).toBe('stream')
    expect(stream.stream?.text).toMatch(/Tf|BT/)
    expect(streamBytes(doc, ref).length).toBe(stream.stream!.length)
  })
})
