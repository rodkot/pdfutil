/**
 * Инспектор структуры PDF показывает шрифты, поля, изображения, свойства и исходные объекты. Модуль
 * mupdf передаётся параметром для работы в воркере и тестах Node.js.
 */
import type * as M from 'mupdf'
import type { Box } from '../engine/types'

// ---------------------------------------------------------------------------------------
// Типы, общие с интерфейсом.

export interface FontInfo {
  /** Номер объекта словаря шрифта или null для непосредственного объекта. */
  ref: number | null
  name: string
  /** Имя без префикса подмножества. */
  baseName: string
  subset: boolean
  /** Подтип словаря шрифта, например TrueType или Type0 (CIDFontType2). */
  type: string
  embedded: boolean
  /** Формат программы шрифта, если она встроена. */
  program?: 'Type 1' | 'TrueType' | 'CFF' | 'CFF (CID)' | 'OpenType' | 'Type 3'
  programRef?: number
  programSize?: number
  encoding: string
  toUnicode: boolean
  cidSystemInfo?: string
  standard14: boolean
  flags: string[]
  /** Индексы страниц с шрифтом в содержимом или объектах Form XObject, начиная с нуля. */
  pages: number[]
  /** Шрифт присутствует в ресурсах по умолчанию AcroForm и доступен полям формы. */
  forms: boolean
  warnings: FontWarning[]
}

export type FontWarning = 'notEmbedded' | 'noToUnicode'

export type FieldKind = 'text' | 'checkbox' | 'radio' | 'button' | 'combo' | 'list' | 'signature' | 'unknown'

export interface FieldWidget {
  page: number
  /** Границы в экранных координатах отрисованной страницы. */
  box: Box
  /** Состояние отображения флажка или переключателя — Off, Yes, экспортируемое значение и другие. */
  state?: string
  ref: number | null
}

export interface FieldInfo {
  ref: number | null
  name: string
  kind: FieldKind
  value: string
  defaultValue: string
  flags: string[]
  flagsRaw: number
  maxLen?: number
  /** Параметры строки оформления по умолчанию DA. Имя baseFont находим через /DR формы. */
  font?: { resource: string; baseFont?: string; size: number; color?: string }
  /** В DA указан шрифт, отсутствующий в /DR формы. Просмотрщики подставят другой. */
  fontMissing: boolean
  /** Фактические шрифты текущего потока оформления. */
  appearanceFonts: string[]
  align: 'left' | 'center' | 'right'
  options?: { label: string; value: string }[]
  tooltip?: string
  exportName?: string
  /** Сценарии событий ввода, форматирования, проверки и вычисления. */
  actions: { event: string; script: string }[]
  widgets: FieldWidget[]
}

export interface ImageInfo {
  ref: number | null
  width: number
  height: number
  bitsPerComponent: number
  colorSpace: string
  filters: string[]
  size: number
  mask: boolean
  softMask: boolean
  pages: number[]
}

export interface PageSummary {
  index: number
  label: string
  /** Размер в миллиметрах с учётом поворота. */
  widthMm: number
  heightMm: number
  rotation: number
  cropped: boolean
  annotations: Record<string, number>
}

export interface DocInfo {
  version: string
  objects: number
  pages: PageSummary[]
  encryption: string
  permissions: Record<string, boolean>
  linearized: boolean
  repaired: boolean
  tagged: boolean
  language: string | null
  pdfa: string | null
  xmp: boolean
  info: Record<string, string>
  pageLayout?: string
  pageMode?: string
  layers: { name: string; visible: boolean }[]
  attachments: { name: string; description: string; size: number | null; ref: number | null }[]
  javascript: { name: string; script: string }[]
}

export type ObjKind = 'dict' | 'array' | 'stream' | 'name' | 'string' | 'number' | 'boolean' | 'null' | 'ref'

export interface ObjEntry {
  key: string | number
  kind: ObjKind
  summary: string
  /** Цель косвенной ссылки для перехода. */
  ref?: number
  expandable: boolean
}

export interface ObjNode {
  ref: number | null
  path: (string | number)[]
  kind: ObjKind
  summary: string
  entries: ObjEntry[]
  stream?: { rawLength: number; length: number; filters: string[]; text: string | null }
}

// ---------------------------------------------------------------------------------------
// Вспомогательные функции для PDFObject.

const STANDARD_14 = new Set([
  'Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique', 'Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique',
  'Helvetica-BoldOblique', 'Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic', 'Symbol', 'ZapfDingbats',
])
// Распространённые псевдонимы стандартных шрифтов в просмотрщиках.
const STANDARD_ALIASES = /^(Arial|ArialMT|Arial,Bold|Arial-BoldMT|TimesNewRoman|TimesNewRomanPSMT|CourierNew|CourierNewPSMT)$/

/**
 * Учитываем null и сохраняем исходную ссылку. MuPDF сам разрешает ссылки при чтении свойств, а
 * распознать и прочитать поток можно только через ссылку.
 */
const obj = (o: M.PDFObject | undefined | null): M.PDFObject | null => (!o || o.isNull() ? null : o)
const refOf = (o: M.PDFObject | null | undefined) => (o && o.isIndirect() ? o.asIndirect() : null)
const nameOf = (o: M.PDFObject | null) => (o && o.isName() ? o.asName() : '')
const str = (o: M.PDFObject | null) => (!o ? '' : o.isString() ? o.asString() : o.isName() ? o.asName() : o.isNumber() ? String(o.asNumber()) : '')
const num = (o: M.PDFObject | null) => (o && o.isNumber() ? o.asNumber() : undefined)

function entries(o: M.PDFObject | null): [string | number, M.PDFObject][] {
  const out: [string | number, M.PDFObject][] = []
  o?.forEach((v, k) => out.push([k, v]))
  return out
}

function nameList(o: M.PDFObject | null): string[] {
  if (!o) return []
  if (o.isName()) return [o.asName()]
  if (o.isArray()) return entries(o).map(([, v]) => nameOf(obj(v))).filter(Boolean)
  return []
}

function streamLength(o: M.PDFObject): number {
  const buf = o.readRawStream()
  const n = buf.getLength()
  buf.destroy()
  return n
}

const colorHex = (vals: number[]) => {
  const to = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')
  if (vals.length === 1) return `#${to(vals[0]).repeat(3)}`
  if (vals.length === 3) return `#${vals.map(to).join('')}`
  if (vals.length === 4) {
    const [c, m, y, k] = vals
    return `#${[(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)].map(to).join('')}`
  }
  return undefined
}

/** Разбирает строку оформления по умолчанию, например «/Helv 11 Tf 0 0 0.6 rg». */
export function parseDA(da: string): { resource: string; size: number; color?: string } | null {
  const tf = /\/([^\s/]+)\s+([\d.]+)\s+Tf/.exec(da)
  if (!tf) return null
  const color = /((?:[\d.]+\s+){1,4})(g|rg|k)\b/.exec(da.slice(tf.index + tf[0].length)) ?? /((?:[\d.]+\s+){1,4})(g|rg|k)\b/.exec(da)
  const vals = color ? color[1].trim().split(/\s+/).map(Number) : []
  return { resource: tf[1], size: Number(tf[2]), color: color ? colorHex(vals) : undefined }
}

// ---------------------------------------------------------------------------------------
// Обход ресурсов страниц и вложенных объектов Form XObject.

function walkResources(doc: M.PDFDocument, visit: (res: M.PDFObject, page: number, fromAnnot: boolean) => void) {
  const n = doc.countPages()
  for (let i = 0; i < n; i++) {
    const seen = new Set<number>()
    const recurse = (res: M.PDFObject | null, fromAnnot = false) => {
      if (!res) return
      visit(res, i, fromAnnot)
      for (const [, x] of entries(obj(res.get('XObject')))) {
        const r = refOf(x)
        if (r !== null) {
          if (seen.has(r)) continue
          seen.add(r)
        }
        const xo = obj(x)
        if (xo && nameOf(obj(xo.get('Subtype'))) === 'Form') recurse(obj(xo.get('Resources')), fromAnnot)
      }
    }
    const page = doc.findPage(i)
    recurse(obj(page.getInheritable('Resources')))
    // Потоки оформления аннотаций, включая поля и штампы, имеют собственные ресурсы.
    for (const [, a] of entries(obj(page.get('Annots')))) {
      const ap = obj(obj(a)?.get('AP') ?? null)
      for (const [, state] of entries(ap)) {
        const s = obj(state)
        if (!s) continue
        if (s.isStream()) recurse(obj(s.get('Resources')), true)
        else for (const [, sub] of entries(s)) recurse(obj(obj(sub)?.get('Resources') ?? null), true)
      }
    }
  }
}

// ---------------------------------------------------------------------------------------
// Шрифты.

const FONT_FLAGS: [number, string][] = [
  [1, 'FixedPitch'], [2, 'Serif'], [3, 'Symbolic'], [4, 'Script'], [6, 'Nonsymbolic'], [7, 'Italic'], [17, 'AllCap'], [18, 'SmallCap'], [19, 'ForceBold'],
]

function describeFont(font: M.PDFObject, ref: number | null): FontInfo {
  const subtype = nameOf(obj(font.get('Subtype')))
  const name = nameOf(obj(font.get('BaseFont'))) || nameOf(obj(font.get('Name'))) || '(unnamed)'
  const subset = /^[A-Z]{6}\+/.test(name)
  const baseName = name.replace(/^[A-Z]{6}\+/, '')
  let type = subtype
  let descriptor = obj(font.get('FontDescriptor'))
  let cidSystemInfo: string | undefined
  if (subtype === 'Type0') {
    const desc = obj(obj(font.get('DescendantFonts'))?.get(0) ?? null)
    if (desc) {
      type = `Type0 (${nameOf(obj(desc.get('Subtype')))})`
      descriptor = obj(desc.get('FontDescriptor'))
      const si = obj(desc.get('CIDSystemInfo'))
      if (si) cidSystemInfo = `${str(obj(si.get('Registry')))}-${str(obj(si.get('Ordering')))}-${num(obj(si.get('Supplement'))) ?? 0}`
    }
  }

  let program: FontInfo['program']
  let programRef: number | undefined
  let programSize: number | undefined
  if (subtype === 'Type3') {
    program = 'Type 3' // Глифы рисуются процедурами внутри PDF.
  } else if (descriptor) {
    for (const [key, fmt] of [['FontFile', 'Type 1'], ['FontFile2', 'TrueType'], ['FontFile3', '']] as const) {
      const raw = descriptor.get(key)
      const f = obj(raw)
      if (!f) continue
      programRef = refOf(raw) ?? undefined
      programSize = streamLength(f)
      if (fmt) program = fmt
      else {
        const sub = nameOf(obj(f.get('Subtype')))
        program = sub === 'OpenType' ? 'OpenType' : sub === 'CIDFontType0C' ? 'CFF (CID)' : 'CFF'
      }
      break
    }
  }
  const embedded = !!program
  const flagsRaw = num(obj(descriptor?.get('Flags') ?? null)) ?? 0
  const flags = FONT_FLAGS.filter(([bit]) => flagsRaw & (1 << (bit - 1))).map(([, f]) => f)

  const encObj = obj(font.get('Encoding'))
  let encoding = encObj?.isName() ? encObj.asName() : ''
  if (encObj?.isDictionary()) {
    const base = nameOf(obj(encObj.get('BaseEncoding')))
    encoding = `${base || 'builtin'}${encObj.get('Differences').isNull() ? '' : ' + Differences'}`
  }
  if (!encoding) encoding = subtype === 'TrueType' || subtype === 'Type1' ? 'builtin' : '—'
  const toUnicode = !font.get('ToUnicode').isNull()
  const standard14 = !embedded && (STANDARD_14.has(baseName) || STANDARD_ALIASES.test(baseName))

  const warnings: FontWarning[] = []
  if (!embedded && !standard14) warnings.push('notEmbedded')
  // Без ToUnicode копирование и поиск работают только для простых шрифтов со стандартной кодировкой.
  const standardEncoding = /^(WinAnsiEncoding|MacRomanEncoding|StandardEncoding|PDFDocEncoding)$/.test(encoding.split(' ')[0])
  if (!toUnicode && (subtype === 'Type0' || subtype === 'Type3' || (!standardEncoding && !standard14))) warnings.push('noToUnicode')

  return { ref, name, baseName, subset, type, embedded, program, programRef, programSize, encoding, toUnicode, cidSystemInfo, standard14, flags, pages: [], forms: false, warnings }
}

export function listFonts(doc: M.PDFDocument): FontInfo[] {
  const byKey = new Map<string, FontInfo>()
  const add = (raw: M.PDFObject, page: number | null, fromAnnot = false) => {
    const f = obj(raw)
    if (!f || !f.isDictionary()) return
    const ref = refOf(raw)
    const key = ref !== null ? `r${ref}` : `d${nameOf(obj(f.get('BaseFont')))}`
    let info = byKey.get(key)
    if (!info) byKey.set(key, (info = describeFont(f, ref)))
    if (page === null || fromAnnot) info.forms = true
    if (page !== null && !info.pages.includes(page)) info.pages.push(page)
  }
  walkResources(doc, (res, page, fromAnnot) => {
    for (const [, f] of entries(obj(res.get('Font')))) add(f, page, fromAnnot)
  })
  const dr = obj(obj(doc.getTrailer().get('Root', 'AcroForm'))?.get('DR') ?? null)
  for (const [, f] of entries(obj(dr?.get('Font') ?? null))) add(f, null)
  return [...byKey.values()].sort((a, b) => (a.pages[0] ?? 1e9) - (b.pages[0] ?? 1e9) || a.baseName.localeCompare(b.baseName))
}

/** Декодированная программа шрифта для скачивания с расширением по формату. */
export function fontProgram(doc: M.PDFDocument, programRef: number): { data: Uint8Array; ext: string } {
  const stream = doc.newIndirect(programRef)
  const sub = nameOf(obj(stream.get('Subtype')))
  const buf = stream.readStream()
  const data = buf.asUint8Array().slice()
  buf.destroy()
  const ext = sub === 'OpenType' ? 'otf' : sub.startsWith('Type1C') || sub === 'CIDFontType0C' ? 'cff' : !stream.get('Length2').isNull() ? 'pfa' : 'ttf'
  return { data, ext }
}

/**
 * Восстанавливаем пары глифов и кодов символов CID-шрифта по ToUnicode. Средства на основе iText и
 * OpenPDF, включая JasperReports, встраивают подмножества TrueType без cmap, name, OS/2 и post. По
 * этим парам можно восстановить cmap. Поддерживаем кодировки Identity (код равен CID) и поток
 * CIDToGIDMap. Возвращаем null для шрифтов вне Type0, при отсутствии ToUnicode или одиночных
 * соответствий.
 */
export function fontGlyphUnicode(doc: M.PDFDocument, fontRef: number): [number, number][] | null {
  const font = doc.newIndirect(fontRef)
  if (nameOf(obj(font.get('Subtype'))) !== 'Type0' || !/^Identity-[HV]$/.test(nameOf(obj(font.get('Encoding'))))) return null
  const toUnicode = obj(font.get('ToUnicode'))
  if (!toUnicode?.isStream()) return null
  const codes = parseToUnicode(new TextDecoder('latin1').decode(streamBytesOf(toUnicode)))
  if (!codes.size) return null
  const descendant = obj(obj(font.get('DescendantFonts'))?.get(0) ?? null)
  const cidToGid = obj(descendant?.get('CIDToGIDMap') ?? null)
  let gidOf = (cid: number) => cid
  if (cidToGid?.isStream()) {
    const table = streamBytesOf(cidToGid)
    gidOf = (cid) => (2 * cid + 1 < table.length ? (table[2 * cid] << 8) | table[2 * cid + 1] : 0)
  }
  const out = new Map<number, number>()
  for (const [cid, cp] of codes) {
    const gid = gidOf(cid)
    if (gid > 0 && !out.has(gid)) out.set(gid, cp)
  }
  return out.size ? [...out].sort((a, b) => a[0] - b[0]) : null
}

/**
 * Из bfchar и bfrange таблицы ToUnicode извлекаем соответствия кодов символам. Лигатуры из нескольких
 * кодовых точек пропускаем, так как cmap хранит одиночные значения.
 */
export function parseToUnicode(text: string): Map<number, number> {
  const out = new Map<number, number>()
  const hexOf = (token: string) => token.slice(1, -1).replace(/\s+/g, '')
  const codePoint = (hex: string): number | null => {
    const units: number[] = []
    if (hex.length === 2) units.push(parseInt(hex, 16))
    else for (let i = 0; i + 4 <= hex.length; i += 4) units.push(parseInt(hex.slice(i, i + 4), 16))
    const points = [...String.fromCharCode(...units)]
    return points.length === 1 ? points[0].codePointAt(0)! : null
  }
  const tokens = text.match(/<[0-9A-Fa-f\s]*>|\[|\]|begin(?:bfchar|bfrange)|end(?:bfchar|bfrange)/g) ?? []
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === 'beginbfchar') {
      while (tokens[i + 1]?.startsWith('<') && tokens[i + 2]?.startsWith('<')) {
        const cp = codePoint(hexOf(tokens[i + 2]))
        if (cp !== null) out.set(parseInt(hexOf(tokens[i + 1]), 16), cp)
        i += 2
      }
    } else if (tokens[i] === 'beginbfrange') {
      while (tokens[i + 1]?.startsWith('<') && tokens[i + 2]?.startsWith('<')) {
        const lo = parseInt(hexOf(tokens[i + 1]), 16)
        const hi = Math.min(parseInt(hexOf(tokens[i + 2]), 16), lo + 0xffff)
        i += 2
        if (tokens[i + 1] === '[') {
          i++ // '['
          for (let code = lo; i + 1 < tokens.length && tokens[i + 1] !== ']'; code++) {
            i++
            if (code <= hi) {
              const cp = codePoint(hexOf(tokens[i]))
              if (cp !== null) out.set(code, cp)
            }
          }
          i++ // ']'
        } else if (tokens[i + 1]?.startsWith('<')) {
          const first = codePoint(hexOf(tokens[i + 1]))
          i++
          if (first !== null) for (let code = lo; code <= hi; code++) out.set(code, first + code - lo)
        } else break
      }
    }
  }
  return out
}

function streamBytesOf(o: M.PDFObject): Uint8Array {
  const b = o.readStream()
  const data = b.asUint8Array().slice()
  b.destroy()
  return data
}

// ---------------------------------------------------------------------------------------
// Поля формы.

const COMMON_FLAGS: [number, string][] = [[1, 'ReadOnly'], [2, 'Required'], [3, 'NoExport']]
const TEXT_FLAGS: [number, string][] = [[13, 'Multiline'], [14, 'Password'], [21, 'FileSelect'], [23, 'DoNotSpellCheck'], [24, 'DoNotScroll'], [25, 'Comb'], [26, 'RichText']]
const BUTTON_FLAGS: [number, string][] = [[15, 'NoToggleToOff'], [16, 'Radio'], [17, 'Pushbutton'], [26, 'RadiosInUnison']]
const CHOICE_FLAGS: [number, string][] = [[18, 'Combo'], [19, 'Edit'], [20, 'Sort'], [22, 'MultiSelect'], [23, 'DoNotSpellCheck'], [27, 'CommitOnSelChange']]

const decodeFlags = (ff: number, table: [number, string][]) => table.filter(([bit]) => ff & (1 << (bit - 1))).map(([, n]) => n)

const EVENTS: Record<string, string> = { K: 'keystroke', F: 'format', V: 'validate', C: 'calculate', E: 'enter', X: 'exit', D: 'down', U: 'up', Fo: 'focus', Bl: 'blur' }

function fieldKind(ft: string, ff: number): FieldKind {
  if (ft === 'Tx') return 'text'
  if (ft === 'Sig') return 'signature'
  if (ft === 'Ch') return ff & (1 << 17) ? 'combo' : 'list'
  if (ft === 'Btn') return ff & (1 << 16) ? 'button' : ff & (1 << 15) ? 'radio' : 'checkbox'
  return 'unknown'
}

function scriptOf(action: M.PDFObject | null): string {
  if (!action) return ''
  const js = obj(action.get('JS'))
  if (!js) return ''
  if (js.isStream()) {
    const b = js.readStream()
    const s = b.asString()
    b.destroy()
    return s
  }
  return str(js)
}

export function listFields(doc: M.PDFDocument): FieldInfo[] {
  const root = doc.getTrailer().get('Root')
  const form = obj(root.get('AcroForm'))
  if (!form) return []
  const formDA = str(obj(form.get('DA')))
  const drFonts = obj(obj(form.get('DR'))?.get('Font') ?? null)

  // Расположение каждого виджета на отрисованной странице.
  const widgetPos = new Map<number, { page: number; box: Box }>()
  for (let i = 0; i < doc.countPages(); i++) {
    const page = doc.loadPage(i)
    try {
      for (const w of page.getWidgets()) {
        const r = w.getObject().asIndirect()
        const [x0, y0, x1, y1] = w.getBounds()
        widgetPos.set(r, { page: i, box: [x0, y0, x1, y1] })
      }
    } finally {
      page.destroy()
    }
  }

  type Inherited = { name: string; ft: string; ff: number; v: M.PDFObject | null; dv: M.PDFObject | null; da: string; q: number; maxLen?: number; opt: M.PDFObject | null }
  const fields: FieldInfo[] = []
  const seen = new Set<number>()

  const visit = (raw: M.PDFObject, parent: Inherited) => {
    const node = obj(raw)
    const ref = refOf(raw)
    if (!node || (ref !== null && seen.has(ref))) return
    if (ref !== null) seen.add(ref)
    const t = str(obj(node.get('T')))
    const here: Inherited = {
      name: t ? (parent.name ? `${parent.name}.${t}` : t) : parent.name,
      ft: nameOf(obj(node.get('FT'))) || parent.ft,
      ff: num(obj(node.get('Ff'))) ?? parent.ff,
      v: node.get('V').isNull() ? parent.v : obj(node.get('V')),
      dv: node.get('DV').isNull() ? parent.dv : obj(node.get('DV')),
      da: str(obj(node.get('DA'))) || parent.da,
      q: num(obj(node.get('Q'))) ?? parent.q,
      maxLen: num(obj(node.get('MaxLen'))) ?? parent.maxLen,
      opt: node.get('Opt').isNull() ? parent.opt : obj(node.get('Opt')),
    }
    const kids = entries(obj(node.get('Kids')))
    // Именованные дочерние элементы являются полями, безымянные — виджетами текущего поля.
    const childFields = kids.filter(([, k]) => !obj(k)?.get('T').isNull())
    if (childFields.length && childFields.length === kids.length) {
      for (const [, k] of kids) visit(k, here)
      return
    }
    const widgetRefs = kids.length ? kids.map(([, k]) => k) : [raw]
    const widgets: FieldWidget[] = []
    for (const w of widgetRefs) {
      const r = refOf(w)
      const pos = r !== null ? widgetPos.get(r) : undefined
      if (!pos) continue
      const as = obj(obj(w)?.get('AS') ?? null)
      widgets.push({ ...pos, ref: r, state: as ? str(as) : undefined })
    }
    const da = parseDA(here.da)
    const ff = here.ff
    const kind = fieldKind(here.ft, ff)
    const options = here.opt
      ? entries(here.opt).map(([, o]) => {
          const it = obj(o)
          if (it?.isArray()) return { value: str(obj(it.get(0))), label: str(obj(it.get(1))) }
          return { value: str(it), label: str(it) }
        })
      : undefined
    const actions: FieldInfo['actions'] = []
    const aa = obj(node.get('AA'))
    for (const [ev, a] of entries(aa)) {
      const script = scriptOf(obj(a))
      if (script) actions.push({ event: EVENTS[String(ev)] ?? String(ev), script })
    }
    const valueOf = (v: M.PDFObject | null) => (!v ? '' : v.isArray() ? entries(v).map(([, x]) => str(obj(x))).join(', ') : str(v))
    const flagTable = kind === 'text' ? TEXT_FLAGS : kind === 'combo' || kind === 'list' ? CHOICE_FLAGS : kind === 'signature' ? [] : BUTTON_FLAGS
    const baseFont = da ? nameOf(obj(obj(drFonts?.get(da.resource) ?? null)?.get('BaseFont') ?? null)) || undefined : undefined
    // Фактические шрифты обычного оформления во всех состояниях.
    const appearanceFonts = new Set<string>()
    for (const w of widgetRefs) {
      const n = obj(obj(w.get('AP'))?.get('N') ?? null)
      const streams = n && !n.isStream() ? entries(n).map(([, v]) => v) : n ? [n] : []
      for (const st of streams) for (const [, f] of entries(obj(obj(st.get('Resources'))?.get('Font') ?? null))) {
        const bf = nameOf(obj(f.get('BaseFont')))
        if (bf) appearanceFonts.add(bf)
      }
    }
    fields.push({
      ref,
      name: here.name,
      kind,
      value: valueOf(here.v),
      defaultValue: valueOf(here.dv),
      flags: [...decodeFlags(ff, COMMON_FLAGS), ...decodeFlags(ff, flagTable)],
      flagsRaw: ff,
      maxLen: here.maxLen,
      font: da ? { resource: da.resource, baseFont, size: da.size, color: da.color } : undefined,
      fontMissing: !!da && !baseFont,
      appearanceFonts: [...appearanceFonts],
      align: here.q === 1 ? 'center' : here.q === 2 ? 'right' : 'left',
      options,
      tooltip: str(obj(node.get('TU'))) || undefined,
      exportName: str(obj(node.get('TM'))) || undefined,
      actions,
      widgets,
    })
  }

  const top: Inherited = { name: '', ft: '', ff: 0, v: null, dv: null, da: formDA, q: num(obj(form.get('Q'))) ?? 0, opt: null }
  for (const [, f] of entries(obj(form.get('Fields')))) visit(f, top)
  return fields
}

// ---------------------------------------------------------------------------------------
// Изображения.

export function listImages(doc: M.PDFDocument): ImageInfo[] {
  const byKey = new Map<string, ImageInfo>()
  walkResources(doc, (res, page) => {
    for (const [name, raw] of entries(obj(res.get('XObject')))) {
      const x = obj(raw)
      if (!x || nameOf(obj(x.get('Subtype'))) !== 'Image') continue
      const ref = refOf(raw)
      const key = ref !== null ? `r${ref}` : `p${page}:${name}`
      let info = byKey.get(key)
      if (!info) {
        const cs = obj(x.get('ColorSpace'))
        let colorSpace = cs?.isName() ? cs.asName() : cs?.isArray() ? nameOf(obj(cs.get(0))) : ''
        if (colorSpace === 'ICCBased') colorSpace = `ICCBased (${num(obj(obj(cs!.get(1))?.get('N') ?? null)) ?? '?'})`
        const isMask = x.get('ImageMask').isBoolean() && x.get('ImageMask').asBoolean()
        info = {
          ref,
          width: num(obj(x.get('Width'))) ?? 0,
          height: num(obj(x.get('Height'))) ?? 0,
          bitsPerComponent: num(obj(x.get('BitsPerComponent'))) ?? (isMask ? 1 : 0),
          colorSpace: colorSpace || (isMask ? 'mask' : '—'),
          filters: nameList(obj(x.get('Filter'))),
          size: streamLength(x),
          mask: isMask || !x.get('Mask').isNull(),
          softMask: !x.get('SMask').isNull(),
          pages: [],
        }
        byKey.set(key, info)
      }
      if (!info.pages.includes(page)) info.pages.push(page)
    }
  })
  return [...byKey.values()]
}

// ---------------------------------------------------------------------------------------
// Свойства документа.

const PERMISSIONS = ['print', 'copy', 'edit', 'annotate', 'form', 'accessibility', 'assemble', 'print-hq'] as const

export function docInfo(doc: M.PDFDocument): DocInfo {
  const trailer = doc.getTrailer()
  const root = obj(trailer.get('Root'))!
  const m = (k: string) => doc.getMetaData(k) || ''
  const info: Record<string, string> = {}
  for (const [k, v] of entries(obj(trailer.get('Info')))) {
    const s = str(obj(v))
    if (s) info[String(k)] = s
  }

  // Признак соответствия PDF/A хранится только в метаданных XMP.
  let xmpText = ''
  const meta = obj(root.get('Metadata'))
  if (meta?.isStream()) {
    const b = meta.readStream()
    xmpText = b.asString()
    b.destroy()
  }
  const part = /pdfaid:part(?:="|>)(\d)/.exec(xmpText)?.[1]
  const conf = /pdfaid:conformance(?:="|>)([A-Za-z])/.exec(xmpText)?.[1]

  // В линеаризованном файле первый объект содержит словарь /Linearized.
  let linearized = false
  for (let i = 1; i < Math.min(doc.countObjects(), 8) && !linearized; i++) {
    try {
      const o = doc.newIndirect(i)
      linearized = o.isDictionary() && !o.get('Linearized').isNull()
    } catch {
      // Свободный или повреждённый объект
    }
  }

  const pages: PageSummary[] = []
  for (let i = 0; i < doc.countPages(); i++) {
    const page = doc.loadPage(i)
    try {
      const [x0, y0, x1, y1] = page.getBounds()
      const po = page.getObject()
      const annotations: Record<string, number> = {}
      for (const [, a] of entries(obj(po.get('Annots')))) {
        const t = nameOf(obj(obj(a)?.get('Subtype') ?? null)) || '?'
        annotations[t] = (annotations[t] ?? 0) + 1
      }
      const media = po.getInheritable('MediaBox')
      const crop = po.getInheritable('CropBox')
      pages.push({
        index: i,
        label: page.getLabel() || String(i + 1),
        widthMm: Math.round(((x1 - x0) / 72) * 25.4 * 10) / 10,
        heightMm: Math.round(((y1 - y0) / 72) * 25.4 * 10) / 10,
        rotation: po.getInheritable('Rotate').asNumber() || 0,
        cropped: !crop.isNull() && crop.toString() !== media.toString(),
        annotations,
      })
    } finally {
      page.destroy()
    }
  }

  const layers: DocInfo['layers'] = []
  for (let i = 0; i < doc.countLayers(); i++) layers.push({ name: doc.getLayerName(i), visible: doc.isLayerVisible(i) })

  // Деревья имён необязательны. При их отсутствии MuPDF выдаёт исключение.
  const tree = (fn: () => Record<string, M.PDFObject>) => {
    try {
      return fn()
    } catch {
      return {}
    }
  }
  const attachments: DocInfo['attachments'] = Object.entries(tree(() => doc.getEmbeddedFiles())).map(([name, spec]) => {
    const s = obj(spec)
    const ef = obj(obj(s?.get('EF') ?? null)?.get('F') ?? null)
    const size = num(obj(obj(ef?.get('Params') ?? null)?.get('Size') ?? null)) ?? (ef ? streamLength(ef) : null)
    return { name, description: str(obj(s?.get('Desc') ?? null)), size, ref: refOf(obj(s?.get('EF') ?? null)?.get('F')) }
  })

  const javascript: DocInfo['javascript'] = Object.entries(tree(() => doc.loadNameTree('JavaScript'))).map(([name, action]) => ({ name, script: scriptOf(obj(action)) }))
  const open = obj(root.get('OpenAction'))
  if (open?.isDictionary() && nameOf(obj(open.get('S'))) === 'JavaScript') javascript.push({ name: 'OpenAction', script: scriptOf(open) })

  const markInfo = obj(root.get('MarkInfo'))
  const marked = markInfo ? markInfo.get('Marked').isBoolean() && markInfo.get('Marked').asBoolean() : false
  const v = doc.getVersion()
  return {
    version: `${Math.floor(v / 10)}.${v % 10}`,
    objects: doc.countObjects() - 1,
    pages,
    encryption: m('encryption') || 'None',
    permissions: Object.fromEntries(PERMISSIONS.map((p) => [p, doc.hasPermission(p)])),
    linearized,
    repaired: doc.wasRepaired(),
    tagged: marked && !root.get('StructTreeRoot').isNull(),
    language: doc.getLanguage(),
    pdfa: part ? `${part}${(conf ?? '').toUpperCase()}` : null,
    xmp: !!xmpText,
    info,
    pageLayout: nameOf(obj(root.get('PageLayout'))) || undefined,
    pageMode: nameOf(obj(root.get('PageMode'))) || undefined,
    layers,
    attachments,
    javascript,
  }
}

// ---------------------------------------------------------------------------------------
// Просмотр исходных объектов PDF.

function kindOf(o: M.PDFObject, target = false): ObjKind {
  if (!target && o.isIndirect()) return 'ref'
  if (o.isStream()) return 'stream'
  if (o.isDictionary()) return 'dict'
  if (o.isArray()) return 'array'
  if (o.isName()) return 'name'
  if (o.isString()) return 'string'
  if (o.isNumber()) return 'number'
  if (o.isBoolean()) return 'boolean'
  return 'null'
}

const clip = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n)}…` : s)

function summarize(o: M.PDFObject, target = false): string {
  if (!target && o.isIndirect()) {
    const type = o.isDictionary() ? nameOf(obj(o.get('Type'))) || nameOf(obj(o.get('Subtype'))) : ''
    return `${o.asIndirect()} 0 R${type ? `  /${type}` : ''}${o.isStream() ? '  stream' : ''}`
  }
  if (o.isStream() || o.isDictionary()) {
    const type = nameOf(obj(o.get('Type'))) || nameOf(obj(o.get('Subtype')))
    return `<< ${o.length} >>${type ? ` /${type}` : ''}`
  }
  if (o.isArray()) {
    if (o.length <= 8 && entries(o).every(([, v]) => v.isNumber() || v.isName())) return `[${entries(o).map(([, v]) => (v.isName() ? `/${v.asName()}` : String(round(v.asNumber())))).join(' ')}]`
    return `[ ${o.length} ]`
  }
  if (o.isName()) return `/${o.asName()}`
  if (o.isString()) return `(${clip(o.asString())})`
  if (o.isNumber()) return String(round(o.asNumber()))
  if (o.isBoolean()) return String(o.asBoolean())
  return 'null'
}

const round = (n: number) => Math.round(n * 1000) / 1000

/** Предпросмотр текстовых потоков содержимого, метаданных XMP и сценариев. */
function streamText(o: M.PDFObject): string | null {
  const b = o.readStream()
  try {
    const bytes = b.asUint8Array()
    const sample = bytes.subarray(0, 4096)
    let printable = 0
    for (const c of sample) if (c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127) || c >= 160) printable++
    if (sample.length && printable / sample.length < 0.9) return null
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 64 * 1024))
    return bytes.length > 64 * 1024 ? `${text}\n…` : text
  } finally {
    b.destroy()
  }
}

/** Описывает объект после прохода по path от указанного в start номера объекта или трейлера. */
export function inspectObject(doc: M.PDFDocument, start: number | 'trailer', path: (string | number)[] = []): ObjNode {
  let o = start === 'trailer' ? doc.getTrailer() : doc.newIndirect(start)
  for (const key of path) o = o.get(key)
  const node: ObjNode = { ref: start === 'trailer' ? null : start, path, kind: kindOf(o, true), summary: summarize(o, true), entries: [] }
  if (o.isDictionary() || o.isArray()) {
    node.entries = entries(o).map(([key, v]) => ({
      key,
      kind: kindOf(v),
      summary: summarize(v),
      ref: v.isIndirect() ? v.asIndirect() : undefined,
      expandable: v.isIndirect() || v.isDictionary() || v.isArray(),
    }))
  }
  if (o.isStream()) {
    const raw = streamLength(o)
    const b = o.readStream()
    const length = b.getLength()
    b.destroy()
    node.stream = { rawLength: raw, length, filters: nameList(obj(o.get('Filter'))), text: streamText(o) }
  }
  return node
}

/** Байты потока для скачивания в исходном или декодированном виде. */
export function streamBytes(doc: M.PDFDocument, ref: number, raw = false): Uint8Array {
  const o = doc.newIndirect(ref)
  const b = raw ? o.readRawStream() : o.readStream()
  const data = b.asUint8Array().slice()
  b.destroy()
  return data
}
