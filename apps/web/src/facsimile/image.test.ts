import { describe, expect, it } from 'vitest'
import { contentBounds, crop, knockOutPaper, mmToPt, ptToMm, type RgbaImage } from './image'

function image(width: number, height: number, fill: [number, number, number, number]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set(fill, i)
  return { width, height, data }
}

const put = (img: RgbaImage, x: number, y: number, px: [number, number, number, number]) => img.data.set(px, (y * img.width + x) * 4)
const alpha = (img: RgbaImage, x: number, y: number) => img.data[(y * img.width + x) * 4 + 3]

describe('knockOutPaper', () => {
  it('makes white transparent, keeps ink, fades the band between', () => {
    const img = image(3, 1, [255, 255, 255, 255])
    put(img, 1, 0, [20, 40, 120, 255]) // Чернила
    put(img, 2, 0, [200, 200, 200, 255]) // Светло-серый попадает в полосу плавного перехода.
    knockOutPaper(img)
    expect(alpha(img, 0, 0)).toBe(0)
    expect(alpha(img, 1, 0)).toBe(255)
    expect(alpha(img, 2, 0)).toBeGreaterThan(0)
    expect(alpha(img, 2, 0)).toBeLessThan(255)
    // Цветовые каналы не меняются, чернила сохраняют оттенок.
    expect([...img.data.subarray(4, 7)]).toEqual([20, 40, 120])
  })
})

describe('contentBounds / crop', () => {
  it('finds the opaque region and crops it with padding', () => {
    const img = image(10, 8, [0, 0, 0, 0])
    put(img, 3, 2, [0, 0, 0, 255])
    put(img, 6, 5, [0, 0, 0, 255])
    put(img, 8, 7, [0, 0, 0, 3]) // Ниже порога непрозрачности, пропускаем.
    expect(contentBounds(img)).toEqual([3, 2, 7, 6])
    const c = crop(img, [3, 2, 7, 6], 1)
    expect([c.width, c.height]).toEqual([6, 6])
    expect(alpha(c, 1, 1)).toBe(255)
    expect(alpha(c, 4, 4)).toBe(255)
    // Отступ ограничен краями изображения.
    expect(crop(img, [0, 0, 10, 8], 5).width).toBe(10)
  })

  it('reports a blank image', () => {
    expect(contentBounds(image(4, 4, [255, 255, 255, 0]))).toBeNull()
  })
})

it('converts between millimetres and points', () => {
  expect(mmToPt(25.4)).toBeCloseTo(72)
  expect(ptToMm(72)).toBeCloseTo(25.4)
})
