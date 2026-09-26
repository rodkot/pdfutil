/**
 * Для локального распознавания tesseract.js получает воркер, ядро WebAssembly и модели с этого сайта
 * через scripts/ocr-assets.mjs. Изображение остаётся на устройстве. Распознанные слова образуют
 * невидимый текстовый слой.
 */
import type { Box } from '../engine/types'

export interface OcrWord {
  text: string
  /** Экранные координаты в пунктах PDF с осью y вниз, как у других элементов страницы. */
  bbox: Box
  /** Координата y базовой линии на экране. */
  baseline: number
  confidence: number
}

export interface OcrPage {
  page: number
  words: OcrWord[]
  /** Средняя уверенность распознавания слов от 0 до 100. */
  confidence: number
}

/** Только нужные текстовому слою поля ответа tesseract.js. */
export interface TessWord {
  text: string
  confidence: number
  bbox: { x0: number; y0: number; x1: number; y1: number }
}
export interface TessLine {
  words: TessWord[]
  baseline?: { x0: number; y0: number; x1: number; y1: number }
  bbox: { x0: number; y0: number; x1: number; y1: number }
}
export interface TessPage {
  blocks: { paragraphs: { lines: TessLine[] }[] }[] | null
}

/**
 * Переводим слова в экранные координаты по числу пикселей на пункт scale и верхнему левому углу
 * растра origin. Отбрасываем пустые слова и результаты с очень низкой уверенностью. Высоту базовой
 * линии берём в центре слова.
 */
export function wordsOf(page: TessPage, scale: number, origin: [number, number], minConfidence = 30): OcrWord[] {
  const out: OcrWord[] = []
  for (const block of page.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        const bl = line.baseline
        for (const w of line.words) {
          const text = w.text.trim()
          if (!text || w.confidence < minConfidence) continue
          const { x0, y0, x1, y1 } = w.bbox
          if (x1 - x0 < 1 || y1 - y0 < 1) continue
          let base = y1
          if (bl && bl.x1 > bl.x0) {
            const t = ((x0 + x1) / 2 - bl.x0) / (bl.x1 - bl.x0)
            base = bl.y0 + (bl.y1 - bl.y0) * Math.min(1, Math.max(0, t))
            if (base < y0 || base > y1 + 2) base = y1
          }
          out.push({
            text,
            bbox: [origin[0] + x0 / scale, origin[1] + y0 / scale, origin[0] + x1 / scale, origin[1] + y1 / scale],
            baseline: origin[1] + base / scale,
            confidence: w.confidence,
          })
        }
      }
    }
  }
  return out
}

export const meanConfidence = (words: OcrWord[]): number => (words.length ? Math.round(words.reduce((a, w) => a + w.confidence, 0) / words.length) : 0)

// ---------------------------------------------------------------------------------------
// Сохраняем воркер tesseract.js между запусками с одинаковыми языками.

type Worker = import('tesseract.js').Worker

let current: { langs: string; worker: Promise<Worker> } | null = null

export const OCR_LANGUAGES = ['rus_eng', 'rus', 'eng'] as const
export type OcrLanguages = (typeof OCR_LANGUAGES)[number]

async function workerFor(langs: string): Promise<Worker> {
  if (current && current.langs === langs) return current.worker
  if (current) void current.worker.then((w) => w.terminate()).catch(() => {})
  const worker = (async () => {
    const { createWorker, OEM } = await import('tesseract.js')
    return createWorker(langs.split('_'), OEM.LSTM_ONLY, {
      workerPath: '/tesseract/worker.min.js',
      corePath: '/tesseract/core',
      langPath: '/tessdata',
      workerBlobURL: false,
      gzip: true,
    })
  })()
  current = { langs, worker }
  worker.catch(() => {
    if (current?.worker === worker) current = null
  })
  return worker
}

/** Освобождает воркер распознавания, занимающий значительный объём памяти. */
export async function releaseOcr(): Promise<void> {
  const c = current
  current = null
  if (c) await c.worker.then((w) => w.terminate()).catch(() => {})
}

/**
 * Распознаёт страницу PNG или JPEG с масштабом scale пикселей на пункт и началом в origin. Возвращает
 * слова в экранных координатах.
 */
export async function recognisePage(image: Uint8Array, scale: number, origin: [number, number], langs: OcrLanguages): Promise<OcrWord[]> {
  const worker = await workerFor(langs)
  const blob = new Blob([image as BlobPart], { type: 'image/png' })
  const { data } = await worker.recognize(blob, {}, { blocks: true, text: false })
  return wordsOf(data as unknown as TessPage, scale, origin)
}
