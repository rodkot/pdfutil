import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { applyOp } from './ops'
import { formValuesOf } from './annots'
import { exportXfdf, importXfdf, parseXml } from './xfdf'

const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))))
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, 'application/pdf').asPDF()!
const ctx = { open, lib: mupdf }
const reopen = (d: mupdf.PDFDocument) => open(d.saveToBuffer('garbage=compact').asUint8Array().slice())

describe('xml', () => {
  it('parses elements, attributes, entities and CDATA', () => {
    const root = parseXml('<?xml version="1.0"?><a x="1 &amp; 2"><b>т&lt;e&#x78;t</b><c/><d><![CDATA[<raw>]]></d></a>')
    const a = root.children[0]
    expect(a.attrs.x).toBe('1 & 2')
    expect(a.children.map((c) => c.name)).toEqual(['b', 'c', 'd'])
    expect(a.children[0].text).toBe('т<ext')
    expect(a.children[2].text).toBe('<raw>')
  })
})

describe('xfdf', () => {
  it('round-trips annotations with geometry, style and threads', () => {
    const doc = open(bytes('sample.pdf'))
    applyOp(doc, { type: 'addAnnot', page: 0, annot: { id: 'h1', kind: 'highlight', quads: [[72, 98, 200, 98, 72, 112, 200, 112]], color: [1, 1, 0], contents: 'Проверить', author: 'Анна' } }, ctx)
    applyOp(doc, { type: 'addAnnot', page: 0, annot: { id: 'n1', kind: 'note', rect: [300, 300, 320, 320], contents: 'Ответ', author: 'Борис', replyTo: 'h1' } }, ctx)
    applyOp(doc, { type: 'addAnnot', page: 0, annot: { id: 'i1', kind: 'ink', ink: [[[100, 400], [150, 420], [200, 400]]], color: [0, 0, 1], width: 2 } }, ctx)
    applyOp(doc, { type: 'addAnnot', page: 0, annot: { id: 'a1', kind: 'arrow', line: [[100, 500], [300, 550]], color: [1, 0, 0] } }, ctx)
    const xml = exportXfdf(doc, {}, 'sample.pdf')
    expect(xml).toContain('<highlight ')
    expect(xml).toContain('title="Анна"')
    expect(xml).toContain('<gesture>')
    expect(xml).toMatch(/head="None" tail="OpenArrow"|tail="OpenArrow"|head="OpenArrow"/)

    const target = open(bytes('sample.pdf'))
    applyOp(target, { type: 'importXfdf', xml }, ctx)
    const back = reopen(target)
    const annots = back.loadPage(0).getAnnotations()
    expect(annots.map((a) => a.getType()).sort()).toEqual(['Highlight', 'Ink', 'Line', 'Text'])
    const src = doc.loadPage(0).getAnnotations()
    const pick = (list: mupdf.PDFAnnotation[], type: string) => list.find((a) => a.getType() === type)!
    const round = (r: number[]) => r.map((v) => Math.round(v))
    expect(round(pick(annots, 'Highlight').getQuadPoints()[0])).toEqual(round(pick(src, 'Highlight').getQuadPoints()[0]))
    expect(pick(annots, 'Highlight').getAuthor()).toBe('Анна')
    expect(pick(annots, 'Highlight').getContents()).toBe('Проверить')
    expect(round(pick(annots, 'Line').getLine().flat())).toEqual([100, 500, 300, 550])
    expect(pick(annots, 'Ink').getInkList()[0].length).toBe(3)
    // Ответ по-прежнему связан с выделением.
    const irt = pick(annots, 'Text').getObject().get('IRT')
    expect(irt.get('Subtype').asName()).toBe('Highlight')
  })

  it('exports and imports form field values', () => {
    const doc = open(bytes('structure.pdf'))
    const values = formValuesOf(doc)
    const name = Object.keys(values).find((n) => /text|name|имя/i.test(n)) ?? Object.keys(values)[0]
    const xml = exportXfdf(doc, { ...values, [name]: 'Из XFDF & <тест>' })
    const target = open(bytes('structure.pdf'))
    const r = importXfdf(target, xml)
    expect(r.fields).toBeGreaterThan(0)
    expect(formValuesOf(reopen(target))[name]).toBe('Из XFDF & <тест>')
  })

  it('rejects files that are not XFDF', () => {
    expect(() => importXfdf(open(bytes('sample.pdf')), '<html/>')).toThrow('Not an XFDF')
  })
})
