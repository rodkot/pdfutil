/**
 * Инструменты страниц на базе модуля рисования — водяные знаки, нумерация, колонтитулы, вставка и
 * извлечение изображений, спуск полос, изменение формата и слои.
 */
import type * as M from 'mupdf'
import { createAnnot, restoreRedactMarks, takeRedactMarks, type Rgb } from './annots'
import { invert, mul, skewMatrix } from './deskew'
import { appendContent, streamsText } from './draw'
import { BASE_FONTS, type BaseFont } from './textedit'
import type { Box, OutlineNode } from './types'

// ---------------------------------------------------------------------------------------
// Текстовые штампы.

export type StampPosition = 'center' | 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'

export interface StampSpec {
  pages?: number[]
  /**
   * Подстановки шаблона — номер страницы {n}, число страниц {total}, метка {label}, номер Бейтса
   * {bates} и текущая дата {date}.
   */
  text: string
  position: StampPosition
  font: BaseFont
  size: number
  color: Rgb
  opacity: number
  /** Угол в градусах против часовой стрелки. Для водяных знаков обычно 45°. */
  rotate: number
  /** Отступ от края страницы в пунктах при размещении у края. */
  margin: number
  /**
   * Начальное значение {n}. При 1 первая отмеченная страница получает номер 1. Для нумерации Бейтса
   * используем batesStart.
   */
  startNumber?: number
  batesPrefix?: string
  batesStart?: number
  batesDigits?: number
  /** Рисовать позади содержимого страницы. */
  underneath?: boolean
}

export function stampText(spec: Pick<StampSpec, 'text' | 'startNumber' | 'batesPrefix' | 'batesStart' | 'batesDigits'>, stampIndex: number, total: number, label: string, date = new Date()): string {
  const n = (spec.startNumber ?? 1) + stampIndex
  const bates = `${spec.batesPrefix ?? ''}${String((spec.batesStart ?? 1) + stampIndex).padStart(spec.batesDigits ?? 6, '0')}`
  return spec.text
    .replace(/\{n\}/g, String(n))
    .replace(/\{total\}/g, String(total))
    .replace(/\{label\}/g, label)
    .replace(/\{bates\}/g, bates)
    .replace(/\{date\}/g, date.toLocaleDateString())
}

const isBase = (f: string): f is BaseFont => (BASE_FONTS as readonly string[]).includes(f)

export function applyStamp(lib: typeof M, doc: M.PDFDocument, spec: StampSpec): void {
  const total = doc.countPages()
  const pages = spec.pages ?? Array.from({ length: total }, (_, i) => i)
  const font = new lib.Font(isBase(spec.font) ? spec.font : 'Helvetica')
  const measure = (s: string) => [...s].reduce((w, c) => w + font.advanceGlyph(Math.max(0, font.encodeCharacter(c.codePointAt(0)!)), 0) * spec.size, 0)
  pages.forEach((pi, k) => {
    const page = doc.loadPage(pi)
    try {
      const text = stampText(spec, k, total, page.getLabel() || String(pi + 1))
      if (!text.trim()) return
      const [x0, y0, x1, y1] = page.getBounds()
      const [w, h] = [measure(text), spec.size]
      const m = spec.margin
      // Сначала определяем точку привязки текстового блока на экране, затем начало базовой линии
      // внутри.
      const cx = spec.position.endsWith('left') ? x0 + m + w / 2 : spec.position.endsWith('right') ? x1 - m - w / 2 : (x0 + x1) / 2
      const cy = spec.position.startsWith('top') ? y0 + m + h / 2 : spec.position.startsWith('bottom') ? y1 - m - h / 2 : (y0 + y1) / 2
      // Вращаем вокруг центра, через который проходит базовая линия текста.
      const rot = lib.Matrix.rotate(-spec.rotate)
      const trm = lib.Matrix.concat(lib.Matrix.concat([spec.size, 0, 0, -spec.size, -w / 2, h * 0.35], rot), lib.Matrix.translate(cx, cy))
      const t = new lib.Text()
      t.showString(font, trm, text)
      appendContent(lib, doc, pi, page, (dev, toTemp) => dev.fillText(t, toTemp, lib.ColorSpace.DeviceRGB, spec.color, spec.opacity), { underneath: spec.underneath })
    } finally {
      page.destroy()
    }
  })
}

// ---------------------------------------------------------------------------------------
// Изображения.

export interface InsertImageSpec {
  page: number
  /** Исходное изображение пользователя в формате PNG, JPEG или другом поддерживаемом формате. */
  data: Uint8Array
  /** Вписываем изображение в рамку на экране с сохранением пропорций. */
  rect: Box
  opacity?: number
}

export function insertImage(lib: typeof M, doc: M.PDFDocument, spec: InsertImageSpec): void {
  const image = new lib.Image(spec.data)
  const page = doc.loadPage(spec.page)
  try {
    const [x0, y0, x1, y1] = spec.rect
    const [bw, bh] = [x1 - x0, y1 - y0]
    const [iw, ih] = [image.getWidth(), image.getHeight()]
    const s = Math.min(bw / iw, bh / ih)
    const [w, h] = [iw * s, ih * s]
    const [x, y] = [x0 + (bw - w) / 2, y0 + (bh - h) / 2]
    // Отображаем единичный квадрат изображения с осью y вверх в экранную рамку с осью y вниз.
    const m: M.Matrix = [w, 0, 0, -h, x, y + h]
    appendContent(lib, doc, spec.page, page, (dev, toTemp) => dev.fillImage(image, lib.Matrix.concat(m, toTemp), spec.opacity ?? 1))
  } finally {
    page.destroy()
    image.destroy()
  }
}

/**
 * Заменяем закладки документа. Для страниц создаём цели #page=N&view=Fit, у узлов без страницы
 * сохраняем URI. Вставка добавляет элемент в конец текущего уровня. Для записи дочерних узлов
 * возвращаемся к родителю и переходим в его пустой список.
 */
export function writeOutline(doc: M.PDFDocument, outline: OutlineNode[]): void {
  const it = doc.outlineIterator()
  try {
    while (it.item()) it.delete()
    const level = (nodes: OutlineNode[]) => {
      for (const n of nodes) {
        const uri = n.page !== null && n.page >= 0 && n.page < doc.countPages() ? doc.formatLinkURI({ type: 'Fit', chapter: 0, page: n.page, x: 0, y: 0, width: 0, height: 0, zoom: 0 }) : n.uri
        it.insert({ title: n.title, uri, open: true })
        if (n.children.length) {
          it.prev()
          it.down()
          level(n.children)
          it.up()
          it.next()
        }
      }
    }
    level(outline)
  } finally {
    it.destroy()
  }
}

export interface LayerWord {
  text: string
  /** Экранные координаты. */
  bbox: Box
  baseline: number
}

/**
 * Невидимый слой OCR. Для каждого слова подбираем масштаб по его рамке и рисуем прозрачным шрифтом с
 * кириллицей и латиницей. Текст доступен для поиска, выделения и копирования.
 */
export function addTextLayer(lib: typeof M, doc: M.PDFDocument, pageIndex: number, words: LayerWord[]): void {
  const font = new lib.Font('Times-Roman')
  const advance = (s: string) => [...s].reduce((w, c) => w + font.advanceGlyph(Math.max(0, font.encodeCharacter(c.codePointAt(0)!)), 0), 0)
  const page = doc.loadPage(pageIndex)
  try {
    const text = new lib.Text()
    let any = false
    for (const w of words) {
      const s = w.text.trim()
      const [x0, y0, x1, y1] = w.bbox
      const size = y1 - y0
      const natural = advance(s) * size
      if (!s || size < 1 || natural <= 0) continue
      const sx = (x1 - x0) / natural
      // На экране y направлена вниз. Смена знака d сохраняет правильную ориентацию глифов на странице.
      text.showString(font, [size * sx, 0, 0, -size, x0, w.baseline], s)
      any = true
    }
    if (any) appendContent(lib, doc, pageIndex, page, (dev, toTemp) => dev.fillText(text, toTemp, lib.ColorSpace.DeviceGray, [0], 0))
  } finally {
    page.destroy()
  }
}

export interface DeskewItem {
  page: number
  /** Угол выравнивания в градусах в экранных координатах по результату estimateSkew. */
  angle: number
}

const num = (v: number) => Number(v.toFixed(6)).toString()

/**
 * Поворачиваем содержимое вокруг центра страницы до горизонтального положения строк. Обрамление
 * потоков командами q <матрица> cm … Q сохраняет ресурсы, текстовые слои и ссылки.
 */
export function deskewPages(lib: typeof M, doc: M.PDFDocument, items: DeskewItem[]): void {
  void lib
  for (const { page: index, angle } of items) {
    if (!angle) continue
    const page = doc.loadPage(index)
    try {
      const [x0, y0, x1, y1] = page.getBounds()
      const T = page.getTransform() // Пользовательские координаты → экранные
      const R = skewMatrix(angle, (x0 + x1) / 2, (y0 + y1) / 2)
      const m = mul(mul(T, R), invert(T)) // Тот же поворот в пользовательских координатах
      const pobj = page.getObject()
      const cur = pobj.get('Contents')
      const contents = doc.newArray()
      contents.push(doc.addStream(`q ${m.map(num).join(' ')} cm\n`, {}))
      if (cur.isArray()) for (let i = 0; i < cur.length; i++) contents.push(cur.get(i))
      else if (!cur.isNull()) contents.push(cur)
      contents.push(doc.addStream('\nQ\n', {}))
      pobj.put('Contents', contents)
    } finally {
      page.destroy()
    }
  }
}

export interface ExtractedImage {
  name: string
  data: Uint8Array
  mediaType: string
}

/** Все изображения XObject документа. JPEG выдаём без изменений, остальные — в PNG. */
export function extractImages(doc: M.PDFDocument, refs: { ref: number; pages: number[] }[]): ExtractedImage[] {
  const out: ExtractedImage[] = []
  refs.forEach((r, i) => {
    const obj = doc.newIndirect(r.ref)
    const filters: string[] = []
    const f = obj.get('Filter')
    if (f.isName()) filters.push(f.asName())
    else if (f.isArray()) f.forEach((x) => x.isName() && filters.push(x.asName()))
    const base = `image-${String(i + 1).padStart(3, '0')}-p${(r.pages[0] ?? 0) + 1}`
    if (filters.length === 1 && filters[0] === 'DCTDecode') {
      const raw = obj.readRawStream()
      out.push({ name: `${base}.jpg`, data: raw.asUint8Array().slice(), mediaType: 'image/jpeg' })
      raw.destroy()
      return
    }
    const image = doc.loadImage(obj)
    const px = image.toPixmap()
    try {
      out.push({ name: `${base}.png`, data: px.asPNG().slice(), mediaType: 'image/png' })
    } finally {
      px.destroy()
      image.destroy()
    }
  })
  return out
}

// ---------------------------------------------------------------------------------------
// При спуске полос и смене формата исходные страницы становятся объектами Form XObject на новых
// страницах.

/** Преобразует страницу в Form XObject с учётом видимого поворота и обрезки. */
function pageToForm(doc: M.PDFDocument, index: number): { xobj: M.PDFObject; width: number; height: number } {
  const page = doc.loadPage(index)
  try {
    const pobj = page.getObject()
    const [x0, y0, x1, y1] = page.getBounds()
    const [w, h] = [x1 - x0, y1 - y0]
    // Копируем содержимое без изменений в пользовательских координатах исходной страницы. Матрица
    // /Matrix переводит его в область w×h с осью y вверх. Учитываем поворот и обрезку, сдвигаем
    // видимую область в начало координат и меняем направление y.
    const matrix = mupdfConcat(mupdfConcat(page.getTransform(), [1, 0, 0, 1, -x0, -y0]), [1, 0, 0, -1, 0, h])
    // В /BBox записываем видимую область страницы в пользовательских координатах формы.
    const crop = pobj.getInheritable('CropBox')
    const box = (crop.isNull() ? pobj.getInheritable('MediaBox') : crop)
    const bbox = [0, 1, 2, 3].map((i) => box.get(i).asNumber())
    const content = streamsText(pobj.get('Contents'))
    const res = pobj.getInheritable('Resources')
    const xobj = doc.addStream(content, {
      Type: doc.newName('XObject'),
      Subtype: doc.newName('Form'),
      BBox: bbox,
      Matrix: matrix,
      Resources: res.isNull() ? doc.newDictionary() : res,
    })
    return { xobj, width: w, height: h }
  } finally {
    page.destroy()
  }
}

// Перемножаем числовые матрицы без модуля mupdf. Сначала a, затем b.
function mupdfConcat(a: M.Matrix, b: M.Matrix): M.Matrix {
  return [
    a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
  ]
}

export interface ImposeSpec {
  /**
   * Количество страниц на листе по горизонтали и вертикали. Для 2×1 получаем две, для 2×2 — четыре.
   */
  cols: number
  rows: number
  /** Размер листа в пунктах. */
  width: number
  height: number
  margin: number
  gap: number
  /** Для буклета со скреплением по сгибу печатаем по две страницы на каждой стороне листа. */
  booklet?: boolean
}

/**
 * Порядок страниц буклета со скреплением по сгибу. На каждой стороне две страницы, пустая обозначена
 * числом −1.
 */
export function bookletOrder(n: number): number[] {
  const total = Math.ceil(n / 4) * 4
  const pages = Array.from({ length: total }, (_, i) => (i < n ? i : -1))
  const order: number[] = []
  let lo = 0
  let hi = total - 1
  while (lo < hi) {
    order.push(pages[hi--], pages[lo++]) // Лицевая сторона — последняя и первая страницы.
    order.push(pages[lo++], pages[hi--]) // Оборотная сторона — вторая и предпоследняя.
  }
  return order
}

/** Заменяет страницы документа скомпонованными листами. */
export function impose(doc: M.PDFDocument, spec: ImposeSpec): void {
  const n = doc.countPages()
  const cols = spec.booklet ? 2 : spec.cols
  const rows = spec.booklet ? 1 : spec.rows
  const per = cols * rows
  const order = spec.booklet ? bookletOrder(n) : Array.from({ length: n }, (_, i) => i)
  const forms = new Map<number, ReturnType<typeof pageToForm>>()
  for (const i of order) if (i >= 0 && !forms.has(i)) forms.set(i, pageToForm(doc, i))

  const cellW = (spec.width - 2 * spec.margin - (cols - 1) * spec.gap) / cols
  const cellH = (spec.height - 2 * spec.margin - (rows - 1) * spec.gap) / rows
  const sheets = Math.ceil(order.length / per)
  for (let s = 0; s < sheets; s++) {
    const resources = doc.newDictionary()
    const xobjects = doc.newDictionary()
    resources.put('XObject', xobjects)
    let content = ''
    for (let k = 0; k < per; k++) {
      const src = order[s * per + k]
      if (src === undefined || src < 0) continue
      const f = forms.get(src)!
      const col = k % cols
      const row = Math.floor(k / cols)
      const scale = Math.min(cellW / f.width, cellH / f.height)
      const [w, h] = [f.width * scale, f.height * scale]
      const x = spec.margin + col * (cellW + spec.gap) + (cellW - w) / 2
      // В PDF ось y направлена вверх. Строка 0 находится сверху.
      const y = spec.height - spec.margin - row * (cellH + spec.gap) - cellH + (cellH - h) / 2
      const name = `P${k}`
      xobjects.put(name, f.xobj)
      content += `q ${scale} 0 0 ${scale} ${x} ${y} cm /${name} Do Q\n`
    }
    doc.insertPage(-1, doc.addPage([0, 0, spec.width, spec.height], 0, resources, content))
  }
  // Убираем исходные страницы, содержимое которых уже перенесено в XObject.
  doc.rearrangePages(Array.from({ length: sheets }, (_, i) => n + i))
}

export interface ResizeSpec {
  pages?: number[]
  width: number
  height: number
  /**
   * Режим fit вписывает страницу по размеру, fill центрирует без масштабирования с возможной
   * обрезкой.
   */
  mode: 'fit' | 'fill'
  /** Сохраняем ориентацию исходных страниц, меняя местами ширину и высоту альбомных листов. */
  keepOrientation?: boolean
}

/** Размещает страницы на бумаге нового формата. Аннотации и поля форм не переносятся. */
export function resizePages(doc: M.PDFDocument, spec: ResizeSpec): void {
  const n = doc.countPages()
  const targets = new Set(spec.pages ?? Array.from({ length: n }, (_, i) => i))
  const order: number[] = []
  for (let i = 0; i < n; i++) {
    if (!targets.has(i)) {
      order.push(i)
      continue
    }
    const f = pageToForm(doc, i)
    let [W, H] = [spec.width, spec.height]
    if (spec.keepOrientation && f.width > f.height !== W > H) [W, H] = [H, W]
    const scale = spec.mode === 'fit' ? Math.min(W / f.width, H / f.height) : 1
    const [w, h] = [f.width * scale, f.height * scale]
    const resources = doc.newDictionary()
    const xo = doc.newDictionary()
    xo.put('P', f.xobj)
    resources.put('XObject', xo)
    const page = doc.addPage([0, 0, W, H], 0, resources, `q ${scale} 0 0 ${scale} ${(W - w) / 2} ${(H - h) / 2} cm /P Do Q`)
    doc.insertPage(-1, page)
    order.push(doc.countPages() - 1)
  }
  doc.rearrangePages(order)
}

// ---------------------------------------------------------------------------------------
// Слои.

/**
 * Выбираем видимые группы содержимого. В MuPDF setLayerVisible меняет только состояние просмотрщика в
 * памяти. Для сохранения и чтения другими программами обновляем также массивы /ON и /OFF в
 * /OCProperties/D.
 */
export function setLayers(doc: M.PDFDocument, visible: boolean[]): void {
  const props = doc.getTrailer().get('Root', 'OCProperties')
  const ocgs = props.get('OCGs')
  const d = props.get('D')
  if (!ocgs.isArray() || !d.isDictionary()) return
  const on = doc.newArray()
  const off = doc.newArray()
  for (let i = 0; i < ocgs.length; i++) (visible[i] ?? true ? on : off).push(ocgs.get(i))
  d.put('ON', on)
  d.put('OFF', off)
  d.delete('BaseState') // По умолчанию все группы включены. В массивах указываем каждую явно.
  const n = doc.countLayers()
  visible.slice(0, n).forEach((v, i) => doc.setLayerVisible(i, v))
}

export function listLayers(doc: M.PDFDocument): { name: string; visible: boolean }[] {
  const out = []
  for (let i = 0; i < doc.countLayers(); i++) out.push({ name: doc.getLayerName(i), visible: doc.isLayerVisible(i) })
  return out
}

// ---------------------------------------------------------------------------------------
// Вложения.

export interface AttachSpec {
  name: string
  data: Uint8Array
  mimeType: string
  description?: string
}

export function attachFile(doc: M.PDFDocument, spec: AttachSpec): void {
  // Заменяем одноимённое вложение, избегая дубликатов.
  if (spec.name in safeEmbedded(doc)) doc.deleteEmbeddedFile(spec.name)
  const now = new Date(0) // Фиксированные даты обеспечивают побайтовое совпадение при повторе.
  const fs = doc.addEmbeddedFile(spec.name, spec.mimeType || 'application/octet-stream', spec.data, now, now, false)
  if (spec.description) fs.put('Desc', doc.newString(spec.description))
  doc.insertEmbeddedFile(spec.name, fs)
}

export function detachFile(doc: M.PDFDocument, name: string): void {
  if (name in safeEmbedded(doc)) doc.deleteEmbeddedFile(name)
}

function safeEmbedded(doc: M.PDFDocument): Record<string, M.PDFObject> {
  try {
    return doc.getEmbeddedFiles()
  } catch {
    return {}
  }
}

export interface AttachmentInfo {
  name: string
  mimeType: string
  size: number
  description: string
}

export function listAttachments(doc: M.PDFDocument): AttachmentInfo[] {
  return Object.entries(safeEmbedded(doc)).map(([name, fs]) => {
    let mimeType = ''
    let size = 0
    try {
      mimeType = doc.getFilespecParams(fs).mimetype
      // В mupdf.js поле getFilespecParams().size содержит указатель. Читаем размер из /Params /Size.
      const s = fs.get('EF', 'F', 'Params', 'Size')
      if (s.isNumber()) size = s.asNumber()
      else size = doc.getEmbeddedFileContents(fs)?.getLength() ?? 0
    } catch {
      /* Даже повреждённая запись файла остаётся в списке. */
    }
    const desc = fs.get('Desc')
    return { name, mimeType, size, description: desc.isString() ? desc.asString() : '' }
  })
}

export function attachmentData(doc: M.PDFDocument, name: string): Uint8Array | null {
  const fs = safeEmbedded(doc)[name]
  if (!fs) return null
  const buf = doc.getEmbeddedFileContents(fs)
  if (!buf) return null
  try {
    return buf.asUint8Array().slice()
  } finally {
    buf.destroy()
  }
}

// ---------------------------------------------------------------------------------------
// Замена и удаление изображений.

/**
 * Меняет содержимое объекта изображения во всех местах его использования. Новая картинка
 * растягивается до размеров прежних рамок.
 */
export function replaceImage(lib: typeof M, doc: M.PDFDocument, ref: number, data: Uint8Array): void {
  const target = doc.newIndirect(ref)
  const dict = target.resolve()
  if (!target.isStream() || !dict.get('Subtype').isName() || dict.get('Subtype').asName() !== 'Image') throw new Error('Not an image')
  const image = new lib.Image(data)
  try {
    const fresh = doc.addImage(image)
    const keys: string[] = []
    dict.forEach((_v, k) => keys.push(String(k)))
    for (const k of keys) dict.delete(k)
    fresh.resolve().forEach((v, k) => {
      if (k !== 'Length') dict.put(String(k), v)
    })
    target.writeRawStream(fresh.readRawStream())
  } finally {
    image.destroy()
  }
}

/** Удаляет изображения под рамкой страницы, сохраняя текст и векторную графику. */
export function deleteImage(doc: M.PDFDocument, pageIndex: number, bbox: Box): void {
  const page = doc.loadPage(pageIndex)
  try {
    const pending = takeRedactMarks(page)
    createAnnot(doc, page, { id: 'delete-image', kind: 'redact', rect: bbox })
    // Без закрашивания. Удаляем только изображения, оставляем векторную графику и текст.
    page.applyRedactions(false, 1, 0, 1)
    restoreRedactMarks(doc, page, pending)
  } finally {
    page.destroy()
  }
}

/**
 * Сдвигает изображение на (dx, dy). Удаляем старую отрисовку без затрагивания текста и рисуем тот же
 * объект в новой рамке. Поворот и наклон исходного размещения при этом сбрасываются.
 */
export function moveImage(lib: typeof M, doc: M.PDFDocument, pageIndex: number, ref: number, bbox: Box, dx: number, dy: number): void {
  const image = doc.loadImage(doc.newIndirect(ref))
  try {
    deleteImage(doc, pageIndex, bbox)
    const page = doc.loadPage(pageIndex)
    try {
      // Удаление убрало рисунок со страницы. Убираем также запись ресурса, иначе старый объект
      // останется в файле вместе с новой копией.
      const xobjects = page.getObject().get('Resources').get('XObject')
      if (xobjects.isDictionary()) {
        const content = streamsText(page.getObject().get('Contents'))
        const stale: string[] = []
        xobjects.forEach((v, k) => {
          if (v.isIndirect() && v.asIndirect() === ref && !new RegExp(`/${String(k)}\\s+Do`).test(content)) stale.push(String(k))
        })
        for (const k of stale) xobjects.delete(k)
      }
      const [x0, y0, x1, y1] = bbox
      const [w, h] = [x1 - x0, y1 - y0]
      const m: M.Matrix = [w, 0, 0, -h, x0 + dx, y0 + dy + h]
      appendContent(lib, doc, pageIndex, page, (dev, toTemp) => dev.fillImage(image, lib.Matrix.concat(m, toTemp), 1))
    } finally {
      page.destroy()
    }
  } finally {
    image.destroy()
  }
}
