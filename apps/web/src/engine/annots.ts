/**
 * Аннотации и поля поверх mupdf.js. Координаты страницы учитывают поворот, начало находится слева
 * вверху, как у текста, поиска и отрисовки. Для воспроизведения правок используем стабильный
 * идентификатор /NM, который присваиваем всем новым аннотациям. При его отсутствии берём # и номер
 * объекта, поскольку повтор создаёт те же объекты.
 */
import type * as M from 'mupdf'
import type { Box } from './types'

export type Rgb = [number, number, number]
export type Point = [number, number]
export type Quad = [number, number, number, number, number, number, number, number]

export type MarkupKind = 'highlight' | 'underline' | 'strikeout' | 'squiggly'
export type AnnotKind = MarkupKind | 'note' | 'freetext' | 'square' | 'circle' | 'line' | 'arrow' | 'ink' | 'stamp' | 'redact'

export interface AnnotStyle {
  color?: Rgb
  /** Заливка прямоугольников и кругов. Значение null отключает заливку. */
  fill?: Rgb | null
  opacity?: number
  width?: number
  fontSize?: number
}

export interface AnnotSpec extends AnnotStyle {
  id: string
  kind: AnnotKind
  rect?: Box
  quads?: Quad[]
  ink?: Point[][]
  line?: [Point, Point]
  contents?: string
  author?: string
  /** Текст штампа, например «Approved». */
  stamp?: string
  /** Идентификатор аннотации, на которую отвечает заметка Text с ключом /IRT. */
  replyTo?: string
}

export interface AnnotPatch extends AnnotStyle {
  rect?: Box
  /** Сдвигаем рамку, четырёхугольники, рукописные штрихи и линию на указанное расстояние. */
  move?: Point
  contents?: string
  author?: string
}

export interface AnnotInfo {
  id: string
  page: number
  type: string
  kind: AnnotKind | null
  bounds: Box
  rect: Box | null
  contents: string
  author: string
  modified: string | null
  color: Rgb | null
  fill: Rgb | null
  opacity: number
  width: number
  fontSize: number | null
  /** Текст под выделением, подчёркиванием или зачёркиванием. */
  markedText: string
  replyTo: string | null
  /** Аннотации с прямоугольной рамкой меняют размер, остальные можно только перемещать. */
  resizable: boolean
}

export type FieldKind = 'text' | 'checkbox' | 'radio' | 'button' | 'combo' | 'list' | 'signature'

export interface WidgetInfo {
  name: string
  kind: FieldKind
  box: Box
  value: string
  /** Значение конкретного флажка или переключателя. */
  onState?: string
  options?: string[]
  maxLen?: number
  multiline: boolean
  password: boolean
  readOnly: boolean
  required: boolean
  comb: boolean
  fontSize: number
  tooltip?: string
}

const TYPE_OF: Record<AnnotKind, M.PDFAnnotationType> = {
  highlight: 'Highlight', underline: 'Underline', strikeout: 'StrikeOut', squiggly: 'Squiggly', note: 'Text',
  freetext: 'FreeText', square: 'Square', circle: 'Circle', line: 'Line', arrow: 'Line', ink: 'Ink', stamp: 'Stamp', redact: 'Redact',
}

const KIND_OF: Partial<Record<string, AnnotKind>> = {
  Highlight: 'highlight', Underline: 'underline', StrikeOut: 'strikeout', Squiggly: 'squiggly', Text: 'note',
  FreeText: 'freetext', Square: 'square', Circle: 'circle', Line: 'line', Ink: 'ink', Stamp: 'stamp', Redact: 'redact',
}

// ---------------------------------------------------------------------------------------
// Адресация аннотаций.

export function annotId(a: M.PDFAnnotation): string {
  const nm = a.getObject().get('NM')
  if (nm.isString() && nm.asString()) return nm.asString()
  return `#${a.getObject().asIndirect()}`
}

export function findAnnot(page: M.PDFPage, id: string): M.PDFAnnotation {
  const hit = page.getAnnotations().find((a) => annotId(a) === id)
  if (!hit) throw new Error(`Annotation ${id} not found`)
  return hit
}

// ---------------------------------------------------------------------------------------
// Создание, изменение и удаление.

const shift = (b: Box, [dx, dy]: Point): Box => [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]

function applyStyle(a: M.PDFAnnotation, s: AnnotStyle) {
  if (s.color) a.setColor(s.color)
  if (s.fill !== undefined && a.hasInteriorColor()) a.setInteriorColor(s.fill ?? [])
  if (s.opacity !== undefined) a.setOpacity(s.opacity)
  if (s.width !== undefined && a.hasBorder()) a.setBorderWidth(s.width)
  if (s.fontSize !== undefined && a.getType() === 'FreeText') {
    const da = a.getDefaultAppearance()
    a.setDefaultAppearance(da.font || 'Helv', s.fontSize, (s.color ?? da.color ?? [0, 0, 0]) as M.AnnotColor)
  } else if (s.color && a.getType() === 'FreeText') {
    // Цвет текста FreeText хранится в описании внешнего вида по умолчанию. Ключ /C отвечает за рамку.
    const da = a.getDefaultAppearance()
    a.setDefaultAppearance(da.font || 'Helv', da.size || 12, s.color)
  }
}

export function createAnnot(doc: M.PDFDocument, page: M.PDFPage, spec: AnnotSpec): void {
  const a = page.createAnnotation(TYPE_OF[spec.kind])
  a.getObject().put('NM', doc.newString(spec.id))
  if (spec.author) a.setAuthor(spec.author)
  a.setModificationDate(new Date())
  switch (spec.kind) {
    case 'highlight':
    case 'underline':
    case 'strikeout':
    case 'squiggly':
      a.setQuadPoints(spec.quads ?? [])
      break
    case 'ink':
      a.setInkList(spec.ink ?? [])
      break
    case 'line':
    case 'arrow':
      a.setLine(...(spec.line ?? [[0, 0], [0, 0]]))
      if (spec.kind === 'arrow') a.setLineEndingStyles('None', 'OpenArrow')
      break
    case 'note':
      a.setRect(spec.rect ?? [0, 0, 20, 20])
      a.setIcon('Comment')
      break
    case 'freetext':
      a.setRect(spec.rect!)
      a.setDefaultAppearance('Helv', spec.fontSize ?? 12, spec.color ?? [0, 0, 0])
      break
    case 'stamp':
      a.setRect(spec.rect!)
      a.setIcon(spec.stamp ?? 'Approved')
      break
    case 'redact':
      // Отложенная метка удаления текста по четырёхугольникам или области целиком.
      if (spec.quads?.length) a.setQuadPoints(spec.quads)
      else a.setRect(spec.rect!)
      break
    default:
      a.setRect(spec.rect!)
  }
  if (spec.replyTo) {
    const parent = findAnnot(page, spec.replyTo)
    a.getObject().put('IRT', parent.getObject())
    a.getObject().put('RT', doc.newName('R'))
    a.setRect(parent.getBounds())
  }
  // Цвет текста FreeText задан выше строкой оформления, /C определяет рамку.
  applyStyle(a, spec.kind === 'freetext' ? { ...spec, color: undefined } : spec)
  if (spec.contents !== undefined) a.setContents(spec.contents)
  a.update()
}

export function updateAnnot(page: M.PDFPage, id: string, patch: AnnotPatch): void {
  const a = findAnnot(page, id)
  if (patch.rect && a.hasRect()) a.setRect(patch.rect)
  if (patch.move) {
    const d = patch.move
    if (a.hasRect()) a.setRect(shift(a.getRect(), d))
    if (a.hasQuadPoints()) a.setQuadPoints(a.getQuadPoints().map((q) => q.map((v, i) => v + d[i % 2]) as Quad))
    if (a.hasInkList()) a.setInkList(a.getInkList().map((s) => s.map(([x, y]) => [x + d[0], y + d[1]] as Point)))
    if (a.hasLine()) {
      const [p, q] = a.getLine()
      a.setLine([p[0] + d[0], p[1] + d[1]], [q[0] + d[0], q[1] + d[1]])
    }
    if (a.hasVertices()) a.setVertices(a.getVertices().map(([x, y]) => [x + d[0], y + d[1]] as Point))
  }
  applyStyle(a, patch)
  if (patch.contents !== undefined) a.setContents(patch.contents)
  if (patch.author !== undefined) a.setAuthor(patch.author)
  a.setModificationDate(new Date())
  a.update()
}

export function deleteAnnot(page: M.PDFPage, id: string): void {
  const a = findAnnot(page, id)
  // Ответы следуют за исходным комментарием.
  const ref = a.getObject().asIndirect()
  for (const r of page.getAnnotations()) {
    const irt = r.getObject().get('IRT')
    if (!irt.isNull() && irt.asIndirect() === ref) page.deleteAnnotation(r)
  }
  page.deleteAnnotation(a)
}

// ---------------------------------------------------------------------------------------
// Получение списка аннотаций.

const rgb = (c: M.AnnotColor | undefined | null): Rgb | null => {
  if (!c || !c.length) return null
  if (c.length === 1) return [c[0], c[0], c[0]]
  if (c.length === 3) return [c[0], c[1], c[2]]
  const [cc, m, y, k] = c as [number, number, number, number]
  return [(1 - cc) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]
}

function markedText(st: M.StructuredText, quads: Quad[]): string {
  return quads
    .map((q) => st.copy([q[0] + 0.5, (q[1] + q[5]) / 2], [q[2] - 0.5, (q[3] + q[7]) / 2]).trim())
    .filter(Boolean)
    .join(' ')
}

export function listAnnots(page: M.PDFPage, index: number): AnnotInfo[] {
  const out: AnnotInfo[] = []
  let st: M.StructuredText | null = null
  const byRef = new Map<number, string>()
  const annots = page.getAnnotations().filter((a) => a.getType() !== 'Popup' && a.getType() !== 'Widget')
  for (const a of annots) byRef.set(a.getObject().asIndirect(), annotId(a))
  try {
    for (const a of annots) {
      const type = a.getType()
      const kind = type === 'Line' ? (a.getLineEndingStyles().end !== 'None' || a.getLineEndingStyles().start !== 'None' ? 'arrow' : 'line') : (KIND_OF[type] ?? null)
      let text = ''
      if (a.hasQuadPoints()) {
        st ??= page.toStructuredText('preserve-whitespace')
        text = markedText(st, a.getQuadPoints() as Quad[])
      }
      const irt = a.getObject().get('IRT')
      let modified: string | null = null
      try {
        const d = a.getModificationDate()
        modified = d && !isNaN(d.getTime()) ? d.toISOString() : null
      } catch {
        // Дата изменения /M отсутствует.
      }
      const da = type === 'FreeText' ? a.getDefaultAppearance() : null
      out.push({
        id: annotId(a),
        page: index,
        type,
        kind,
        bounds: a.getBounds() as Box,
        rect: a.hasRect() ? (a.getRect() as Box) : null,
        contents: a.getContents(),
        author: a.hasAuthor() ? a.getAuthor() : '',
        modified,
        color: da ? rgb(da.color) : rgb(a.getColor()),
        fill: a.hasInteriorColor() ? rgb(a.getInteriorColor()) : null,
        opacity: a.getOpacity(),
        width: a.hasBorder() ? a.getBorderWidth() : 0,
        fontSize: da ? da.size : null,
        markedText: text,
        replyTo: irt.isNull() ? null : (byRef.get(irt.asIndirect()) ?? null),
        resizable: a.hasRect() && type !== 'Text',
      })
    }
  } finally {
    st?.destroy()
  }
  return out
}

/** Четырёхугольники текста между двумя точками для разметки выделения. */
export function textQuads(page: M.PDFPage, from: Point, to: Point): Quad[] {
  const st = page.toStructuredText('preserve-whitespace')
  try {
    return st.highlight(from, to) as Quad[]
  } finally {
    st.destroy()
  }
}

// ---------------------------------------------------------------------------------------
// Поля формы.

function onStateOf(w: M.PDFWidget): string | undefined {
  const n = w.getObject().get('AP', 'N')
  let state: string | undefined
  n.forEach((_v, k) => {
    if (k !== 'Off' && typeof k === 'string') state = k
  })
  return state
}

function widgetKind(w: M.PDFWidget): FieldKind {
  if (w.isPushButton()) return 'button'
  if (w.isCheckbox()) return 'checkbox'
  if (w.isRadioButton()) return 'radio'
  if (w.isComboBox()) return 'combo'
  if (w.isListBox()) return 'list'
  if (w.getFieldType() === 'signature') return 'signature'
  return 'text'
}

export function listWidgets(page: M.PDFPage): WidgetInfo[] {
  return page.getWidgets().map((w) => {
    const kind = widgetKind(w)
    const flags = w.getFieldFlags()
    const obj = w.getObject()
    const da = obj.getInheritable('DA')
    const size = /([\d.]+)\s+Tf/.exec(da.isString() ? da.asString() : '')?.[1]
    const tu = obj.getInheritable('TU')
    return {
      name: w.getName(),
      kind,
      box: w.getBounds() as Box,
      value: w.getValue(),
      onState: kind === 'checkbox' || kind === 'radio' ? onStateOf(w) : undefined,
      options: kind === 'combo' || kind === 'list' ? w.getOptions() : undefined,
      maxLen: kind === 'text' && w.getMaxLen() > 0 ? w.getMaxLen() : undefined,
      multiline: kind === 'text' && w.isMultiline(),
      password: kind === 'text' && w.isPassword(),
      readOnly: w.isReadOnly(),
      required: (flags & 2) !== 0,
      comb: kind === 'text' && w.isComb(),
      fontSize: size ? Number(size) : 0,
      tooltip: tu.isString() ? tu.asString() : undefined,
    }
  })
}

/** Задаёт значение поля на всех страницах с его виджетами. */
export function setField(doc: M.PDFDocument, name: string, value: string): void {
  let found = false
  for (let i = 0; i < doc.countPages(); i++) {
    const page = doc.loadPage(i)
    try {
      for (const w of page.getWidgets()) {
        if (w.getName() !== name) continue
        found = true
        if (w.isText()) w.setTextValue(value)
        else if (w.isChoice()) w.setChoiceValue(value)
        else if (w.isCheckbox()) {
          // Переключаем между Off и активным состоянием данного виджета.
          if ((w.getValue() !== 'Off') !== (value !== 'Off' && value !== '')) w.toggle()
        } else if (w.isRadioButton()) {
          if (onStateOf(w) === value && w.getValue() !== value) w.toggle()
        }
        w.update()
      }
    } finally {
      page.destroy()
    }
  }
  if (!found) throw new Error(`Field ${name} not found`)
}

export function resetForm(doc: M.PDFDocument): void {
  const fields = doc.getTrailer().get('Root', 'AcroForm', 'Fields')
  if (fields.isNull()) return
  doc.resetForm(fields, false)
  // Обновляем внешний вид, чтобы после сброса на странице отобразились исходные значения.
  for (let i = 0; i < doc.countPages(); i++) {
    const page = doc.loadPage(i)
    for (const w of page.getWidgets()) w.update()
    page.destroy()
  }
}

export interface NewField {
  kind: 'text' | 'checkbox' | 'combo'
  name: string
  rect: Box
  options?: string[]
  fontSize?: number
  multiline?: boolean
  required?: boolean
}

/** Создаёт поле с одним виджетом и при необходимости словарь AcroForm. */
export function addField(doc: M.PDFDocument, page: M.PDFPage, f: NewField): void {
  const root = doc.getTrailer().get('Root')
  let form = root.get('AcroForm')
  if (form.isNull()) {
    form = doc.addObject(doc.newDictionary())
    root.put('AcroForm', form)
  }
  if (form.get('Fields').isNull()) form.put('Fields', doc.newArray())
  if (form.get('DR').isNull()) {
    const helv = doc.addObject({ Type: doc.newName('Font'), Subtype: doc.newName('Type1'), BaseFont: doc.newName('Helvetica'), Encoding: doc.newName('WinAnsiEncoding') })
    const fonts = doc.newDictionary()
    fonts.put('Helv', helv)
    const dr = doc.newDictionary()
    dr.put('Font', fonts)
    form.put('DR', dr)
  }
  if (form.get('DA').isNull()) form.put('DA', doc.newString('/Helv 0 Tf 0 g'))

  const w = page.createAnnotation('Widget')
  w.setRect(f.rect)
  const o = w.getObject()
  const ft = f.kind === 'text' ? 'Tx' : f.kind === 'checkbox' ? 'Btn' : 'Ch'
  let ff = f.required ? 2 : 0
  if (f.kind === 'text' && f.multiline) ff |= 1 << 12
  if (f.kind === 'combo') ff |= 1 << 17
  o.put('FT', doc.newName(ft))
  o.put('T', doc.newString(f.name))
  o.put('Ff', ff)
  o.put('F', 4) // Выводить на печать
  o.put('DA', doc.newString(`/Helv ${f.kind === 'checkbox' ? 0 : (f.fontSize ?? 0)} Tf 0 g`))
  const mk = doc.newDictionary()
  mk.put('BC', [0.4, 0.4, 0.4])
  mk.put('BG', [1, 1, 1])
  if (f.kind === 'checkbox') mk.put('CA', doc.newString('4')) // Галочка из ZapfDingbats
  o.put('MK', mk)
  if (f.kind === 'checkbox') {
    o.put('V', doc.newName('Off'))
    o.put('AS', doc.newName('Off'))
    // MuPDF формирует вид отмеченного поля Yes по /MK/CA. Объявляем состояние явно.
    const n = doc.newDictionary()
    n.put('Yes', doc.addStream('', {}))
    n.put('Off', doc.addStream('', {}))
    const ap = doc.newDictionary()
    ap.put('N', n)
    o.put('AP', ap)
  }
  if (f.kind === 'combo') {
    const opt = doc.newArray()
    for (const v of f.options ?? []) opt.push(doc.newString(v))
    o.put('Opt', opt)
  }
  form.get('Fields').push(o)
  w.update()
}

// ---------------------------------------------------------------------------------------
// Безвозвратное удаление содержимого.

export type ImageRedaction = 'pixels' | 'remove' | 'none'

/** Метки удаления на странице. Другие операции могут временно убрать и восстановить их. */
export function takeRedactMarks(page: M.PDFPage): AnnotSpec[] {
  const marks: AnnotSpec[] = []
  for (const a of page.getAnnotations()) {
    if (a.getType() !== 'Redact') continue
    marks.push({
      id: annotId(a),
      kind: 'redact',
      quads: a.hasQuadPoints() && a.getQuadPoints().length ? (a.getQuadPoints() as Quad[]) : undefined,
      rect: a.hasRect() ? (a.getRect() as Box) : undefined,
      contents: a.getContents() || undefined,
    })
    page.deleteAnnotation(a)
  }
  return marks
}

export function restoreRedactMarks(doc: M.PDFDocument, page: M.PDFPage, marks: AnnotSpec[]): void {
  for (const m of marks) createAnnot(doc, page, m)
}

/** Безвозвратно удаляет содержимое под метками на заданных страницах. */
export function applyRedactions(doc: M.PDFDocument, pages: number[] | undefined, opts: { boxes: boolean; images: ImageRedaction }): void {
  const list = pages ?? Array.from({ length: doc.countPages() }, (_, i) => i)
  const image = opts.images === 'pixels' ? 2 : opts.images === 'remove' ? 1 : 0
  for (const i of list) {
    const page = doc.loadPage(i)
    try {
      if (page.getAnnotations().some((a) => a.getType() === 'Redact')) {
        // Удаляем глифы и покрытую векторную графику. Способ обработки изображений задаётся
        // параметром.
        page.applyRedactions(opts.boxes, image, 1, 0)
      }
    } finally {
      page.destroy()
    }
  }
}

/** Очищает словарь Info и метаданные XMP, часто содержащие сведения об авторах и программах. */
export function stripMetadata(doc: M.PDFDocument): void {
  const trailer = doc.getTrailer()
  // Очищаем существующий словарь Info на месте. Замена записи в трейлере не переживёт сохранение,
  // поскольку трейлер создаётся заново.
  const info = trailer.get('Info')
  const keys: string[] = []
  info.forEach((_v, k) => keys.push(String(k)))
  for (const k of keys) info.delete(k)
  const root = trailer.get('Root')
  if (!root.get('Metadata').isNull()) root.delete('Metadata')
}

export interface TextMatch {
  page: number
  text: string
  quads: Quad[]
}

/**
 * Находим совпадения регулярного выражения и точные границы символов по строкам для разметки
 * удаления. Поиск в извлечённом тексте поддерживает синтаксис JavaScript, включая классы Unicode и
 * проверки окружения.
 */
export function findTextMatches(page: M.PDFPage, index: number, re: RegExp): TextMatch[] {
  const lines: { chars: string[]; quads: Quad[] }[] = []
  const st = page.toStructuredText('preserve-whitespace')
  try {
    st.walk({
      beginLine: () => void lines.push({ chars: [], quads: [] }),
      onChar(c, _o, _f, _s, quad) {
        const l = lines.at(-1)
        if (!l) return
        l.chars.push(c)
        l.quads.push([...quad] as Quad)
      },
    })
  } finally {
    st.destroy()
  }
  const out: TextMatch[] = []
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`
  for (const l of lines) {
    const text = l.chars.join('')
    // Сопоставляем смещения в строке UTF-16 с индексами символов.
    const offsets: number[] = []
    l.chars.forEach((c, i) => {
      for (let k = 0; k < c.length; k++) offsets.push(i)
    })
    for (const m of text.matchAll(new RegExp(re.source, flags))) {
      if (!m[0]) continue
      const from = offsets[m.index!]
      const to = offsets[m.index! + m[0].length - 1]
      out.push({ page: index, text: m[0], quads: [unionQuad(l.quads.slice(from, to + 1))] })
    }
  }
  return out
}

function unionQuad(qs: Quad[]): Quad {
  const xs = qs.flatMap((q) => [q[0], q[2], q[4], q[6]])
  const ys = qs.flatMap((q) => [q[1], q[3], q[5], q[7]])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  return [x0, y0, x1, y0, x0, y1, x1, y1]
}

/** Распространённые шаблоны персональных данных, включая российские форматы. */
export const REDACT_PATTERNS = {
  email: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/u,
  phone: /(?<![\d])(?:\+7|8|\+\d{1,3})[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?![\d])/u,
  card: /(?<!\d)(?:\d{4}[ -]?){3}\d{4}(?:[ -]?\d{3})?(?!\d)/u,
  snils: /(?<!\d)\d{3}-\d{3}-\d{3}[ -]\d{2}(?!\d)/u,
  inn: /(?<![\d-])(?:ИНН[:\s]*)?\d{10}(?:\d{2})?(?![\d-])/u,
  passport: /(?<!\d)\d{2}\s?\d{2}\s\d{6}(?!\d)/u,
  ip: /(?<![\d.])(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}(?![\d.])/u,
} as const
export type RedactPattern = keyof typeof REDACT_PATTERNS

/** Текущие значения заполняемых полей, кроме кнопок и подписей. */
export function formValuesOf(doc: M.PDFDocument): Record<string, string> {
  const values: Record<string, string> = {}
  for (let i = 0, n = doc.countPages(); i < n; i++) {
    const page = doc.loadPage(i)
    try {
      for (const w of listWidgets(page)) {
        if (w.kind === 'button' || w.kind === 'signature') continue
        // Переключатели группы имеют общее имя и одинаковое значение у всех виджетов.
        values[w.name] = w.value
      }
    } finally {
      page.destroy()
    }
  }
  return values
}
