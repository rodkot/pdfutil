/**
 * Определяем пустые страницы по серому растру. Из-за фактуры бумаги, теней и пыли игнорируем поля и
 * одиночные тёмные пиксели. Лист считается пустым, если оставшаяся доля закраски ниже порога и нет
 * текста или аннотаций.
 */
import type { GrayImage } from './deskew'

export interface BlankEstimate {
  /** Доля закрашенной внутренней области от 0 до 1. */
  ink: number
  blank: boolean
}

/** Пиксели темнее заданного значения от 0 до 255 считаются закрашенными. */
const INK = 160
/** Исключаем эту долю ширины и высоты с каждой стороны из-за теней сканера и отверстий. */
const MARGIN = 0.06

export function inkShare(img: GrayImage): number {
  const { width, height, data } = img
  const x0 = Math.floor(width * MARGIN)
  const x1 = Math.ceil(width * (1 - MARGIN))
  const y0 = Math.floor(height * MARGIN)
  const y1 = Math.ceil(height * (1 - MARGIN))
  let ink = 0
  let area = 0
  for (let y = y0 + 1; y < y1 - 1; y++) {
    const row = y * width
    for (let x = x0 + 1; x < x1 - 1; x++) {
      area++
      if (data[row + x] >= INK) continue
      // У одиночной точки нет тёмного соседа по четырём основным направлениям.
      const n = (data[row + x - 1] < INK ? 1 : 0) + (data[row + x + 1] < INK ? 1 : 0) + (data[row - width + x] < INK ? 1 : 0) + (data[row + width + x] < INK ? 1 : 0)
      if (n > 0) ink++
    }
  }
  return area ? ink / area : 0
}

/** Порог threshold задаёт наибольшую долю закраски пустой страницы от 0 до 1. */
export function estimateBlank(img: GrayImage, threshold: number, hasText: boolean): BlankEstimate {
  const ink = inkShare(img)
  return { ink, blank: !hasText && ink <= threshold }
}
