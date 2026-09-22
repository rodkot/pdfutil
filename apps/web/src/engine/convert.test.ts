import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { compressImages, documentText, htmlToPdf, imagesToPdf, pageImage, permissionBits, protectOptions, sanitize } from './convert'

const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))))
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, 'application/pdf').asPDF()!
const save = (d: mupdf.PDFDocument, opts = 'garbage=compact,compress') => d.saveToBuffer(opts).asUint8Array().slice()
const all = { print: true, printHq: true, copy: true, modify: true, annotate: true, forms: true, assemble: true, accessibility: true }

describe('protect', () => {
  it('computes permission bits', () => {
    expect(permissionBits(all)).toBe(-4)
    expect(permissionBits({ ...all, copy: false, modify: false }) >>> 0).toBe(0xffffffe4)
  })

  it('encrypts with AES-256 and restrictions', () => {
    const out = save(open(bytes('sample.pdf')), protectOptions({ userPassword: 'секрет', ownerPassword: 'owner', permissions: { ...all, copy: false } }))
    const d = mupdf.Document.openDocument(out, 'application/pdf')
    expect(d.needsPassword()).toBe(true)
    expect(d.authenticatePassword('wrong')).toBe(0)
    expect(d.authenticatePassword('секрет')).toBeGreaterThan(0)
    expect(d.getMetaData('encryption')).toContain('256-bit AES')
    expect(d.hasPermission('copy')).toBe(false)
    expect(d.hasPermission('print')).toBe(true)
  })

  it('rejects passwords the option parser would split', () => {
    expect(() => protectOptions({ userPassword: 'a,b', permissions: all })).toThrow(RangeError)
    expect(() => protectOptions({ userPassword: '', permissions: all })).toThrow(RangeError)
  })

  it('removes a password', () => {
    const enc = save(open(bytes('sample.pdf')), protectOptions({ userPassword: 'u', permissions: all }))
    const d = open(enc)
    d.authenticatePassword('u')
    const plain = mupdf.Document.openDocument(save(d, 'decrypt,garbage=compact'), 'application/pdf')
    expect(plain.needsPassword()).toBe(false)
    expect(plain.loadPage(0).toStructuredText('').asText()).toContain('Глава 1')
  })
})

describe('sanitize', () => {
  it('removes scripts, metadata and links but keeps navigation otherwise', () => {
    const doc = open(bytes('structure.pdf'))
    const root = doc.getTrailer().get('Root')
    const js = doc.newDictionary()
    js.put('S', doc.newName('JavaScript'))
    js.put('JS', doc.newString('app.alert(1)'))
    root.put('OpenAction', doc.addObject(js))
    doc.setMetaData('info:Author', 'Иван')
    sanitize(doc, { javascript: true, metadata: true, attachments: true, links: false, annotations: false })
    const d = open(save(doc))
    expect(d.getTrailer().get('Root').get('OpenAction').isNull()).toBe(true)
    expect(d.getMetaData('info:Author')).toBeFalsy()
    expect(d.loadPage(0).getLinks().length).toBeGreaterThan(0)
    sanitize(d, { javascript: false, metadata: false, attachments: false, links: true, annotations: false })
    expect(open(save(d)).loadPage(0).getLinks().length).toBe(0)
  })
})

describe('compress', () => {
  it('downsamples large images', () => {
    const src = bytes('scan.pdf')
    const doc = open(src)
    const stats = compressImages(mupdf, doc, { dpi: 30, quality: 50, grayscale: true })
    expect(stats.images).toBeGreaterThan(0)
    expect(stats.recompressed).toBeGreaterThan(0)
    const out = save(doc)
    expect(out.length).toBeLessThan(src.length)
    // Страница по-прежнему отрисовывается.
    expect(open(out).loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB).getWidth()).toBeGreaterThan(0)
  })
})

describe('export', () => {
  it('renders pages to PNG and JPEG', () => {
    const doc = open(bytes('sample.pdf'))
    const png = pageImage(mupdf, doc, 0, { dpi: 50, format: 'png', quality: 80 })
    expect([...png.slice(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG')
    const jpg = pageImage(mupdf, doc, 0, { dpi: 50, format: 'jpeg', quality: 80 })
    expect(jpg[0]).toBe(0xff)
    expect(jpg[1]).toBe(0xd8)
  })

  it('extracts text as txt, html, json and markdown', () => {
    const doc = open(bytes('sample.pdf'))
    expect(documentText(doc, 'txt')).toContain('Глава 1')
    expect(documentText(doc, 'html')).toMatch(/<!doctype html>[\s\S]*&#x413;&#x43b;&#x430;&#x432;&#x430; 1/)
    expect(JSON.parse(documentText(doc, 'json'))).toHaveLength(doc.countPages())
    expect(documentText(doc, 'md')).toMatch(/^# Глава 1/m)
  })

  it('builds a PDF from images', () => {
    const doc = open(bytes('sample.pdf'))
    const png = pageImage(mupdf, doc, 0, { dpi: 30, format: 'png', quality: 80 })
    const jpg = pageImage(mupdf, doc, 0, { dpi: 30, format: 'jpeg', quality: 80 })
    const out = open(imagesToPdf(mupdf, [png, jpg], { pageSize: 'A4', margin: 20 }))
    expect(out.countPages()).toBe(2)
    expect(out.loadPage(0).getBounds()).toEqual([0, 0, 595, 842])
    const fit = open(imagesToPdf(mupdf, [png], { pageSize: 'fit', margin: 0 }))
    expect(fit.loadPage(0).getBounds()[2]).toBeGreaterThan(100)
  })
})

describe('html', () => {
  it('lays out HTML into small PDF pages with the text intact', () => {
    const html = `<h1>Отчёт</h1><p>${'Длинный абзац текста. '.repeat(400)}</p><table><tr><td>a</td><td>б</td></tr></table>`
    const out = open(htmlToPdf(mupdf, html, { width: 595, height: 842, margin: 50, fontSize: 11 }))
    expect(out.countPages()).toBeGreaterThan(1)
    expect(out.loadPage(0).getBounds()).toEqual([0, 0, 595, 842])
    expect(out.loadPage(0).toStructuredText('').asText()).toContain('Отчёт')
    // Поля соблюдены. Текста в крайних 40 пунктах нет.
    let minX = Infinity
    out.loadPage(0).toStructuredText('').walk({ onChar: (_c, o) => void (minX = Math.min(minX, o[0])) })
    expect(minX).toBeGreaterThan(40)
  })
})
