import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { colourInventory, iccBytes, parseIcc } from './icc'

const fixture = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))))
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, 'application/pdf').asPDF()!

describe('ICC profiles', () => {
  it('reads the header and tags of a matrix/TRC profile', () => {
    const doc = open(fixture('color.pdf'))
    const profile = doc.getTrailer().get('Root', 'OutputIntents', 0, 'DestOutputProfile').readStream()
    const p = parseIcc(profile.asUint8Array())
    expect(p.colorSpace).toBe('RGB')
    expect(p.pcs).toBe('XYZ')
    expect(p.deviceClass).toBe('display')
    expect(p.description).toContain('Adobe RGB')
    expect(p.copyright.length).toBeGreaterThan(0)
    expect(p.whitePoint![1]).toBeCloseTo(1, 1)
    expect(p.primaries?.r[0]).toBeGreaterThan(0.5)
    expect(p.trc?.length).toBe(3)
    expect(p.tags).toContain('wtpt')
    expect(p.lut).toBe(false)
  })

  it('rejects other data', () => {
    expect(() => parseIcc(fixture('sample.pdf'))).toThrow('Not an ICC')
  })

  it('inventories a document: ICC spaces, output intent, spot colours, device spaces', () => {
    const doc = open(fixture('color.pdf'))
    const inv = colourInventory(doc)
    const rgb = inv.profiles.find((p) => p.n === 3)!
    expect(rgb.profile?.description).toContain('Adobe RGB')
    expect(rgb.images).toBe(1)
    expect(rgb.names).toContain('CS0')
    expect(rgb.outputIntent).toBe(true)
    expect(rgb.pages).toEqual([0])
    expect(inv.outputIntents).toEqual([expect.objectContaining({ subtype: 'GTS_PDFA1', identifier: 'AdobeRGB1998', info: 'Adobe RGB (1998)', profileRef: rgb.ref })])
    expect(inv.spots).toEqual([{ name: 'PANTONE 300 C', kind: 'Separation', alternate: 'DeviceCMYK', pages: [0] }])
    expect(iccBytes(doc, rgb.ref).length).toBe(rgb.profile!.size)
    // В простом документе есть только аппаратные цветовые пространства или нет ни одного.
    const plain = colourInventory(open(fixture('sample.pdf')))
    expect(plain.profiles).toEqual([])
    expect(plain.outputIntents).toEqual([])
  })
})
