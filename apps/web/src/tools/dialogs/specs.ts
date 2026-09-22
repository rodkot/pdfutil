/**
 * Диалоги локальных инструментов описаны набором полей и функцией run, преобразующей значения в
 * операцию. Компонент ClientToolDialog строит форму. Подписи полей берём из ctool.<имя>, варианты —
 * из ctool.<имя>_<вариант> в i18n.
 */
import { zipSync } from 'fflate'
import i18n from '../../i18n'
import type { Rgb } from '../../engine/annots'
import { engine } from '../../engine/client'
import type { Op } from '../../engine/ops'
import type { StampPosition, StampSpec } from '../../engine/pageops'
import type { BaseFont } from '../../engine/textedit'
import type { Box } from '../../engine/types'
import { useDocuments, type OpenDoc } from '../../store/documents'
import { saveBytes } from '../../ui/files'
import { byBookmarks, everyN, parsePageRanges, parseRangeGroups } from '../ranges'

export type Values = Record<string, string | number | boolean | File[]>

export interface FieldDef {
  name: string
  kind: 'text' | 'textarea' | 'number' | 'select' | 'color' | 'checkbox' | 'pages' | 'password' | 'files'
  default: string | number | boolean | File[]
  /** Для files указываем типы файлов, доступные в диалоге выбора. */
  accept?: string
  options?: string[]
  min?: number
  max?: number
  step?: number
  /** Поле видно, только когда функция возвращает истину на текущих значениях. */
  when?: (v: Values) => boolean
}

export interface DialogSpec {
  id: string
  fields: FieldDef[]
  /**
   * Работает без открытого документа, например при сборке PDF из картинок. Обращаться к doc в этом
   * случае нельзя.
   */
  noDoc?: boolean
  /**
   * При неверном диапазоне страниц или ошибке с ключом `ctool.err_*` выбрасывает RangeError. Если
   * функция вернула строку, показываем её как результат и оставляем диалог открытым.
   */
  run(v: Values, doc: OpenDoc): Promise<void | string>
}

const FONTS: BaseFont[] = ['Helvetica', 'Helvetica-Bold', 'Times-Roman', 'Times-Bold', 'Courier', 'Courier-Bold']
const POSITIONS: StampPosition[] = ['center', 'top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right']

/** Размеры книжного листа в пунктах. */
export const PAPER: Record<string, [number, number]> = {
  A3: [842, 1191], A4: [595, 842], A5: [420, 595], Letter: [612, 792], Legal: [612, 1008], Tabloid: [792, 1224],
}
const MM = 72 / 25.4

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.replace('#', ''), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

const store = () => useDocuments.getState()
const apply = (op: Op) => store().apply(op)
const pagesOf = (v: Values, doc: OpenDoc, key = 'pages') => parsePageRanges(String(v[key] ?? ''), doc.info.pages.length)

/** По умолчанию берём страницы, выделенные в сетке, или весь документ. */
const pagesField = (): FieldDef => ({ name: 'pages', kind: 'pages', default: '' })
const fontField: FieldDef = { name: 'font', kind: 'select', default: 'Helvetica', options: FONTS }

function sheet(v: Values, doc: OpenDoc): [number, number] {
  const [pw, ph] = v.paper === 'source' ? [doc.info.pages[0].width, doc.info.pages[0].height] : PAPER[String(v.paper)]
  const [a, b] = [Math.min(pw, ph), Math.max(pw, ph)]
  return v.orientation === 'landscape' ? [b, a] : v.orientation === 'portrait' ? [a, b] : [pw, ph]
}

function stamp(v: Values, doc: OpenDoc, extra: Partial<StampSpec> & Pick<StampSpec, 'text' | 'position'>): StampSpec {
  return {
    pages: pagesOf(v, doc),
    font: String(v.font ?? 'Helvetica') as BaseFont,
    size: Number(v.size ?? 10),
    color: hexToRgb(String(v.color ?? '#000000')),
    opacity: Number(v.opacity ?? 100) / 100,
    rotate: 0,
    margin: Number(v.margin ?? 10) * MM,
    ...extra,
  }
}

async function outputParts(v: Values, doc: OpenDoc, groups: number[][], suffix: (g: number[], i: number) => string) {
  const parts = await engine().split(doc.id, groups)
  const base = doc.name.replace(/\.pdf$/i, '')
  const names = groups.map((g, i) => `${base}-${suffix(g, i)}.pdf`)
  if (v.output === 'tabs') {
    for (let i = 0; i < parts.length; i++) await store().openBytes(names[i], parts[i])
  } else {
    saveBytes(`${base}-split.zip`, zipSync(Object.fromEntries(names.map((n, i) => [n, parts[i]])), { level: 0 }), 'application/zip')
  }
}

const rangeName = (g: number[]) => (g.length === 1 ? `${g[0] + 1}` : `${g[0] + 1}-${g[g.length - 1] + 1}`)

export const dialogs: DialogSpec[] = [
  {
    id: 'watermark',
    fields: [
      { name: 'text', kind: 'text', default: 'КОНФИДЕНЦИАЛЬНО' },
      fontField,
      { name: 'size', kind: 'number', default: 60, min: 4, max: 400 },
      { name: 'color', kind: 'color', default: '#d03030' },
      { name: 'opacity', kind: 'number', default: 25, min: 1, max: 100 },
      { name: 'rotate', kind: 'number', default: 45, min: -180, max: 180 },
      { name: 'position', kind: 'select', default: 'center', options: POSITIONS },
      { name: 'underneath', kind: 'checkbox', default: false },
      pagesField(),
    ],
    run: (v, doc) => {
      if (!String(v.text).trim()) throw new RangeError('text')
      return apply({ type: 'stamp', spec: stamp(v, doc, { text: String(v.text), position: v.position as StampPosition, rotate: Number(v.rotate), underneath: !!v.underneath, margin: 36 }) })
    },
  },
  {
    id: 'pageNumbers',
    fields: [
      { name: 'format', kind: 'select', default: '{n}', options: ['{n}', '{n} / {total}', 'page', 'pageOf', '- {n} -', 'custom'] },
      { name: 'template', kind: 'text', default: 'Стр. {n}', when: (v) => v.format === 'custom' },
      { name: 'position', kind: 'select', default: 'bottom-center', options: POSITIONS.filter((p) => p !== 'center') },
      { name: 'startNumber', kind: 'number', default: 1, min: 0 },
      fontField,
      { name: 'size', kind: 'number', default: 10, min: 4, max: 72 },
      { name: 'color', kind: 'color', default: '#000000' },
      { name: 'margin', kind: 'number', default: 10, min: 0, max: 100 },
      pagesField(),
    ],
    run: (v, doc) => {
      const ru = i18n.language === 'ru'
      const templates: Record<string, string> = {
        page: ru ? 'Страница {n}' : 'Page {n}',
        pageOf: ru ? 'Страница {n} из {total}' : 'Page {n} of {total}',
        custom: String(v.template),
      }
      const text = templates[String(v.format)] ?? String(v.format)
      return apply({ type: 'stamp', spec: stamp(v, doc, { text, position: v.position as StampPosition, startNumber: Number(v.startNumber) }) })
    },
  },
  {
    id: 'bates',
    fields: [
      { name: 'batesPrefix', kind: 'text', default: 'ABC' },
      { name: 'batesStart', kind: 'number', default: 1, min: 0 },
      { name: 'batesDigits', kind: 'number', default: 6, min: 1, max: 12 },
      { name: 'position', kind: 'select', default: 'bottom-right', options: POSITIONS.filter((p) => p !== 'center') },
      fontField,
      { name: 'size', kind: 'number', default: 9, min: 4, max: 72 },
      { name: 'color', kind: 'color', default: '#000000' },
      { name: 'margin', kind: 'number', default: 8, min: 0, max: 100 },
      pagesField(),
    ],
    run: (v, doc) =>
      apply({
        type: 'stamp',
        spec: stamp(v, doc, {
          text: '{bates}', position: v.position as StampPosition,
          batesPrefix: String(v.batesPrefix), batesStart: Number(v.batesStart), batesDigits: Number(v.batesDigits),
        }),
      }),
  },
  {
    id: 'headerFooter',
    fields: [
      { name: 'headerLeft', kind: 'text', default: '' },
      { name: 'headerCenter', kind: 'text', default: '' },
      { name: 'headerRight', kind: 'text', default: '{date}' },
      { name: 'footerLeft', kind: 'text', default: '' },
      { name: 'footerCenter', kind: 'text', default: '' },
      { name: 'footerRight', kind: 'text', default: '{n} / {total}' },
      fontField,
      { name: 'size', kind: 'number', default: 9, min: 4, max: 72 },
      { name: 'color', kind: 'color', default: '#404040' },
      { name: 'margin', kind: 'number', default: 10, min: 0, max: 100 },
      pagesField(),
    ],
    run: (v, doc) => {
      const slots: [string, StampPosition][] = [
        ['headerLeft', 'top-left'], ['headerCenter', 'top-center'], ['headerRight', 'top-right'],
        ['footerLeft', 'bottom-left'], ['footerCenter', 'bottom-center'], ['footerRight', 'bottom-right'],
      ]
      const ops: Op[] = slots
        .filter(([k]) => String(v[k] ?? '').trim())
        .map(([k, position]) => ({ type: 'stamp', spec: stamp(v, doc, { text: String(v[k]), position }) }))
      if (!ops.length) throw new RangeError('text')
      return apply(ops.length === 1 ? ops[0] : { type: 'batch', label: 'Header & footer', ops })
    },
  },
  {
    id: 'split',
    fields: [
      { name: 'splitMode', kind: 'select', default: 'ranges', options: ['ranges', 'everyN', 'each', 'bookmarks'] },
      { name: 'ranges', kind: 'text', default: '', when: (v) => v.splitMode === 'ranges' },
      { name: 'n', kind: 'number', default: 2, min: 1, when: (v) => v.splitMode === 'everyN' },
      { name: 'output', kind: 'select', default: 'zip', options: ['zip', 'tabs'] },
    ],
    run: async (v, doc) => {
      const total = doc.info.pages.length
      let groups: number[][]
      switch (v.splitMode) {
        case 'everyN':
          groups = everyN(total, Math.max(1, Number(v.n)))
          break
        case 'each':
          groups = everyN(total, 1)
          break
        case 'bookmarks': {
          const starts = doc.info.outline.map((o) => o.page).filter((p): p is number => p !== null)
          if (!starts.length) throw new RangeError('bookmarks')
          groups = byBookmarks(total, starts)
          break
        }
        default:
          groups = parseRangeGroups(String(v.ranges), total)
          if (!groups.length) throw new RangeError('ranges')
      }
      await outputParts(v, doc, groups, (g) => rangeName(g))
    },
  },
  {
    id: 'crop',
    fields: [
      { name: 'top', kind: 'number', default: 10, min: 0, step: 0.5 },
      { name: 'right', kind: 'number', default: 10, min: 0, step: 0.5 },
      { name: 'bottom', kind: 'number', default: 10, min: 0, step: 0.5 },
      { name: 'left', kind: 'number', default: 10, min: 0, step: 0.5 },
      pagesField(),
    ],
    run: async (v, doc) => {
      const [t, r, b, l] = ['top', 'right', 'bottom', 'left'].map((k) => Number(v[k]) * MM)
      // Для страниц одного размера создаём общую операцию, для остальных рассчитываем собственную
      // рамку.
      const bySize = new Map<string, { pages: number[]; box: Box }>()
      for (const i of pagesOf(v, doc)) {
        const p = doc.info.pages[i]
        const box: Box = [p.x + l, p.y + t, p.x + p.width - r, p.y + p.height - b]
        if (box[2] - box[0] < 10 || box[3] - box[1] < 10) throw new RangeError('crop')
        const key = box.join(',')
        const e = bySize.get(key) ?? { pages: [], box }
        e.pages.push(i)
        bySize.set(key, e)
      }
      const ops: Op[] = [...bySize.values()].map((e) => ({ type: 'crop', pages: e.pages, box: e.box }))
      await apply(ops.length === 1 ? ops[0] : { type: 'batch', label: 'Crop', ops })
    },
  },
  {
    id: 'resize',
    fields: [
      { name: 'paper', kind: 'select', default: 'A4', options: Object.keys(PAPER) },
      { name: 'resizeMode', kind: 'select', default: 'fit', options: ['fit', 'fill'] },
      { name: 'keepOrientation', kind: 'checkbox', default: true },
      pagesField(),
    ],
    run: (v, doc) => {
      const [width, height] = PAPER[String(v.paper)]
      return apply({ type: 'resize', spec: { pages: pagesOf(v, doc), width, height, mode: v.resizeMode as 'fit' | 'fill', keepOrientation: !!v.keepOrientation } })
    },
  },
  {
    id: 'nup',
    fields: [
      { name: 'layout', kind: 'select', default: '2x1', options: ['2x1', '1x2', '2x2', '3x2', '2x3', '3x3', '4x4'] },
      { name: 'paper', kind: 'select', default: 'A4', options: ['source', ...Object.keys(PAPER)] },
      { name: 'orientation', kind: 'select', default: 'auto', options: ['auto', 'portrait', 'landscape'] },
      { name: 'margin', kind: 'number', default: 5, min: 0, max: 50 },
      { name: 'gap', kind: 'number', default: 3, min: 0, max: 50 },
    ],
    run: (v, doc) => {
      const [cols, rows] = String(v.layout).split('x').map(Number)
      let [width, height] = sheet(v, doc)
      // В режиме auto для широких макетов используем альбомные листы, например для двух книжных
      // страниц рядом.
      if (v.orientation === 'auto' && (cols > rows) === width < height) [width, height] = [height, width]
      return apply({ type: 'impose', spec: { cols, rows, width, height, margin: Number(v.margin) * MM, gap: Number(v.gap) * MM } })
    },
  },
  {
    id: 'booklet',
    fields: [
      { name: 'paper', kind: 'select', default: 'A4', options: ['source', ...Object.keys(PAPER)] },
      { name: 'margin', kind: 'number', default: 5, min: 0, max: 50 },
      { name: 'gap', kind: 'number', default: 0, min: 0, max: 50 },
    ],
    run: (v, doc) => {
      const [a, b] = sheet({ ...v, orientation: 'portrait' }, doc)
      return apply({ type: 'impose', spec: { cols: 2, rows: 1, width: b, height: a, margin: Number(v.margin) * MM, gap: Number(v.gap) * MM, booklet: true } })
    },
  },
  {
    id: 'extractImages',
    fields: [{ name: 'output', kind: 'select', default: 'zip', options: ['zip'] }],
    run: async (_v, doc) => {
      const images = await engine().extractImages(doc.id)
      if (!images.length) throw new RangeError('noImages')
      const base = doc.name.replace(/\.pdf$/i, '')
      saveBytes(`${base}-images.zip`, zipSync(Object.fromEntries(images.map((im) => [im.name, im.data])), { level: 0 }), 'application/zip')
    },
  },
]

const baseName = (doc: OpenDoc) => doc.name.replace(/\.pdf$/i, '')

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/**
 * Оставляем форматы, которые MuPDF декодирует сам. Остальные доступные браузеру изображения сначала
 * переводим в PNG.
 */
const NATIVE_IMAGE = /^image\/(jpeg|png|gif|bmp|tiff|x-portable-\w+|vnd\.ms-photo|jxr)$/

async function imageBytes(file: File): Promise<Uint8Array> {
  if (NATIVE_IMAGE.test(file.type)) return new Uint8Array(await file.arrayBuffer())
  const bitmap = await createImageBitmap(file)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

const COMPRESS: Record<string, { dpi: number; quality: number }> = {
  low: { dpi: 200, quality: 85 },
  medium: { dpi: 150, quality: 72 },
  high: { dpi: 100, quality: 55 },
}

const PERMISSIONS = ['print', 'printHq', 'copy', 'modify', 'annotate', 'forms', 'assemble', 'accessibility'] as const

// Операции над всем файлом, перенесённые с сервера в браузер.
dialogs.push(
  {
    id: 'protect',
    fields: [
      { name: 'userPassword', kind: 'password', default: '' },
      { name: 'ownerPassword', kind: 'password', default: '' },
      ...PERMISSIONS.map((p): FieldDef => ({ name: `perm_${p}`, kind: 'checkbox', default: p !== 'modify' && p !== 'assemble' })),
    ],
    run: async (v, doc) => {
      const permissions = Object.fromEntries(PERMISSIONS.map((p) => [p, !!v[`perm_${p}`]])) as Record<(typeof PERMISSIONS)[number], boolean>
      const bytes = await engine().protect(doc.id, { userPassword: String(v.userPassword), ownerPassword: String(v.ownerPassword), permissions })
      saveBytes(`${baseName(doc)}-protected.pdf`, bytes, 'application/pdf')
      return i18n.t('ctool.done_protect')
    },
  },
  {
    id: 'unlock',
    fields: [],
    run: async (_v, doc) => {
      if (!doc.info.meta.encryption || doc.info.meta.encryption === 'None') throw new RangeError('notEncrypted')
      await store().openBytes(`${baseName(doc)}-unlocked.pdf`, await engine().decrypted(doc.id))
    },
  },
  {
    id: 'repair',
    fields: [],
    run: async (_v, doc) => {
      await store().openBytes(`${baseName(doc)}-repaired.pdf`, await engine().repair(doc.id))
    },
  },
  {
    id: 'sanitize',
    fields: [
      { name: 'javascript', kind: 'checkbox', default: true },
      { name: 'metadata', kind: 'checkbox', default: true },
      { name: 'attachments', kind: 'checkbox', default: true },
      { name: 'links', kind: 'checkbox', default: false },
      { name: 'annotations', kind: 'checkbox', default: false },
    ],
    run: (v) =>
      apply({
        type: 'sanitize',
        spec: { javascript: !!v.javascript, metadata: !!v.metadata, attachments: !!v.attachments, links: !!v.links, annotations: !!v.annotations },
      }),
  },
  {
    id: 'compress',
    fields: [
      { name: 'level', kind: 'select', default: 'medium', options: ['low', 'medium', 'high'] },
      { name: 'grayscale', kind: 'checkbox', default: false },
    ],
    run: async (v, doc) => {
      const { bytes, stats, before } = await engine().compress(doc.id, { ...COMPRESS[String(v.level)], grayscale: !!v.grayscale })
      if (bytes.length >= before) return i18n.t('ctool.done_compressNone', { size: formatSize(before) })
      await store().openBytes(`${baseName(doc)}-compressed.pdf`, bytes)
      return i18n.t('ctool.done_compress', {
        before: formatSize(before), after: formatSize(bytes.length), percent: Math.round((1 - bytes.length / before) * 100), images: stats.recompressed,
      })
    },
  },
  {
    id: 'toImages',
    fields: [
      { name: 'imageFormat', kind: 'select', default: 'png', options: ['png', 'jpeg'] },
      { name: 'dpi', kind: 'number', default: 150, min: 36, max: 600 },
      { name: 'quality', kind: 'number', default: 85, min: 10, max: 100, when: (v) => v.imageFormat === 'jpeg' },
      pagesField(),
    ],
    run: async (v, doc) => {
      const pages = pagesOf(v, doc)
      const format = v.imageFormat === 'jpeg' ? 'jpeg' : 'png'
      const images = await engine().pageImages(doc.id, { pages, dpi: Number(v.dpi), format, quality: Number(v.quality) })
      const ext = format === 'png' ? 'png' : 'jpg'
      const names = pages.map((p) => `${baseName(doc)}-${String(p + 1).padStart(String(doc.info.pages.length).length, '0')}.${ext}`)
      if (images.length === 1) saveBytes(names[0], images[0], `image/${format}`)
      else saveBytes(`${baseName(doc)}-images.zip`, zipSync(Object.fromEntries(names.map((n, i) => [n, images[i]])), { level: 0 }), 'application/zip')
    },
  },
  {
    id: 'toText',
    fields: [{ name: 'textFormat', kind: 'select', default: 'md', options: ['md', 'txt', 'html', 'json'] }],
    run: async (v, doc) => {
      const format = String(v.textFormat) as 'md' | 'txt' | 'html' | 'json'
      const text = await engine().text(doc.id, format)
      const type = { md: 'text/markdown', txt: 'text/plain', html: 'text/html', json: 'application/json' }[format]
      saveBytes(`${baseName(doc)}.${format}`, new TextEncoder().encode(text), `${type};charset=utf-8`)
    },
  },
  {
    id: 'fromImages',
    noDoc: true,
    fields: [
      { name: 'images', kind: 'files', default: [], accept: 'image/*' },
      { name: 'pageSize', kind: 'select', default: 'A4', options: ['A4', 'Letter', 'fit'] },
      { name: 'margin', kind: 'number', default: 10, min: 0, max: 50, when: (v) => v.pageSize !== 'fit' },
    ],
    run: async (v) => {
      const files = (v.images as File[]) ?? []
      if (!files.length) throw new RangeError('noFiles')
      const images = await Promise.all(files.map(imageBytes))
      const bytes = await engine().imagesToPdf(images, { pageSize: v.pageSize as 'A4' | 'Letter' | 'fit', margin: Number(v.margin) * MM })
      await store().openBytes(files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '') + '.pdf' : 'images.pdf', bytes)
    },
  },
)

export const dialogById = (id: string) => dialogs.find((d) => d.id === id)
