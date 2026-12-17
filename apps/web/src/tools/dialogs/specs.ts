/**
 * Диалоги локальных инструментов описаны набором полей и функцией run, преобразующей значения в
 * операцию. Компонент ClientToolDialog строит форму. Подписи полей берём из ctool.<имя>, варианты —
 * из ctool.<имя>_<вариант> в i18n.
 */
import { zipSync } from 'fflate'
import { marked } from 'marked'
import i18n from '../../i18n'
import type { Rgb } from '../../engine/annots'
import { engine } from '../../engine/client'
import type { Op } from '../../engine/ops'
import type { DeskewItem, StampPosition, StampSpec } from '../../engine/pageops'
import type { SkewEstimate } from '../../engine/deskew'
import { OCR_LANGUAGES, type OcrLanguages } from '../../ocr/ocr'
import type { BaseFont } from '../../engine/textedit'
import type { Box } from '../../engine/types'
import { useDocuments, type OpenDoc } from '../../store/documents'
import { saveBytes } from '../../ui/files'
import { imageBytes } from '../../ui/images'
import { buildPptx } from '../../engine/pptx'
import { byBookmarks, everyN, parsePageRanges, parseRangeGroups } from '../ranges'

export type Values = Record<string, string | number | boolean | File[]>

export interface Report {
  summary: string
  items: { status: 'pass' | 'fail' | 'warn' | 'info'; text: string }[]
}

export interface FieldDef {
  name: string
  kind: 'text' | 'textarea' | 'number' | 'select' | 'color' | 'checkbox' | 'pages' | 'password' | 'files'
  default: string | number | boolean | File[]
  /** Для files указываем типы файлов, доступные в диалоге выбора. */
  accept?: string
  options?: string[]
  /** Для select вычисляем варианты при открытии, например список других вкладок. */
  choices?: () => { value: string; label: string }[]
  min?: number
  max?: number
  step?: number
  /** Поле видно, только когда функция возвращает истину на текущих значениях. */
  when?: (v: Values) => boolean
}

/** Сведения о документе, необходимые шагу для открытой вкладки или файла в пакете. */
export type DocLike = Pick<OpenDoc, 'id' | 'name' | 'info'>

export interface DialogSpec {
  id: string
  fields: FieldDef[]
  /**
   * Операция по заданным значениям для инструментов с одной правкой. Используется и в пакетной
   * обработке.
   */
  op?: (v: Values, doc: DocLike) => Op
  /**
   * Работает без открытого документа, например при сборке PDF из картинок. Обращаться к doc в этом
   * случае нельзя.
   */
  noDoc?: boolean
  /**
   * Выбрасывает RangeError с ключом ctool.err_* или ошибкой диапазона. Если возвращена строка или
   * отчёт, показываем результат и оставляем диалог открытым.
   */
  run?: (v: Values, doc: OpenDoc, progress: Progress) => Promise<void | string | Report>
}

/** Долгие операции сообщают ход выполнения. */
export type Progress = (done: number, total: number) => void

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

/**
 * Выполняем операцию через хранилище и передаём ошибку диалогу, если правка не применилась. Иначе
 * хранилище только показало бы уведомление, а диалог закрылся бы как при успехе.
 */
async function applyOrThrow(docId: string, op: Op): Promise<void> {
  const version = store().docs.find((d) => d.id === docId)?.version
  store().setError(null)
  await store().applyTo(docId, op)
  const after = store().docs.find((d) => d.id === docId)?.version
  const error = store().error
  if (error || after === undefined || after === version) {
    store().setError(null)
    throw new Error(error ?? 'The operation was not applied')
  }
}
const pagesOf = (v: Values, doc: DocLike, key = 'pages') => parsePageRanges(String(v[key] ?? ''), doc.info.pages.length)

/** По умолчанию берём страницы, выделенные в сетке, или весь документ. */
const pagesField = (): FieldDef => ({ name: 'pages', kind: 'pages', default: '' })
const fontField: FieldDef = { name: 'font', kind: 'select', default: 'Helvetica', options: FONTS }

function sheet(v: Values, doc: DocLike): [number, number] {
  const [pw, ph] = v.paper === 'source' ? [doc.info.pages[0].width, doc.info.pages[0].height] : PAPER[String(v.paper)]
  const [a, b] = [Math.min(pw, ph), Math.max(pw, ph)]
  return v.orientation === 'landscape' ? [b, a] : v.orientation === 'portrait' ? [a, b] : [pw, ph]
}

function stamp(v: Values, doc: DocLike, extra: Partial<StampSpec> & Pick<StampSpec, 'text' | 'position'>): StampSpec {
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
    op: (v, doc) => {
      if (!String(v.text).trim()) throw new RangeError('text')
      return ({ type: 'stamp', spec: stamp(v, doc, { text: String(v.text), position: v.position as StampPosition, rotate: Number(v.rotate), underneath: !!v.underneath, margin: 36 }) })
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
    op: (v, doc) => {
      const ru = i18n.language === 'ru'
      const templates: Record<string, string> = {
        page: ru ? 'Страница {n}' : 'Page {n}',
        pageOf: ru ? 'Страница {n} из {total}' : 'Page {n} of {total}',
        custom: String(v.template),
      }
      const text = templates[String(v.format)] ?? String(v.format)
      return ({ type: 'stamp', spec: stamp(v, doc, { text, position: v.position as StampPosition, startNumber: Number(v.startNumber) }) })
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
    op: (v, doc) =>
      ({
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
    op: (v, doc) => {
      const slots: [string, StampPosition][] = [
        ['headerLeft', 'top-left'], ['headerCenter', 'top-center'], ['headerRight', 'top-right'],
        ['footerLeft', 'bottom-left'], ['footerCenter', 'bottom-center'], ['footerRight', 'bottom-right'],
      ]
      const ops: Op[] = slots
        .filter(([k]) => String(v[k] ?? '').trim())
        .map(([k, position]) => ({ type: 'stamp', spec: stamp(v, doc, { text: String(v[k]), position }) }))
      if (!ops.length) throw new RangeError('text')
      return (ops.length === 1 ? ops[0] : { type: 'batch', label: 'Header & footer', ops })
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
    op: (v, doc) => {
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
      return ops.length === 1 ? ops[0] : { type: 'batch', label: 'Crop', ops }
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
    op: (v, doc) => {
      const [width, height] = PAPER[String(v.paper)]
      return ({ type: 'resize', spec: { pages: pagesOf(v, doc), width, height, mode: v.resizeMode as 'fit' | 'fill', keepOrientation: !!v.keepOrientation } })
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
    op: (v, doc) => {
      const [cols, rows] = String(v.layout).split('x').map(Number)
      let [width, height] = sheet(v, doc)
      // В режиме auto для широких макетов используем альбомные листы, например для двух книжных
      // страниц рядом.
      if (v.orientation === 'auto' && (cols > rows) === width < height) [width, height] = [height, width]
      return ({ type: 'impose', spec: { cols, rows, width, height, margin: Number(v.margin) * MM, gap: Number(v.gap) * MM } })
    },
  },
  {
    id: 'booklet',
    fields: [
      { name: 'paper', kind: 'select', default: 'A4', options: ['source', ...Object.keys(PAPER)] },
      { name: 'margin', kind: 'number', default: 5, min: 0, max: 50 },
      { name: 'gap', kind: 'number', default: 0, min: 0, max: 50 },
    ],
    op: (v, doc) => {
      const [a, b] = sheet({ ...v, orientation: 'portrait' }, doc)
      return ({ type: 'impose', spec: { cols: 2, rows: 1, width: b, height: a, margin: Number(v.margin) * MM, gap: Number(v.gap) * MM, booklet: true } })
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

const COMPRESS: Record<string, { dpi: number; quality: number }> = {
  low: { dpi: 200, quality: 85 },
  medium: { dpi: 150, quality: 72 },
  high: { dpi: 100, quality: 55 },
}

const PERMISSIONS = ['print', 'printHq', 'copy', 'modify', 'annotate', 'forms', 'assemble', 'accessibility'] as const

// Операции над всем файлом, перенесённые с сервера в браузер.
dialogs.push(
  {
    id: 'accessibility',
    fields: [],
    run: async (_v, doc): Promise<Report> => {
      const checks = await engine().accessibility(doc.id)
      const order = { fail: 0, warn: 1, info: 2, pass: 3 }
      const items = checks
        .sort((a, b) => order[a.status] - order[b.status])
        .map((c) => ({ status: c.status, text: i18n.t(`a11y.${c.id}_${c.status}`, { defaultValue: i18n.t(`a11y.${c.id}`, c.params ?? {}), ...(c.params ?? {}) }) }))
      const fails = checks.filter((c) => c.status === 'fail').length
      return { summary: fails ? i18n.t('a11y.summaryFail', { count: fails }) : i18n.t('a11y.summaryPass'), items }
    },
  },
  {
    id: 'fromHtml',
    noDoc: true,
    fields: [
      { name: 'sourceFiles', kind: 'files', default: [], accept: '.html,.htm,.xhtml,.md,.markdown,.txt,text/html,text/markdown,text/plain' },
      { name: 'markdown', kind: 'textarea', default: '' },
      { name: 'paper', kind: 'select', default: 'A4', options: Object.keys(PAPER) },
      { name: 'margin', kind: 'number', default: 20, min: 0, max: 60 },
      { name: 'size', kind: 'number', default: 11, min: 6, max: 24 },
    ],
    run: async (v) => {
      const files = (v.sourceFiles as File[]) ?? []
      const sources: { name: string; html: string }[] = []
      for (const f of files) {
        const text = await f.text()
        const isHtml = /\.x?html?$/i.test(f.name) || f.type === 'text/html'
        sources.push({ name: f.name.replace(/\.[^.]+$/, '') + '.pdf', html: isHtml ? text : await marked.parse(text) })
      }
      if (String(v.markdown).trim()) sources.push({ name: 'markdown.pdf', html: await marked.parse(String(v.markdown)) })
      if (!sources.length) throw new RangeError('noFiles')
      const [width, height] = PAPER[String(v.paper)]
      for (const s of sources) {
        const bytes = await engine().htmlToPdf(s.html, { width, height, margin: Number(v.margin) * MM, fontSize: Number(v.size) })
        await store().openBytes(s.name, bytes)
      }
    },
  },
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
    op: (v) =>
      ({
        type: 'sanitize',
        spec: { javascript: !!v.javascript, metadata: !!v.metadata, attachments: !!v.attachments, links: !!v.links, annotations: !!v.annotations },
      }),
  },
  {
    id: 'insertPages',
    fields: [
      { name: 'pdfs', kind: 'files', default: [], accept: 'application/pdf' },
      { name: 'sourcePages', kind: 'text', default: '' },
      { name: 'insertAt', kind: 'select', default: 'after', options: ['after', 'before', 'start', 'end'] },
    ],
    run: async (v, doc) => {
      const files = (v.pdfs as File[]) ?? []
      if (!files.length) throw new RangeError('noFiles')
      const s = store()
      const total = doc.info.pages.length
      const sel = s.selection
      const cur = s.currentPage
      let at = v.insertAt === 'start' ? 0 : v.insertAt === 'end' ? total : v.insertAt === 'before' ? (sel.length ? Math.min(...sel) : cur) : (sel.length ? Math.max(...sel) : cur) + 1
      const ops: Op[] = []
      for (const f of files) {
        const data = new Uint8Array(await f.arrayBuffer())
        // Проверяем диапазон по числу страниц самого файла.
        const probe = await engine().open(data.slice().buffer)
        await engine().close(probe.id)
        if (probe.needsPassword) throw new RangeError('password')
        const pages = parsePageRanges(String(v.sourcePages ?? ''), probe.pages.length)
        ops.push({ type: 'insertFrom', at, data, pages, sourceName: f.name })
        at += pages.length
      }
      await applyOrThrow(doc.id, ops.length === 1 ? ops[0] : { type: 'batch', label: 'Insert pages', ops })
      s.setMode('pages')
    },
  },
  {
    id: 'sendPages',
    fields: [
      pagesField(),
      { name: 'target', kind: 'select', default: '', choices: () => store().docs.filter((d) => d.id !== store().activeId && !d.info.needsPassword).map((d) => ({ value: d.id, label: d.name })) },
      { name: 'targetAt', kind: 'select', default: 'end', options: ['end', 'start'] },
      { name: 'transfer', kind: 'select', default: 'copy', options: ['copy', 'move'] },
    ],
    run: async (v, doc) => {
      const s = store()
      const target = s.docs.find((d) => d.id === String(v.target) && d.id !== doc.id)
      if (!target) throw new RangeError('noTargets')
      const pages = pagesOf(v, doc)
      if (v.transfer === 'move' && pages.length >= doc.info.pages.length) throw new RangeError('moveAll')
      const data = await engine().transferPages(doc.id, pages, doc.name)
      await applyOrThrow(target.id, { type: 'insertFrom', at: v.targetAt === 'start' ? 0 : target.info.pages.length, data })
      if (v.transfer === 'move') await applyOrThrow(doc.id, { type: 'delete', pages })
      return i18n.t(v.transfer === 'move' ? 'ctool.done_movePages' : 'ctool.done_copyPages', { count: pages.length, name: target.name })
    },
  },
  {
    id: 'ocr',
    fields: [
      { name: 'languages', kind: 'select', default: 'rus_eng', options: [...OCR_LANGUAGES] },
      { name: 'dpi', kind: 'number', default: 300, min: 150, max: 400, step: 50 },
      { name: 'skipText', kind: 'checkbox', default: true },
      { name: 'deskew', kind: 'checkbox', default: true },
      pagesField(),
    ],
    run: async (v, doc, progress) => {
      const pages = pagesOf(v, doc)
      const { runOcr } = await import('../../ocr/run')
      const apply = async (op: Op) => {
        await store().apply(op)
        return store().docs.find((d) => d.id === doc.id)!.info.pages
      }
      let result
      try {
        result = await runOcr(doc.id, pages, doc.info.pages, { langs: v.languages as OcrLanguages, dpi: Number(v.dpi), skipText: !!v.skipText, deskew: !!v.deskew }, apply, progress)
      } catch (e) {
        throw /fetch|network|load|wasm|Failed/i.test(String((e as Error).message)) ? new RangeError('ocrLoad') : e
      }
      const label = (p: number) => doc.info.pages[p]?.label ?? String(p + 1)
      return {
        summary: i18n.t('ctool.done_ocr', { count: result.done.filter((p) => p.words.length).length, total: pages.length }),
        items: [
          ...(result.deskewed ? [{ status: 'info' as const, text: i18n.t('ctool.ocr_deskewed', { count: result.deskewed }) }] : []),
          ...pages.map((p) => {
            const done = result.done.find((d) => d.page === p)
            if (!done) return { status: 'info' as const, text: i18n.t('ctool.ocr_skipped', { page: label(p) }) }
            if (!done.words.length) return { status: 'warn' as const, text: i18n.t('ctool.ocr_empty', { page: label(p) }) }
            return { status: 'pass' as const, text: i18n.t('ctool.ocr_page', { page: label(p), words: done.words.length, confidence: done.confidence }) }
          }),
        ],
      }
    },
  },
  {
    id: 'removeBlank',
    fields: [
      { name: 'sensitivity', kind: 'select', default: 'normal', options: ['strict', 'normal', 'loose'] },
      pagesField(),
    ],
    run: async (v, doc) => {
      const pages = pagesOf(v, doc)
      const found = await engine().detectBlank(doc.id, pages, BLANK_THRESHOLD[String(v.sensitivity)] ?? BLANK_THRESHOLD.normal)
      const blank = found.filter((f) => f.blank).map((f) => f.page)
      if (blank.length >= doc.info.pages.length) throw new RangeError('allBlank')
      if (blank.length) await store().apply({ type: 'delete', pages: blank })
      const label = (p: number) => doc.info.pages[p]?.label ?? String(p + 1)
      return {
        summary: i18n.t('ctool.done_removeBlank', { count: blank.length, total: pages.length }),
        items: found.filter((f) => f.blank).map((f) => ({ status: 'pass' as const, text: i18n.t('ctool.blank_removed', { page: label(f.page), ink: (f.ink * 100).toFixed(2) }) })),
      }
    },
  },
  {
    id: 'deskew',
    fields: [
      { name: 'maxAngle', kind: 'number', default: 10, min: 1, max: 30, step: 1 },
      { name: 'minAngle', kind: 'number', default: 0.2, min: 0, max: 5, step: 0.1 },
      pagesField(),
    ],
    run: async (v, doc) => {
      const pages = pagesOf(v, doc)
      const found = await engine().detectSkew(doc.id, pages, Number(v.maxAngle))
      const items = deskewItems(found, Number(v.minAngle))
      if (items.length) await store().apply({ type: 'deskew', items })
      const fixed = new Set(items.map((i) => i.page))
      return {
        summary: i18n.t('ctool.done_deskew', { count: items.length, total: pages.length }),
        items: found.map((f) => {
          const page = doc.info.pages[f.page]?.label ?? String(f.page + 1)
          // Наклон страницы противоположен направлению выравнивающего поворота.
          if (fixed.has(f.page)) return { status: 'pass' as const, text: i18n.t('ctool.deskew_fixed', { page, angle: degrees(-f.angle) }) }
          if (f.confidence < MIN_SKEW_CONFIDENCE) return { status: 'warn' as const, text: i18n.t('ctool.deskew_none', { page }) }
          return { status: 'info' as const, text: i18n.t('ctool.deskew_kept', { page, angle: degrees(-f.angle) }) }
        }),
      }
    },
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
    id: 'toWord',
    fields: [
      { name: 'withImages', kind: 'checkbox', default: true },
      { name: 'detectHeadings', kind: 'checkbox', default: true },
      { name: 'pageBreaks', kind: 'checkbox', default: true },
    ],
    run: async (v, doc) => {
      const model = await engine().wordModel(doc.id, { images: !!v.withImages, headings: !!v.detectHeadings })
      const { buildDocx } = await import('../../convert/docx')
      const bytes = await buildDocx(model, { title: doc.info.meta.title || baseName(doc), pageBreaks: !!v.pageBreaks })
      saveBytes(`${baseName(doc)}.docx`, bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    },
  },
  {
    id: 'toPowerPoint',
    fields: [
      { name: 'dpi', kind: 'select', default: '150', options: ['96', '150', '200', '300'] },
      { name: 'imageFormat', kind: 'select', default: 'jpeg', options: ['jpeg', 'png'] },
    ],
    run: async (v, doc) => {
      const pages = doc.info.pages.map((_, i) => i)
      const format = v.imageFormat === 'png' ? 'png' : 'jpeg'
      const images = await engine().pageImages(doc.id, { pages, dpi: Number(v.dpi), format, quality: 85 })
      const texts = await Promise.all(pages.map((i) => engine().getPageText(doc.id, i)))
      const slides = pages.map((i) => ({ data: images[i], format, width: doc.info.pages[i].width, height: doc.info.pages[i].height, text: texts[i] }) as const)
      saveBytes(`${baseName(doc)}.pptx`, buildPptx(slides, doc.info.meta.title || baseName(doc)), 'application/vnd.openxmlformats-officedocument.presentationml.presentation')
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

/** Максимальная доля закраски пустой страницы для каждой чувствительности. */
export const BLANK_THRESHOLD: Record<string, number> = { strict: 0.0005, normal: 0.002, loose: 0.006 }

/** Выравниваем страницы с обнаруженными строками и наклоном не меньше minAngle градусов. */
export const MIN_SKEW_CONFIDENCE = 0.1
export function deskewItems(found: ({ page: number } & SkewEstimate)[], minAngle: number): DeskewItem[] {
  return found.filter((f) => f.confidence >= MIN_SKEW_CONFIDENCE && Math.abs(f.angle) >= minAngle).map(({ page, angle }) => ({ page, angle }))
}

const degrees = (skew: number) => `${skew < 0 ? '−' : ''}${Math.abs(skew).toFixed(2)}`

export const dialogById = (id: string) => dialogs.find((d) => d.id === id)

/** Запускает инструмент диалога для активного документа. */
export function runDialog(spec: DialogSpec, v: Values, doc: OpenDoc, progress: Progress = () => {}): Promise<void | string | Report> {
  if (spec.run) return spec.run(v, doc, progress)
  return store().apply(spec.op!(v, doc))
}
