/**
 * Сравниваем растры одинакового размера по пикселям, чтобы найти недоступные сравнению слов различия
 * картинок, рисунков, штампов и сканов.
 */
import type { Box } from '../engine/types'

export interface VisualDiffInput {
  a: Uint8ClampedArray
  b: Uint8ClampedArray
  width: number
  height: number
  /** Пропускаемые области в пикселях, например уже сопоставленный по словам текст. */
  ignore?: Box[]
  /** Размер ячейки сетки в пикселях. */
  cell?: number
  /** Порог различия одного канала выше уровня шума от сглаживания. */
  threshold?: number
}

/** Границы связанных групп изменившихся ячеек в пикселях. */
export function visualDiff({ a, b, width, height, ignore = [], cell = 8, threshold = 64 }: VisualDiffInput): Box[] {
  const cols = Math.ceil(width / cell)
  const rows = Math.ceil(height / cell)
  const hot = new Uint8Array(cols * rows)
  const skip = new Uint8Array(cols * rows)
  for (const [x0, y0, x1, y1] of ignore) {
    for (let r = Math.max(0, Math.floor(y0 / cell)); r <= Math.min(rows - 1, Math.floor(y1 / cell)); r++) {
      for (let c = Math.max(0, Math.floor(x0 / cell)); c <= Math.min(cols - 1, Math.floor(x1 / cell)); c++) skip[r * cols + c] = 1
    }
  }
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / cell) * cols
    for (let x = 0; x < width; x++) {
      const idx = row + Math.floor(x / cell)
      if (hot[idx] >= 2 || skip[idx]) continue
      const p = (y * width + x) * 4
      // Накладываем на белый фон, чтобы прозрачные и белые области считались одинаковыми.
      const aa = a[p + 3] / 255
      const ba = b[p + 3] / 255
      let d = 0
      for (let ch = 0; ch < 3; ch++) {
        const va = a[p + ch] * aa + 255 * (1 - aa)
        const vb = b[p + ch] * ba + 255 * (1 - ba)
        d = Math.max(d, Math.abs(va - vb))
      }
      // Требуем два разных пикселя в ячейке для отсечения одиночных помех.
      if (d > threshold) hot[idx]++
    }
  }
  // Ищем компоненты связности активных ячеек по восьми соседям.
  const seen = new Uint8Array(cols * rows)
  const boxes: Box[] = []
  const stack: number[] = []
  for (let i = 0; i < hot.length; i++) {
    if (hot[i] < 2 || seen[i]) continue
    let [c0, r0, c1, r1] = [i % cols, Math.floor(i / cols), i % cols, Math.floor(i / cols)]
    stack.push(i)
    seen[i] = 1
    while (stack.length) {
      const j = stack.pop()!
      const c = j % cols
      const r = Math.floor(j / cols)
      c0 = Math.min(c0, c)
      c1 = Math.max(c1, c)
      r0 = Math.min(r0, r)
      r1 = Math.max(r1, r)
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr
          const nc = c + dc
          if (nr < 0 || nc < 0 || nr >= rows || nc >= cols) continue
          const k = nr * cols + nc
          if (hot[k] >= 2 && !seen[k]) {
            seen[k] = 1
            stack.push(k)
          }
        }
      }
    }
    boxes.push([c0 * cell, r0 * cell, Math.min(width, (c1 + 1) * cell), Math.min(height, (r1 + 1) * cell)])
  }
  return mergeNearby(boxes, cell * 2)
}

/**
 * Объединяем рамки на расстоянии меньше gap пикселей, чтобы изменённая картинка считалась одной
 * правкой.
 */
export function mergeNearby(boxes: Box[], gap: number): Box[] {
  const out = boxes.map((b) => [...b] as Box)
  let merged = true
  while (merged) {
    merged = false
    for (let i = 0; i < out.length && !merged; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const [p, q] = [out[i], out[j]]
        if (p[0] - gap <= q[2] && q[0] - gap <= p[2] && p[1] - gap <= q[3] && q[1] - gap <= p[3]) {
          out[i] = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]
          out.splice(j, 1)
          merged = true
          break
        }
      }
    }
  }
  return out
}
