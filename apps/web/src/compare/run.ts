import type * as M from 'mupdf'
import type { Box } from '../engine/types'
import { compareWords, type Change, type CompareOptions, type CompareResult, type Word } from './diff'
import { pageWords } from './extract'
import { visualDiff } from './visual'

export type RunOptions = CompareOptions & {
  /** Попиксельное сравнение изображений, рисунков и сканов на сопоставленных страницах. */
  visual?: boolean
  /** Сравниваем все пиксели, включая текст. Каждое видимое отличие попадает в список. */
  pixel?: boolean
}

/**
 * Сравниваем слова и оформление, затем графику каждой пары страниц по пикселям. Принимаем модуль
 * mupdf как параметр для работы в воркере и тестах Node.js.
 */
/** Синхронный запуск для тестов и вызовов без интерфейса. */
export function compareDocuments(lib: typeof M, a: M.PDFDocument, b: M.PDFDocument, opts: RunOptions = {}, onProgress?: (f: number) => void): CompareResult {
  const steps = comparisonSteps(lib, a, b, opts)
  let step = steps.next()
  while (!step.done) {
    onProgress?.(step.value)
    step = steps.next()
  }
  return step.value
}

/**
 * После каждой страницы передаём управление воркеру для отрисовки видимых страниц и отмены устаревших
 * задач.
 */
export async function compareDocumentsAsync(lib: typeof M, a: M.PDFDocument, b: M.PDFDocument, opts: RunOptions = {}, onProgress?: (f: number) => void, check = () => {}): Promise<CompareResult> {
  const steps = comparisonSteps(lib, a, b, opts)
  try {
    while (true) {
      check()
      const step = steps.next()
      if (step.done) return step.value
      onProgress?.(step.value)
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
  } finally {
    steps.return({ pairs: [], changes: [] })
  }
}

function* comparisonSteps(lib: typeof M, a: M.PDFDocument, b: M.PDFDocument, opts: RunOptions): Generator<number, CompareResult> {
  const [na, nb] = [a.countPages(), b.countPages()]
  const total = na + nb
  let done = 0
  function* extract(doc: M.PDFDocument, n: number): Generator<number, Word[][]> {
    const perPage: Word[][] = []
    for (let i = 0; i < n; i++) {
      const page = doc.loadPage(i)
      try {
        perPage.push(pageWords(page, i))
      } finally {
        page.destroy()
      }
      yield (++done / total) * 0.5
    }
    return perPage
  }
  const wa = yield* extract(a, na)
  const wb = yield* extract(b, nb)
  const result = compareWords(wa.flat(), wb.flat(), na, nb, opts)
  yield 0.5
  if (opts.visual !== false || opts.pixel) {
    const both = result.pairs.filter((p) => p.a !== null && p.b !== null) as { a: number; b: number }[]
    for (const [k, pair] of both.entries()) {
      const ignoreText = !opts.pixel
      for (const box of visualPair(lib, a, b, pair.a, pair.b, ignoreText ? wa[pair.a] : [], ignoreText ? wb[pair.b] : [])) {
        result.changes.push({ id: 0, kind: 'visual', a: [{ page: pair.a, boxes: [box] }], b: [{ page: pair.b, boxes: [box] }], aText: '', bText: '' })
      }
      yield 0.5 + ((k + 1) / both.length) * 0.5
    }
  }
  result.changes = orderChanges(result)
  return result
}

/** Выбранная ширина даёт достаточно деталей для штампов и картинок без лишних вычислений. */
const VISUAL_WIDTH = 700

function visualPair(lib: typeof M, a: M.PDFDocument, b: M.PDFDocument, pa: number, pb: number, wordsA: Word[], wordsB: Word[]): Box[] {
  const pageA = a.loadPage(pa)
  const pageB = b.loadPage(pb)
  try {
    const ra = pageA.getBounds()
    const rb = pageB.getBounds()
    const [w, h] = [ra[2] - ra[0], ra[3] - ra[1]]
    // Страницы разных размеров нельзя корректно наложить друг на друга.
    if (Math.abs(w - (rb[2] - rb[0])) > 1 || Math.abs(h - (rb[3] - rb[1])) > 1) return []
    const scale = VISUAL_WIDTH / w
    const render = (page: M.PDFPage, r: M.Rect) =>
      page.toPixmap(lib.Matrix.concat(lib.Matrix.translate(-r[0], -r[1]), lib.Matrix.scale(scale, scale)), lib.ColorSpace.DeviceRGB, true, false)
    const pxA = render(pageA, ra)
    const pxB = render(pageB, rb)
    try {
      const width = Math.min(pxA.getWidth(), pxB.getWidth())
      const height = Math.min(pxA.getHeight(), pxB.getHeight())
      if (pxA.getWidth() !== pxB.getWidth() || pxA.getHeight() !== pxB.getHeight()) return []
      // Текст уже сравнили по словам. Проверяем только остальное содержимое.
      const pad = 2
      const toPx = (bx: Box, r: M.Rect): Box => [(bx[0] - r[0]) * scale - pad, (bx[1] - r[1]) * scale - pad, (bx[2] - r[0]) * scale + pad, (bx[3] - r[1]) * scale + pad]
      const ignore = [...wordsA.map((wd) => toPx(wd.box, ra)), ...wordsB.map((wd) => toPx(wd.box, rb))]
      return visualDiff({ a: pxA.getPixels(), b: pxB.getPixels(), width, height, ignore }).map(
        (px): Box => [px[0] / scale + ra[0], px[1] / scale + ra[1], px[2] / scale + ra[0], px[3] / scale + ra[1]],
      )
    } finally {
      pxA.destroy()
      pxB.destroy()
    }
  } finally {
    pageA.destroy()
    pageB.destroy()
  }
}

/** Идём по строкам парного просмотра в порядке чтения и сверху вниз. Нумеруем в том же порядке. */
function orderChanges({ pairs, changes }: CompareResult): Change[] {
  const rowA = new Map<number, number>()
  const rowB = new Map<number, number>()
  pairs.forEach((p, i) => {
    if (p.a !== null) rowA.set(p.a, i)
    if (p.b !== null) rowB.set(p.b, i)
  })
  const key = (c: Change): [number, number] => {
    const side = c.b[0] ?? c.a[0]
    const row = c.b[0] ? rowB.get(c.b[0].page)! : rowA.get(c.a[0].page)!
    return [row, side?.boxes[0]?.[1] ?? 0]
  }
  return changes
    .filter((c) => c.a.length || c.b.length)
    .map((c) => ({ c, k: key(c) }))
    .sort((x, y) => x.k[0] - y.k[0] || x.k[1] - y.k[1])
    .map(({ c }, id) => ({ ...c, id }))
}
