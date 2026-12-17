/**
 * Подписание PDF по PAdES (ETSI.CAdES.detached). prepareSignature() добавляет поле со словарём /V и
 * местом для /ByteRange и /Contents. Инкрементная запись сохраняет подписанные редакции. locate()
 * находит заполнители в байтах. При расчёте хеша исключаем /Contents, формируем CMS и записываем
 * диапазон и подпись через embed() в выделенное место без изменения смещений.
 */
import type * as M from 'mupdf'
import { fitStrokes, type Handwriting } from './handwriting'
import type { Box } from '../engine/types'

/** Для подписи CMS в DER, цепочки сертификатов и метки времени резервируем 16 КиБ. */
export const SIGNATURE_SPACE = 16384
/** Наибольшее 32-битное целое MuPDF занимает 10 цифр. Этого достаточно для смещений. */
const PLACEHOLDER = 2147483647

export interface SignatureOptions {
  fieldName: string
  /** Страница и экранная рамка видимой подписи. При отсутствии подпись невидимая. */
  page?: number
  rect?: Box
  /** Строки текста в рамке видимой подписи. */
  appearance?: string[]
  /** Рукописная подпись слева от текста или во всей рамке, если текста нет. */
  handwriting?: Handwriting
  name?: string
  reason?: string
  location?: string
  contactInfo?: string
  date?: Date
}

/** Строка даты PDF, например D:20260922165500+07'00'. */
export function pdfDate(d: Date): string {
  const p = (n: number) => String(Math.abs(n)).padStart(2, '0')
  const off = -d.getTimezoneOffset()
  return `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${off >= 0 ? '+' : '-'}${p(Math.trunc(off / 60))}'${p(off % 60)}'`
}

/** Рисует видимую подпись в объекте Form XObject размером w×h. */
function appearanceStream(lib: typeof M, doc: M.PDFDocument, w: number, h: number, lines: string[], hw?: Handwriting): M.PDFObject {
  const buf = new lib.Buffer()
  const writer = new lib.DocumentWriter(buf, 'pdf', '')
  const dev = writer.beginPage([0, 0, w, h])
  const border = new lib.Path()
  border.rect(0.75, 0.75, w - 0.75, h - 0.75)
  const stroke = new lib.StrokeState({ lineCap: 'Butt', lineJoin: 'Miter', lineWidth: 1, miterLimit: 10 })
  dev.strokePath(border, stroke, lib.Matrix.identity, lib.ColorSpace.DeviceRGB, [0.1, 0.3, 0.7], 1)

  const pad = Math.min(6, h * 0.1)
  // Рукописная подпись занимает левую часть поля, а при отсутствии текста — поле целиком.
  let textX = pad
  if (hw) {
    const area = lines.length ? Math.min(w * 0.45, (h - 2 * pad) * hw.aspect + 2 * pad) : w
    const ink = new lib.Path()
    for (const s of fitStrokes(hw, [0, 0, area, h], pad)) {
      s.forEach(([x, y], i) => (i ? ink.lineTo(x, y) : ink.moveTo(x, y)))
    }
    const pen = new lib.StrokeState({ lineCap: 'Round', lineJoin: 'Round', lineWidth: Math.max(0.8, Math.min(2, h / 35)), miterLimit: 10 })
    dev.strokePath(ink, pen, lib.Matrix.identity, lib.ColorSpace.DeviceRGB, [0.05, 0.12, 0.45], 1)
    textX = area
  }

  const font = new lib.Font('Helvetica')
  const bold = new lib.Font('Helvetica-Bold')
  // Уменьшаем текст, пока самая длинная строка не поместится по ширине, а все строки — по высоте.
  const width = (f: M.Font, s: string, size: number) => [...s].reduce((acc, c) => acc + f.advanceGlyph(Math.max(0, f.encodeCharacter(c.codePointAt(0)!)), 0) * size, 0)
  let size = Math.min(14, (h - 2 * pad) / (lines.length * 1.25))
  while (size > 4 && lines.some((l, i) => width(i === 0 ? bold : font, l, size) > w - textX - pad)) size -= 0.5
  const text = new lib.Text()
  lines.forEach((line, i) => {
    text.showString(i === 0 ? bold : font, [size, 0, 0, -size, textX, pad + size * (i + 1) * 1.2 - size * 0.2], line)
  })
  if (lines.length) dev.fillText(text, lib.Matrix.identity, lib.ColorSpace.DeviceRGB, [0.05, 0.15, 0.4], 1)
  dev.close()
  writer.endPage()
  writer.close()

  const tmp = lib.Document.openDocument(buf.asUint8Array().slice(), 'application/pdf').asPDF()!
  try {
    const page = tmp.findPage(0)
    const contents = page.get('Contents')
    const parts = contents.isArray() ? Array.from({ length: contents.length }, (_, i) => contents.get(i)) : [contents]
    const body = parts.map((p) => p.readStream().asString()).join('\n')
    return doc.addStream(body, {
      Type: doc.newName('XObject'),
      Subtype: doc.newName('Form'),
      BBox: [0, 0, w, h],
      Resources: doc.graftObject(page.get('Resources')),
    })
  } finally {
    tmp.destroy()
  }
}

/** Добавляет поле подписи с заполнителями и возвращает инкрементно записанные байты. */
export function prepareSignature(lib: typeof M, doc: M.PDFDocument, opts: SignatureOptions): Uint8Array {
  const root = doc.getTrailer().get('Root')
  let form = root.get('AcroForm')
  if (form.isNull()) {
    form = doc.addObject(doc.newDictionary())
    root.put('AcroForm', form)
  }
  if (form.get('Fields').isNull()) form.put('Fields', doc.newArray())
  form.put('SigFlags', 3) // Флаги наличия подписей SignaturesExist и разрешения только дополнений AppendOnly

  const pageIndex = opts.page ?? 0
  const page = doc.loadPage(pageIndex)
  try {
    const widget = page.createAnnotation('Widget')
    widget.setRect(opts.rect ?? [0, 0, 0, 0])
    const w = widget.getObject()
    w.put('FT', doc.newName('Sig'))
    w.put('T', doc.newString(opts.fieldName))
    w.put('F', opts.rect ? 4 : 2 | 4) // Выводить на печать. Невидимые подписи также скрываем.
    w.put('P', page.getObject())

    const v = doc.addObject(doc.newDictionary())
    v.put('Type', doc.newName('Sig'))
    v.put('Filter', doc.newName('Adobe.PPKLite'))
    v.put('SubFilter', doc.newName('ETSI.CAdES.detached'))
    const br = doc.newArray()
    for (const n of [0, PLACEHOLDER, PLACEHOLDER, PLACEHOLDER]) br.push(n)
    v.put('ByteRange', br)
    v.put('Contents', doc.newByteString(new Uint8Array(SIGNATURE_SPACE)))
    v.put('M', doc.newString(pdfDate(opts.date ?? new Date())))
    if (opts.name) v.put('Name', doc.newString(opts.name))
    if (opts.reason) v.put('Reason', doc.newString(opts.reason))
    if (opts.location) v.put('Location', doc.newString(opts.location))
    if (opts.contactInfo) v.put('ContactInfo', doc.newString(opts.contactInfo))
    w.put('V', v)

    if (opts.rect && (opts.appearance?.length || opts.handwriting)) {
      const [x0, y0, x1, y1] = opts.rect
      const ap = doc.newDictionary()
      ap.put('N', appearanceStream(lib, doc, x1 - x0, y1 - y0, opts.appearance ?? [], opts.handwriting))
      w.put('AP', ap)
    }
    form.get('Fields').push(w)
  } finally {
    page.destroy()
  }
  const out = doc.saveToBuffer('incremental')
  try {
    return out.asUint8Array().slice()
  } finally {
    out.destroy()
  }
}

export interface Placeholders {
  /** Смещения открывающего символа < у шестнадцатеричной строки /Contents и позиции сразу за >. */
  contentsStart: number
  contentsEnd: number
  /** Смещения текста массива ByteRange в квадратных скобках. */
  byteRangeStart: number
  byteRangeEnd: number
}

const ascii = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes)

export function locate(bytes: Uint8Array): Placeholders {
  const text = ascii(bytes)
  const zeros = '0'.repeat(SIGNATURE_SPACE * 2)
  const contentsStart = text.lastIndexOf(`<${zeros}>`)
  if (contentsStart < 0) throw new Error('Signature placeholder not found')
  const contentsEnd = contentsStart + zeros.length + 2
  // Массив /ByteRange находится в одном объекте с /Contents до или после него.
  const objStart = text.lastIndexOf(' obj', contentsStart)
  const objEnd = text.indexOf('endobj', contentsEnd)
  const inObj = text.slice(objStart, objEnd)
  const brKey = inObj.indexOf('/ByteRange')
  const byteRangeStart = brKey < 0 ? -1 : objStart + inObj.indexOf('[', brKey)
  const byteRangeEnd = text.indexOf(']', byteRangeStart) + 1
  if (brKey < 0 || byteRangeStart < 0 || !text.slice(byteRangeStart, byteRangeEnd).includes(String(PLACEHOLDER))) {
    throw new Error('ByteRange placeholder not found')
  }
  return { contentsStart, contentsEnd, byteRangeStart, byteRangeEnd }
}

/** Записывает итоговый ByteRange с дополнением до прежней длины и возвращает диапазоны. */
export function fillByteRange(bytes: Uint8Array, p: Placeholders): [number, number, number, number] {
  const range: [number, number, number, number] = [0, p.contentsStart, p.contentsEnd, bytes.length - p.contentsEnd]
  const width = p.byteRangeEnd - p.byteRangeStart
  const text = `[${range.join(' ')}]`
  if (text.length > width) throw new Error('ByteRange does not fit')
  bytes.set(new TextEncoder().encode(text.padEnd(width, ' ')), p.byteRangeStart)
  return range
}

/** Байты, охваченные подписью. */
export function signedBytes(bytes: Uint8Array, range: number[]): Uint8Array {
  const out = new Uint8Array(range[1] + range[3])
  out.set(bytes.subarray(range[0], range[0] + range[1]), 0)
  out.set(bytes.subarray(range[2], range[2] + range[3]), range[1])
  return out
}

/**
 * Записывает подпись DER в /Contents в шестнадцатеричном виде с заполнением свободного места нулями.
 */
export function embed(bytes: Uint8Array, p: Placeholders, der: Uint8Array): void {
  if (der.length > SIGNATURE_SPACE) throw new Error(`Signature too large (${der.length} > ${SIGNATURE_SPACE} bytes)`)
  const hex = Array.from(der, (b) => b.toString(16).padStart(2, '0')).join('').padEnd(SIGNATURE_SPACE * 2, '0')
  bytes.set(new TextEncoder().encode(hex), p.contentsStart + 1)
}

/**
 * Полная перезапись делает прежние подписи недействительными. Удаляем и их поля с видимыми виджетами.
 */
export function removeSignatures(doc: M.PDFDocument): void {
  const root = doc.getTrailer().get('Root')
  const form = root.get('AcroForm')
  if (!form.isDictionary()) return
  const widgets = new Set<number>()
  const prune = (fields: M.PDFObject, signed = false, inheritedType = '') => {
    for (let i = fields.length - 1; i >= 0; i--) {
      const field = fields.get(i)
      const type = field.get('FT').asName() || inheritedType
      const remove = signed || (type === 'Sig' && field.get('V').isDictionary())
      prune(field.get('Kids'), remove, type)
      if (remove) {
        if (field.isIndirect()) widgets.add(field.asIndirect())
        fields.delete(i)
      }
    }
  }
  prune(form.get('Fields'))
  if (!widgets.size) return
  form.delete('SigFlags')
  root.delete('Perms')
  root.delete('DSS')
  for (let i = 0; i < doc.countPages(); i++) {
    const annots = doc.findPage(i).get('Annots')
    for (let j = annots.length - 1; j >= 0; j--) {
      if (widgets.has(annots.get(j).asIndirect())) annots.delete(j)
    }
  }
}

/** Поля с установленной подписью из исходного файла для проверки. */
export function readSignatures(doc: M.PDFDocument): import('./cms').RawSignature[] {
  const out: import('./cms').RawSignature[] = []
  const pageOf = new Map<number, number>()
  for (let i = 0; i < doc.countPages(); i++) {
    doc.findPage(i).get('Annots').forEach((a) => {
      if (a.isIndirect()) pageOf.set(a.asIndirect(), i)
    })
  }
  const str = (o: M.PDFObject) => (o.isString() ? o.asString() : undefined)
  const visit = (field: M.PDFObject, prefix: string, inheritedFT: string) => {
    const t = str(field.get('T'))
    const name = t ? (prefix ? `${prefix}.${t}` : t) : prefix
    const ft = field.get('FT').isName() ? field.get('FT').asName() : inheritedFT
    const kids = field.get('Kids')
    if (kids.isArray()) kids.forEach((k) => visit(k, name, ft))
    const v = field.get('V')
    if (ft !== 'Sig' || !v.isDictionary()) return
    const br: number[] = []
    v.get('ByteRange').forEach((n) => br.push(n.asNumber()))
    out.push({
      fieldName: name,
      page: field.isIndirect() ? (pageOf.get(field.asIndirect()) ?? null) : null,
      byteRange: br,
      contents: v.get('Contents').asByteString().slice(),
      subFilter: v.get('SubFilter').isName() ? v.get('SubFilter').asName() : '',
      signedAt: str(v.get('M')) ?? null,
      name: str(v.get('Name')),
      reason: str(v.get('Reason')),
      location: str(v.get('Location')),
    })
  }
  doc.getTrailer().get('Root', 'AcroForm', 'Fields').forEach((f) => visit(f, '', '')) // Чтение по пути с обработкой null
  return out
}
