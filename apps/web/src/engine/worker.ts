/// <reference lib="webworker" />
import { alignRaster, type Alignment } from '../compare/alignment'
import * as Comlink from 'comlink'
import type * as M from 'mupdf'
import { pdfReport, type PdfReportOptions } from '../compare/pdfReport'
import type { CompareResult } from '../compare/diff'
import { estimateSkew, type SkewEstimate } from './deskew'
import { estimateBlank, type BlankEstimate } from './blank'
import { wordModel, type WordModel } from './wordModel'
import { compareDocumentsAsync, type RunOptions } from '../compare/run'
import { maskRegions, padTo, pixelDiff } from '../compare/visual'
import { structSnapshot } from '../compare/snapshot'
import { diffStructure, type StructDiff } from '../compare/structure'
import type { RawSignature } from '../sign/cms'
import { prepareSignature, readSignatures, type SignatureOptions } from '../sign/prepare'
import * as inspect from '../inspect/inspect'
import { docContext, pageObjects, type DocContext, type PageObject } from '../inspect/pageObjects'
import { findTextMatches, formValuesOf, listAnnots, listWidgets, REDACT_PATTERNS, textQuads, type AnnotInfo, type Point, type RedactPattern, type TextMatch, type WidgetInfo } from './annots'
import { compressImages, documentText, htmlToPdf, imagesToPdf, pageImage, protectOptions, type HtmlToPdfSpec, type CompressSpec, type CompressStats, type ImageExportSpec, type ImagesToPdfSpec, type ProtectSpec, type TextFormat } from './convert'
import { applyOp, type Op } from './ops'
import { fileSizes, findDuplicates, fitSize } from './analysis'
import { copyPages } from './pageTransfer'
import { exportXfdf } from './xfdf'
import { checkAccessibility, type A11yCheck } from './a11y'
import { colourInventory, iccBytes, type ColourInventory } from './icc'
import { attachmentData, extractImages, listAttachments, listLayers, type AttachmentInfo, type ExtractedImage } from './pageops'
import { findPattern, planFont, replaceEdits, textBlocks, type FontPlan, type ReplaceOptions, type TextBlock, type TextStyle } from './textedit'
import type { Box, DocId, DocMeta, OpenResult, OutlineNode, PageInfo, PageLink, SearchHit, TextLine } from './types'

interface Entry {
  doc: M.PDFDocument
  /** Исходные байты документа. При отмене воспроизводим поверх них оставшиеся операции. */
  original: Uint8Array
  password?: string
  ops: Op[]
  pages?: PageInfo[]
}

// mupdf.js загружает WASM через await на уровне модуля. Статический импорт задержал бы Comlink.expose,
// и первые сообщения страницы потерялись бы. Сразу открываем API и ждём библиотеку внутри каждого
// вызова.
let mupdf: typeof M
const ready = import('mupdf').then((m) => {
  mupdf = m
})

const docs = new Map<DocId, Entry>()
/**
 * Шрифты, картинки и поля документа для карты объектов страницы. Кэш сбрасывается после любой правки.
 */
const objectContexts = new Map<DocId, DocContext>()
let nextId = 1
const searches = new Map<DocId, number>()
let comparison = 0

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

/** Байты текущего состояния с сохранением исходного шифрования. */
function snapshot(e: Entry, options = 'garbage=compact'): Uint8Array {
  const buf = e.doc.saveToBuffer(options)
  try {
    return buf.asUint8Array().slice()
  } finally {
    buf.destroy()
  }
}

/** Для обработки всего файла выделяем копию, чтобы открытый документ оставался прежним. */
function workingCopy(e: Entry): M.PDFDocument {
  return openPdf(e.ops.length ? snapshot(e, 'encrypt=keep') : e.original, e.password)
}

function saveCopy(doc: M.PDFDocument, options: string): Uint8Array {
  const buf = doc.saveToBuffer(options)
  try {
    return buf.asUint8Array().slice()
  } finally {
    buf.destroy()
  }
}

// Смена параметров шифрования изменяет документ MuPDF. Выполняем её только на копии.
function decryptedBytes(e: Entry): Uint8Array {
  if (locked(e)) throw new Error('The source PDF is locked')
  const copy = workingCopy(e)
  try {
    return saveCopy(copy, 'encrypt=none,garbage=compact,compress')
  } finally {
    copy.destroy()
  }
}

function transfer(bytes: Uint8Array): Uint8Array {
  return Comlink.transfer(bytes, [bytes.buffer])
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
    ...(it.page === undefined && it.uri ? { uri: it.uri } : {}),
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
  const pages: PageInfo[] = e.pages ?? []
  for (let i = 0, n = e.pages ? 0 : doc.countPages(); i < n; i++) {
    const page = doc.loadPage(i)
    const [x0, y0, x1, y1] = page.getBounds()
    pages.push({ width: x1 - x0, height: y1 - y0, x: x0, y: y0, label: page.getLabel() || String(i + 1) })
    page.destroy()
  }
  e.pages = pages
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

const opContext = (e: Entry) => ({
  open: (bytes: Uint8Array) => openPdf(new Uint8Array(bytes)),
  openSnapshot: (bytes: Uint8Array) => openPdf(bytes, e.password),
  lib: mupdf,
})

function withPage<T>(id: DocId, index: number, fn: (page: M.PDFPage) => T): T {
  const page = entry(id).doc.loadPage(index)
  try {
    return fn(page)
  } finally {
    page.destroy()
  }
}

function hasRedaction(op: Op): boolean {
  return op.type === 'applyRedactions' || (op.type === 'batch' && op.ops.some(hasRedaction))
}

function changesPageGeometry(op: Op): boolean {
  if (op.type === 'batch') return op.ops.some(changesPageGeometry)
  return ['rotate', 'delete', 'rearrange', 'insertBlank', 'insertFrom', 'crop', 'impose', 'resize'].includes(op.type)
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

  async openOriginal(source: DocId): Promise<OpenResult> {
    await ready
    const e = entry(source)
    if (locked(e)) throw new Error('Locked PDF')
    const id = String(nextId++)
    const original: Entry = { original: e.original, password: e.password, doc: openPdf(e.original, e.password), ops: [] }
    try {
      const info = describe(id, original)
      docs.set(id, original)
      return info
    } catch (error) {
      original.doc.destroy()
      throw error
    }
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
    objectContexts.delete(id)
    searches.delete(id)
  },

  /**
   * Рисует страницу с масштабом scale (1 соответствует 72 точкам на дюйм) и передаёт растр вызывающей
   * стороне. При widgets: false пропускает поля формы, поверх которых режим заполнения рисует
   * элементы ввода.
   */
  async renderPage(id: DocId, index: number, scale: number, widgets = true): Promise<ImageBitmap> {
    await ready
    const pixmap = withPage(id, index, (page) => {
      const [x0, y0, x1, y1] = page.getBounds()
      // Ограничиваем пиковый расход памяти на растр, RGBA и холст даже при сильном увеличении больших
      // страниц.
      const area = (x1 - x0) * (y1 - y0)
      const safeScale = Math.min(scale, Math.sqrt(16_000_000 / Math.max(1, area)), 16384 / Math.max(1, x1 - x0, y1 - y0))
      const m = mupdf.Matrix.scale(safeScale, safeScale)
      // Используем непрозрачный белый фон. В RGBA MuPDF цвета предумножены на альфа-канал, а холст
      // ожидает обычные компоненты. Иначе сглаженные края белых заливок полей Word выглядят как серые
      // рамки вокруг текста.
      if (widgets) return page.toPixmap(m, mupdf.ColorSpace.DeviceRGB, false, true)
      const px = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, mupdf.Rect.transform(page.getBounds(), m), false)
      px.clear(255)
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
      // Преобразуем непрозрачный RGB в RGBA для холста.
      const rgb = pixmap.getPixels()
      const rgba = new Uint8ClampedArray(w * h * 4)
      for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) {
        rgba[i] = rgb[j]
        rgba[i + 1] = rgb[j + 1]
        rgba[i + 2] = rgb[j + 2]
        rgba[i + 3] = 255
      }
      const bitmap = await createImageBitmap(new ImageData(rgba, w, h))
      return Comlink.transfer(bitmap, [bitmap])
    } finally {
      pixmap.destroy()
    }
  },

  /** Ссылки страницы с номерами страниц для внутренних переходов. */
  async pageLinks(id: DocId, index: number): Promise<PageLink[]> {
    await ready
    return withPage(id, index, (page) => {
      const doc = entry(id).doc
      return page.getLinks().map((l) => {
        const bbox = [...l.getBounds()] as Box
        if (!l.isExternal()) {
          try {
            const p = doc.resolveLink(l)
            if (p >= 0) return { bbox, page: p }
          } catch {
            /* Повреждённая цель перехода */
          }
        }
        const uri = l.getURI()
        return /^https?:/i.test(uri) ? { bbox, uri } : { bbox }
      })
    })
  },

  /** По количеству извлекаемых символов отличаем сканы от страниц с текстовым слоем. */
  async textLengths(id: DocId, pages: number[]): Promise<number[]> {
    await ready
    return pages.map((index) =>
      withPage(id, index, (page) => {
        const st = page.toStructuredText('')
        try {
          return st.asText().trim().length
        } finally {
          st.destroy()
        }
      }),
    )
  },

  /**
   * Оцениваем наклон по серому растру шириной около 1200 пикселей. Углы предназначены для
   * выравнивания.
   */
  async detectSkew(id: DocId, pages: number[], maxAngle: number): Promise<({ page: number } & SkewEstimate)[]> {
    await ready
    return pages.map((index) =>
      withPage(id, index, (page) => {
        const [x0, y0, x1, y1] = page.getBounds()
        const scale = Math.min(2, 1200 / Math.max(x1 - x0, y1 - y0))
        const px = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceGray, false, false)
        try {
          return { page: index, ...estimateSkew({ width: px.getWidth(), height: px.getHeight(), data: new Uint8Array(px.getPixels()) }, maxAngle) }
        } finally {
          px.destroy()
        }
      }),
    )
  },

  /**
   * Ищем пустые страницы по серому растру без полей и одиночных точек. Текст или аннотации исключают
   * страницу из результата.
   */
  async detectBlank(id: DocId, pages: number[], threshold: number): Promise<({ page: number } & BlankEstimate)[]> {
    await ready
    return pages.map((index) =>
      withPage(id, index, (page) => {
        const st = page.toStructuredText('')
        const hasText = st.asText().trim().length > 0
        st.destroy()
        const hasAnnots = page.getAnnotations().some((a) => !['Link', 'Popup'].includes(a.getType()))
        const [x0, y0, x1, y1] = page.getBounds()
        const scale = Math.min(1, 600 / Math.max(x1 - x0, y1 - y0))
        const px = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceGray, false, true)
        try {
          return { page: index, ...estimateBlank({ width: px.getWidth(), height: px.getHeight(), data: new Uint8Array(px.getPixels()) }, threshold, hasText || hasAnnots) }
        } finally {
          px.destroy()
        }
      }),
    )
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
    return formValuesOf(entry(id).doc)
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

  /**
   * Ищем текст для удаления по буквальному запросу и шаблонам персональных данных с точными границами
   * символов.
   */
  async findForRedaction(id: DocId, query: { text?: string; caseSensitive?: boolean; wholeWord?: boolean; patterns?: RedactPattern[] }): Promise<TextMatch[]> {
    await ready
    const res: RegExp[] = (query.patterns ?? []).map((p) => REDACT_PATTERNS[p])
    if (query.text) res.push(findPattern(query.text, { caseSensitive: query.caseSensitive, wholeWord: query.wholeWord }))
    const out: TextMatch[] = []
    for (let i = 0, n = entry(id).doc.countPages(); i < n; i++) {
      withPage(id, i, (page) => {
        for (const re of res) out.push(...findTextMatches(page, i, re))
      })
    }
    return out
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
    const e = entry(id)
    const doc = e.doc
    const revision = e.ops.length
    const request = (searches.get(id) ?? 0) + 1
    searches.set(id, request)
    const n = doc.countPages()
    for (let i = 0; i < n; i++) {
      if (docs.get(id)?.doc !== doc || e.ops.length !== revision || searches.get(id) !== request) throw new Error('Search cancelled')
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
      if (i % 8 === 7) await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    return hits
  },

  async cancelSearch(id: DocId): Promise<void> {
    searches.set(id, (searches.get(id) ?? 0) + 1)
  },

  /** Применяет правку и возвращает обновлённое описание документа. */
  async apply(id: DocId, op: Op): Promise<OpenResult> {
    await ready
    const e = entry(id)
    applyOp(e.doc, op, opContext(e))
    e.ops.push(op)
    if (changesPageGeometry(op)) e.pages = undefined
    objectContexts.delete(id)
    return describe(id, e)
  },

  /** Восстанавливает документ из исходных байтов и последовательности ops. */
  async replay(id: DocId, ops: Op[]): Promise<OpenResult> {
    await ready
    const e = entry(id)
    const doc = openPdf(e.original, e.password)
    try {
      for (const op of ops) applyOp(doc, op, opContext(e))
    } catch (error) {
      doc.destroy()
      throw error
    }
    e.pages = undefined
    e.doc.destroy()
    e.doc = doc
    e.ops = [...ops]
    objectContexts.delete(id)
    return describe(id, e)
  },

  /** Сравнивает два открытых документа. В onProgress передаётся доля выполнения от 0 до 1. */
  async compare(idA: DocId, idB: DocId, opts: RunOptions, onProgress?: (f: number) => void): Promise<CompareResult> {
    await ready
    const request = ++comparison
    const a = entry(idA), b = entry(idB)
    const docA = a.doc, docB = b.doc
    const revisionA = a.ops.length, revisionB = b.ops.length
    return compareDocumentsAsync(mupdf, docA, docB, opts, (f) => void onProgress?.(f), () => {
      if (request !== comparison || docs.get(idA)?.doc !== docA || docs.get(idB)?.doc !== docB || a.ops.length !== revisionA || b.ops.length !== revisionB) throw new Error('Comparison cancelled: documents changed')
    })
  },

  async comparisonReport(idA: DocId, idB: DocId, result: CompareResult, opts: PdfReportOptions) {
    await ready
    const bytes = pdfReport(mupdf, entry(idA).doc, entry(idB).doc, result, opts)
    return Comlink.transfer(bytes, [bytes.buffer])
  },

  async cancelCompare(): Promise<void> { comparison++ },

  /** Обзор структуры — свойства документа, шрифты, поля и изображения. */
  /**
   * Сравнивает страницы в одинаковом масштабе и возвращает долю отличающихся пикселей и тепловую
   * карту. Добавления в B зелёные, удаления из A красные. Страницы разных размеров совмещаем по
   * левому верхнему углу на большем холсте.
   */
  async compareStructure(idA: DocId, idB: DocId): Promise<StructDiff> {
    await ready
    const snap = (id: DocId) => {
      const doc = entry(id).doc
      let outline: OutlineNode[] = []
      try {
        outline = convertOutline(doc.loadOutline())
      } catch {
        /* Повреждённое оглавление */
      }
      return structSnapshot(doc, outline)
    }
    return diffStructure(snap(idA), snap(idB))
  },

  async pixelCompare(idA: DocId, pageA: number, idB: DocId, pageB: number, scale: number, threshold: number, regions: Box[] = [], alignment?: Alignment) {
    await ready
    const render = (id: DocId, index: number) =>
      withPage(id, index, (page) => {
        const px = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, true, true)
        try {
          return { w: px.getWidth(), h: px.getHeight(), data: new Uint8ClampedArray(px.getPixels()) }
        } finally {
          px.destroy()
        }
      })
    const a = render(idA, pageA)
    const b = render(idB, pageB)
    const W = Math.max(a.w, b.w)
    const H = Math.max(a.h, b.h)
    const left = padTo(a.data, a.w, a.h, W, H)
    const raw = padTo(b.data, b.w, b.h, W, H)
    const right = alignment ? alignRaster(raw, W, H, alignment) : raw
    maskRegions(left, right, W, H, regions)
    const { image, changed } = pixelDiff(left, right, W, H, threshold)
    const bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(image.buffer as ArrayBuffer), W, H))
    return Comlink.transfer({ bitmap, width: W, height: H, changedRatio: changed / (W * H), sizeMismatch: a.w !== b.w || a.h !== b.h }, [bitmap])
  },

  /**
   * Добавляем заготовку подписи с заполнителями в копию документа с правками и записываем её
   * инкрементно. Открытый документ не меняется.
   */
  async prepareSignature(id: DocId, opts: SignatureOptions): Promise<Uint8Array> {
    await ready
    const e = entry(id)
    // После удаления данных инкрементная подпись должна начинаться с очищенной редакции.
    const rewritten = e.ops.some(hasRedaction)
    const copy = rewritten ? openPdf(snapshot(e), e.password) : openPdf(e.original, e.password)
    try {
      if (copy.getMetaData('encryption') && copy.getMetaData('encryption') !== 'None') throw new Error('encrypted')
      if (!rewritten) {
        for (const op of e.ops) applyOp(copy, op, opContext(e))
      }
      const bytes = prepareSignature(mupdf, copy, opts)
      return Comlink.transfer(bytes, [bytes.buffer])
    } finally {
      copy.destroy()
    }
  },

  /** Подписи исходного файла и его байты на момент открытия. */
  async signatures(id: DocId): Promise<{ bytes: Uint8Array; signatures: RawSignature[]; edited: boolean }> {
    await ready
    const e = entry(id)
    if (e.ops.some(hasRedaction)) return { bytes: new Uint8Array(), signatures: [], edited: true }
    const doc = openPdf(e.original, e.password)
    try {
      return { bytes: e.original.slice(), signatures: readSignatures(doc), edited: e.ops.length > 0 }
    } finally {
      doc.destroy()
    }
  },

  /**
   * Все элементы страницы для инспектора, включая фрагменты текста, изображения и векторную графику.
   */
  async pageObjects(id: DocId, index: number): Promise<PageObject[]> {
    await ready
    const doc = entry(id).doc
    let ctx = objectContexts.get(id)
    if (!ctx) objectContexts.set(id, (ctx = docContext(doc)))
    return pageObjects(doc, index, ctx)
  },

  /** Для истории целевой вкладки нужны только выбранные разблокированные страницы. */
  async transferPages(id: DocId, pages: number[], name: string): Promise<Uint8Array> {
    await ready
    const e = entry(id)
    if (locked(e)) throw new Error('The source PDF is locked')
    const src = workingCopy(e)
    const part = new mupdf.PDFDocument()
    try {
      copyPages(part, src, pages, 0, name)
      return transfer(saveCopy(part, 'garbage=compact,compress'))
    } finally {
      part.destroy()
      src.destroy()
    }
  },

  /** Для разбиения сохраняем каждую заданную группу страниц отдельным документом. */
  async split(id: DocId, groups: number[][]): Promise<Uint8Array[]> {
    await ready
    const e = entry(id)
    const bytes = snapshot(e)
    const out = groups.map((g) => {
      const part = openPdf(bytes, e.password)
      try {
        part.rearrangePages(g)
        const b = part.saveToBuffer('garbage=compact,compress')
        const u = b.asUint8Array().slice()
        b.destroy()
        return u
      } finally {
        part.destroy()
      }
    })
    return Comlink.transfer(out, out.map((u) => u.buffer))
  },

  async extractImages(id: DocId): Promise<ExtractedImage[]> {
    await ready
    const doc = entry(id).doc
    const refs = inspect.listImages(doc).filter((i) => i.ref !== null) as { ref: number; pages: number[] }[]
    const out = extractImages(doc, refs)
    return Comlink.transfer(out, out.map((o) => o.data.buffer))
  },

  /** Копия текущего состояния с шифрованием AES-256. */
  async protect(id: DocId, spec: ProtectSpec): Promise<Uint8Array> {
    await ready
    const options = protectOptions(spec)
    // Повторное шифрование начинаем с расшифрованной копии.
    const copy = openPdf(decryptedBytes(entry(id)))
    try {
      return transfer(saveCopy(copy, options))
    } finally {
      copy.destroy()
    }
  },

  /** Текущее состояние без шифрования. Пароль уже введён при открытии. */
  async decrypted(id: DocId): Promise<Uint8Array> {
    await ready
    return transfer(decryptedBytes(entry(id)))
  },

  /**
   * Перезаписываем с нуля. MuPDF восстанавливает повреждённые таблицы xref при открытии и очищает
   * потоки содержимого.
   */
  async repair(id: DocId): Promise<Uint8Array> {
    await ready
    const copy = workingCopy(entry(id))
    try {
      return transfer(saveCopy(copy, 'garbage=compact,clean,sanitize,compress'))
    } finally {
      copy.destroy()
    }
  },

  async duplicates(id: DocId, minimum: number) {
    await ready
    return findDuplicates(mupdf, entry(id).doc, minimum)
  },

  async sizeBreakdown(id: DocId) {
    const bytes = await api.save(id)
    const copy = openPdf(bytes, entry(id).password)
    try {
      return { total: bytes.length, sizes: fileSizes(copy, bytes.length) }
    } finally { copy.destroy() }
  },

  async compressTo(id: DocId, target: number) {
    const bytes = await api.save(id)
    const e = entry(id)
    const result = fitSize(mupdf, bytes, (data) => openPdf(data, e.password), target)
    return Comlink.transfer(result, [result.bytes.buffer])
  },

  async compress(id: DocId, spec: CompressSpec): Promise<{ bytes: Uint8Array; stats: CompressStats; before: number }> {
    await ready
    const e = entry(id)
    const before = e.ops.length ? snapshot(e, 'garbage=compact,compress').length : e.original.length
    const copy = workingCopy(e)
    try {
      const stats = compressImages(mupdf, copy, spec)
      copy.subsetFonts()
      const bytes = saveCopy(copy, 'garbage=deduplicate,compress,compress-images,compress-fonts,clean,sanitize')
      return Comlink.transfer({ bytes, stats, before }, [bytes.buffer])
    } finally {
      copy.destroy()
    }
  },

  async pageImages(id: DocId, spec: ImageExportSpec): Promise<Uint8Array[]> {
    await ready
    const doc = entry(id).doc
    const out = spec.pages.map((i) => pageImage(mupdf, doc, i, spec))
    return Comlink.transfer(out, out.map((u) => u.buffer))
  },

  /** Абзацы, заголовки и изображения для сборки .docx в основном потоке. */
  async wordModel(id: DocId, opts: { images: boolean; headings: boolean }): Promise<WordModel> {
    await ready
    const model = wordModel(entry(id).doc, opts)
    const buffers = model.pages.flatMap((p) => p.items.flatMap((i) => (i.kind === 'image' ? [i.png.buffer as ArrayBuffer] : [])))
    return Comlink.transfer(model, buffers)
  },

  async text(id: DocId, format: TextFormat): Promise<string> {
    await ready
    return documentText(entry(id).doc, format)
  },

  async htmlToPdf(html: string, spec: HtmlToPdfSpec): Promise<Uint8Array> {
    await ready
    return transfer(htmlToPdf(mupdf, html, spec))
  },

  async imagesToPdf(images: Uint8Array[], spec: ImagesToPdfSpec): Promise<Uint8Array> {
    await ready
    return transfer(imagesToPdf(mupdf, images, spec))
  },

  async attachments(id: DocId): Promise<AttachmentInfo[]> {
    await ready
    return listAttachments(entry(id).doc)
  },

  async attachmentData(id: DocId, name: string): Promise<Uint8Array | null> {
    await ready
    const data = attachmentData(entry(id).doc, name)
    return data ? transfer(data) : null
  },

  async exportXfdf(id: DocId, filename: string): Promise<string> {
    await ready
    const doc = entry(id).doc
    return exportXfdf(doc, formValuesOf(doc), filename)
  },

  async accessibility(id: DocId): Promise<A11yCheck[]> {
    await ready
    return checkAccessibility(entry(id).doc)
  },

  async colours(id: DocId): Promise<ColourInventory> {
    await ready
    return colourInventory(entry(id).doc)
  },

  async iccProfile(id: DocId, ref: number): Promise<Uint8Array> {
    await ready
    return transfer(iccBytes(entry(id).doc, ref))
  },

  async layers(id: DocId): Promise<{ name: string; visible: boolean }[]> {
    await ready
    return listLayers(entry(id).doc)
  },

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

  async fontGlyphUnicode(id: DocId, ref: number) {
    await ready
    return inspect.fontGlyphUnicode(entry(id).doc, ref)
  },

  async streamBytes(id: DocId, ref: number, raw = false) {
    await ready
    const data = inspect.streamBytes(entry(id).doc, ref, raw)
    return Comlink.transfer(data, [data.buffer])
  },

  async save(id: DocId, options = 'garbage=compact,compress'): Promise<Uint8Array> {
    await ready
    const e = entry(id)
    // Неизменённые документы скачиваем в исходном виде, чтобы сохранить действительность подписей.
    if (!e.ops.length) {
      const same = e.original.slice()
      return Comlink.transfer(same, [same.buffer])
    }
    // Инкрементное обновление сохраняет прежние байты, включая удалённое содержимое.
    if (e.ops.some(hasRedaction)) options = 'garbage=compact,compress'
    else if (readSignatures(e.doc).length) options = 'incremental'
    const buf = e.doc.saveToBuffer(options)
    let bytes = buf.asUint8Array().slice()
    buf.destroy()
    // При правке текста встраиваются полные шрифты. Сокращаем их до подмножеств на копии документа.
    const edited = (ops: Op[]): boolean => ops.some((o) => o.type === 'editText' || (o.type === 'batch' && edited(o.ops)))
    if (options !== 'incremental' && edited(e.ops)) {
      const copy = openPdf(bytes, e.password)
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
