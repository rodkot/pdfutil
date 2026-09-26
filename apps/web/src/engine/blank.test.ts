import { describe, expect, it } from 'vitest'
import { estimateBlank, inkShare } from './blank'
import type { GrayImage } from './deskew'

const page = (w = 200, h = 300): GrayImage => ({ width: w, height: h, data: new Uint8Array(w * h).fill(245) })
const dot = (img: GrayImage, x: number, y: number, v = 0) => { img.data[y * img.width + x] = v }

describe('blank pages', () => {
  it('ignores specks and edge shadows, counts connected ink', () => {
    const img = page()
    // Моделируем разбросанные тёмные точки.
    for (let i = 0; i < 200; i++) dot(img, 20 + ((i * 37) % 160), 20 + ((i * 53) % 260))
    // Тень сканера у левого края.
    for (let y = 0; y < 300; y++) for (let x = 0; x < 8; x++) dot(img, x, y, 40)
    expect(inkShare(img)).toBe(0)
    expect(estimateBlank(img, 0.002, false).blank).toBe(true)
  })

  it('sees a line of text as ink, and never calls a page with text blank', () => {
    const img = page()
    for (let x = 40; x < 160; x++) for (let y = 100; y < 104; y++) dot(img, x, y)
    const est = estimateBlank(img, 0.002, false)
    expect(est.ink).toBeGreaterThan(0.005)
    expect(est.blank).toBe(false)
    expect(estimateBlank(page(), 0.002, true).blank).toBe(false)
  })
})
