/**
 * Модель документа Word из текста и изображений PDF. Воркер собирает абзацы из оформленных фрагментов
 * MuPDF, определяет уровни заголовков по размеру шрифта, выравнивание по положению блоков и вставляет
 * изображения в порядке чтения. Файл .docx создаётся в основном потоке в convert/docx.ts.
 */
import type * as M from 'mupdf'
import type { Box } from './types'

export interface WordRun {
  text: string
  bold: boolean
  italic: boolean
  /** Пункты. */
  size: number
  /** Цвет в формате #rrggbb. */
  color: string
  family: 'serif' | 'sans' | 'mono'
}

export interface WordParagraph {
  kind: 'paragraph'
  runs: WordRun[]
  /** Ноль для основного текста, от 1 до 6 для уровня заголовка. */
  heading: number
  align: 'left' | 'center' | 'right'
  bullet: boolean
  bbox: Box
}

export interface WordImage {
  kind: 'image'
  png: Uint8Array
  /** Размер на странице в пунктах. */
  width: number
  height: number
  bbox: Box
}

export type WordItem = WordParagraph | WordImage

export interface WordPage {
  width: number
  height: number
  /** Отступы текста слева, сверху, справа и снизу в пунктах. */
  margins: [number, number, number, number]
  items: WordItem[]
}

export interface WordModel {
  pages: WordPage[]
}

interface Line {
  runs: WordRun[]
  bbox: Box
}

const hex = (c: number[] | undefined): string => {
  if (!c || c.length < 3) return '#000000'
  return '#' + c.slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')
}

const family = (font: M.Font): WordRun['family'] => (font.isMono() ? 'mono' : font.isSerif() ? 'serif' : 'sans')

const union = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]

const sameStyle = (a: WordRun, b: WordRun) => a.bold === b.bold && a.italic === b.italic && Math.abs(a.size - b.size) < 0.01 && a.color === b.color && a.family === b.family

/** Объединяет строки блока в список фрагментов, вставляя пробелы и убирая переносы слов. */
function joinLines(lines: Line[]): WordRun[] {
  const runs: WordRun[] = []
  const push = (r: WordRun) => {
    const last = runs.at(-1)
    if (last && sameStyle(last, r)) last.text += r.text
    else runs.push({ ...r })
  }
  lines.forEach((line, i) => {
    if (i > 0) {
      const last = runs.at(-1)
      if (last && /\p{L}-$/u.test(last.text) && /^\p{Ll}/u.test(line.runs[0]?.text ?? '')) last.text = last.text.slice(0, -1)
      else if (last && !last.text.endsWith(' ')) last.text += ' '
    }
    for (const r of line.runs) push(r)
  })
  for (const r of runs) r.text = r.text.replace(/\s+/g, ' ')
  return runs.filter((r) => r.text)
}

/** Блоки страницы со строками и изображениями в порядке чтения MuPDF. */
function pageContent(page: M.PDFPage, withImages: boolean): { blocks: Line[][]; images: WordImage[] } {
  const blocks: Line[][] = []
  const images: WordImage[] = []
  let block: Line[] | null = null
  let line: Line | null = null
  page.toStructuredText(withImages ? 'preserve-whitespace,preserve-images' : 'preserve-whitespace').walk({
    beginTextBlock: () => {
      block = []
    },
    endTextBlock: () => {
      if (block?.length) blocks.push(block)
      block = null
    },
    beginLine: (bbox) => {
      line = { runs: [], bbox: [...bbox] as Box }
    },
    onChar: (c, _origin, font, size, quad, color) => {
      if (!line) return
      const run: WordRun = { text: c, bold: font.isBold(), italic: font.isItalic(), size, color: hex(color as number[]), family: family(font) }
      const last = line.runs.at(-1)
      if (last && sameStyle(last, run)) last.text += c
      else line.runs.push(run)
      line.bbox = union(line.bbox, [Math.min(quad[0], quad[4]), Math.min(quad[1], quad[3]), Math.max(quad[2], quad[6]), Math.max(quad[5], quad[7])])
    },
    endLine: () => {
      if (line && line.runs.some((r) => r.text.trim())) block?.push(line)
      line = null
    },
    onImageBlock: (bbox, _m, image) => {
      if (!withImages) return
      const w = bbox[2] - bbox[0]
      const h = bbox[3] - bbox[1]
      if (w < 4 || h < 4) return
      const px = image.toPixmap()
      try {
        images.push({ kind: 'image', png: px.asPNG().slice(), width: w, height: h, bbox: [...bbox] as Box })
      } catch {
        /* Пропускаем изображения, которые не удалось закодировать в MuPDF. */
      } finally {
        px.destroy()
      }
    },
  })
  return { blocks, images }
}

/** Для заголовков выбираем размеры заметно крупнее основного, начиная с самого большого. */
export function headingLevel(sizes: number[], size: number, singleBoldShort: boolean): number {
  const i = sizes.indexOf(Math.round(size))
  if (i >= 0) return Math.min(i + 1, 6)
  return singleBoldShort ? Math.min(sizes.length + 1, 6) : 0
}

export function wordModel(doc: M.PDFDocument, opts: { images: boolean; headings: boolean }): WordModel {
  const n = doc.countPages()
  const raw: { page: M.PDFPage; width: number; height: number; blocks: Line[][]; images: WordImage[] }[] = []
  for (let i = 0; i < n; i++) {
    const page = doc.loadPage(i)
    const [x0, y0, x1, y1] = page.getBounds()
    const { blocks, images } = pageContent(page, opts.images)
    raw.push({ page, width: x1 - x0, height: y1 - y0, blocks: blocks.map((b) => b.map((l) => ({ ...l, bbox: [l.bbox[0] - x0, l.bbox[1] - y0, l.bbox[2] - x0, l.bbox[3] - y0] as Box }))), images: images.map((im) => ({ ...im, bbox: [im.bbox[0] - x0, im.bbox[1] - y0, im.bbox[2] - x0, im.bbox[3] - y0] as Box })) })
  }
  // Берём размер, которым набрано больше всего символов документа.
  const weight = new Map<number, number>()
  for (const p of raw) for (const b of p.blocks) for (const l of b) for (const r of l.runs) weight.set(Math.round(r.size), (weight.get(Math.round(r.size)) ?? 0) + r.text.length)
  const body = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12
  const sizes = opts.headings ? [...new Set([...weight.keys()].filter((s) => s >= body * 1.15))].sort((a, b) => b - a) : []

  const pages: WordPage[] = raw.map((p) => {
    const boxes = [...p.blocks.flat().map((l) => l.bbox), ...p.images.map((im) => im.bbox)]
    const margins: [number, number, number, number] = boxes.length
      ? [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), p.width - Math.max(...boxes.map((b) => b[2])), p.height - Math.max(...boxes.map((b) => b[3]))]
      : [72, 72, 72, 72]
    const items: WordItem[] = []
    for (const b of p.blocks) {
      const runs = joinLines(b)
      if (!runs.length) continue
      const bbox = b.reduce((acc, l) => union(acc, l.bbox), b[0].bbox)
      const size = Math.max(...b.flatMap((l) => l.runs.map((r) => r.size)))
      const text = runs.map((r) => r.text).join('')
      const bold = b.length === 1 && b[0].runs.every((r) => r.bold) && text.length < 80
      const heading = opts.headings ? headingLevel(sizes, size, bold) : 0
      const bullet = /^[•·▪◦‣-]\s/.test(text)
      if (bullet) runs[0].text = runs[0].text.replace(/^[•·▪◦‣-]\s*/, '')
      // Определяем выравнивание по положению блока между границами текста страницы.
      const left = bbox[0] - margins[0]
      const right = p.width - margins[2] - bbox[2]
      const width = p.width - margins[0] - margins[2]
      const align = bbox[2] - bbox[0] < width * 0.9 && Math.abs(left - right) < 6 && left > 6 ? 'center' : left > 6 && right < 3 && bbox[2] - bbox[0] < width * 0.9 ? 'right' : 'left'
      items.push({ kind: 'paragraph', runs: runs.filter((r) => r.text), heading, align, bullet, bbox })
    }
    items.push(...p.images)
    // Сортируем по верхней границе рамки сверху вниз, затем слева направо.
    items.sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0])
    p.page.destroy()
    return { width: p.width, height: p.height, margins, items }
  })
  return { pages }
}
