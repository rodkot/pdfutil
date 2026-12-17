/**
 * Локальные операции без передачи документа с устройства — установка и снятие пароля, восстановление,
 * очистка, повторное сжатие изображений, экспорт PDF в изображения и текст, сборка PDF из картинок.
 */
import type * as M from 'mupdf'
import { stripMetadata } from './annots'

// ---------------------------------------------------------------------------------------
// Шифрование.

export interface Permissions {
  print: boolean
  printHq: boolean
  copy: boolean
  modify: boolean
  annotate: boolean
  forms: boolean
  assemble: boolean
  accessibility: boolean
}

export interface ProtectSpec {
  userPassword: string
  /**
   * Пароль владельца снимает ограничения. Если он пуст, генерируем случайный, иначе при совпадении с
   * паролем открытия любой читатель получил бы полные права.
   */
  ownerPassword?: string
  permissions: Permissions
}

/** Значение /P по таблице 22 PDF 1.7 включает зарезервированные биты и выбранные разрешения. */
export function permissionBits(p: Permissions): number {
  let bits = 0xfffff0c0
  if (p.print) bits |= 1 << 2
  if (p.modify) bits |= 1 << 3
  if (p.copy) bits |= 1 << 4
  if (p.annotate) bits |= 1 << 5
  if (p.forms) bits |= 1 << 8
  if (p.accessibility) bits |= 1 << 9
  if (p.assemble) bits |= 1 << 10
  if (p.printHq) bits |= 1 << 11
  return bits | 0 // Знаковое 32-битное целое
}

/** MuPDF разделяет параметры запятыми, поэтому в паролях они недопустимы. */
function optionSafe(s: string): string {
  if (/[,=]/.test(s)) throw new RangeError('passwordChars')
  return s
}

function randomPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function protectOptions(spec: ProtectSpec): string {
  if (!spec.userPassword && !spec.ownerPassword) throw new RangeError('noPassword')
  const owner = spec.ownerPassword || randomPassword()
  return [
    'encrypt=aes-256',
    `user-password=${optionSafe(spec.userPassword)}`,
    `owner-password=${optionSafe(owner)}`,
    `permissions=${permissionBits(spec.permissions)}`,
    'garbage=compact',
    'compress',
  ].join(',')
}

// ---------------------------------------------------------------------------------------
// Очистка активного содержимого, метаданных, вложений, ссылок и комментариев.

export interface SanitizeSpec {
  javascript: boolean
  metadata: boolean
  attachments: boolean
  links: boolean
  annotations: boolean
}

/** Действия с выполнением кода или выходом за пределы документа. Переходы GoTo и URI сохраняем. */
const ACTIVE = new Set(['JavaScript', 'Launch', 'SubmitForm', 'ImportData', 'ResetForm', 'Rendition', 'Sound', 'Movie', 'GoToE'])

const nameOf = (o: M.PDFObject) => (o.isName() ? o.asName() : '')

function isActive(action: M.PDFObject): boolean {
  if (action.isArray()) {
    for (let i = 0; i < action.length; i++) if (isActive(action.get(i))) return true
    return false
  }
  if (!action.isDictionary()) return false
  if (ACTIVE.has(nameOf(action.get('S')))) return true
  const next = action.get('Next')
  return !next.isNull() && isActive(next)
}

export function sanitize(doc: M.PDFDocument, spec: SanitizeSpec): void {
  const root = doc.getTrailer().get('Root')
  const names = root.get('Names')

  if (spec.javascript) {
    if (names.isDictionary()) names.delete('JavaScript')
    const form = root.get('AcroForm')
    // Формы XFA содержат собственные сценарии. Поля AcroForm работают и без них.
    if (form.isDictionary()) form.delete('XFA')
    for (let i = 1; i < doc.countObjects(); i++) {
      let o: M.PDFObject
      try {
        o = doc.newIndirect(i).resolve()
      } catch {
        continue
      }
      if (!o.isDictionary()) continue
      // Дополнительные действия при открытии, закрытии, вводе и смене видимости страницы почти всегда
      // запускают сценарии.
      if (!o.get('AA').isNull()) o.delete('AA')
      for (const key of ['OpenAction', 'A']) {
        const a = o.get(key)
        if (!a.isNull() && isActive(a)) o.delete(key)
      }
    }
  }

  if (spec.metadata) {
    stripMetadata(doc)
    for (let i = 1; i < doc.countObjects(); i++) {
      let o: M.PDFObject
      try {
        o = doc.newIndirect(i).resolve()
      } catch {
        continue
      }
      if (!o.isDictionary()) continue
      // XMP страниц, изображений и шрифтов, внутренние данные приложений и даты изменения.
      for (const key of ['Metadata', 'PieceInfo', 'LastModified']) if (!o.get(key).isNull()) o.delete(key)
    }
  }

  if (spec.attachments && names.isDictionary()) names.delete('EmbeddedFiles')

  const n = doc.countPages()
  for (let p = 0; p < n; p++) {
    const page = doc.loadPage(p)
    try {
      page.getObject().delete('Thumb')
      for (const a of page.getAnnotations()) {
        const type = a.getType()
        const drop =
          (spec.links && type === 'Link') ||
          (spec.attachments && type === 'FileAttachment') ||
          (spec.annotations && type !== 'Link' && type !== 'Widget' && type !== 'Redact')
        if (drop) page.deleteAnnotation(a)
      }
      // В некоторых сборках getAnnotations пропускает ссылки, поэтому читаем исходный массив.
      if (spec.links) {
        const annots = page.getObject().get('Annots')
        if (annots.isArray()) {
          for (let i = annots.length - 1; i >= 0; i--) if (nameOf(annots.get(i).get('Subtype')) === 'Link') annots.delete(i)
        }
      }
    } finally {
      page.destroy()
    }
  }
}

// ---------------------------------------------------------------------------------------
// Повторное сжатие изображений.

export interface CompressSpec {
  recompressJpeg?: boolean
  /**
   * Разрешение длинной стороны изображения ограничено указанным числом точек на дюйм длинной стороны
   * страницы.
   */
  dpi: number
  /** Качество JPEG от 1 до 100. */
  quality: number
  grayscale: boolean
}

export interface CompressStats {
  images: number
  recompressed: number
}

/**
 * Перекодируем крупные цветные и серые изображения в JPEG с меньшим разрешением. Пропускаем маски,
 * двухцветные сканы CCITT и JBIG2, изображения с мягкой маской и файлы без выигрыша в размере.
 */
export function compressImages(lib: typeof M, doc: M.PDFDocument, spec: CompressSpec): CompressStats {
  let maxSide = 0
  for (let p = 0; p < doc.countPages(); p++) {
    const page = doc.loadPage(p)
    const [x0, y0, x1, y1] = page.getBounds()
    maxSide = Math.max(maxSide, x1 - x0, y1 - y0)
    page.destroy()
  }
  const limit = Math.max(64, Math.round((maxSide / 72) * spec.dpi))
  const stats: CompressStats = { images: 0, recompressed: 0 }

  for (let i = 1; i < doc.countObjects(); i++) {
    let ref: M.PDFObject
    let o: M.PDFObject
    try {
      ref = doc.newIndirect(i)
      o = ref.resolve()
    } catch {
      continue
    }
    // Только ссылка указывает на поток. После разрешения ссылки получаем его словарь.
    if (!ref.isStream() || nameOf(o.get('Subtype')) !== 'Image') continue
    stats.images++
    if (o.get('ImageMask').isBoolean() && o.get('ImageMask').asBoolean()) continue
    if (!o.get('SMask').isNull() || !o.get('Mask').isNull()) continue
    const filters = o.get('Filter')
    const filterNames = filters.isArray() ? Array.from({ length: filters.length }, (_, k) => nameOf(filters.get(k))) : [nameOf(filters)]
    if (filterNames.some((f) => f === 'CCITTFaxDecode' || f === 'JBIG2Decode' || f === 'JPXDecode')) continue
    const bpc = o.get('BitsPerComponent')
    if (bpc.isNumber() && bpc.asNumber() === 1) continue

    let image: M.Image | null = null
    let pix: M.Pixmap | null = null
    try {
      image = doc.loadImage(ref)
      const [w, h] = [image.getWidth(), image.getHeight()]
      const cs = image.getColorSpace()
      const gray = spec.grayscale || (cs !== null && cs.getNumberOfComponents() === 1)
      const isJpeg = filterNames.includes('DCTDecode')
      const scale = Math.min(1, limit / Math.max(w, h))
      // Небольшие JPEG без уменьшения разрешения и смены цвета уже оптимальны.
      if (scale === 1 && isJpeg && !spec.grayscale && !spec.recompressJpeg) continue
      if (w * h < 64 * 64) continue
      const [tw, th] = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))]
      pix = new lib.Pixmap(gray ? lib.ColorSpace.DeviceGray : lib.ColorSpace.DeviceRGB, [0, 0, tw, th], false)
      pix.clear(255)
      const dev = new lib.DrawDevice(lib.Matrix.identity, pix)
      dev.fillImage(image, [tw, 0, 0, th, 0, 0], 1)
      dev.close()
      dev.destroy()
      const jpeg = pix.asJPEG(spec.quality, false)
      const raw = ref.readRawStream()
      const before = raw.getLength()
      raw.destroy()
      if (jpeg.length >= before) continue
      ref.writeRawStream(jpeg)
      o.put('Filter', doc.newName('DCTDecode'))
      o.put('Width', tw)
      o.put('Height', th)
      o.put('BitsPerComponent', 8)
      o.put('ColorSpace', doc.newName(gray ? 'DeviceGray' : 'DeviceRGB'))
      for (const k of ['DecodeParms', 'Decode', 'Intent']) o.delete(k)
      stats.recompressed++
    } catch {
      // Если MuPDF не декодирует картинку, сохраняем её без изменений.
    } finally {
      pix?.destroy()
      image?.destroy()
    }
  }
  return stats
}

// ---------------------------------------------------------------------------------------
// Экспорт PDF в изображения и текст.

export interface ImageExportSpec {
  pages: number[]
  dpi: number
  format: 'png' | 'jpeg'
  quality: number
}

export function pageImage(lib: typeof M, doc: M.PDFDocument, index: number, spec: Omit<ImageExportSpec, 'pages'>): Uint8Array {
  const page = doc.loadPage(index)
  try {
    const s = spec.dpi / 72
    const pix = page.toPixmap(lib.Matrix.scale(s, s), lib.ColorSpace.DeviceRGB, false, true)
    try {
      return (spec.format === 'png' ? pix.asPNG() : pix.asJPEG(spec.quality, false)).slice()
    } finally {
      pix.destroy()
    }
  } finally {
    page.destroy()
  }
}

export type TextFormat = 'txt' | 'html' | 'md' | 'json'

interface StextLine { text: string; size: number; bold: boolean; y: number; x: number }

interface MdBlock { text: string; size: number; lines: StextLine[] }

function pageBlocks(page: M.PDFPage): MdBlock[] {
  const blocks: StextLine[][] = []
  let block: StextLine[] | null = null
  let line: StextLine | null = null
  page.toStructuredText('preserve-whitespace').walk({
    beginTextBlock: () => { block = [] },
    endTextBlock: () => { if (block?.length) blocks.push(block); block = null },
    beginLine: (bbox) => { line = { text: '', size: 0, bold: false, y: bbox[1], x: bbox[0] } },
    onChar: (c, _origin, font, size) => {
      if (!line) return
      line.text += c
      if (size > line.size) line.size = size
      if (font.isBold()) line.bold = true
    },
    endLine: () => { if (line && line.text.trim()) block?.push(line); line = null },
  })
  return blocks
    .map((b) => ({
      lines: b,
      size: Math.max(...b.map((l) => l.size)),
      text: b.map((l) => l.text.trim()).join(' ').replace(/(\p{L})- (\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ').trim(),
    }))
    .filter((b) => b.text)
}

/**
 * Выводим Markdown по макету всего документа. Текст крупнее основного становится заголовком, самый
 * крупный получает уровень 1. Маркированные блоки становятся списками, остальные — абзацами.
 */
function documentMarkdown(pages: MdBlock[][]): string {
  const all = pages.flat()
  // Основным считаем размер, которым набрано больше всего символов.
  const weight = new Map<number, number>()
  for (const b of all) weight.set(Math.round(b.size), (weight.get(Math.round(b.size)) ?? 0) + b.text.length)
  const body = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12
  const headingSizes = [...new Set(all.map((b) => Math.round(b.size)).filter((s) => s >= body * 1.15))].sort((a, b) => b - a)
  const level = (b: MdBlock) => {
    const i = headingSizes.indexOf(Math.round(b.size))
    if (i >= 0) return Math.min(i + 1, 6)
    return b.lines.length === 1 && b.lines[0].bold && b.text.length < 80 ? Math.min(headingSizes.length + 1, 6) : 0
  }
  return pages
    .map((blocks) =>
      blocks
        .map((b) => {
          const l = level(b)
          if (l) return `${'#'.repeat(l)} ${b.text}`
          if (/^[•·▪◦‣-]\s/.test(b.text)) return b.lines.map((x) => `- ${x.text.trim().replace(/^[•·▪◦‣-]\s*/, '')}`).join('\n')
          return b.text
        })
        .join('\n\n'),
    )
    .join('\n\n---\n\n')
}

export function documentText(doc: M.PDFDocument, format: TextFormat): string {
  const n = doc.countPages()
  const parts: string[] = []
  const mdPages: MdBlock[][] = []
  for (let i = 0; i < n; i++) {
    const page = doc.loadPage(i)
    try {
      if (format === 'md') {
        mdPages.push(pageBlocks(page))
        continue
      }
      const st = page.toStructuredText('preserve-whitespace')
      parts.push(format === 'txt' ? st.asText() : format === 'html' ? st.asHTML(i) : st.asJSON())
      st.destroy()
    } finally {
      page.destroy()
    }
  }
  switch (format) {
    case 'txt':
      return parts.join('\f\n')
    case 'md':
      return documentMarkdown(mdPages) + '\n'
    case 'json':
      return `[${parts.join(',\n')}]`
    case 'html':
      return `<!doctype html>\n<html><head><meta charset="utf-8"><title>PDF</title></head><body>\n${parts.join('\n')}\n</body></html>\n`
  }
}

// ---------------------------------------------------------------------------------------
// Сборка PDF из изображений.

export interface ImagesToPdfSpec {
  /**
   * В режиме fit размер страницы совпадает с размером изображения. При отсутствии разрешения берём 96
   * точек на дюйм.
   */
  pageSize: 'fit' | 'A4' | 'Letter'
  /** Поле в пунктах для фиксированных форматов страницы. */
  margin: number
}

const PAGE: Record<'A4' | 'Letter', [number, number]> = { A4: [595, 842], Letter: [612, 792] }

export function imagesToPdf(lib: typeof M, images: Uint8Array[], spec: ImagesToPdfSpec): Uint8Array {
  const doc = new lib.PDFDocument()
  try {
    for (const data of images) {
      const image = new lib.Image(data)
      try {
        const [iw, ih] = [image.getWidth(), image.getHeight()]
        const xres = image.getXResolution() || 96
        const yres = image.getYResolution() || 96
        const [nw, nh] = [(iw * 72) / xres, (ih * 72) / yres]
        let pw: number, ph: number, w: number, h: number
        if (spec.pageSize === 'fit') {
          ;[pw, ph, w, h] = [nw, nh, nw, nh]
        } else {
          ;[pw, ph] = PAGE[spec.pageSize]
          if (nw > nh) [pw, ph] = [ph, pw] // Альбомные изображения размещаем на альбомных страницах.
          const s = Math.min((pw - 2 * spec.margin) / nw, (ph - 2 * spec.margin) / nh, 1)
          ;[w, h] = [nw * s, nh * s]
        }
        const [x, y] = [(pw - w) / 2, (ph - h) / 2]
        const res = doc.addObject(doc.newDictionary())
        const xobj = doc.newDictionary()
        xobj.put('Im0', doc.addImage(image))
        res.put('XObject', xobj)
        const content = `q ${w.toFixed(3)} 0 0 ${h.toFixed(3)} ${x.toFixed(3)} ${y.toFixed(3)} cm /Im0 Do Q`
        doc.insertPage(-1, doc.addPage([0, 0, pw, ph], 0, res, content))
      } finally {
        image.destroy()
      }
    }
    const buf = doc.saveToBuffer('garbage=compact,compress')
    try {
      return buf.asUint8Array().slice()
    } finally {
      buf.destroy()
    }
  } finally {
    doc.destroy()
  }
}

// ---------------------------------------------------------------------------------------
// Верстаем HTML и CSS в PDF средствами MuPDF без сети. Загружаем только встроенные изображения data:.

export interface HtmlToPdfSpec {
  width: number
  height: number
  /** Поле страницы в пунктах. */
  margin: number
  /** Начальный размер шрифта в пунктах. */
  fontSize: number
}

export function htmlToPdf(lib: typeof M, html: string, spec: HtmlToPdfSpec): Uint8Array {
  const css = `<style>@page{margin:${spec.margin}pt} body{font-family:sans-serif;font-size:${spec.fontSize}pt;line-height:1.4}
pre,code{font-family:monospace;font-size:0.9em} pre{background:#f4f4f4;padding:6pt} table{border-collapse:collapse}
td,th{border:0.5pt solid #999;padding:2pt 4pt} blockquote{margin-left:12pt;padding-left:8pt;border-left:2pt solid #ccc;color:#444}
img{max-width:100%}</style>`
  const source = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + css) : `<!doctype html><html><head><meta charset="utf-8">${css}</head><body>${html}</body></html>`
  const src = lib.Document.openDocument(new TextEncoder().encode(source), 'text/html')
  const buf = new lib.Buffer()
  try {
    src.layout(spec.width, spec.height, spec.fontSize)
    const writer = new lib.DocumentWriter(buf, 'pdf', 'compress')
    for (let i = 0; i < src.countPages(); i++) {
      const page = src.loadPage(i)
      try {
        const dev = writer.beginPage(page.getBounds())
        page.run(dev, lib.Matrix.identity)
        writer.endPage()
      } finally {
        page.destroy()
      }
    }
    writer.close()
    // Движок встраивает шрифты целиком. Оставляем только использованные глифы.
    const out = lib.Document.openDocument(buf.asUint8Array().slice(), 'application/pdf').asPDF()!
    try {
      out.subsetFonts()
      const saved = out.saveToBuffer('garbage=compact,compress')
      try {
        return saved.asUint8Array().slice()
      } finally {
        saved.destroy()
      }
    } finally {
      out.destroy()
    }
  } finally {
    buf.destroy()
    src.destroy()
  }
}
