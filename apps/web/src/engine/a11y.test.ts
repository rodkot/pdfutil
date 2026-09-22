import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { checkAccessibility } from './a11y'

const open = (name: string) =>
  mupdf.Document.openDocument(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))), 'application/pdf').asPDF()!
const status = (checks: ReturnType<typeof checkAccessibility>, id: string) => checks.find((c) => c.id === id)?.status

describe('accessibility check', () => {
  it('flags an untagged document without language', () => {
    const c = checkAccessibility(open('sample.pdf'))
    expect(status(c, 'tagged')).toBe('fail')
    expect(status(c, 'language')).toBe('fail')
  })

  it('finds image-only pages that need OCR', () => {
    const c = checkAccessibility(open('scan.pdf'))
    expect(c.find((x) => x.id === 'scanned')).toMatchObject({ status: 'fail', params: { pages: 1 } })
  })

  it('passes language, title and tagging once they are set', () => {
    const doc = open('sample.pdf')
    const root = doc.getTrailer().get('Root')
    root.put('Lang', doc.newString('ru-RU'))
    doc.setMetaData('info:Title', 'Отчёт')
    const mark = doc.newDictionary()
    mark.put('Marked', true)
    root.put('MarkInfo', mark)
    const tree = doc.addObject(doc.newDictionary())
    tree.put('Type', doc.newName('StructTreeRoot'))
    const fig = doc.addObject(doc.newDictionary())
    fig.put('S', doc.newName('Figure'))
    tree.put('K', fig)
    root.put('StructTreeRoot', tree)
    const c = checkAccessibility(doc)
    expect(status(c, 'tagged')).toBe('pass')
    expect(status(c, 'language')).toBe('pass')
    expect(status(c, 'title')).toBe('pass')
    expect(c.find((x) => x.id === 'altText')).toMatchObject({ status: 'fail', params: { figures: 1, missing: 1 } })
  })

  it('reports form fields without descriptions', () => {
    const c = checkAccessibility(open('structure.pdf'))
    expect(status(c, 'fieldTooltips')).toBeDefined()
  })
})
