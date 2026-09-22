/**
 * Предварительная проверка доступности в браузере по PDF/UA (ISO 14289) и протоколу Matterhorn.
 * Порядок чтения и смысл альтернативного текста проверяет человек. Результат не является
 * сертификатом.
 */
import type * as M from 'mupdf'
import { docInfo, listFields, listFonts } from '../inspect/inspect'

export type CheckStatus = 'pass' | 'fail' | 'warn' | 'info'

export interface A11yCheck {
  id: string
  status: CheckStatus
  /** Числа или названия для сообщения. */
  params?: Record<string, string | number>
}

const nameOf = (o: M.PDFObject) => (o.isName() ? o.asName() : '')

/** Обходит дерево структуры с ограничением глубины и размера для повреждённых файлов. */
function walkStruct(root: M.PDFObject, visit: (el: M.PDFObject) => void) {
  const seen = new Set<number>()
  let budget = 50_000
  const go = (node: M.PDFObject, depth: number) => {
    if (budget-- <= 0 || depth > 100) return
    if (node.isIndirect()) {
      const n = node.asIndirect()
      if (seen.has(n)) return
      seen.add(n)
    }
    if (node.isArray()) {
      for (let i = 0; i < node.length; i++) go(node.get(i), depth + 1)
      return
    }
    if (!node.isDictionary()) return
    if (!node.get('S').isNull()) visit(node)
    const k = node.get('K')
    if (!k.isNull()) go(k, depth + 1)
  }
  go(root.get('K'), 0)
}

export function checkAccessibility(doc: M.PDFDocument): A11yCheck[] {
  const checks: A11yCheck[] = []
  const root = doc.getTrailer().get('Root')
  const info = docInfo(doc)

  // Размеченный PDF с деревом структуры.
  const marked = root.get('MarkInfo').isDictionary() && root.get('MarkInfo').get('Marked').isBoolean() && root.get('MarkInfo').get('Marked').asBoolean()
  const tree = root.get('StructTreeRoot')
  checks.push({ id: 'tagged', status: marked && tree.isDictionary() ? 'pass' : 'fail' })

  // Рисункам нужен альтернативный текст. Заголовки и таблицы считаем для справки.
  if (tree.isDictionary()) {
    let figures = 0
    let missingAlt = 0
    let headings = 0
    let tables = 0
    const roleMap = tree.get('RoleMap')
    const role = (s: string) => {
      const mapped = roleMap.isDictionary() ? roleMap.get(s) : null
      return mapped && mapped.isName() ? mapped.asName() : s
    }
    walkStruct(tree, (el) => {
      const s = role(nameOf(el.get('S')))
      if (s === 'Figure') {
        figures++
        const alt = el.get('Alt')
        const actual = el.get('ActualText')
        if (!(alt.isString() && alt.asString().trim()) && !(actual.isString() && actual.asString().trim())) missingAlt++
      } else if (/^H\d?$/.test(s)) headings++
      else if (s === 'Table') tables++
    })
    checks.push({ id: 'altText', status: figures === 0 ? 'info' : missingAlt ? 'fail' : 'pass', params: { figures, missing: missingAlt } })
    checks.push({ id: 'structure', status: 'info', params: { headings, tables } })
  }

  // Язык и заголовок.
  checks.push({ id: 'language', status: info.language ? 'pass' : 'fail', params: { lang: info.language ?? '' } })
  const title = info.info.Title?.trim()
  checks.push({ id: 'title', status: title ? 'pass' : 'fail', params: { title: title ?? '' } })
  const prefs = root.get('ViewerPreferences')
  const displayTitle = prefs.isDictionary() && prefs.get('DisplayDocTitle').isBoolean() && prefs.get('DisplayDocTitle').asBoolean()
  checks.push({ id: 'displayTitle', status: displayTitle ? 'pass' : 'warn' })

  // Проверяем встраивание шрифтов и сопоставление с Unicode.
  const fonts = listFonts(doc)
  const notEmbedded = fonts.filter((f) => f.warnings.includes('notEmbedded')).map((f) => f.baseName)
  const noUnicode = fonts.filter((f) => f.warnings.includes('noToUnicode')).map((f) => f.baseName)
  checks.push({ id: 'fontsEmbedded', status: notEmbedded.length ? 'fail' : 'pass', params: { fonts: notEmbedded.join(', '), count: notEmbedded.length } })
  checks.push({ id: 'fontsUnicode', status: noUnicode.length ? 'fail' : 'pass', params: { fonts: noUnicode.join(', '), count: noUnicode.length } })

  // Порядок перехода по Tab должен соответствовать структуре. Страницам без текста с изображениями
  // нужно OCR.
  let badTabs = 0
  let imageOnly = 0
  let links = 0
  let linksNoText = 0
  for (let i = 0; i < doc.countPages(); i++) {
    const page = doc.loadPage(i)
    try {
      const annots = page.getObject().get('Annots')
      if (annots.isArray() && annots.length && nameOf(page.getObject().get('Tabs')) !== 'S') badTabs++
      if (annots.isArray()) {
        for (let k = 0; k < annots.length; k++) {
          const a = annots.get(k)
          if (nameOf(a.get('Subtype')) !== 'Link') continue
          links++
          const c = a.get('Contents')
          if (!(c.isString() && c.asString().trim())) linksNoText++
        }
      }
      const text = page.toStructuredText('').asText().trim()
      if (!text && pageHasImage(page)) imageOnly++
    } catch {
      /* Если страницу не прочитать, остальные проверки продолжаются. */
    } finally {
      page.destroy()
    }
  }
  checks.push({ id: 'tabOrder', status: badTabs ? 'fail' : 'pass', params: { pages: badTabs } })
  checks.push({ id: 'scanned', status: imageOnly ? 'fail' : 'pass', params: { pages: imageOnly } })
  if (links) checks.push({ id: 'links', status: linksNoText ? 'warn' : 'pass', params: { links, missing: linksNoText } })

  // Полям требуется описание в подсказке /TU.
  const fields = listFields(doc).filter((f) => f.kind !== 'unknown')
  if (fields.length) {
    let noTooltip = 0
    for (let i = 1; i < doc.countObjects(); i++) {
      let o: M.PDFObject
      try {
        o = doc.newIndirect(i).resolve()
      } catch {
        continue
      }
      if (!o.isDictionary() || o.get('FT').isNull() || !o.get('Kids').isNull()) continue
      const tu = o.get('TU')
      const parentTu = o.get('Parent').isDictionary() ? o.get('Parent').get('TU') : null
      if (!(tu.isString() && tu.asString().trim()) && !(parentTu?.isString() && parentTu.asString().trim())) noTooltip++
    }
    checks.push({ id: 'fieldTooltips', status: noTooltip ? 'fail' : 'pass', params: { fields: fields.length, missing: noTooltip } })
  }

  // Шифрование не должно мешать вспомогательным технологиям.
  if (info.encryption && info.encryption !== 'None' && info.permissions.accessibility === false) checks.push({ id: 'permissions', status: 'fail' })

  // Признак PDF/UA в метаданных XMP.
  checks.push({ id: 'pdfuaId', status: pdfuaPart(doc) ? 'pass' : 'info', params: { part: pdfuaPart(doc) ?? '' } })
  return checks
}

function pageHasImage(page: M.PDFPage): boolean {
  let found = false
  const res = page.getObject().get('Resources')
  const xobj = res.isDictionary() ? res.get('XObject') : null
  xobj?.forEach((v) => {
    if (nameOf(v.get('Subtype')) === 'Image') found = true
  })
  return found
}

function pdfuaPart(doc: M.PDFDocument): string | null {
  const meta = doc.getTrailer().get('Root').get('Metadata')
  if (!meta.isStream()) return null
  try {
    return /pdfuaid:part(?:="|>)(\d)/.exec(meta.readStream().asString())?.[1] ?? null
  } catch {
    return null
  }
}
