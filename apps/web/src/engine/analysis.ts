import type * as M from 'mupdf'
import { compressImages } from './convert'

export type Breakdown = Record<'images' | 'fonts' | 'attachments' | 'content' | 'other', number>

/**
 * Считаем длины закодированных потоков экспортированного PDF, учитывая общие объекты один раз.
 * Словари, перекрёстные ссылки, прежние редакции и встроенные объекты относим к прочим данным.
 */
export function fileSizes(doc: M.PDFDocument, total: number): Breakdown {
  const result = { images: 0, fonts: 0, attachments: 0, content: 0, other: total }
  const groups = new Map<number, keyof Breakdown>()
  const add = (obj: M.PDFObject, group: keyof Breakdown) => {
    if (obj.isIndirect()) groups.set(obj.asIndirect(), group)
  }
  for (let i = 0; i < doc.countPages(); i++) {
    const data = doc.findPage(i).get('Contents')
    if (data.isArray()) data.forEach((item) => add(item, 'content'))
    else add(data, 'content')
  }
  const lengths = new Map<number, number>()
  for (let i = 1; i < doc.countObjects(); i++) {
    try {
      const ref = doc.newIndirect(i)
      const obj = ref.resolve()
      if (!obj.isDictionary()) continue
      for (const key of ['FontFile', 'FontFile2', 'FontFile3']) add(obj.get(key), 'fonts')
      for (const key of ['F', 'UF']) add(obj.get('EF', key), 'attachments')
      if (!ref.isStream()) continue
      if (obj.get('Subtype').asName() === 'Image') groups.set(i, 'images')
      if (obj.get('Type').asName() === 'EmbeddedFile') groups.set(i, 'attachments')
      const length = obj.get('Length').asNumber()
      if (length > 0) lengths.set(i, length)
    } catch { /* Свободный или повреждённый объект остаётся в прочих данных. */ }
  }
  for (const [ref, group] of groups) {
    const size = Math.min(result.other, lengths.get(ref) ?? 0)
    result[group] += size
    result.other -= size
  }
  return result
}

interface Print {
  index: number
  aspect: number
  ink: number
  pixels: Uint8Array
}

function fingerprint(lib: typeof M, page: M.PDFPage, index: number): Print {
  const [x, y, right, bottom] = page.getBounds()
  const w = right - x, h = bottom - y
  const size = 96
  const matrix = lib.Matrix.concat(lib.Matrix.translate(-x, -y), lib.Matrix.scale(size / w, size / h))
  const pix = page.toPixmap(matrix, lib.ColorSpace.DeviceRGB, false, true)
  try {
    const data = pix.getPixels()
    const pixels = new Uint8Array(size * size * 3)
    let ink = 0
    for (let row = 0; row < size; row++) {
      const offset = row * pix.getStride()
      pixels.set(data.subarray(offset, offset + size * 3), row * size * 3)
    }
    for (const value of pixels) ink += 255 - value
    return { index, aspect: w / h, pixels, ink }
  } finally { pix.destroy() }
}

export interface PageMatch { first: number; copy: number; similarity: number }

/**
 * Нормируем разницу по площади закраски, чтобы почти белые страницы не считались одинаковыми
 * автоматически.
 */
export function findDuplicates(lib: typeof M, doc: M.PDFDocument, minimum = 0.9): PageMatch[] {
  const matches: PageMatch[] = []
  const originals: Print[] = []
  for (let i = 0; i < doc.countPages(); i++) {
    const page = doc.loadPage(i)
    let p: Print
    try { p = fingerprint(lib, page, i) } finally { page.destroy() }
    let best: PageMatch | undefined
    for (const q of originals) {
      if (Math.abs(p.aspect / q.aspect - 1) > 0.01) continue
      const ink = Math.max(1, p.ink, q.ink)
      const limit = (1 - (best?.similarity ?? minimum)) * ink
      if (Math.abs(p.ink - q.ink) > limit) continue
      let delta = 0
      for (let k = 0; k < p.pixels.length && delta <= limit; k++) delta += Math.abs(p.pixels[k] - q.pixels[k])
      if (delta > limit) continue
      best = { first: q.index, copy: i, similarity: 1 - delta / ink }
      if (!delta) break
    }
    if (best) matches.push(best)
    else originals.push(p)
  }
  return matches
}

// Начинаем со сжатия без потерь, затем снижаем разрешение. Каждую попытку начинаем с исходных байтов,
// чтобы не накапливать искажения JPEG.
const profiles = [[0, 0], [300, 92], [220, 85], [160, 78], [120, 68], [96, 56], [72, 42], [48, 30]]

export function fitSize(lib: typeof M, source: Uint8Array, open: (bytes: Uint8Array) => M.PDFDocument, target: number) {
  if (!Number.isSafeInteger(target) || target < 1) throw new RangeError('Invalid size')
  let bytes = source
  for (const [dpi, quality] of profiles) {
    if (bytes.length <= target) break
    const doc = open(source)
    try {
      if (dpi) compressImages(lib, doc, { dpi, quality, grayscale: false, recompressJpeg: true })
      const buffer = doc.saveToBuffer('encrypt=keep,garbage=deduplicate,compress,compress-images,compress-fonts')
      try {
        if (buffer.getLength() < bytes.length) bytes = buffer.asUint8Array().slice()
      } finally { buffer.destroy() }
    } finally { doc.destroy() }
  }
  return { bytes, before: source.length, reached: bytes.length <= target }
}
