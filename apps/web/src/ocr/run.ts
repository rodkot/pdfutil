/**
 * При необходимости выравниваем страницы, затем растеризуем страницы без текста, распознаём их и
 * добавляем невидимый слой. Функция apply выполняет правку через историю вкладки в диалоге либо
 * напрямую через движок в пакетном режиме и возвращает обновлённые страницы.
 */
import { engine } from '../engine/client'
import type { Op } from '../engine/ops'
import type { PageInfo } from '../engine/types'
import { deskewItems } from '../tools/dialogs/specs'
import { meanConfidence, recognisePage, type OcrLanguages, type OcrPage } from './ocr'

export interface OcrOptions {
  langs: OcrLanguages
  dpi: number
  skipText: boolean
  deskew: boolean
}

export interface OcrRun {
  done: OcrPage[]
  skipped: number[]
  deskewed: number
}

/** Пропускаем страницы, содержащие не меньше заданного числа символов. */
const HAS_TEXT = 20
const MAX_SIDE_PX = 4000

export async function runOcr(
  docId: string,
  pages: number[],
  info: PageInfo[],
  opts: OcrOptions,
  apply: (op: Op) => Promise<PageInfo[]>,
  progress: (done: number, total: number) => void = () => {},
): Promise<OcrRun> {
  let deskewed = 0
  let pageInfo = info
  if (opts.deskew) {
    const items = deskewItems(await engine().detectSkew(docId, pages, 10), 0.2)
    if (items.length) {
      pageInfo = await apply({ type: 'deskew', items })
      deskewed = items.length
    }
  }
  const lengths = opts.skipText ? await engine().textLengths(docId, pages) : pages.map(() => 0)
  const todo = pages.filter((_, i) => lengths[i] < HAS_TEXT)
  const skipped = pages.filter((_, i) => lengths[i] >= HAS_TEXT)
  const done: OcrPage[] = []
  const ops: Op[] = []
  progress(0, todo.length)
  for (const [i, page] of todo.entries()) {
    const p = pageInfo[page]
    const dpi = Math.min(opts.dpi, (MAX_SIDE_PX * 72) / Math.max(p.width, p.height))
    const [image] = await engine().pageImages(docId, { pages: [page], dpi, format: 'png', quality: 100 })
    const words = await recognisePage(image, dpi / 72, [p.x, p.y], opts.langs)
    done.push({ page, words, confidence: meanConfidence(words) })
    if (words.length) ops.push({ type: 'ocrText', page, words: words.map(({ text, bbox, baseline }) => ({ text, bbox, baseline })) })
    progress(i + 1, todo.length)
  }
  if (ops.length) await apply(ops.length === 1 ? ops[0] : { type: 'batch', label: 'OCR', ops })
  return { done, skipped, deskewed }
}
