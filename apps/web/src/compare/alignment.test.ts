import { describe, expect, it } from 'vitest'
import { alignRaster, estimateAlignment, inverse, transformBox, transformPoint } from './alignment'
import { movements } from './movement'
import { pixelDiff, visualDiff } from './visual'

const w = 360, h = 480
const blank = () => new Uint8ClampedArray(w * h * 4).fill(255)
function rect(data: Uint8ClampedArray, x: number, y: number, width: number, height: number) {
  for (let j = y; j < y + height; j++) {
    for (let i = x; i < x + width; i++) data.fill(0, (j * w + i) * 4, (j * w + i) * 4 + 3)
  }
}

describe('Выравнивание сканов', () => {
  it('компенсирует наклон, масштаб и смещение, сохраняет локальную правку', () => {
    const a = blank()
    for (let i = 0; i < 14; i++) rect(a, 28 + i % 3 * 10, 30 + i * 25, 160 + i % 5 * 21, 6 + i % 4)
    const t = { dx: 0.023, dy: -0.014, angle: 0.028, scale: 1.025 }
    const b = alignRaster(a, w, h, inverse(t, w / h))
    rect(b, 253, 410, 15, 10)
    const match = estimateAlignment(a, b, w, h)!
    expect(match).toBeDefined()
    for (const k of ['dx', 'dy', 'angle', 'scale'] as const) expect(match[k]).toBeCloseTo(t[k], 2)
    const aligned = alignRaster(b, w, h, match)
    expect(pixelDiff(a, aligned, w, h, 64).changed).toBeLessThan(pixelDiff(a, b, w, h, 64).changed / 6)
    expect(visualDiff({ a, b: aligned, width: w, height: h }).some((box) => box[3] > 400)).toBe(true)
    const point = transformPoint(t, 57, 85, w, h)
    const [x, y] = transformPoint(inverse(t, w / h), ...point, w, h)
    expect(x).toBeCloseTo(57)
    expect(y).toBeCloseTo(85)
    expect(transformBox(t, [0, 0, w, h], w, h)[1]).toEqual(0)
  })
  it('оставляет пустой лист и одиночную метку на месте', () => {
    const a = blank(), b = blank()
    expect(estimateAlignment(a, b, w, h)).toBeUndefined()
    rect(a, 12, 25, 32, 26)
    rect(b, 15, 29, 32, 26)
    expect(estimateAlignment(a, b, w, h)).toBeUndefined()
  })
})

describe('Перемещение графики', () => {
  it.each([8, 120])('соединяет исходное и новое положения со сдвигом %i', (dx) => {
    const a = blank(), b = blank()
    rect(a, 28, 70, 24, 28)
    rect(b, 28 + dx, 75, 24, 28)
    const boxes = visualDiff({ a, b, width: w, height: h })
    expect(movements(boxes, a, b, w)).toEqual([{ a: [28, 70, 52, 98], b: [28 + dx, 75, 52 + dx, 103], shift: [dx, 5] }])
  })
  it('не приписывает перемещение разным или неоднозначным рисункам', () => {
    const a = blank(), b = blank()
    rect(a, 28, 70, 24, 28)
    rect(b, 158, 20, 24, 28)
    rect(b, 158, 130, 24, 28)
    rect(b, 28, 170, 12, 15)
    const boxes = visualDiff({ a, b, width: w, height: h })
    expect(movements(boxes, a, b, w).every((m) => !m.shift)).toBe(true)
  })
})
