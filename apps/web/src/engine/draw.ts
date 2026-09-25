/**
 * Рисуем во временном одностраничном PDF того же размера, чтобы MuPDF встроил шрифты для Unicode.
 * Дописываем содержимое в исходную страницу, присваивая ресурсам свежие имена. Встраивание напрямую
 * упрощает последующее удаление данных. При использовании Form XObject MuPDF создавал бы копию,
 * которую можно потерять при устранении дубликатов.
 */
import type * as M from 'mupdf'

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
export function streamsText(contents: M.PDFObject): string {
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

export interface AppendOptions {
  /** Вызывается для каждого добавляемого шрифта, например для привязки ToUnicode. */
  onFont?: (font: M.PDFObject) => void
  /** Рисуем под имеющимся содержимым, например водяной знак позади текста. */
  underneath?: boolean
}

/**
 * Запускает draw на устройстве в экранных координатах страницы с учётом поворота и началом слева
 * вверху. Передайте toTemp в качестве ctm. Результат добавляется к странице.
 */
export function appendContent(
  lib: typeof M,
  doc: M.PDFDocument,
  pageIndex: number,
  page: M.PDFPage,
  draw: (dev: M.Device, toTemp: M.Matrix) => void,
  opts: AppendOptions = {},
): void {
  const pobj = doc.findPage(pageIndex)
  const mb = pobj.getInheritable('MediaBox')
  const [mx0, my0, mx1, my1] = [0, 1, 2, 3].map((i) => mb.get(i).asNumber())
  const [W, H] = [mx1 - mx0, my1 - my0]
  // Экранные координаты → пользовательские → координаты временной страницы.
  const toTemp = lib.Matrix.concat(lib.Matrix.invert(page.getTransform()), [1, 0, 0, -1, -mx0, my1])
  const out = new lib.Buffer()
  const writer = new lib.DocumentWriter(out, 'pdf', '')
  const dev = writer.beginPage([0, 0, W, H])
  draw(dev, toTemp)
  dev.close()
  writer.endPage()
  writer.close()
  const tmp = lib.Document.openDocument(out.asUint8Array().slice(), 'application/pdf').asPDF()!
  try {
    const tp = tmp.findPage(0)
    let content = streamsText(tp.get('Contents'))

    // При объединении меняем имена ресурсов, исключая конфликты с ресурсами страницы.
    const res = ownResources(doc, pobj)
    const tag = uniqueTag(res)
    tp.get('Resources').forEach((dict, category) => {
      if (!dict.isDictionary()) return
      if (res.get(category).isNull()) res.put(category, doc.newDictionary())
      dict.forEach((value, key) => {
        const name = `${tag}${key}`
        const obj = doc.graftObject(value)
        if (category === 'Font') opts.onFont?.(obj)
        res.get(category).put(name, obj)
        content = content.replace(new RegExp(`/${escapeRegExp(String(key))}(?=[\\s/\\[<(]|$)`, 'g'), `/${name}`)
      })
    })

    // Изолируем графическое состояние исходного содержимого от добавленного.
    const cur = pobj.get('Contents')
    const existing: M.PDFObject[] = []
    if (cur.isArray()) for (let i = 0; i < cur.length; i++) existing.push(cur.get(i))
    else if (!cur.isNull()) existing.push(cur)
    const ours = doc.addStream(`\nq 1 0 0 1 ${mx0} ${my0} cm\n${content}\nQ\n`, {})
    const arr = doc.newArray()
    if (opts.underneath) arr.push(ours)
    arr.push(doc.addStream('q\n', {}))
    for (const e of existing) arr.push(e)
    arr.push(doc.addStream('\nQ\n', {}))
    if (!opts.underneath) arr.push(ours)
    pobj.put('Contents', arr)
  } finally {
    tmp.destroy()
  }
}

/**
 * Собственный словарь Resources страницы. Унаследованные и косвенные словари могут быть общими,
 * поэтому перед добавлением ресурсов копируем их на один уровень.
 */
function ownResources(doc: M.PDFDocument, pobj: M.PDFObject): M.PDFObject {
  const direct = pobj.get('Resources')
  if (!direct.isNull() && !direct.isIndirect()) return direct
  const source = direct.isNull() ? pobj.getInheritable('Resources') : direct
  const copy = doc.newDictionary()
  if (source && !source.isNull()) {
    source.forEach((v, k) => {
      const r = v.isIndirect() ? v.resolve() : v
      if (r.isDictionary() && !r.isStream()) {
        const sub = doc.newDictionary()
        r.forEach((vv, kk) => sub.put(String(kk), vv))
        copy.put(String(k), sub)
      } else {
        copy.put(String(k), v)
      }
    })
  }
  pobj.put('Resources', copy)
  return copy
}
