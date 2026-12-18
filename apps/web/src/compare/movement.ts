import type { Box } from '../engine/types'

interface Patch { box: Box; count: number }
export interface Movement { a: Box; b: Box; shift?: [number, number] }

// Убираем белое поле до границ ячеек, чтобы сравнить фрагменты независимо от привязки к сетке.
function patch(data: Uint8ClampedArray, width: number, [x0, y0, x1, y1]: Box): Patch | null {
  let l = x1, t = y1, r = x0, b = y0, count = 0
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4
      if (data[i+3] - Math.min(data[i], data[i+1], data[i+2]) < 64) continue
      l = Math.min(x, l)
      t = Math.min(y, t)
      r = Math.max(x + 1, r)
      b = Math.max(y + 1, b)
      count++
    }
  }
  return count ? { box: [l, t, r, b], count } : null
}

function matches(a: Uint8ClampedArray, b: Uint8ClampedArray, width: number, p: Patch, q: Patch) {
  const [x, y, r, d] = p.box, [u, v, s, t] = q.box
  if ((x === u && y === v) || p.count < 12 || Math.abs(p.count - q.count) > p.count * 0.08
    || Math.abs(r - x - s + u) > 1 || Math.abs(d - y - t + v) > 1) return false
  let error = 0
  for (let j = 0; j < Math.min(d - y, t - v); j++) {
    for (let i = 0; i < Math.min(r - x, s - u); i++) {
      const l = ((y + j) * width + x + i) * 4, k = ((v + j) * width + u + i) * 4
      for (let ch = 0; ch < 3; ch++) error += Math.abs((a[l+ch] - a[l+3]) - (b[k+ch] - b[k+3]))
      if (error > p.count * 3 * 16) return false
    }
  }
  return true
}

/** Связываем только однозначные пары. При повторяющихся рисунках оставляем исходные метки. */
export function movements(boxes: Box[], a: Uint8ClampedArray, b: Uint8ClampedArray, width: number): Movement[] {
  const unchanged = (box: Box) => ({ a: box, b: box })
  if (boxes.length > 300) return boxes.map(unchanged)
  const left = boxes.map((box) => patch(a, width, box))
  const right = boxes.map((box) => patch(b, width, box))
  const targets = left.map((p, i) => !p ? [] : right.flatMap((q, j) =>
    q && (i === j || (!right[i] && !left[j])) && matches(a, b, width, p, q) ? [j] : []))
  const used = new Set<number>()
  const pairs = new Map<number, Movement>()
  for (const [i, js] of targets.entries()) {
    const j = js[0]
    if (js.length !== 1 || targets.some((others, k) => k !== i && others.includes(j))) continue
    const from = left[i]!.box, to = right[j]!.box
    pairs.set(i, { a: from, b: to, shift: [to[0] - from[0], to[1] - from[1]] })
    if (j !== i) used.add(j)
  }
  return boxes.flatMap((box, i) => used.has(i) ? [] : [pairs.get(i) ?? unchanged(box)])
}
