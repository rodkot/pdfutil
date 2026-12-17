import { maskRegions, mergeNearby, padTo, PIXEL_ADDED, PIXEL_REMOVED, pixelDiff, visualDiff } from './visual'

function canvas(w: number, h: number, fill = 255) {
  return new Uint8ClampedArray(w * h * 4).fill(fill)
}
function rect(img: Uint8ClampedArray, w: number, [x0, y0, x1, y1]: number[], v = 0) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img.set([v, v, v, 255], (y * w + x) * 4)
}

describe('visualDiff', () => {
  const [w, h] = [200, 100]

  it('finds a changed region and nothing else', () => {
    const a = canvas(w, h)
    const b = canvas(w, h)
    rect(b, w, [50, 20, 70, 40])
    expect(visualDiff({ a, b, width: w, height: h })).toEqual([[48, 16, 72, 40]])
  })

  it('ignores identical images, faint noise and single stray pixels', () => {
    const a = canvas(w, h)
    const b = canvas(w, h)
    rect(b, w, [0, 0, 200, 100], 230) // В пределах порога
    rect(b, w, [150, 50, 151, 51]) // Один пиксель
    expect(visualDiff({ a, b, width: w, height: h })).toEqual([])
  })

  it('treats transparent and white as equal', () => {
    const a = new Uint8ClampedArray(w * h * 4) // Полностью прозрачно
    expect(visualDiff({ a, b: canvas(w, h), width: w, height: h })).toEqual([])
  })

  it('skips ignored regions', () => {
    const a = canvas(w, h)
    const b = canvas(w, h)
    rect(b, w, [50, 20, 70, 40])
    expect(visualDiff({ a, b, width: w, height: h, ignore: [[45, 15, 75, 45]] })).toEqual([])
  })

  it('reports separate regions separately', () => {
    const a = canvas(w, h)
    const b = canvas(w, h)
    rect(b, w, [10, 10, 20, 20])
    rect(b, w, [150, 60, 170, 80])
    expect(visualDiff({ a, b, width: w, height: h })).toHaveLength(2)
  })
})

describe('mergeNearby', () => {
  it('merges overlapping or close boxes transitively', () => {
    expect(mergeNearby([[0, 0, 10, 10], [12, 0, 20, 10], [22, 0, 30, 10], [100, 100, 110, 110]], 4)).toEqual([
      [0, 0, 30, 10],
      [100, 100, 110, 110],
    ])
  })
})

describe('pixelDiff', () => {
  const [w, h] = [20, 10]
  it('colours added ink green, removed ink red, counts changed pixels', () => {
    const a = canvas(w, h)
    const b = canvas(w, h)
    rect(a, w, [0, 0, 5, 5]) // Только в A — удалено
    rect(b, w, [10, 0, 15, 5]) // Только в B — добавлено
    const { image, changed } = pixelDiff(a, b, w, h)
    expect(changed).toBe(50)
    const at = (x: number, y: number) => [...image.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)]
    expect(at(1, 1)).toEqual(PIXEL_REMOVED)
    expect(at(11, 1)).toEqual(PIXEL_ADDED)
    expect(at(18, 8)[0]).toBeGreaterThan(240) // Неизменившийся фон остаётся светлым.
  })
  it('respects the threshold', () => {
    const a = canvas(w, h)
    const b = canvas(w, h, 230)
    expect(pixelDiff(a, b, w, h, 32).changed).toBe(0)
    expect(pixelDiff(a, b, w, h, 10).changed).toBe(w * h)
  })
  it('pads smaller renders with white', () => {
    const small = canvas(2, 2, 0)
    const out = padTo(small, 2, 2, 3, 3)
    expect(out.length).toBe(3 * 3 * 4)
    expect([...out.subarray(0, 4)]).toEqual([0, 0, 0, 0])
    expect([...out.subarray((2 * 3 + 2) * 4, (2 * 3 + 2) * 4 + 4)]).toEqual([255, 255, 255, 255])
  })
})

it('excludes only changed pixels inside the selected fractions from the heat map', () => {
  const a = canvas(100, 80)
  const b = canvas(100, 80)
  rect(b, 100, [10, 20, 25, 40])
  maskRegions(a, b, 100, 80, [[0.1, 0.25, 0.2, 0.5]])
  expect(pixelDiff(a, b, 100, 80).changed).toBe(100)
})
