import type { Box } from '../engine/types'

/** Преобразование A → B относительно центра. Сдвиги — доли ширины и высоты. */
export interface Alignment { dx: number; dy: number; angle: number; scale: number }
const identity: Alignment = { dx: 0, dy: 0, angle: 0, scale: 1 }

export function inverse({ dx, dy, angle, scale }: Alignment, aspect: number): Alignment {
  const c = Math.cos(angle) / scale, s = Math.sin(angle) / scale
  return { angle: -angle, scale: 1 / scale, dx: -c * dx - s * dy / aspect, dy: s * dx * aspect - c * dy }
}

export function transformPoint(t: Alignment, x: number, y: number, w: number, h: number): [number, number] {
  const c = Math.cos(t.angle) * t.scale, s = Math.sin(t.angle) * t.scale
  return [c * (x - w / 2) - s * (y - h / 2) + w * (0.5 + t.dx),
    s * (x - w / 2) + c * (y - h / 2) + h * (0.5 + t.dy)]
}

export function transformBox(t: Alignment, box: Box, w: number, h: number): Box {
  const [l, u, r, b] = box
  const points = [[l, u], [l, b], [r, u], [r, b]].map(([x, y]) => transformPoint(t, x, y, w, h))
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y)
  return [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys)), Math.min(w, Math.max(...xs)), Math.min(h, Math.max(...ys))]
}

// Каждый уровень хранит плотность краски на белой бумаге. Усреднение сохраняет тонкие линии.
function reduce(data: Uint8ClampedArray, width: number, height: number, step: number, regions: Box[]) {
  const w = Math.floor(width / step), h = Math.floor(height / step)
  const pixels = new Float32Array(w * h)
  for (let y = 0; y < h * step; y++) {
    const row = Math.floor(y / step) * w
    for (let x = 0; x < w * step; x++) {
      const i = 4 * (y * width + x)
      const ink = data[i + 3] - (data[i] + data[i + 1] + data[i + 2]) / 3
      if (ink > 24) pixels[row + Math.floor(x / step)] += ink / (255 * step * step)
    }
  }
  for (const [x, y, r, b] of regions) {
    for (let j = Math.floor(y * h); j < b * h; j++) pixels.fill(0, j * w + Math.floor(x * w), j * w + Math.ceil(r * w))
  }
  return { pixels, w, h }
}

function moments({ pixels, w, h }: ReturnType<typeof reduce>) {
  let sum = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0
  for (let i = 0; i < pixels.length; i++) {
    const v = pixels[i], u = i % w + 0.5 - w / 2, z = Math.floor(i / w) + 0.5 - h / 2
    sum += v
    x += v * u
    y += v * z
    xx += v * u * u
    yy += v * z * z
    xy += v * u * z
  }
  if (sum < w * h * 0.001 || sum > w * h * 0.85) return null
  x /= sum
  y /= sum
  xx = xx / sum - x * x
  yy = yy / sum - y * y
  xy = xy / sum - x * y
  if (Math.min(xx, yy) < (Math.min(w, h) * 0.06) ** 2) return null
  return { x, y, radius: Math.sqrt(xx + yy), angle: Math.atan2(2 * xy, xx - yy) / 2 }
}

function sample(data: Float32Array, x: number, y: number, w: number, h: number) {
  if (x < 0 || x >= w - 1 || y < 0 || y >= h - 1) return 0
  const i = Math.floor(y) * w + Math.floor(x)
  const u = x % 1, v = y % 1
  return (1 - v) * (data[i] * (1 - u) + data[i + 1] * u) + v * (data[i + w] * (1 - u) + data[i + w + 1] * u)
}

/** Ищем минимум нормированной ошибки от грубой сетки до субпиксельного уточнения. */
export function estimateAlignment(a: Uint8ClampedArray, b: Uint8ClampedArray, width: number, height: number, regions: Box[] = []): Alignment | undefined {
  if (Math.min(width, height) < 64) return
  let best = identity
  for (const step of [8, 3, 1]) {
    const left = reduce(a, width, height, step, regions), right = reduce(b, width, height, step, regions)
    const { w, h } = left
    const score = (t: Alignment) => {
      if (Math.abs(t.angle) > 0.055 || Math.abs(1 - t.scale) > 0.055 || Math.max(Math.abs(t.dx), Math.abs(t.dy)) > 0.06) return Infinity
      const c = Math.cos(t.angle) * t.scale, s = Math.sin(t.angle) * t.scale
      const [x0, y0] = transformPoint(t, 0.5, 0.5, w, h)
      let diff = 0, power = 0
      const stride = Math.max(1, Math.ceil(Math.sqrt(w * h / 48000)))
      for (let y = 0; y < h; y += stride) {
        let u = x0 - s * y - 0.5, v = y0 + c * y - 0.5
        for (let x = 0; x < w; x += stride, u += c * stride, v += s * stride) {
          const l = left.pixels[y * w + x], r = sample(right.pixels, u, v, w, h)
          diff += (l - r) ** 2
          power += l * l + r * r
        }
      }
      return power ? diff / power : 1
    }
    const baseline = score(identity)
    if (baseline < 0.00001) return
    let error = score(best)
    const consider = (trial: Alignment) => {
      const value = score(trial)
      if (value < error) { best = trial; error = value }
    }
    if (step === 8) {
      const l = moments(left), r = moments(right)
      if (!l || !r) return
      const angle = r.angle - l.angle
      for (const theta of [angle - Math.round(angle / Math.PI) * Math.PI, 0, -0.03, 0.03]) {
        for (const scale of [r.radius / l.radius, 1, 0.97, 1.03]) {
          const c = Math.cos(theta) * scale, s = Math.sin(theta) * scale
          consider({ dx: (r.x - c * l.x + s * l.y) / w, dy: (r.y - s * l.x - c * l.y) / h, angle: theta, scale })
        }
      }
    }
    for (const delta of [1, 0.5, 0.25, 0.125, 0.0625]) {
      for (let i = 0; i < 4; i++) {
        const prev = best
        for (const key of ['dx', 'dy', 'angle', 'scale'] as const) {
          const size = key === 'dx' ? w : key === 'dy' ? h : Math.max(w, h) / 2
          const base = best[key]
          for (const sign of [-1, 1]) consider({ ...best, [key]: base + sign * delta / size })
        }
        if (prev === best) break
      }
    }
    if (step === 1 && error < 0.32 && error < baseline * 0.72) return best
  }
}

/** Переносим B на сетку A, не изменяя исходный растр. За краями страницы оставляем бумагу. */
export function alignRaster(src: Uint8ClampedArray, w: number, h: number, t: Alignment) {
  const out = new Uint8ClampedArray(src.length)
  const c = Math.cos(t.angle) * t.scale, s = Math.sin(t.angle) * t.scale
  const [x0, y0] = transformPoint(t, 0.5, 0.5, w, h)
  for (let y = 0; y < h; y++) {
    let u = x0 - s * y - 0.5, v = y0 + c * y - 0.5
    for (let x = 0; x < w; x++, u += c, v += s) {
      if (u < -0.5 || u >= w - 0.5 || v < -0.5 || v >= h - 0.5) continue
      const ix = Math.max(0, Math.floor(u)), iy = Math.max(0, Math.floor(v))
      const p = (iy * w + ix) * 4, q = ix < w - 1 ? p + 4 : p
      const row = iy < h - 1 ? w * 4 : 0
      const fx = Math.max(0, u - ix), fy = Math.max(0, v - iy)
      for (let k = 0; k < 4; k++) {
        out[(y * w + x) * 4 + k] = (1 - fy) * ((1 - fx) * src[p+k] + fx * src[q+k])
          + fy * ((1 - fx) * src[p+row+k] + fx * src[q+row+k])
      }
    }
  }
  return out
}
