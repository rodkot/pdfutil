import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { hitTest, pageObjects, type PageObject } from './pageObjects'

const open = (name: string) =>
  mupdf.Document.openDocument(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))), 'application/pdf').asPDF()!

const of = <K extends PageObject['kind']>(objs: PageObject[], kind: K) => objs.filter((o): o is Extract<PageObject, { kind: K }> => o.kind === kind)

describe('pageObjects', () => {
  const objs = pageObjects(open('structure.pdf'), 0)

  it('splits text into runs with font, size, colour and the font object', () => {
    const title = of(objs, 'text').find((t) => t.text === 'Анкета')!
    expect(title).toMatchObject({ size: 20, color: '#000000' })
    expect(title.font).toMatch(/DejaVu/)
    expect(title.ref).toBeGreaterThan(0)
    expect(title.fontInfo).toMatchObject({ embedded: true, subset: true, program: 'TrueType' })
    const helv = of(objs, 'text').find((t) => t.text.startsWith('Standard Helvetica'))!
    expect(helv.fontInfo).toMatchObject({ embedded: false, standard14: true })
    const link = of(objs, 'text').find((t) => t.text === 'https://pdfutil.example')!
    expect(link.color).toBe('#0000ff')
  })

  it('reports images with pixel size, effective dpi and object number', () => {
    const [img] = of(objs, 'image')
    expect(img).toMatchObject({ width: 40, height: 32, bitsPerComponent: 8, colorSpace: 'ICCBased (3)' })
    // 40 пикселей на 100 пунктов дают 29 точек на дюйм.
    expect(img.dpi).toEqual([29, 29])
    expect(img.ref).toBeGreaterThan(0)
  })

  it('lists form widgets with their field and links with their targets', () => {
    const name = of(objs, 'widget').find((w) => w.name === 'full_name')!
    expect(name).toMatchObject({ fieldType: 'text', value: 'Иван Петров' })
    expect(name.field?.maxLen).toBe(40)
    const links = of(objs, 'link')
    expect(links.find((l) => l.uri === 'https://pdfutil.example')).toBeTruthy()
    expect(links.find((l) => l.targetPage === 1)).toBeTruthy()
  })

  it('finds vector graphics', () => {
    const [stamp] = of(pageObjects(open('compare_a.pdf'), 0), 'vector')
    expect(stamp).toMatchObject({ stroked: true, rectangle: true, color: '#0000cc' })
    expect(stamp.bbox.map(Math.round)).toEqual([399, 599, 502, 702])
  })

  it('lists annotations', () => {
    const doc = open('sample.pdf')
    const a = doc.loadPage(0).createAnnotation('Square')
    a.setRect([100, 300, 200, 400])
    a.setContents('Проверить')
    a.update()
    const [ann] = of(pageObjects(doc, 0), 'annotation')
    expect(ann).toMatchObject({ type: 'Square', contents: 'Проверить' })
  })

  it('hit-tests the smallest object under the point, honouring kind filters', () => {
    const title = of(objs, 'text').find((t) => t.text === 'Анкета')!
    const [x, y] = [(title.bbox[0] + title.bbox[2]) / 2, (title.bbox[1] + title.bbox[3]) / 2]
    expect(hitTest(objs, x, y, ['text', 'image', 'vector', 'widget', 'link', 'annotation'])?.id).toBe(title.id)
    expect(hitTest(objs, x, y, ['image'])).toBeNull()
    const field = of(objs, 'widget').find((w) => w.name === 'full_name')!
    // Значение поля нарисовано внутри виджета. Когда текст скрыт, выбирается виджет.
    expect(hitTest(objs, field.bbox[0] + 5, field.bbox[1] + 5, ['widget'])?.id).toBe(field.id)
  })
})
