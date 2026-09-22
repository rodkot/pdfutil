/**
 * Доступные для исследования элементы страницы с геометрией на экране и метаданными — текст,
 * картинки, векторные рисунки, аннотации, поля и ссылки. Если есть номер объекта PDF, добавляем его
 * для перехода к объекту.
 */
import type * as M from 'mupdf'
import { annotId } from '../engine/annots'
import type { Box } from '../engine/types'
import { listFields, listFonts, listImages, type FieldInfo, type FontInfo, type ImageInfo } from './inspect'

export type PageObjectKind = 'text' | 'image' | 'vector' | 'annotation' | 'widget' | 'link'

interface Base {
  id: string
  bbox: Box
  /** Собственный номер объекта в PDF, если он есть. */
  ref?: number
}

export interface TextObject extends Base {
  kind: 'text'
  text: string
  font: string
  size: number
  color: string
  /** Начало базовой линии. */
  origin: [number, number]
  fontInfo?: Pick<FontInfo, 'type' | 'embedded' | 'subset' | 'program' | 'encoding' | 'toUnicode' | 'standard14'>
}

export interface ImageObject extends Base {
  kind: 'image'
  width: number
  height: number
  bitsPerComponent: number
  colorSpace: string
  /** Фактическое разрешение при данном размере на странице. */
  dpi: [number, number]
  filters?: string[]
  bytes?: number
  mask: boolean
}

export interface VectorObject extends Base {
  kind: 'vector'
  stroked: boolean
  filled: boolean
  rectangle: boolean
  color: string | null
}

export interface AnnotationObject extends Base {
  kind: 'annotation'
  type: string
  contents: string
  author: string
  annotId: string
}

export interface WidgetObject extends Base {
  kind: 'widget'
  name: string
  fieldType: string
  value: string
  field?: Pick<FieldInfo, 'flags' | 'maxLen' | 'font' | 'tooltip'>
}

export interface LinkObject extends Base {
  kind: 'link'
  uri: string
  /** Целевая страница внутренней ссылки с отсчётом от нуля. */
  targetPage?: number
}

export type PageObject = TextObject | ImageObject | VectorObject | AnnotationObject | WidgetObject | LinkObject

const hex = (c: number[] | undefined | null): string | null => {
  if (!c || !c.length) return null
  const to = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')
  if (c.length === 1) return `#${to(c[0]).repeat(3)}`
  if (c.length === 3) return `#${c.map(to).join('')}`
  const [cc, m, y, k] = c
  return `#${[(1 - cc) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)].map(to).join('')}`
}

const quadBox = (q: M.Quad): Box => {
  const xs = [q[0], q[2], q[4], q[6]]
  const ys = [q[1], q[3], q[5], q[7]]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
const union = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
const round = (b: Box): Box => b.map((v) => Math.round(v * 100) / 100) as Box

export interface DocContext {
  fonts: FontInfo[]
  images: ImageInfo[]
  fields: FieldInfo[]
}

/** Указатели шрифтов, изображений и полей рассчитываем один раз на весь документ. */
export function docContext(doc: M.PDFDocument): DocContext {
  return { fonts: listFonts(doc), images: listImages(doc), fields: listFields(doc) }
}

export function pageObjects(doc: M.PDFDocument, index: number, ctx: DocContext = docContext(doc)): PageObject[] {
  const page = doc.loadPage(index)
  const out: PageObject[] = []
  let n = 0
  const id = (k: string) => `${index}:${k}${n++}`
  try {
    // Текст, картинки и векторную графику собираем за один проход по странице.
    type Run = { text: string; font: string; size: number; color: string; bbox: Box; origin: [number, number] }
    let run: Run | null = null
    const flush = () => {
      if (run && run.text.trim()) {
        const f = ctx.fonts.find((x) => x.name === run!.font && x.pages.includes(index)) ?? ctx.fonts.find((x) => x.name === run!.font)
        out.push({
          kind: 'text', id: id('t'), bbox: round(run.bbox), ref: f?.ref ?? undefined, text: run.text.trim(), font: run.font,
          size: Math.round(run.size * 100) / 100, color: run.color, origin: [Math.round(run.origin[0] * 100) / 100, Math.round(run.origin[1] * 100) / 100],
          fontInfo: f && { type: f.type, embedded: f.embedded, subset: f.subset, program: f.program, encoding: f.encoding, toUnicode: f.toUnicode, standard14: f.standard14 },
        })
      }
      run = null
    }
    const usedImages = new Set<ImageInfo>()
    const st = page.toStructuredText('preserve-whitespace,preserve-images,vectors')
    try {
      st.walk({
        beginLine: flush,
        endLine: flush,
        onChar(c, origin, font, size, quad, color) {
          const name = font.getName()
          const col = hex(color) ?? '#000000'
          const box = quadBox(quad)
          if (run && run.font === name && Math.abs(run.size - size) < 0.01 && run.color === col) {
            run.text += c
            run.bbox = union(run.bbox, box)
          } else {
            flush()
            run = { text: c, font: name, size, color: col, bbox: box, origin: [origin[0], origin[1]] }
          }
        },
        onImageBlock(bbox, _m, image) {
          flush()
          const [w, h] = [image.getWidth(), image.getHeight()]
          const info = ctx.images.find((x) => x.pages.includes(index) && x.width === w && x.height === h && !usedImages.has(x))
          if (info) usedImages.add(info)
          const bw = Math.max(0.01, bbox[2] - bbox[0])
          const bh = Math.max(0.01, bbox[3] - bbox[1])
          out.push({
            kind: 'image', id: id('i'), bbox: round(bbox as Box), ref: info?.ref ?? undefined, width: w, height: h,
            bitsPerComponent: image.getBitsPerComponent(), colorSpace: info?.colorSpace ?? image.getColorSpace()?.getName() ?? (image.getImageMask() ? 'mask' : '—'),
            dpi: [Math.round(w / (bw / 72)), Math.round(h / (bh / 72))], filters: info?.filters, bytes: info?.size,
            mask: image.getImageMask() || !!image.getMask(),
          })
        },
        onVector(bbox, flags, color) {
          flush()
          const f = flags as { isStroked?: boolean; isRectangle?: boolean }
          out.push({ kind: 'vector', id: id('v'), bbox: round(bbox as Box), stroked: !!f.isStroked, filled: !f.isStroked, rectangle: !!f.isRectangle, color: hex(color) })
        },
      })
    } finally {
      st.destroy()
    }
    flush()

    // Аннотации и виджеты форм.
    for (const a of page.getAnnotations()) {
      const type = a.getType()
      if (type === 'Widget' || type === 'Popup') continue
      out.push({
        kind: 'annotation', id: id('a'), bbox: round(a.getBounds() as Box), ref: a.getObject().asIndirect(), type,
        contents: a.getContents(), author: a.hasAuthor() ? a.getAuthor() : '', annotId: annotId(a),
      })
    }
    for (const w of page.getWidgets()) {
      const ref = w.getObject().asIndirect()
      const field = ctx.fields.find((f) => f.widgets.some((x) => x.ref === ref))
      out.push({
        kind: 'widget', id: id('w'), bbox: round(w.getBounds() as Box), ref, name: w.getName(), fieldType: w.getFieldType(), value: w.getValue(),
        field: field && { flags: field.flags, maxLen: field.maxLen, font: field.font, tooltip: field.tooltip },
      })
    }

    // Ссылки.
    for (const l of page.getLinks()) {
      const uri = l.getURI()
      let targetPage: number | undefined
      if (!l.isExternal()) {
        try {
          const p = doc.resolveLink(l)
          if (p >= 0) targetPage = p
        } catch {
          // Даже для повреждённой внутренней ссылки показываем URI.
        }
      }
      out.push({ kind: 'link', id: id('l'), bbox: round(l.getBounds() as Box), uri, targetPage })
    }
  } finally {
    page.destroy()
  }
  return out
}

/** Среди объектов под указателем выбираем наименьший как наиболее вероятную цель. */
export function hitTest(objects: PageObject[], x: number, y: number, kinds: readonly PageObjectKind[]): PageObject | null {
  let best: PageObject | null = null
  let bestArea = Infinity
  for (const o of objects) {
    if (!kinds.includes(o.kind)) continue
    const [x0, y0, x1, y1] = o.bbox
    // Небольшой допуск облегчает попадание в тонкие линии и мелкие глифы.
    if (x < x0 - 1.5 || x > x1 + 1.5 || y < y0 - 1.5 || y > y1 + 1.5) continue
    const area = Math.max(1, (x1 - x0) * (y1 - y0))
    if (area < bestArea) {
      best = o
      bestArea = area
    }
  }
  return best
}
