import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { inspectPage } from '../../test/inspectPage'
import { applyOp, type Op } from './ops'
import { attachmentData, bookletOrder, extractImages, listAttachments, stampText, type StampSpec } from './pageops'
import { listImages } from '../inspect/inspect'

const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))))
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, 'application/pdf').asPDF()!
const ctx = { open, lib: mupdf }
function run(ops: Op[], name = 'sample.pdf') {
  const doc = open(bytes(name))
  for (const op of ops) applyOp(doc, op, ctx)
  return open(doc.saveToBuffer('garbage=deduplicate,compress').asUint8Array().slice())
}
const text = (d: mupdf.PDFDocument, i = 0) => d.loadPage(i).toStructuredText('').asText()
const words = (d: mupdf.PDFDocument, i: number) => {
  const out: { text: string; box: number[]; size: number }[] = []
  let cur: { text: string; box: number[]; size: number } | null = null
  d.loadPage(i).toStructuredText('').walk({
    beginLine: () => { if (cur) out.push(cur); cur = null },
    onChar(c, _o, _f, size, q) {
      const b = [Math.min(q[0], q[4]), Math.min(q[1], q[3]), Math.max(q[2], q[6]), Math.max(q[5], q[7])]
      if (!cur) cur = { text: c, box: b, size }
      else { cur.text += c; cur.box = [Math.min(cur.box[0], b[0]), Math.min(cur.box[1], b[1]), Math.max(cur.box[2], b[2]), Math.max(cur.box[3], b[3])] }
    },
    endLine: () => { if (cur) out.push(cur); cur = null },
  })
  return out
}
const stamp = (spec: Partial<StampSpec>): Op => ({ type: 'stamp', spec: { text: 'X', position: 'bottom-center', font: 'Helvetica', size: 10, color: [0, 0, 0], opacity: 1, rotate: 0, margin: 20, ...spec } })

describe('stamps', () => {
  it('expands placeholders', () => {
    const s = { text: 'Стр. {n} из {total} · {bates}', startNumber: 5, batesPrefix: 'ABC-', batesStart: 100, batesDigits: 5 }
    expect(stampText(s, 0, 12, '1')).toBe('Стр. 5 из 12 · ABC-00100')
    expect(stampText(s, 2, 12, '3')).toBe('Стр. 7 из 12 · ABC-00102')
  })

  it('numbers pages at the bottom centre', () => {
    const doc = run([stamp({ text: 'Страница {n} из {total}' })])
    for (let i = 0; i < 3; i++) {
      const w = words(doc, i).find((x) => x.text.startsWith('Страница'))!
      expect(w.text).toBe(`Страница ${i + 1} из 3`)
      expect(Math.abs((w.box[0] + w.box[2]) / 2 - 297.5)).toBeLessThan(2) // По центру
      expect(w.box[3]).toBeGreaterThan(842 - 30) // У нижнего края
    }
  })

  it('places corner stamps within the margin and respects the page selection', () => {
    const doc = run([stamp({ text: 'ДСП', position: 'top-right', margin: 30, pages: [1] })])
    expect(text(doc, 0)).not.toContain('ДСП')
    const w = words(doc, 1).find((x) => x.text === 'ДСП')!
    expect(595 - w.box[2]).toBeGreaterThan(28)
    expect(595 - w.box[2]).toBeLessThan(33)
    expect(w.box[1]).toBeLessThan(45)
  })

  it('draws a rotated, translucent watermark, optionally under the content', () => {
    const doc = run([stamp({ text: 'КОНФИДЕНЦИАЛЬНО', position: 'center', size: 60, rotate: 45, opacity: 0.2, color: [1, 0, 0], underneath: true })])
    expect(text(doc)).toContain('КОНФИДЕНЦИАЛЬНО')
    // Нижний слой. Исходное содержимое отрисуется поверх него.
    expect(text(doc).indexOf('КОНФИДЕНЦИАЛЬНО')).toBeLessThan(text(doc).indexOf('Глава 1'))
  })

  it('stamps rotated pages the right way up on screen', () => {
    const doc = run([{ type: 'rotate', pages: [0], delta: 90 }, stamp({ text: 'Низ', position: 'bottom-center' })])
    const w = words(doc, 0).find((x) => x.text === 'Низ')!
    const [, , pw, ph] = doc.loadPage(0).getBounds()
    expect(pw).toBeGreaterThan(ph) // Теперь ориентация альбомная.
    expect(w.box[3]).toBeGreaterThan(ph - 30)
    expect(w.box[2] - w.box[0]).toBeGreaterThan(w.box[3] - w.box[1]) // Горизонтальный текст
  })
})

describe('images', () => {
  const png = () => open(bytes('sample.pdf')).loadPage(0).toPixmap(mupdf.Matrix.scale(0.2, 0.2), mupdf.ColorSpace.DeviceRGB, false).asPNG().slice()

  it('inserts an image fitted into a box', () => {
    const doc = run([{ type: 'insertImage', spec: { page: 0, data: png(), rect: [300, 400, 500, 700] } }])
    let found: number[] | null = null
    doc.loadPage(0).toStructuredText('preserve-images').walk({ onImageBlock: (b) => void (found = b.map(Math.round)) })
    expect(found).not.toBeNull()
    const [x0, y0, x1, y1] = found!
    // Формат A4 (595:842) в области 200×300 ограничен шириной и выровнен по центру по вертикали.
    expect([x0, x1]).toEqual([300, 500])
    expect(y0).toBeGreaterThanOrEqual(400)
    expect(y1).toBeLessThanOrEqual(700)
  })

  it('extracts every image', () => {
    const doc = open(bytes('structure.pdf'))
    const imgs = extractImages(doc, listImages(doc).filter((i) => i.ref !== null) as { ref: number; pages: number[] }[])
    expect(imgs).toHaveLength(1)
    expect(imgs[0].mediaType).toBe('image/png')
    expect([...imgs[0].data.subarray(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG')
  })
})

describe('imposition and resizing', () => {
  it('computes booklet order with blank padding', () => {
    expect(bookletOrder(4)).toEqual([3, 0, 1, 2])
    expect(bookletOrder(3)).toEqual([-1, 0, 1, 2])
    expect(bookletOrder(8)).toEqual([7, 0, 1, 6, 5, 2, 3, 4])
  })

  it('puts two pages side by side (2-up) on landscape sheets', () => {
    const doc = run([{ type: 'impose', spec: { cols: 2, rows: 1, width: 842, height: 595, margin: 20, gap: 10 } }])
    expect(doc.countPages()).toBe(2)
    const [, , w, h] = doc.loadPage(0).getBounds()
    expect([w, h]).toEqual([842, 595])
    const ws = words(doc, 0)
    const g1 = ws.find((x) => x.text.startsWith('Глава 1'))!
    const g2 = ws.find((x) => x.text.startsWith('Глава 2'))!
    expect(g1.box[0]).toBeLessThan(421)
    expect(g2.box[0]).toBeGreaterThan(421)
    expect(text(doc, 1)).toContain('Глава 3')
  })

  it('makes a booklet', () => {
    const doc = run([{ type: 'impose', spec: { cols: 2, rows: 1, width: 842, height: 595, margin: 0, gap: 0, booklet: true } }])
    expect(doc.countPages()).toBe(2) // Дополняем три страницы до четырёх и получаем две стороны листа.
    const front = words(doc, 0)
    expect(front.some((w) => w.text.startsWith('Глава 1'))).toBe(true) // Первая страница справа на лицевой стороне.
    expect(front.find((w) => w.text.startsWith('Глава 1'))!.box[0]).toBeGreaterThan(421)
  })

  it('resizes pages to a new paper size, scaling content to fit', () => {
    const doc = run([{ type: 'resize', spec: { width: 420, height: 595, mode: 'fit' } }])
    const [, , w, h] = doc.loadPage(0).getBounds()
    expect([w, h]).toEqual([420, 595])
    const title = words(doc, 0).find((x) => x.text.startsWith('Глава 1'))!
    expect(title.size).toBeLessThan(20) // Уменьшено с 20 пунктов.
    expect(text(doc, 2)).toContain('Глава 3')
  })

  it('keeps rotated pages the right way up when imposing', () => {
    const doc = run([{ type: 'rotate', pages: [0], delta: 90 }, { type: 'resize', spec: { width: 842, height: 595, mode: 'fit', pages: [0] } }])
    const t = words(doc, 0).find((x) => x.text.startsWith('Глава 1'))!
    // При повороте на 90° по часовой стрелке заголовок читается сверху вниз.
    expect(t.box[3] - t.box[1]).toBeGreaterThan(t.box[2] - t.box[0])
  })
})

describe('layers', () => {
  it('switches optional content on and off', () => {
    const doc = run([{ type: 'setLayers', visible: [true] }], 'structure.pdf')
    expect(doc.isLayerVisible(0)).toBe(true)
    expect(text(doc)).toContain('Hidden layer text')
  })
})

describe('attachments', () => {
  it('adds, replaces and removes attachments', () => {
    const data = new TextEncoder().encode('Привет')
    const doc = run([
      { type: 'attach', spec: { name: 'note.txt', data, mimeType: 'text/plain', description: 'Заметка' } },
      { type: 'attach', spec: { name: 'note.txt', data: new TextEncoder().encode('v2'), mimeType: 'text/plain' } },
      { type: 'attach', spec: { name: 'b.bin', data: new Uint8Array([1, 2, 3]), mimeType: '' } },
      { type: 'detach', name: 'b.bin' },
    ])
    const files = doc.getEmbeddedFiles()
    expect(Object.keys(files)).toEqual(['note.txt'])
    expect(doc.getEmbeddedFileContents(files['note.txt'])!.asString()).toBe('v2')
    const [info] = listAttachments(doc)
    expect(info).toMatchObject({ name: 'note.txt', mimeType: 'text/plain', size: 2 })
    expect(new TextDecoder().decode(attachmentData(doc, 'note.txt')!)).toBe('v2')
  })
})

describe('image replace and delete', () => {
  const png = () => {
    const src = open(bytes('sample.pdf'))
    return src.loadPage(0).toPixmap(mupdf.Matrix.scale(0.1, 0.1), mupdf.ColorSpace.DeviceRGB).asPNG()
  }
  const imageRefs = (d: mupdf.PDFDocument) => listImages(d).filter((i) => i.ref !== null).map((i) => i.ref!)

  it('replaces the picture of an image object in place', () => {
    const doc = open(bytes('scan.pdf'))
    const [ref] = imageRefs(doc)
    const before = doc.newIndirect(ref).resolve().get('Width').asNumber()
    applyOp(doc, { type: 'replaceImage', ref, data: png() }, ctx)
    const back = open(doc.saveToBuffer('garbage=compact').asUint8Array().slice())
    const infos = listImages(back)
    expect(infos).toHaveLength(1)
    expect(infos[0].width).not.toBe(before)
    expect(infos[0].pages).toEqual([0])
  })

  it('deletes an image but keeps the text around it', () => {
    const doc = run([{ type: 'insertImage', spec: { page: 0, data: png(), rect: [300, 500, 500, 700] } }])
    expect(listImages(doc).length).toBe(1)
    applyOp(doc, { type: 'deleteImage', page: 0, bbox: [300, 500, 500, 700] }, ctx)
    const back = open(doc.saveToBuffer('garbage=compact').asUint8Array().slice())
    let images = 0
    inspectPage(back.loadPage(0), new mupdf.Device({ fillImage: () => void images++ }))
    expect(images).toBe(0)
    expect(text(back)).toContain('Глава 1')
  })
})

describe('moving objects', () => {
  const imageBoxes = (d: mupdf.PDFDocument, i = 0) => {
    const out: number[][] = []
    inspectPage(d.loadPage(i), new mupdf.Device({ fillImage: (_im, ctm) => out.push([ctm[4], ctm[5] + ctm[3], ctm[0], -ctm[3]]) }))
    return out
  }
  it('moves an image by re-drawing the same object elsewhere', () => {
    const src = open(bytes('sample.pdf'))
    const png = src.loadPage(0).toPixmap(mupdf.Matrix.scale(0.1, 0.1), mupdf.ColorSpace.DeviceRGB).asPNG()
    const doc = run([{ type: 'insertImage', spec: { page: 0, data: png, rect: [300, 500, 500, 700] } }])
    const [before] = imageBoxes(doc)
    const [ref] = listImages(doc).filter((i) => i.ref !== null).map((i) => i.ref!)
    const bbox: [number, number, number, number] = [before[0], before[1], before[0] + before[2], before[1] + before[3]]
    applyOp(doc, { type: 'moveImage', page: 0, ref, bbox, dx: -100, dy: -200 }, ctx)
    const back = open(doc.saveToBuffer('garbage=compact').asUint8Array().slice())
    const boxes = imageBoxes(back)
    expect(boxes).toHaveLength(1)
    expect(boxes[0][0]).toBeCloseTo(before[0] - 100, 0)
    expect(boxes[0][1]).toBeCloseTo(before[1] - 200, 0)
    expect(boxes[0][2]).toBeCloseTo(before[2], 0)
    expect(listImages(back)).toHaveLength(1)
    expect(text(back)).toContain('Глава 1')
  })
})
