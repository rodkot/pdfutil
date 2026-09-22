/** В воркере собирает снимок структуры документа для сравнения. */
import type * as M from 'mupdf'
import { listAnnots } from '../engine/annots'
import type { OutlineNode } from '../engine/types'
import { docInfo, listFields, listFonts } from '../inspect/inspect'
import { uniqueKey, type StructSnapshot } from './structure'

const round = (n: number) => Math.round(n)
const rgb = (c: [number, number, number] | null) => (c ? '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('') : '')

export function structSnapshot(doc: M.PDFDocument, outline: OutlineNode[]): StructSnapshot {
  const info = docInfo(doc)
  const s: StructSnapshot = { properties: {}, fonts: {}, fields: {}, annotations: {}, bookmarks: {}, attachments: {}, layers: {}, pages: {} }

  for (const [k, v] of Object.entries(info.info)) if (v) s.properties[k] = v
  s.properties['PDF'] = info.version
  s.properties['Encryption'] = info.encryption || '—'
  s.properties['Tagged'] = info.tagged ? 'yes' : 'no'
  if (info.pdfa) s.properties['PDF/A'] = info.pdfa
  if (info.language) s.properties['Lang'] = info.language
  if (info.pageLayout) s.properties['PageLayout'] = info.pageLayout
  if (info.pageMode) s.properties['PageMode'] = info.pageMode
  s.properties['XMP'] = info.xmp ? 'yes' : 'no'
  s.properties['JavaScript'] = String(info.javascript.length)

  s.pages['count'] = String(info.pages.length)
  for (const p of info.pages) {
    s.pages[`${p.index + 1}`] = `${round(p.widthMm)}×${round(p.heightMm)} mm${p.rotation ? `, ${p.rotation}°` : ''}${p.cropped ? ', crop' : ''}${p.label && p.label !== String(p.index + 1) ? `, «${p.label}»` : ''}`
  }

  for (const f of listFonts(doc)) {
    const key = uniqueKey(s.fonts, f.baseName)
    s.fonts[key] = [f.type, f.embedded ? (f.subset ? 'embedded subset' : 'embedded') : 'not embedded', f.encoding].filter(Boolean).join(', ')
  }

  for (const f of listFields(doc)) {
    const font = f.font ? `${f.font.baseFont ?? f.font.resource} ${f.font.size || 'auto'}` : ''
    s.fields[uniqueKey(s.fields, f.name)] = [f.kind, f.value && `= ${f.value}`, font, f.flags.join(' ')].filter(Boolean).join(' · ')
  }

  for (let i = 0; i < doc.countPages(); i++) {
    const page = doc.loadPage(i)
    try {
      for (const a of listAnnots(page, i)) {
        if (a.type === 'Widget') continue
        const text = (a.contents || a.markedText || '').replace(/\s+/g, ' ').trim()
        const key = uniqueKey(s.annotations, `${i + 1} · ${a.type}${text ? ` · ${text.slice(0, 40)}` : ''}`)
        s.annotations[key] = [a.author, text, rgb(a.color), a.bounds.map(round).join(',')].filter(Boolean).join(' · ')
      }
    } finally {
      page.destroy()
    }
  }

  const walk = (nodes: OutlineNode[], path: string) => {
    for (const n of nodes) {
      const key = uniqueKey(s.bookmarks, path ? `${path} / ${n.title}` : n.title)
      s.bookmarks[key] = n.page === null ? '—' : `p. ${n.page + 1}`
      walk(n.children, key)
    }
  }
  walk(outline, '')

  for (const a of info.attachments) s.attachments[uniqueKey(s.attachments, a.name)] = [a.size !== null ? `${a.size} B` : '', a.description].filter(Boolean).join(' · ')
  for (const l of info.layers) s.layers[uniqueKey(s.layers, l.name)] = l.visible ? 'visible' : 'hidden'
  return s
}
