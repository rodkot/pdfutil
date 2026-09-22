/**
 * В PDF текст состоит из размещённых на странице глифов. При правке абзаца удаляем только старые
 * глифы внутри области, сохраняя изображения и векторную графику. Затем верстаем замену по метрикам
 * шрифта и рисуем её средствами MuPDF с встраиванием шрифта и поддержкой Unicode. Исходный шрифт
 * часто встроен лишь частично, поэтому используем его только для уже встречавшихся в нём на странице
 * символов. Иначе выбираем близкий по метрикам вариант Helvetica, Times или Courier с поддержкой
 * латиницы, кириллицы и греческого и сообщаем о подстановке. Координаты соответствуют экранному
 * представлению страницы.
 */
import type * as M from 'mupdf'
import { restoreRedactMarks, takeRedactMarks, type Point, type Rgb } from './annots'
import type { Box } from './types'

export const BASE_FONTS = [
  'Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique',
  'Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic',
  'Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique',
] as const
export type BaseFont = (typeof BASE_FONTS)[number]

export type Align = 'left' | 'center' | 'right'

export interface TextStyle {
  /** Имя шрифта из извлечённого текста или один из BASE_FONTS. */
  font: string
  size: number
  color: Rgb
}

export interface TextEdit {
  /** Область предварительного удаления текста. При добавлении нового текста отсутствует. */
  region?: Box
  text: string
  /** Начало первой базовой линии. */
  origin: Point
  /** Ширина переноса. Ноль оставляет новый или однострочный текст без переноса. */
  width: number
  lineHeight: number
  align: Align
  style: TextStyle
}

export interface EditLine {
  bbox: Box
  origin: Point
  text: string
}

/** Найденный абзац с исходным стилем для редактора. */
export interface TextBlock {
  id: string
  bbox: Box
  lines: EditLine[]
  text: string
  style: TextStyle
  /** При правке разные шрифты, размеры или цвета внутри абзаца станут единообразными. */
  mixed: boolean
  lineHeight: number
  align: Align
}

export interface FontPlan {
  /** Фактический шрифт для отрисовки. */
  used: string
  substituted: boolean
  /** Символы, из-за отсутствия которых потребовалась подстановка шрифта. */
  missing: string[]
}

// ---------------------------------------------------------------------------------------
// Чтение абзацев.

interface RawChar {
  c: string
  origin: Point
  box: Box
  font: string
  size: number
  color: number
}

const packColor = (c: M.Color | undefined): number => {
  if (!c) return 0
  const to = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)))
  let rgb: number[]
  if (c.length === 1) rgb = [c[0], c[0], c[0]]
  else if (c.length === 3) rgb = [...c]
  else {
    const [cc, m, y, k] = c as number[]
    rgb = [(1 - cc) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]
  }
  return (to(rgb[0]) << 16) | (to(rgb[1]) << 8) | to(rgb[2])
}
const unpackColor = (n: number): Rgb => [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]

function dominant<T>(items: T[], weight: (t: T) => number = () => 1): T {
  const counts = new Map<T, number>()
  for (const it of items) counts.set(it, (counts.get(it) ?? 0) + weight(it))
  return [...counts].sort((a, b) => b[1] - a[1])[0][0]
}

const union = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]

export function detectAlign(lines: { bbox: Box }[]): Align {
  if (lines.length < 2) return 'left'
  const spread = (f: (b: Box) => number) => {
    const v = lines.map((l) => f(l.bbox))
    return Math.max(...v) - Math.min(...v)
  }
  // Последняя строка абзаца обычно короче остальных. По возможности оцениваем по другим строкам.
  const body = lines.length > 2 ? lines.slice(0, -1) : lines
  const left = spread((b) => b[0])
  if (left < 1.5) return 'left'
  const s = (f: (b: Box) => number) => {
    const v = body.map((l) => f(l.bbox))
    return Math.max(...v) - Math.min(...v)
  }
  if (s((b) => (b[0] + b[2]) / 2) < 1.5) return 'center'
  if (s((b) => b[2]) < 1.5) return 'right'
  return 'left'
}

export function textBlocks(page: M.PDFPage, index: number): TextBlock[] {
  const blocks: { lines: RawChar[][] }[] = []
  const st = page.toStructuredText('preserve-whitespace,preserve-ligatures')
  try {
    st.walk({
      beginTextBlock: () => void blocks.push({ lines: [] }),
      beginLine: () => void blocks.at(-1)?.lines.push([]),
      onChar(c, origin, font, size, quad, color) {
        const xs = [quad[0], quad[2], quad[4], quad[6]]
        const ys = [quad[1], quad[3], quad[5], quad[7]]
        blocks.at(-1)?.lines.at(-1)?.push({
          c, origin: [origin[0], origin[1]], box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
          font: font.getName(), size, color: packColor(color),
        })
      },
    })
  } finally {
    st.destroy()
  }

  // MuPDF может объединять соседние абзацы, например заголовок и основной текст. Разделяем блоки при
  // смене шрифта, размера или межстрочного расстояния.
  const paragraphs: RawChar[][][] = []
  for (const b of blocks) {
    let current: RawChar[][] = []
    let prev: { font: string; size: number; baseline: number } | null = null
    for (const line of b.lines) {
      const visible = line.filter((ch) => ch.c.trim())
      if (!visible.length) continue
      const font = dominant(visible.map((ch) => ch.font))
      const size = dominant(visible.map((ch) => ch.size))
      const baseline = visible[0].origin[1]
      if (prev && (font !== prev.font || Math.abs(size - prev.size) > prev.size * 0.15 || baseline - prev.baseline > prev.size * 1.9)) {
        paragraphs.push(current)
        current = []
      }
      current.push(line)
      prev = { font, size, baseline }
    }
    if (current.length) paragraphs.push(current)
  }

  const out: TextBlock[] = []
  paragraphs.forEach((lines, bi) => {
    if (!lines.length) return
    const chars = lines.flat().filter((ch) => ch.c.trim())
    const editLines: EditLine[] = lines.map((l) => {
      const visible = l.filter((ch) => ch.c.trim())
      return { bbox: visible.map((ch) => ch.box).reduce(union), origin: visible[0].origin, text: l.map((ch) => ch.c).join('').trim() }
    })
    const font = dominant(chars.map((ch) => ch.font))
    const size = Math.round(dominant(chars.map((ch) => ch.size)) * 10) / 10
    const color = dominant(chars.map((ch) => ch.color))
    const mixed = chars.some((ch) => ch.font !== font || Math.abs(ch.size - size) > 0.3 || ch.color !== color)
    const deltas = editLines.slice(1).map((l, i) => l.origin[1] - editLines[i].origin[1]).filter((d) => d > 0)
    const lineHeight = deltas.length ? deltas.sort((x, y) => x - y)[Math.floor(deltas.length / 2)] : Math.round(size * 1.2 * 10) / 10
    out.push({
      id: `${index}:${bi}`,
      bbox: editLines.map((l) => l.bbox).reduce(union),
      lines: editLines,
      // Строки абзаца соединяем пробелами. Дефисы на концах строк сохраняем.
      text: editLines.map((l) => l.text).join(editLines.length > 1 ? ' ' : ''),
      style: { font, size, color: unpackColor(color) },
      mixed,
      lineHeight,
      align: detectAlign(editLines),
    })
  })
  return out
}

// ---------------------------------------------------------------------------------------
// Шрифты.

interface ResolvedFont {
  font: M.Font
  glyph: (cp: number) => number
  name: string
}

const isBase = (name: string): name is BaseFont => (BASE_FONTS as readonly string[]).includes(name)

/** Ближайший стандартный шрифт по имени и признакам начертания исходного. */
export function similarBaseFont(name: string, flags: { serif?: boolean; mono?: boolean; bold?: boolean; italic?: boolean } = {}): BaseFont {
  const n = name.replace(/^[A-Z]{6}\+/, '')
  const mono = flags.mono || /courier|mono|consol|menlo|typewriter/i.test(n)
  const serif = !mono && (flags.serif || /times|serif(?!.*sans)|roman|georgia|garamond|cambria|book ?antiqua|palatino|minion|pt ?serif|libertin/i.test(n)) && !/sans/i.test(n)
  const bold = flags.bold || /bold|black|heavy|semibold|demi/i.test(n)
  const italic = flags.italic || /italic|oblique|kursiv/i.test(n)
  if (mono) return bold && italic ? 'Courier-BoldOblique' : bold ? 'Courier-Bold' : italic ? 'Courier-Oblique' : 'Courier'
  if (serif) return bold && italic ? 'Times-BoldItalic' : bold ? 'Times-Bold' : italic ? 'Times-Italic' : 'Times-Roman'
  return bold && italic ? 'Helvetica-BoldOblique' : bold ? 'Helvetica-Bold' : italic ? 'Helvetica-Oblique' : 'Helvetica'
}

/** Словари шрифтов страницы и вложенных форм с ключом BaseFont. */
function pageFonts(page: M.PDFPage): Map<string, M.PDFObject> {
  const found = new Map<string, M.PDFObject>()
  const seen = new Set<number>()
  const walk = (res: M.PDFObject) => {
    if (res.isNull()) return
    res.get('Font').forEach((f) => {
      const name = f.get('BaseFont')
      if (name.isName() && !found.has(name.asName())) found.set(name.asName(), f)
    })
    res.get('XObject').forEach((x) => {
      if (x.isIndirect()) {
        if (seen.has(x.asIndirect())) return
        seen.add(x.asIndirect())
      }
      if (x.get('Subtype').isName() && x.get('Subtype').asName() === 'Form') walk(x.get('Resources'))
    })
  }
  walk(page.getObject().getInheritable('Resources'))
  return found
}

/** Получаем соответствие Unicode → CID по записям bfchar и bfrange таблицы ToUnicode. */
export function parseToUnicode(cmap: string): Map<number, number> {
  const map = new Map<number, number>()
  const hex = (s: string) => parseInt(s, 16)
  const text = (s: string) => {
    // Данные в UTF-16BE. Для обратного поиска важна только первая кодовая точка.
    const units = s.match(/.{4}/g)?.map(hex) ?? []
    return String.fromCharCode(...units).codePointAt(0) ?? -1
  }
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const u = text(m[2])
      if (u >= 0 && !map.has(u)) map.set(u, hex(m[1]))
    }
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]+>|\[[^\]]*\])/g)) {
      const lo = hex(m[1])
      const hi = hex(m[2])
      if (m[3].startsWith('[')) {
        const items = [...m[3].matchAll(/<([0-9a-fA-F]+)>/g)]
        items.forEach((it, i) => {
          const u = text(it[1])
          if (u >= 0 && lo + i <= hi && !map.has(u)) map.set(u, lo + i)
        })
      } else {
        const start = text(m[3].slice(1, -1))
        for (let code = lo; code <= hi && code - lo < 65536; code++) {
          const u = start + (code - lo)
          if (!map.has(u)) map.set(u, code)
        }
      }
    }
  }
  return map
}

function loadDocFont(lib: typeof M, dict: M.PDFObject): ResolvedFont | null {
  const type0 = dict.get('Subtype').isName() && dict.get('Subtype').asName() === 'Type0'
  // get(...path) корректно обрабатывает отсутствие промежуточного узла. Цепочка вызовов .get() в таком
  // случае вызовет ошибку.
  const desc = type0 ? dict.get('DescendantFonts', 0) : dict
  if (desc.isNull()) return null
  const fd = desc.get('FontDescriptor')
  if (fd.isNull()) return null
  const file = ['FontFile2', 'FontFile3', 'FontFile'].map((k) => fd.get(k)).find((f) => !f.isNull())
  if (!file) return null
  const buf = file.readStream()
  let font: M.Font
  try {
    font = new lib.Font(dict.get('BaseFont').asName(), buf.asUint8Array().slice())
  } catch {
    return null
  } finally {
    buf.destroy()
  }
  let glyph = (cp: number) => font.encodeCharacter(cp)
  if (type0) {
    // В подмножествах CID-шрифтов часто нет пригодной cmap. Используем путь Unicode → CID через
    // ToUnicode, затем GID.
    const tu = dict.get('ToUnicode')
    const map = tu.isNull() ? new Map<number, number>() : (() => {
      const b = tu.readStream()
      try {
        return parseToUnicode(b.asString())
      } finally {
        b.destroy()
      }
    })()
    const c2g = desc.get('CIDToGIDMap')
    let cidToGid = (cid: number) => cid
    if (c2g.isStream()) {
      const b = c2g.readStream()
      const bytes = b.asUint8Array().slice()
      b.destroy()
      cidToGid = (cid) => (cid * 2 + 1 < bytes.length ? (bytes[cid * 2] << 8) | bytes[cid * 2 + 1] : 0)
    }
    glyph = (cp) => {
      const cid = map.get(cp)
      return cid === undefined ? font.encodeCharacter(cp) : cidToGid(cid)
    }
  }
  return { font, glyph, name: dict.get('BaseFont').asName() }
}

/**
 * По символам, нарисованным каждым шрифтом на странице, определяем заведомо доступные глифы
 * подмножества.
 */
function usedChars(page: M.PDFPage): Map<string, Set<number>> {
  const used = new Map<string, Set<number>>()
  const st = page.toStructuredText('preserve-ligatures')
  try {
    st.walk({
      onChar(c, _o, font) {
        const set = used.get(font.getName()) ?? new Set<number>()
        set.add(c.codePointAt(0)!)
        used.set(font.getName(), set)
      },
    })
  } finally {
    st.destroy()
  }
  return used
}

/** Детерминированно выбираем шрифт, чтобы повтор операции давал тот же результат. */
export function planFont(lib: typeof M, page: M.PDFPage, style: TextStyle, text: string): FontPlan & { resolved: ResolvedFont } {
  const needed = [...new Set([...text].filter((c) => c.trim()).map((c) => c.codePointAt(0)!))]
  const base = (name: BaseFont, substituted: boolean, missing: string[]) => {
    const font = new lib.Font(name)
    return { used: name, substituted, missing, resolved: { font, glyph: (cp: number) => font.encodeCharacter(cp), name } }
  }
  if (isBase(style.font)) return base(style.font, false, [])

  const dict = pageFonts(page).get(style.font)
  const doc = dict ? loadDocFont(lib, dict) : null
  const fallback = similarBaseFont(style.font, doc ? { serif: doc.font.isSerif(), mono: doc.font.isMono(), bold: doc.font.isBold(), italic: doc.font.isItalic() } : {})
  if (!doc) return base(fallback, true, [])
  const known = usedChars(page).get(style.font) ?? new Set<number>()
  const missing = needed.filter((cp) => !known.has(cp) || doc.glyph(cp) <= 0).map((cp) => String.fromCodePoint(cp))
  if (missing.length) return base(fallback, true, missing)
  return { used: doc.name, substituted: false, missing: [], resolved: doc }
}

// ---------------------------------------------------------------------------------------
// Вёрстка.

/**
 * Заполняем строку словами до заданной ширины. При width <= 0 каждый абзац занимает одну строку.
 * Слишком длинные слова переносим по символам.
 */
export function wrapText(text: string, width: number, measure: (s: string) => number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    if (width <= 0) {
      out.push(para)
      continue
    }
    let line = ''
    for (const word of para.split(/ +/)) {
      const candidate = line ? `${line} ${word}` : word
      if (measure(candidate) <= width) {
        line = candidate
        continue
      }
      if (line) out.push(line)
      if (measure(word) <= width) {
        line = word
        continue
      }
      let chunk = ''
      for (const ch of word) {
        if (chunk && measure(chunk + ch) > width) {
          out.push(chunk)
          chunk = ch
        } else chunk += ch
      }
      line = chunk
    }
    out.push(line)
  }
  return out
}

// ---------------------------------------------------------------------------------------
// Применение правки.

/**
 * Строим таблицу ToUnicode для двухбайтовых кодов Identity-H по парам идентификаторов глифов и кодов
 * символов.
 */
export function toUnicodeCMap(map: Map<number, number>): string {
  const hex4 = (n: number) => n.toString(16).padStart(4, '0').toUpperCase()
  const utf16 = (cp: number) =>
    cp > 0xffff ? hex4(0xd800 + ((cp - 0x10000) >> 10)) + hex4(0xdc00 + ((cp - 0x10000) & 0x3ff)) : hex4(cp)
  const entries = [...map].sort((a, b) => a[0] - b[0])
  const chunks: string[] = []
  for (let i = 0; i < entries.length; i += 100) {
    const part = entries.slice(i, i + 100)
    chunks.push(`${part.length} beginbfchar\n${part.map(([g, cp]) => `<${hex4(g)}> <${utf16(cp)}>`).join('\n')}\nendbfchar`)
  }
  return [
    '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def',
    '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange',
    ...chunks,
    'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end',
  ].join('\n')
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Префикс, ещё не занятый ресурсами страницы. */
function uniqueTag(resources: M.PDFObject): string {
  const taken = (tag: string) => {
    let hit = false
    resources.forEach((dict) => {
      if (dict.isDictionary()) dict.forEach((_v, k) => (hit ||= String(k).startsWith(tag)))
    })
    return hit
  }
  let n = 1
  while (taken(`Pdfu${n}`)) n++
  return `Pdfu${n}`
}

/** Декодированный текст потока содержимого или массива потоков. */
function streamsText(contents: M.PDFObject): string {
  const parts = contents.isArray() ? Array.from({ length: contents.length }, (_, i) => contents.get(i)) : [contents]
  return parts
    .map((p) => {
      const b = p.readStream()
      try {
        return b.asString()
      } finally {
        b.destroy()
      }
    })
    .join('\n')
}

export function applyTextEdit(lib: typeof M, doc: M.PDFDocument, pageIndex: number, edit: TextEdit): FontPlan {
  const page = doc.loadPage(pageIndex)
  try {
    const plan = planFont(lib, page, edit.style, edit.text)

    if (edit.region) {
      // applyRedactions обрабатывает все метки страницы. Временно убираем пользовательские метки во
      // избежание случайного удаления при правке.
      const pending = takeRedactMarks(page)
      const r = page.createAnnotation('Redact')
      r.setRect(edit.region)
      r.update()
      page.applyRedactions(false, 0, 0, 0) // Удаляем только текст, сохраняя изображения и векторную графику.
      restoreRedactMarks(doc, page, pending)
    }
    if (!edit.text.trim()) return plan

    // Верстаем и рисуем текст в экранных координатах.
    const { font, glyph } = plan.resolved
    const size = edit.style.size
    const advance = (cp: number) => {
      const g = glyph(cp)
      return g > 0 ? font.advanceGlyph(g, 0) * size : cp === 32 ? size * 0.28 : size * 0.5
    }
    const measure = (s: string) => [...s].reduce((w, c) => w + advance(c.codePointAt(0)!), 0)
    const lines = wrapText(edit.text, edit.width, measure)
    const text = new lib.Text()
    const drawn = new Map<number, number>() // Соответствие глифов кодам символов для ToUnicode
    lines.forEach((line, i) => {
      const w = measure(line)
      const span = edit.width > 0 ? edit.width : w
      let x = edit.origin[0] + (edit.align === 'center' ? (span - w) / 2 : edit.align === 'right' ? span - w : 0)
      const y = edit.origin[1] + i * edit.lineHeight
      for (const ch of line) {
        const cp = ch.codePointAt(0)!
        const g = glyph(cp)
        if (g > 0) {
          text.showGlyph(font, [size, 0, 0, -size, x, y], g, cp)
          if (!drawn.has(g)) drawn.set(g, cp)
        }
        x += advance(cp)
      }
    })

    // Рисуем в одностраничном PDF с тем же MediaBox. Затем добавляем содержимое этой страницы к
    // исходной, присваивая ресурсам новые имена. Вставляем содержимое напрямую, чтобы упростить
    // последующее удаление данных. При обёртывании в Form XObject следующая правка заставляет MuPDF
    // создать копию объекта, которую можно потерять при сохранении с устранением дубликатов. Переходим
    // от экранных координат к пользовательским, а затем к координатам временной страницы.
    const pobj = doc.findPage(pageIndex)
    const mb = pobj.getInheritable('MediaBox')
    const [mx0, my0, mx1, my1] = [0, 1, 2, 3].map((i) => mb.get(i).asNumber())
    const [W, H] = [mx1 - mx0, my1 - my0]
    const toTemp = lib.Matrix.concat(lib.Matrix.invert(page.getTransform()), [1, 0, 0, -1, -mx0, my1])
    const out = new lib.Buffer()
    const writer = new lib.DocumentWriter(out, 'pdf', '')
    const dev = writer.beginPage([0, 0, W, H])
    dev.fillText(text, toTemp, lib.ColorSpace.DeviceRGB, edit.style.color, 1)
    dev.close()
    writer.endPage()
    writer.close()
    const tmp = lib.Document.openDocument(out.asUint8Array().slice(), 'application/pdf').asPDF()!
    try {
      const tp = tmp.findPage(0)
      let content = streamsText(tp.get('Contents'))

      // При объединении меняем имена ресурсов, исключая конфликты с ресурсами страницы.
      if (pobj.get('Resources').isNull()) pobj.put('Resources', pobj.getInheritable('Resources')) // Делаем унаследованные ресурсы локальными.
      const res = pobj.get('Resources')
      const tag = uniqueTag(res)
      tp.get('Resources').forEach((dict, category) => {
        if (!dict.isDictionary()) return
        if (res.get(category).isNull()) res.put(category, doc.newDictionary())
        dict.forEach((value, key) => {
          const name = `${tag}${key}`
          const obj = doc.graftObject(value)
          if (category === 'Font' && !plan.substituted) {
            // У подмножества шрифта может отсутствовать cmap. Без ToUnicode текст нельзя искать и
            // копировать. При записи Identity-H идентификатор CID равен номеру глифа, поэтому строим
            // таблицу по нарисованным глифам.
            obj.put('ToUnicode', doc.addStream(toUnicodeCMap(drawn), {}))
          }
          res.get(category).put(name, obj)
          content = content.replace(new RegExp(`/${escapeRegExp(String(key))}(?=[\\s/\\[<(]|$)`, 'g'), `/${name}`)
        })
      })

      // Изолируем графическое состояние исходного содержимого от добавленного.
      const cur = pobj.get('Contents')
      const arr = doc.newArray()
      arr.push(doc.addStream('q\n', {}))
      if (cur.isArray()) for (let i = 0; i < cur.length; i++) arr.push(cur.get(i))
      else if (!cur.isNull()) arr.push(cur)
      arr.push(doc.addStream(`\nQ\nq 1 0 0 1 ${mx0} ${my0} cm\n${content}\nQ\n`, {}))
      pobj.put('Contents', arr)
    } finally {
      tmp.destroy()
    }
    return plan
  } finally {
    page.destroy()
  }
}

// ---------------------------------------------------------------------------------------
// Поиск и замена.

export interface ReplaceOptions {
  caseSensitive?: boolean
  wholeWord?: boolean
}

export function findPattern(find: string, opts: ReplaceOptions): RegExp {
  const body = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(opts.wholeWord ? `(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])` : body, `gu${opts.caseSensitive ? '' : 'i'}`)
}

/** Построчная замена find на одной странице. Перевёрстываем изменённые строки в стиле их абзацев. */
export function replaceEdits(blocks: TextBlock[], find: string, replacement: string, opts: ReplaceOptions = {}): { edits: TextEdit[]; count: number } {
  if (!find) return { edits: [], count: 0 }
  const re = findPattern(find, opts)
  const edits: TextEdit[] = []
  let count = 0
  for (const b of blocks) {
    for (const line of b.lines) {
      const hits = line.text.match(re)
      if (!hits) continue
      count += hits.length
      edits.push({
        region: line.bbox,
        text: line.text.replace(re, () => replacement),
        origin: line.origin,
        width: 0,
        lineHeight: b.lineHeight,
        align: 'left',
        style: b.style,
      })
    }
  }
  return { edits, count }
}
