import { mergeNearby, visualDiff } from './visual'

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
