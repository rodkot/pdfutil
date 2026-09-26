/**
 * Готовим факсимиле из скана на белой бумаге или нарисованных штрихов. В обоих случаях получаем
 * обрезанный по краям PNG с прозрачным фоном для наложения на страницу.
 */
import type { Box } from '../engine/types'
import { fitStrokes, type Handwriting } from '../sign/handwriting'

export interface RgbaImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface PreparedImage {
  png: Uint8Array
  width: number
  height: number
}

/** Длина большей стороны факсимиле в пикселях с запасом для печати и экономией места. */
export const MAX_SIDE = 1400

/**
 * Делаем бумагу прозрачной на месте. Для пикселей с яркостью выше threshold в диапазоне 0…1 обнуляем
 * альфа-канал, чуть ниже порога плавно уменьшаем непрозрачность для сохранения мягких краёв.
 */
export function knockOutPaper(img: RgbaImage, threshold = 0.85, band = 0.15): void {
  const d = img.data
  const lo = threshold - band
  for (let i = 0; i < d.length; i += 4) {
    const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255
    if (lum >= threshold) d[i + 3] = 0
    else if (lum > lo) d[i + 3] = Math.round(d[i + 3] * (1 - (lum - lo) / band))
  }
}

/**
 * Границы [x0, y0, x1, y1) пикселей с альфа-каналом выше minAlpha или null для пустого изображения.
 */
export function contentBounds(img: RgbaImage, minAlpha = 8): Box | null {
  const { width, height, data } = img
  let x0 = width, y0 = height, x1 = -1, y1 = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] <= minAlpha) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1]
}

/** Копия области с отступом pad пикселей в пределах изображения. */
export function crop(img: RgbaImage, box: Box, pad = 0): RgbaImage {
  const x0 = Math.max(0, box[0] - pad)
  const y0 = Math.max(0, box[1] - pad)
  const x1 = Math.min(img.width, box[2] + pad)
  const y1 = Math.min(img.height, box[3] + pad)
  const width = Math.max(1, x1 - x0)
  const height = Math.max(1, y1 - y0)
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    const src = ((y0 + y) * img.width + x0) * 4
    data.set(img.data.subarray(src, src + width * 4), y * width * 4)
  }
  return { width, height, data }
}

/**
 * При уменьшении менее чем вдвое достаточно ближайшего соседа. Для большего уменьшения используем
 * холст.
 */
function scaleFor(width: number, height: number): number {
  return Math.min(1, MAX_SIDE / Math.max(width, height))
}

async function decode(file: Blob): Promise<RgbaImage> {
  const bitmap = await createImageBitmap(file)
  const s = scaleFor(bitmap.width, bitmap.height)
  const width = Math.max(1, Math.round(bitmap.width * s))
  const height = Math.max(1, Math.round(bitmap.height * s))
  const canvas = new OffscreenCanvas(width, height)
  const g = canvas.getContext('2d')!
  g.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  return { width, height, data: g.getImageData(0, 0, width, height).data }
}

async function encode(img: RgbaImage): Promise<PreparedImage> {
  const canvas = new OffscreenCanvas(img.width, img.height)
  canvas.getContext('2d')!.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0)
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return { png: new Uint8Array(await blob.arrayBuffer()), width: img.width, height: img.height }
}

/** При необходимости удаляет фон бумаги, обрезает прозрачные поля и возвращает PNG. */
export async function prepareFacsimile(file: Blob, opts: { removePaper: boolean }): Promise<PreparedImage | null> {
  const img = await decode(file)
  if (opts.removePaper) knockOutPaper(img)
  const bounds = contentBounds(img)
  if (!bounds) return null
  return encode(crop(img, bounds, 2))
}

/** Рисует штрихи из поля подписи цветом пера на прозрачном PNG. */
export async function strokesToImage(hw: Handwriting, colour = '#1a2f80'): Promise<PreparedImage> {
  const width = 1200
  const height = Math.max(40, Math.round(width / hw.aspect))
  const pad = 12
  const canvas = new OffscreenCanvas(width + pad * 2, height + pad * 2)
  const g = canvas.getContext('2d')!
  g.strokeStyle = colour
  g.lineWidth = Math.max(4, width / 180)
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const s of fitStrokes(hw, [pad, pad, pad + width, pad + height])) {
    g.beginPath()
    s.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    if (s.length === 1) g.lineTo(s[0][0] + 0.1, s[0][1])
    g.stroke()
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return { png: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height }
}

export const MM_PER_PT = 25.4 / 72
export const mmToPt = (mm: number) => mm / MM_PER_PT
export const ptToMm = (pt: number) => pt * MM_PER_PT
