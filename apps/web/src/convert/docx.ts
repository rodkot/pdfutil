/**
 * Библиотека docx строит документ Word по модели engine/wordModel.ts. Абзацы, заголовки и списки
 * поддерживают перевёрстку. Сохраняем оформление фрагментов, размеры встроенных изображений, формат,
 * поля и разрывы страниц PDF.
 */
import { AlignmentType, Document, HeadingLevel, ImageRun, Packer, PageBreak, Paragraph, TextRun } from 'docx'
import { unzipSync, zipSync } from 'fflate'
import type { WordModel, WordPage, WordParagraph, WordRun } from '../engine/wordModel'

export interface DocxOptions {
  title?: string
  pageBreaks: boolean
}

const PT = 20 // Твипов на пункт
const PX = 96 / 72 // Пикселей на пункт. В docx размеры изображений задаются в пикселях.
const FAMILY: Record<WordRun['family'], string> = { serif: 'Times New Roman', sans: 'Arial', mono: 'Courier New' }
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6]
const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT } as const

function runOf(r: WordRun, heading: boolean): TextRun {
  return new TextRun({
    text: r.text,
    bold: r.bold || undefined,
    italics: r.italic || undefined,
    size: Math.round(r.size * 2), // Половины пункта
    color: r.color === '#000000' ? undefined : r.color.slice(1),
    font: heading ? undefined : FAMILY[r.family],
  })
}

function paragraphOf(p: WordParagraph): Paragraph {
  const heading = p.heading > 0
  return new Paragraph({
    children: p.runs.map((r) => runOf(r, heading)),
    heading: heading ? HEADINGS[Math.min(p.heading, 6) - 1] : undefined,
    alignment: ALIGN[p.align],
    bullet: p.bullet ? { level: 0 } : undefined,
    spacing: { after: Math.round(6 * PT) },
  })
}

function pageChildren(page: WordPage, last: boolean, pageBreaks: boolean): Paragraph[] {
  const out: Paragraph[] = []
  for (const item of page.items) {
    if (item.kind === 'paragraph') out.push(paragraphOf(item))
    else {
      // Если ширины между полями недостаточно, уменьшаем изображение до ширины текста.
      const maxW = (page.width - page.margins[0] - page.margins[2]) * PX
      const w = Math.min(item.width * PX, maxW)
      const h = (item.height * PX * w) / (item.width * PX)
      out.push(new Paragraph({ children: [new ImageRun({ type: 'png', data: item.png, transformation: { width: Math.round(w), height: Math.round(h) }, altText: { title: 'image', description: 'image', name: 'image' } })], spacing: { after: Math.round(6 * PT) } }))
    }
  }
  if (!out.length) out.push(new Paragraph({ children: [] }))
  if (!last && pageBreaks) out.push(new Paragraph({ children: [new PageBreak()] }))
  return out
}

export function buildDocxDocument(model: WordModel, opts: DocxOptions): Document {
  const first = model.pages[0]
  const margins = first ? first.margins.map((m) => Math.round(Math.max(36, Math.min(m, 144)) * PT)) : [1440, 1440, 1440, 1440]
  return new Document({
    title: opts.title,
    creator: 'PDFUtil',
    styles: { default: { document: { run: { font: 'Arial', size: 24 } } } },
    sections: [
      {
        properties: {
          page: {
            size: first ? { width: Math.round(first.width * PT), height: Math.round(first.height * PT), orientation: first.width > first.height ? 'landscape' : 'portrait' } : undefined,
            margin: { left: margins[0], top: margins[1], right: margins[2], bottom: margins[3] },
          },
        },
        children: model.pages.flatMap((p, i) => pageChildren(p, i === model.pages.length - 1, opts.pageBreaks)),
      },
    ],
  })
}

export async function buildDocx(model: WordModel, opts: DocxOptions): Promise<Uint8Array> {
  const blob = await Packer.toBlob(buildDocxDocument(model, opts))
  return normaliseZip(new Uint8Array(await blob.arrayBuffer()))
}

/**
 * Как и Word, сначала записываем [Content_Types].xml и пропускаем записи каталогов. По первой записи
 * libmagic и фильтры загрузки распознают DOCX.
 */
export function normaliseZip(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes)
  const ordered: Record<string, Uint8Array> = {}
  if (files['[Content_Types].xml']) ordered['[Content_Types].xml'] = files['[Content_Types].xml']
  for (const [name, data] of Object.entries(files)) if (!name.endsWith('/') && !(name in ordered)) ordered[name] = data
  return zipSync(ordered, { level: 6 })
}
