/**
 * XFDF (ISO 19444-1) хранит аннотации и значения полей в XML для обмена между Acrobat и другими
 * инструментами. Координаты в словарях аннотаций заданы в пользовательском пространстве PDF. При
 * создании вызываем методы MuPDF в экранных координатах для обновления внешнего вида.
 */
import type * as M from 'mupdf'
import { setField } from './annots'

// ---------------------------------------------------------------------------------------
// Минимальный разбор XML для XFDF с поддержкой элементов, атрибутов, текста, CDATA и сущностей.

export interface XmlNode {
  name: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    return ENTITIES[e] ?? m
  })
}

export function parseXml(src: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' }
  const stack = [root]
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1]
    if (m[1] !== undefined) top.text += m[1]
    else if (m[2]) {
      if (stack.length > 1) stack.pop()
    } else if (m[3]) {
      const attrs: Record<string, string> = {}
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].replace(/^.*:/, '')] = decode(a[2] ?? a[3])
      const node: XmlNode = { name: m[3].replace(/^.*:/, ''), attrs, children: [], text: '' }
      top.children.push(node)
      if (!m[5]) stack.push(node)
    } else if (m[6]) top.text += decode(m[6])
  }
  return root
}

const child = (n: XmlNode, name: string) => n.children.find((c) => c.name === name)

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
}

// ---------------------------------------------------------------------------------------
// Экспорт.

/** Подтип PDF и соответствующий элемент XFDF. */
const ELEMENTS: Record<string, string> = {
  Text: 'text', FreeText: 'freetext', Line: 'line', Square: 'square', Circle: 'circle', Polygon: 'polygon',
  PolyLine: 'polyline', Highlight: 'highlight', Underline: 'underline', Squiggly: 'squiggly', StrikeOut: 'strikeout',
  Stamp: 'stamp', Caret: 'caret', Ink: 'ink',
}
const SUBTYPES = Object.fromEntries(Object.entries(ELEMENTS).map(([k, v]) => [v, k]))
const FLAGS = ['invisible', 'hidden', 'print', 'nozoom', 'norotate', 'noview', 'readonly', 'locked', 'togglenoview', 'lockedcontents']

const num = (n: number) => String(Math.round(n * 1000) / 1000)
const nums = (o: M.PDFObject): number[] => (o.isArray() ? Array.from({ length: o.length }, (_, i) => o.get(i)).filter((x) => x.isNumber()).map((x) => x.asNumber()) : [])
const nameOf = (o: M.PDFObject) => (o.isName() ? o.asName() : '')
const strOf = (o: M.PDFObject) => (o.isString() ? o.asString() : '')

function hexColor(o: M.PDFObject): string | null {
  let c = nums(o)
  if (c.length === 1) c = [c[0], c[0], c[0]] // Серый
  else if (c.length === 4) c = c.slice(0, 3).map((v) => (1 - v) * (1 - c[3])) // Цветовая модель CMYK
  if (c.length !== 3) return null
  return '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase()
}

export function exportXfdf(doc: M.PDFDocument, fields: Record<string, string>, filename = ''): string {
  const out: string[] = ['<?xml version="1.0" encoding="UTF-8"?>', '<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">']

  // Вложенность полей задают точки в именах.
  const names = Object.keys(fields).sort()
  if (names.length) {
    interface Tree { value?: string; kids: Map<string, Tree> }
    const tree: Tree = { kids: new Map() }
    for (const n of names) {
      let t = tree
      for (const part of n.split('.')) {
        if (!t.kids.has(part)) t.kids.set(part, { kids: new Map() })
        t = t.kids.get(part)!
      }
      t.value = fields[n]
    }
    const write = (t: Tree, indent: string): string[] =>
      [...t.kids].flatMap(([name, k]) => [
        `${indent}<field name="${esc(name)}">`,
        ...(k.value !== undefined ? [`${indent}  <value>${esc(k.value)}</value>`] : []),
        ...write(k, indent + '  '),
        `${indent}</field>`,
      ])
    out.push('  <fields>', ...write(tree, '    '), '  </fields>')
  }

  const annots: string[] = []
  for (let p = 0; p < doc.countPages(); p++) {
    const page = doc.loadPage(p)
    try {
      for (const a of page.getAnnotations()) {
        const d = a.getObject()
        const el = ELEMENTS[nameOf(d.get('Subtype'))]
        if (!el) continue
        const attrs: [string, string][] = [['page', String(p)], ['rect', nums(d.get('Rect')).map(num).join(',')]]
        const nm = strOf(d.get('NM'))
        if (nm) attrs.push(['name', nm])
        const title = strOf(d.get('T'))
        if (title) attrs.push(['title', title])
        const date = strOf(d.get('M'))
        if (date) attrs.push(['date', date])
        const subj = strOf(d.get('Subj'))
        if (subj) attrs.push(['subject', subj])
        const color = hexColor(d.get('C'))
        if (color) attrs.push(['color', color])
        const ic = hexColor(d.get('IC'))
        if (ic) attrs.push(['interior-color', ic])
        const ca = d.get('CA')
        if (ca.isNumber()) attrs.push(['opacity', num(ca.asNumber())])
        const bw = d.get('BS').isDictionary() ? d.get('BS').get('W') : d.get('Border').isArray() ? d.get('Border').get(2) : null
        if (bw?.isNumber()) attrs.push(['width', num(bw.asNumber())])
        const f = d.get('F')
        if (f.isNumber()) {
          const set = FLAGS.filter((_, i) => f.asNumber() & (1 << i))
          if (set.length) attrs.push(['flags', set.join(',')])
        }
        const irt = d.get('IRT')
        if (irt.isDictionary() && strOf(irt.get('NM'))) attrs.push(['inreplyto', strOf(irt.get('NM'))])
        const icon = nameOf(d.get('Name'))
        if (icon) attrs.push(['icon', icon])
        const qp = nums(d.get('QuadPoints'))
        if (qp.length) attrs.push(['coords', qp.map(num).join(',')])
        const l = nums(d.get('L'))
        if (l.length === 4) attrs.push(['start', `${num(l[0])},${num(l[1])}`], ['end', `${num(l[2])},${num(l[3])}`])
        const le = d.get('LE')
        if (le.isArray() && le.length === 2) attrs.push(['head', nameOf(le.get(0)) || 'None'], ['tail', nameOf(le.get(1)) || 'None'])
        const kids: string[] = []
        const contents = strOf(d.get('Contents'))
        if (contents) kids.push(`<contents>${esc(contents)}</contents>`)
        const da = strOf(d.get('DA'))
        if (da) kids.push(`<defaultappearance>${esc(da)}</defaultappearance>`)
        const ink = d.get('InkList')
        if (ink.isArray()) {
          const gestures = Array.from({ length: ink.length }, (_, i) => {
            const pts = nums(ink.get(i))
            const pairs: string[] = []
            for (let k = 0; k + 1 < pts.length; k += 2) pairs.push(`${num(pts[k])},${num(pts[k + 1])}`)
            return `<gesture>${pairs.join(';')}</gesture>`
          })
          kids.push(`<inklist>${gestures.join('')}</inklist>`)
        }
        const verts = nums(d.get('Vertices'))
        if (verts.length) {
          const pairs: string[] = []
          for (let k = 0; k + 1 < verts.length; k += 2) pairs.push(`${num(verts[k])},${num(verts[k + 1])}`)
          kids.push(`<vertices>${pairs.join(';')}</vertices>`)
        }
        const open = `<${el} ${attrs.map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}`
        annots.push(kids.length ? `    ${open}>${kids.join('')}</${el}>` : `    ${open}/>`)
      }
    } finally {
      page.destroy()
    }
  }
  if (annots.length) out.push('  <annots>', ...annots, '  </annots>')
  if (filename) out.push(`  <f href="${esc(filename)}"/>`)
  out.push('</xfdf>', '')
  return out.join('\n')
}

// ---------------------------------------------------------------------------------------
// Импорт.

function parseColor(s: string | undefined): number[] | null {
  const m = s && /^#?([0-9a-f]{6})$/i.exec(s.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255)
}

const numbers = (s: string | undefined) => (s ?? '').split(/[\s,;]+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n))

export interface XfdfImportResult {
  annotations: number
  fields: number
}

/** Добавляет аннотации и заполняет поля из XFDF. Неизвестные элементы пропускает. */
export function importXfdf(doc: M.PDFDocument, xml: string): XfdfImportResult {
  const root = child(parseXml(xml), 'xfdf')
  if (!root) throw new Error('Not an XFDF document')
  const result: XfdfImportResult = { annotations: 0, fields: 0 }

  const fieldsNode = child(root, 'fields')
  const visit = (n: XmlNode, prefix: string) => {
    for (const f of n.children.filter((c) => c.name === 'field')) {
      const name = prefix ? `${prefix}.${f.attrs.name}` : f.attrs.name
      const value = child(f, 'value')
      if (value) {
        try {
          setField(doc, name, value.text)
          result.fields++
        } catch {
          /* В документе нет такого поля. */
        }
      }
      visit(f, name)
    }
  }
  if (fieldsNode) visit(fieldsNode, '')

  const annotsNode = child(root, 'annots')
  const byName = new Map<string, M.PDFAnnotation>()
  const replies: [M.PDFAnnotation, string][] = []
  for (const n of annotsNode?.children ?? []) {
    const subtype = SUBTYPES[n.name]
    const pageIndex = Number(n.attrs.page)
    if (!subtype || !Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= doc.countPages()) continue
    const page = doc.loadPage(pageIndex)
    try {
      const ctm = page.getTransform()
      // Из пользовательских координат PDF переходим в экранные координаты методов аннотаций MuPDF.
      const pt = (x: number, y: number): [number, number] => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]
      const annot = page.createAnnotation(subtype as M.PDFAnnotationType)
      const r = numbers(n.attrs.rect)
      if (r.length === 4 && annot.hasRect()) {
        const [a, b] = [pt(r[0], r[1]), pt(r[2], r[3])]
        annot.setRect([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])])
      }
      const color = parseColor(n.attrs.color)
      if (color) annot.setColor(color as M.AnnotColor)
      const ic = parseColor(n.attrs['interior-color'])
      if (ic && annot.hasInteriorColor()) annot.setInteriorColor(ic as M.AnnotColor)
      if (n.attrs.opacity) annot.setOpacity(Number(n.attrs.opacity))
      if (n.attrs.width && annot.hasBorder()) annot.setBorderWidth(Number(n.attrs.width))
      if (n.attrs.title) annot.setAuthor(n.attrs.title)
      if (n.attrs.icon && annot.hasIcon()) annot.setIcon(n.attrs.icon)
      const q = numbers(n.attrs.coords)
      if (q.length >= 8 && annot.hasQuadPoints()) {
        const quads: M.Quad[] = []
        for (let k = 0; k + 7 < q.length; k += 8) {
          const c = [0, 2, 4, 6].flatMap((o) => pt(q[k + o], q[k + o + 1]))
          quads.push(c as M.Quad)
        }
        annot.setQuadPoints(quads)
      }
      const [s, e] = [numbers(n.attrs.start), numbers(n.attrs.end)]
      if (s.length === 2 && e.length === 2 && annot.hasLine()) annot.setLine(pt(s[0], s[1]), pt(e[0], e[1]))
      if (n.attrs.head && annot.hasLineEndingStyles()) annot.setLineEndingStyles(n.attrs.head as M.PDFAnnotationLineEndingStyle, (n.attrs.tail ?? 'None') as M.PDFAnnotationLineEndingStyle)
      const ink = child(n, 'inklist')
      if (ink && annot.hasInkList()) {
        annot.setInkList(ink.children.filter((g) => g.name === 'gesture').map((g) => {
          const v = numbers(g.text)
          const out: M.Point[] = []
          for (let k = 0; k + 1 < v.length; k += 2) out.push(pt(v[k], v[k + 1]))
          return out
        }))
      }
      const verts = child(n, 'vertices')
      if (verts && annot.hasVertices()) {
        const v = numbers(verts.text)
        const out: M.Point[] = []
        for (let k = 0; k + 1 < v.length; k += 2) out.push(pt(v[k], v[k + 1]))
        annot.setVertices(out)
      }
      const da = child(n, 'defaultappearance')
      if (da && subtype === 'FreeText') annot.getObject().put('DA', doc.newString(da.text))
      const contents = child(n, 'contents')
      if (contents) annot.setContents(contents.text)
      const obj = annot.getObject()
      if (n.attrs.name) {
        obj.put('NM', doc.newString(n.attrs.name))
        byName.set(n.attrs.name, annot)
      }
      if (n.attrs.subject) obj.put('Subj', doc.newString(n.attrs.subject))
      if (n.attrs.date) obj.put('M', doc.newString(n.attrs.date))
      if (n.attrs.flags) {
        const bits = n.attrs.flags.split(',').map((f) => FLAGS.indexOf(f.trim().toLowerCase())).filter((i) => i >= 0)
        annot.setFlags(bits.reduce((acc, i) => acc | (1 << i), 0))
      }
      if (n.attrs.inreplyto) replies.push([annot, n.attrs.inreplyto])
      annot.update()
      result.annotations++
    } finally {
      page.destroy()
    }
  }
  // Связываем ответы в ветки после создания всех аннотаций.
  for (const [annot, parent] of replies) {
    const target = byName.get(parent)
    if (target) annot.getObject().put('IRT', target.getObject())
  }
  return result
}
