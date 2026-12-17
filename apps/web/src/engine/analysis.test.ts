import { readFileSync } from 'node:fs'
import * as mupdf from 'mupdf'
import { fileSizes, findDuplicates, fitSize } from './analysis'
import { applyOp } from './ops'

const bytes = (name: string) => new Uint8Array(readFileSync(new URL('../../../../tests/fixtures/' + name, import.meta.url)))
const open = (data: Uint8Array) => mupdf.Document.openDocument(data, 'application/pdf').asPDF()!

it('keeps originals and only proposes visually matching copies', () => {
  const doc = open(bytes('sample.pdf'))
  expect(findDuplicates(mupdf, doc)).toEqual([])
  applyOp(doc, { type: 'rearrange', order: [0, 1, 0, 2, 0] }, { lib: mupdf, open })
  expect(findDuplicates(mupdf, doc)).toEqual([{ first: 0, copy: 2, similarity: 1 }, { first: 0, copy: 4, similarity: 1 }])
  expect(doc.countPages()).toBe(5)
  const note = doc.loadPage(2).createAnnotation('Square')
  note.setRect([70, 70, 82, 82])
  note.update()
  expect(findDuplicates(mupdf, doc, 1).map((m) => m.copy)).toEqual([4])
  expect(findDuplicates(mupdf, doc, 0.8).map((m) => m.copy)).toEqual([2, 4])
})

it('counts shared encoded streams once and accounts for the entire file', () => {
  const data = bytes('sample.pdf')
  const doc = open(data)
  const sizes = fileSizes(doc, data.length)
  expect(sizes.content).toBeGreaterThan(0)
  expect(sizes.fonts).toBeGreaterThan(0)
  expect(Object.values(sizes).reduce((a, b) => a + b, 0)).toBe(data.length)
  doc.insertPage(-1, doc.findPage(0))
  expect(fileSizes(doc, data.length)).toEqual(sizes)
  const scan = bytes('scan.pdf')
  expect(fileSizes(open(scan), scan.length).images).toBeGreaterThan(0)
  const attachment = bytes('structure.pdf')
  expect(fileSizes(open(attachment), attachment.length).attachments).toBeGreaterThan(0)
})

it('returns the best candidate and does not claim success for an impossible limit', () => {
  const input = bytes('scan.pdf')
  const fit = fitSize(mupdf, input, open, 15000)
  expect(fit.reached).toBe(true)
  expect(fit.bytes.length).toBeLessThanOrEqual(15000)
  expect(open(fit.bytes).countPages()).toBe(open(input).countPages())
  expect(input).toEqual(bytes('scan.pdf'))
  const miss = fitSize(mupdf, input, open, 10)
  expect(miss.reached).toBe(false)
  expect(miss.bytes.length).toBeLessThanOrEqual(fit.bytes.length)
  expect(fitSize(mupdf, input, open, input.length).bytes).toBe(input)
  expect(() => fitSize(mupdf, input, open, 0)).toThrow()
})

it('keeps password protection when reducing a locked input', () => {
  const source = open(bytes('scan.pdf')).saveToBuffer('encrypt=aes-256,user-password=test').asUint8Array().slice()
  const result = fitSize(mupdf, source, (data) => {
    const doc = open(data)
    doc.authenticatePassword('test')
    return doc
  }, 15000)
  expect(result.reached).toBe(true)
  expect(result.bytes.length).toBeLessThanOrEqual(15000)
  expect(result.bytes.length).toBeLessThan(source.length)
  const doc = open(result.bytes)
  expect(doc.needsPassword()).toBe(true)
  expect(doc.authenticatePassword('test')).toBeGreaterThan(0)
  expect(doc.countPages()).toBeGreaterThan(0)
})
