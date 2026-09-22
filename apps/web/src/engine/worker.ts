/// <reference lib="webworker" />
import * as Comlink from 'comlink'
import type * as M from 'mupdf'
import type { CompareResult } from '../compare/diff'
import { compareDocuments, type RunOptions } from '../compare/run'
import * as inspect from '../inspect/inspect'
import { listAnnots, listWidgets, textQuads, type AnnotInfo, type Point, type WidgetInfo } from './annots'
import { applyOp, type Op } from './ops'
import { planFont, replaceEdits, textBlocks, type FontPlan, type ReplaceOptions, type TextBlock, type TextStyle } from './textedit'
import type { Box, DocId, DocMeta, OpenResult, OutlineNode, PageInfo, SearchHit, TextLine } from './types'

interface Entry {
  doc: M.PDFDocument
  /** Исходные байты документа. При отмене воспроизводим поверх них оставшиеся операции. */
  original: Uint8Array
  password?: string
  ops: Op[]
}

// mupdf.js загружает WASM через await на уровне модуля. Статический импорт задержал бы Comlink.expose,
// и первые сообщения страницы потерялись бы. Сразу открываем API и ждём библиотеку внутри каждого
// вызова.
let mupdf: typeof M
const ready = import('mupdf').then((m) => {
  mupdf = m
})

const docs = new Map<DocId, Entry>()
let nextId = 1

function entry(id: DocId): Entry {
  const e = docs.get(id)
  if (!e) throw new Error(`Unknown document ${id}`)
  return e
}

function openPdf(bytes: Uint8Array, password?: string): M.PDFDocument {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf')
  const pdf = doc.asPDF()
  if (!pdf) throw new Error('Not a PDF document')
  if (password !== undefined && pdf.needsPassword() && !pdf.authenticatePassword(password)) {
    throw new Error('Invalid password')
  }
  return pdf
}

function toBox(r: M.Rect | { x: number; y: number; w: number; h: number }): Box {
  if (Array.isArray(r)) return [r[0], r[1], r[2], r[3]]
  return [r.x, r.y, r.x + r.w, r.y + r.h]
}

function quadToBox(q: M.Quad): Box {
  const xs = [q[0], q[2], q[4], q[6]]
  const ys = [q[1], q[3], q[5], q[7]]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

function convertOutline(items: ReturnType<M.Document['loadOutline']>): OutlineNode[] {
  return (items ?? []).map((it) => ({
    title: it.title ?? '',
    page: it.page ?? null,
    children: convertOutline(it.down ?? null),
  }))
}

/** MuPDF продолжает возвращать needsPassword() после разблокировки. Отслеживаем состояние сами. */
function locked(e: Entry): boolean {
  return e.password === undefined && e.doc.needsPassword()
}

function describe(id: DocId, e: Entry): OpenResult {
  const doc = e.doc
  if (locked(e)) return { id, needsPassword: true, pages: [], meta: {}, outline: [] }
  const pages: PageInfo[] = []
  for (let i = 0, n = doc.countPages(); i < n; i++) {
    const page = doc.loadPage(i)
    const [x0, y0, x1, y1] = page.getBounds()
    pages.push({ width: x1 - x0, height: y1 - y0, x: x0, y: y0, label: page.getLabel() || String(i + 1) })
    page.destroy()
  }
  const m = (k: string) => doc.getMetaData(k) || undefined
  const meta: DocMeta = {
    title: m('info:Title'),
    author: m('info:Author'),
    subject: m('info:Subject'),
    keywords: m('info:Keywords'),
    creator: m('info:Creator'),
    producer: m('info:Producer'),
    format: m('format'),
    encryption: m('encryption'),
  }
  let outline: OutlineNode[] = []
  try {
    outline = convertOutline(doc.loadOutline())
  } catch {
    // При повреждённом оглавлении сохраняем возможность просмотра документа.
  }
  return { id, needsPassword: false, pages, meta, outline }
}

function textLines(page: M.PDFPage): TextLine[] {
  const st = page.toStructuredText('preserve-whitespace')
  try {
    const json = JSON.parse(st.asJSON()) as {
      blocks: { type: string; lines?: { bbox: never; text: string; font: { name: string; size: number } }[] }[]
    }
    const lines: TextLine[] = []
    for (const block of json.blocks) {
      for (const line of block.lines ?? []) {
        const bbox = toBox(line.bbox)
        lines.push({ bbox, spans: [{ text: line.text, bbox, font: line.font.name, size: line.font.size }] })
      }
    }
    return lines
  } finally {
    st.destroy()
  }
}

const opContext = () => ({ open: (bytes: Uint8Array) => openPdf(new Uint8Array(bytes)), lib: mupdf })

function withPage<T>(id: DocId, index: number, fn: (page: M.PDFPage) => T): T {
  const page = entry(id).doc.loadPage(index)
  try {
    return fn(page)
  } finally {
    page.destroy()
  }
}

const api = {
  async open(data: ArrayBuffer): Promise<OpenResult> {
    await ready
    const original = new Uint8Array(data)
    const id = String(nextId++)
    const e: Entry = { doc: openPdf(original), original, ops: [] }
    docs.set(id, e)
    return describe(id, e)
  },

  async unlock(id: DocId, password: string): Promise<OpenResult> {
    await ready
    const e = entry(id)
    if (!e.doc.authenticatePassword(password)) throw new Error('Invalid password')
    e.password = password
    return describe(id, e)
  },

  async close(id: DocId): Promise<void> {
    await ready
    docs.get(id)?.doc.destroy()
    docs.delete(id)
  },

  /**
   * Рисует страницу с масштабом scale (1 соответствует 72 точкам на дюйм) и передаёт растр вызывающей
   * стороне. При widgets: false пропускает поля формы, поверх которых режим заполнения рисует
   * элементы ввода.
   */
  async renderPage(id: DocId, index: number, scale: number, widgets = true): Promise<ImageBitmap> {
    await ready
    const pixmap = withPage(id, index, (page) => {
      const m = mupdf.Matrix.scale(scale, scale)
      if (widgets) return page.toPixmap(m, mupdf.ColorSpace.DeviceRGB, true, true)
      const px = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, mupdf.Rect.transform(page.getBounds(), m), true)
      px.clear()
      const dev = new mupdf.DrawDevice(m, px)
      try {
        page.runPageContents(dev, m)
        page.runPageAnnots(dev, m)
        dev.close()
      } finally {
        dev.destroy()
      }
      return px
    })
    try {
      const w = pixmap.getWidth()
      const h = pixmap.getHeight()
      const image = new ImageData(new Uint8ClampedArray(pixmap.getPixels()), w, h)
      const bitmap = await createImageBitmap(image)
      return Comlink.transfer(bitmap, [bitmap])
    } finally {
      pixmap.destroy()
    }
  },

  async annotations(id: DocId, index: number): Promise<AnnotInfo[]> {
    await ready
    return withPage(id, index, (page) => listAnnots(page, index))
  },

  /** Все аннотации документа для панели комментариев. */
  async allAnnotations(id: DocId): Promise<AnnotInfo[]> {
    await ready
    const out: AnnotInfo[] = []
    for (let i = 0, n = entry(id).doc.countPages(); i < n; i++) out.push(...withPage(id, i, (page) => listAnnots(page, i)))
    return out
  },

  async widgets(id: DocId, index: number): Promise<WidgetInfo[]> {
    await ready
    return withPage(id, index, listWidgets)
  },

  /** Значения полей документа для экспорта. */
  async formValues(id: DocId): Promise<Record<string, string>> {
    await ready
    const values: Record<string, string> = {}
    for (let i = 0, n = entry(id).doc.countPages(); i < n; i++) {
      for (const w of withPage(id, i, listWidgets)) {
        if (w.kind === 'button' || w.kind === 'signature') continue
        // Переключатели группы имеют общее имя и одинаковое значение у всех виджетов.
        values[w.name] = w.value
      }
    }
    return values
  },

  async textBlocks(id: DocId, index: number): Promise<TextBlock[]> {
    await ready
    return withPage(id, index, (page) => textBlocks(page, index))
  },

  /** Фактический шрифт правки для предупреждения о подстановке. */
  async planFont(id: DocId, index: number, style: TextStyle, text: string): Promise<FontPlan> {
    await ready
    return withPage(id, index, (page) => {
      const { used, substituted, missing } = planFont(mupdf, page, style, text)
      return { used, substituted, missing }
    })
  },

  /** Для «Заменить всё» создаём по одной операции на страницу с совпадениями. */
  async replaceAll(id: DocId, find: string, replacement: string, opts: ReplaceOptions): Promise<{ ops: Op[]; count: number }> {
    await ready
    const ops: Op[] = []
    let count = 0
    for (let i = 0, n = entry(id).doc.countPages(); i < n; i++) {
      const r = withPage(id, i, (page) => replaceEdits(textBlocks(page, i), find, replacement, opts))
      count += r.count
      for (const edit of r.edits) ops.push({ type: 'editText', page: i, edit })
    }
    return { ops, count }
  },

  async textQuads(id: DocId, index: number, from: Point, to: Point) {
    await ready
    return withPage(id, index, (page) => textQuads(page, from, to))
  },

  async getTextLines(id: DocId, index: number): Promise<TextLine[]> {
    await ready
    return withPage(id, index, textLines)
  },

  async getPageText(id: DocId, index: number): Promise<string> {
    await ready
    return withPage(id, index, (page) => {
      const st = page.toStructuredText('preserve-whitespace')
      try {
        return st.asText()
      } finally {
        st.destroy()
      }
    })
  },

  async search(id: DocId, needle: string, opts: { caseSensitive?: boolean; regex?: boolean } = {}): Promise<SearchHit[]> {
    await ready
    if (!needle) return []
    const flags = [opts.caseSensitive ? '' : 'ignore-case', opts.regex ? 'regexp' : ''].filter(Boolean).join(',')
    const hits: SearchHit[] = []
    const n = entry(id).doc.countPages()
    for (let i = 0; i < n; i++) {
      withPage(id, i, (page) => {
        const matches = page.search(needle, flags)
        if (!matches.length) return
        const lines = textLines(page)
        for (const quads of matches) {
          const boxes = quads.map(quadToBox)
          const [x0, y0, x1, y1] = boxes[0]
          const cx = (x0 + x1) / 2
          const cy = (y0 + y1) / 2
          const line = lines.find(({ bbox: b }) => cx >= b[0] && cx <= b[2] && cy >= b[1] && cy <= b[3])
          hits.push({ page: i, boxes, context: line?.spans[0].text.trim() ?? '' })
        }
      })
    }
    return hits
  },

  /** Применяет правку и возвращает обновлённое описание документа. */
  async apply(id: DocId, op: Op): Promise<OpenResult> {
    await ready
    const e = entry(id)
    applyOp(e.doc, op, opContext())
    e.ops.push(op)
    return describe(id, e)
  },

  /** Восстанавливает документ из исходных байтов и последовательности ops. */
  async replay(id: DocId, ops: Op[]): Promise<OpenResult> {
    await ready
    const e = entry(id)
    const doc = openPdf(e.original, e.password)
    for (const op of ops) applyOp(doc, op, opContext())
    e.doc.destroy()
    e.doc = doc
    e.ops = [...ops]
    return describe(id, e)
  },

  /** Сравнивает два открытых документа. В onProgress передаётся доля выполнения от 0 до 1. */
  async compare(idA: DocId, idB: DocId, opts: RunOptions, onProgress?: (f: number) => void): Promise<CompareResult> {
    await ready
    return compareDocuments(mupdf, entry(idA).doc, entry(idB).doc, opts, (f) => void onProgress?.(f))
  },

  /** Обзор структуры — свойства документа, шрифты, поля и изображения. */
  async inspect(id: DocId) {
    await ready
    const doc = entry(id).doc
    return { info: inspect.docInfo(doc), fonts: inspect.listFonts(doc), fields: inspect.listFields(doc), images: inspect.listImages(doc) }
  },

  async inspectObject(id: DocId, start: number | 'trailer', path: (string | number)[] = []) {
    await ready
    return inspect.inspectObject(entry(id).doc, start, path)
  },

  async fontProgram(id: DocId, ref: number) {
    await ready
    const r = inspect.fontProgram(entry(id).doc, ref)
    return Comlink.transfer(r, [r.data.buffer])
  },

  async streamBytes(id: DocId, ref: number, raw = false) {
    await ready
    const data = inspect.streamBytes(entry(id).doc, ref, raw)
    return Comlink.transfer(data, [data.buffer])
  },

  async save(id: DocId, options = 'garbage=compact,compress'): Promise<Uint8Array> {
    await ready
    const e = entry(id)
    const buf = e.doc.saveToBuffer(options)
    let bytes = buf.asUint8Array().slice()
    buf.destroy()
    // При правке текста встраиваются полные шрифты. Сокращаем их до подмножеств на копии документа.
    const edited = (ops: Op[]): boolean => ops.some((o) => o.type === 'editText' || (o.type === 'batch' && edited(o.ops)))
    if (edited(e.ops)) {
      const copy = openPdf(bytes)
      try {
        copy.subsetFonts()
        const small = copy.saveToBuffer(options)
        bytes = small.asUint8Array().slice()
        small.destroy()
      } finally {
        copy.destroy()
      }
    }
    return Comlink.transfer(bytes, [bytes.buffer])
  },
}

export type EngineApi = typeof api

Comlink.expose(api)
