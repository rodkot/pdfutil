import type * as M from 'mupdf'

type PDF = M.PDFDocument
type Obj = M.PDFObject

/** Сохраняем ветви полей с виджетами, переносимыми вместе со страницами. */
function selectedFields(pages: Obj[]): Obj[] {
  const fields = new Map<number, Obj>()
  const roots: Obj[] = []
  for (const page of pages) {
    page.get('Annots').forEach((annot) => {
      if (annot.get('Subtype').asName() !== 'Widget') return
      let field = annot
      while (field.isDictionary()) {
        if (field.isIndirect()) {
          if (fields.has(field.asIndirect())) break
          fields.set(field.asIndirect(), field)
        }
        const parent = field.get('Parent')
        if (!parent.isDictionary()) {
          roots.push(field)
          break
        }
        field = parent
      }
    })
  }
  for (const field of fields.values()) {
    const kids = field.get('Kids')
    for (let i = kids.length - 1; i >= 0; i--) {
      if (!fields.has(kids.get(i).asIndirect())) kids.delete(i)
    }
    // Подпись исходного файла не может подтвердить подлинность другого документа.
    if (field.get('FT').asName() === 'Sig') field.delete('V')
  }
  return roots
}

function registerFields(doc: PDF, map: M.PDFGraftMap, source: Obj, roots: Obj[]) {
  if (!roots.length) return
  const catalog = doc.getTrailer().get('Root')
  let form = catalog.get('AcroForm')
  if (!form.isDictionary()) form = catalog.put('AcroForm', doc.addObject({}))
  if (!form.get('Fields').isArray()) form.put('Fields', doc.newArray())
  if (source.isDictionary()) {
    for (const key of ['DA', 'DR', 'Q']) {
      const value = source.get(key)
      if (form.get(key).isNull() && !value.isNull()) form.put(key, map.graftObject(value))
    }
  }
  const fields = form.get('Fields')
  const names = new Set<string>()
  fields.forEach((field) => names.add(field.get('T').asString()))
  for (const root of roots) {
    const field = map.graftObject(root)
    const base = field.get('T').asString()
    let name = base
    for (let n = 2; names.has(name); n++) name = `${base} (${n})`
    if (name !== base) field.put('T', doc.newString(name))
    names.add(name)
    fields.push(field)
  }
}

/**
 * Работаем с временной копией, поскольку graftPage в MuPDF пропускает Annots. Копируем словари
 * страниц с общей таблицей ссылок для переходов, родительских полей и ответов. Сначала отделяем
 * дерево страниц, чтобы по обратным ссылкам не перенести лишние страницы.
 */
export function copyPages(doc: PDF, src: PDF, indexes: number[], at: number | number[], sourceName?: string) {
  const pages = indexes.map((i) => src.findPage(i))
  const selected = new Set(pages.map((page) => page.asIndirect()))
  const fields = selectedFields(pages)
  const form = src.getTrailer().get('Root', 'AcroForm')
  let numbers: Map<number, number> | undefined
  let named: Record<string, Obj> | undefined
  const localLinks: [Obj, Obj][] = []
  for (const page of pages) {
    for (const key of ['MediaBox', 'CropBox', 'Rotate', 'Resources']) {
      const value = page.getInheritable(key)
      if (!value.isNull()) page.put(key, value)
    }
    page.get('Annots').forEach((annot) => {
      if (!annot.get('P').isNull()) annot.put('P', page)
      const goTo = annot.get('A', 'S').asName() === 'GoTo'
      const owner = goTo ? annot.get('A') : annot
      const key = goTo ? 'D' : 'Dest'
      let dest = owner.get(key)
      // Именованные цели находятся в каталоге исходного документа за пределами копируемого дерева.
      if (dest.isName() || dest.isString()) {
        const resolved = dest.isName()
          ? src.getTrailer().get('Root', 'Dests', dest.asName())
          : (named ??= src.loadNameTree('Dests'))[dest.asString()]
        if (!resolved) return
        dest = resolved.isDictionary() ? resolved.get('D') : resolved
        if (dest.isArray()) owner.put(key, dest)
      }
      if (!dest.isArray() || !dest.get(0).isIndirect()) return
      const ref = dest.get(0).asIndirect()
      if (selected.has(ref)) return
      // Ссылка за пределы выделения должна вести к исходному файлу. Нельзя привязывать её к
      // посторонней странице с тем же номером в новом документе.
      numbers ??= new Map(Array.from({ length: src.countPages() }, (_, i) => [src.findPage(i).asIndirect(), i]))
      const index = numbers.get(ref)
      if (index !== undefined && Array.isArray(at)) {
        // При дублировании внутри документа можно оставить исходную цель.
        localLinks.push([annot, doc.findPage(index)])
        dest.put(0, 0)
        return
      }
      annot.delete('Dest')
      annot.delete('A')
      if (index !== undefined && sourceName) {
        dest.put(0, index)
        const basename = sourceName.split(/[\\/]/).pop()!.replace(/:/g, '_')
        annot.put('A', { S: src.newName('GoToR'), F: src.newString(basename), D: dest })
      }
    })
  }
  for (const page of pages) page.delete('Parent')
  const map = doc.newGraftMap()
  try {
    const copies = pages.map((page) => map.graftObject(page))
    for (const [link, target] of localLinks) {
      const copy = map.graftObject(link)
      const dest = copy.get('Dest').isArray() ? copy.get('Dest') : copy.get('A', 'D')
      dest.put(0, target)
    }
    registerFields(doc, map, form, fields)
    copies.forEach((page, i) => doc.insertPage(typeof at === 'number' ? at + i : at[i], page))
  } finally {
    map.destroy()
  }
}

/** Повторяющиеся индексы в rearrangePages указывают на один объект страницы. */
export function rearrange(doc: PDF, order: number[], open: (bytes: Uint8Array) => PDF) {
  const unique = [...new Set(order)]
  if (unique.length !== doc.countPages() || unique.some((p, i) => p !== i)) doc.rearrangePages(unique)
  if (unique.length === order.length) return

  // Один снимок на проход сохраняет общие поля и связи между копиями страниц.
  let current = unique
  while (current.length < order.length) {
    const positions: number[] = []
    const indexes: number[] = []
    const next: number[] = []
    const seen = new Set<number>()
    const first = new Map(current.map((page, i) => [page, i]))
    let at = 0
    for (const p of order) {
      if (p === current[at]) at++
      else if (!seen.has(p)) {
        seen.add(p)
        positions.push(next.length)
        indexes.push(first.get(p)!)
      } else continue
      next.push(p)
    }
    const buf = doc.saveToBuffer('encrypt=keep')
    try {
      const src = open(buf.asUint8Array().slice())
      try {
        copyPages(doc, src, indexes, positions)
      } finally {
        src.destroy()
      }
    } finally {
      buf.destroy()
    }
    current = next
  }
}
