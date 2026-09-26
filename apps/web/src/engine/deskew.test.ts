import { describe, expect, it } from 'vitest'
import { apply, estimateSkew, invert, mul, otsu, skewMatrix, type GrayImage } from './deskew'

/** Имитируем строки текста толстыми штриховыми полосами с поворотом на deg вокруг центра. */
function textPage(deg: number, width = 800, height = 600): GrayImage {
  const data = new Uint8Array(width * height).fill(255)
  const m = skewMatrix(deg, width / 2, height / 2)
  for (let line = 0; line < 12; line++) {
    const y0 = 80 + line * 40
    for (let x = 100; x < 700; x++) {
      if (x % 60 > 48) continue // Промежутки между словами
      for (let t = 0; t < 5; t++) {
        const [px, py] = apply(m, x, y0 + t)
        const [ix, iy] = [Math.round(px), Math.round(py)]
        if (ix >= 0 && iy >= 0 && ix < width && iy < height) data[iy * width + ix] = 0
      }
    }
  }
  return { width, height, data }
}

describe('estimateSkew', () => {
  it.each([2, -3.5, 0, 7.25])('recovers a %s° skew as the opposite rotation', (deg) => {
    const { angle, confidence } = estimateSkew(textPage(deg))
    expect(Math.abs(angle + deg)).toBeLessThanOrEqual(0.1)
    expect(confidence).toBeGreaterThan(0.3)
  })

  it('reports no confidence for a blank page or noise', () => {
    const blank = estimateSkew({ width: 200, height: 200, data: new Uint8Array(40000).fill(255) })
    expect(blank).toEqual({ angle: 0, confidence: 0 })
    let seed = 7
    const noise = new Uint8Array(90000).map(() => ((seed = (seed * 16807) % 2147483647) & 1 ? 255 : 0))
    expect(estimateSkew({ width: 300, height: 300, data: noise }).confidence).toBeLessThan(0.05)
  })

  it('finds the threshold between two grey populations', () => {
    const data = new Uint8Array(1000)
    for (let i = 0; i < 1000; i++) data[i] = i % 5 === 0 ? 30 + (i % 3) : 220 + (i % 7)
    const t = otsu(data)
    expect(t).toBeGreaterThan(32)
    expect(t).toBeLessThanOrEqual(220)
  })
})

describe('matrices', () => {
  it('rotates about the centre and inverts', () => {
    const m = skewMatrix(90, 10, 10)
    const [x, y] = apply(m, 20, 10) // Точка в 10 единицах справа от центра переходит точно под него. Ось y направлена вниз, x′ = x cos + y sin.
    expect(x).toBeCloseTo(10)
    expect(y).toBeCloseTo(0)
    const back = apply(invert(m), x, y)
    expect(back[0]).toBeCloseTo(20)
    expect(back[1]).toBeCloseTo(10)
    const id = mul(m, invert(m))
    expect(id.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 0, 0, 1, 0, 0])
  })
})
