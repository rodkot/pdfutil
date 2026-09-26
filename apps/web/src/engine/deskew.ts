/**
 * Оцениваем наклон скана по профилям проекций. Пики гистограммы строк наиболее выражены при
 * горизонтальном тексте. Воркер строит растр и вызывает estimateSkew, операция применяет skewMatrix.
 */
import type { Matrix } from 'mupdf'

export interface SkewEstimate {
  /** Угол выравнивания в градусах вокруг центра страницы в экранных координатах. */
  angle: number
  /**
   * Ноль означает отсутствие строк, например на пустом листе или фото. У текста оценка заметно выше
   * 0,1.
   */
  confidence: number
}

export interface GrayImage {
  width: number
  height: number
  /** Один байт на пиксель, ноль соответствует чёрному. */
  data: Uint8Array
}

/** Порог Оцу по гистограмме яркости. Более тёмные пиксели считаем закрашенными. */
export function otsu(data: Uint8Array): number {
  const hist = new Float64Array(256)
  for (let i = 0; i < data.length; i++) hist[data[i]]++
  const total = data.length
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0
  let wB = 0
  let best = 0
  let threshold = 128
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) ** 2
    if (between > best) {
      best = between
      threshold = t
    }
  }
  return threshold + 1
}

const MAX_POINTS = 200_000

/** Координаты закрашенных пикселей после прореживания до MAX_POINTS. */
function inkPoints(img: GrayImage, threshold: number): { xs: Int32Array; ys: Int32Array; n: number } {
  const { width, height, data } = img
  let count = 0
  for (let i = 0; i < data.length; i++) if (data[i] < threshold) count++
  const stride = Math.max(1, Math.ceil(count / MAX_POINTS))
  const xs = new Int32Array(Math.ceil(count / stride) + 1)
  const ys = new Int32Array(xs.length)
  let n = 0
  let seen = 0
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (data[row + x] >= threshold) continue
      if (seen++ % stride === 0) {
        xs[n] = x
        ys[n] = y
        n++
      }
    }
  }
  return { xs, ys, n }
}

/** Энергия гистограммы строк после поворота точек на deg максимальна при горизонтальных строках. */
function profileEnergy(xs: Int32Array, ys: Int32Array, n: number, deg: number, diag: number): number {
  const rad = (deg * Math.PI) / 180
  const s = Math.sin(rad)
  const c = Math.cos(rad)
  const bins = new Int32Array(diag * 2 + 2)
  for (let i = 0; i < n; i++) {
    // Сдвигаем y′ = −x sin + y cos до неотрицательных значений.
    const r = Math.round(-xs[i] * s + ys[i] * c) + diag
    bins[r]++
  }
  let e = 0
  for (let i = 0; i < bins.length; i++) e += bins[i] * bins[i]
  return e
}

/**
 * Ищем угол в пределах ±maxAngle градусов с шагом 0,5°, затем уточняем с шагом 0,05° в окрестности
 * лучшего значения.
 */
export function estimateSkew(img: GrayImage, maxAngle = 10): SkewEstimate {
  const threshold = otsu(img.data)
  const { xs, ys, n } = inkPoints(img, threshold)
  if (n < 200) return { angle: 0, confidence: 0 }
  const diag = Math.ceil(Math.hypot(img.width, img.height))
  const coarse: { deg: number; e: number }[] = []
  for (let deg = -maxAngle; deg <= maxAngle + 1e-9; deg += 0.5) coarse.push({ deg, e: profileEnergy(xs, ys, n, deg, diag) })
  let best = coarse[0]
  let mean = 0
  for (const c of coarse) {
    mean += c.e / coarse.length
    if (c.e > best.e) best = c
  }
  let fine = best
  for (let deg = best.deg - 0.5; deg <= best.deg + 0.5 + 1e-9; deg += 0.05) {
    const e = profileEnergy(xs, ys, n, deg, diag)
    if (e > fine.e) fine = { deg, e }
  }
  return { angle: Math.round(fine.deg * 100) / 100, confidence: Math.max(0, fine.e / mean - 1) }
}

/**
 * Матрица PDF/MuPDF [a b c d e f] поворота на deg вокруг (cx, cy). Формулы x′ = ax + cy + e и y′ = bx
 * + dy + f используют те же координаты, что estimateSkew.
 */
export function skewMatrix(deg: number, cx: number, cy: number): Matrix {
  const rad = (deg * Math.PI) / 180
  const s = Math.sin(rad)
  const c = Math.cos(rad)
  // Перенос в начало координат, поворот и обратный перенос вокруг центра c.
  return [c, -s, s, c, cx - c * cx - s * cy, cy + s * cx - c * cy]
}

/** Для векторов-строк применяем сначала матрицу a, затем b. */
export function mul(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ]
}

export function invert(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2]
  const a = m[3] / det
  const b = -m[1] / det
  const c = -m[2] / det
  const d = m[0] / det
  return [a, b, c, d, -(m[4] * a + m[5] * c), -(m[4] * b + m[5] * d)]
}

export function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}
