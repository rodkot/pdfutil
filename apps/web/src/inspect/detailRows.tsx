import type { OpenDoc } from '../store/documents'
import type { PageObject } from './pageObjects'

type DetailRow = { key: string; label: string; node: React.ReactNode; plain: string }

/** Строки метаданных объекта. Значение plain используется при сравнении двух сторон. */
export function detailRows(o: PageObject, pageIndex: number, doc: OpenDoc, t: (k: string, o?: Record<string, unknown>) => string): DetailRow[] {
  const [x0, y0, x1, y1] = o.bbox
  const swatch = (c: string | null) => (c ? <span className="inline-flex items-center gap-1.5"><i className="swatch" style={{ background: c }} />{c}</span> : '—')
  const rows: DetailRow[] = []
  // Разные свойства могут получить одинаковую подпись при переводе, например габариты и размер в
  // байтах.
  const add = (key: string, node: React.ReactNode, plain?: string | number | null) => {
    const label = key.includes('.') ? t(key) : key
    const value = plain === undefined && (typeof node === 'string' || typeof node === 'number') ? node : plain
    rows.push({ key, label, node, plain: String(value ?? '') })
  }
  add('objects.page', doc.info.pages[pageIndex]?.label ?? pageIndex + 1)
  add('objects.position', `${x0}, ${y0}`)
  add('objects.size', `${Math.round((x1 - x0) * 100) / 100} × ${Math.round((y1 - y0) * 100) / 100} pt`)
  switch (o.kind) {
    case 'text':
      add('objects.font', o.font)
      add('objects.fontSize', `${o.size} pt`)
      add('objects.color', swatch(o.color), o.color)
      add('objects.baseline', `${o.origin[0]}, ${o.origin[1]}`)
      add('objects.chars', [...o.text].length)
      if (o.fontInfo) {
        add('inspect.type', o.fontInfo.type)
        add('inspect.embedding', o.fontInfo.embedded ? `${t('inspect.yes')} · ${o.fontInfo.program}${o.fontInfo.subset ? ` · ${t('inspect.subset')}` : ''}` : o.fontInfo.standard14 ? t('inspect.standard14') : t('inspect.notEmbedded'))
        add('inspect.encoding', o.fontInfo.encoding)
        add('ToUnicode', o.fontInfo.toUnicode ? '✓' : '—')
      }
      break
    case 'image':
      add('inspect.pixels', `${o.width} × ${o.height}`)
      add('objects.dpi', o.dpi[0] === o.dpi[1] ? `${o.dpi[0]}` : `${o.dpi[0]} × ${o.dpi[1]}`)
      add('inspect.colorSpace', o.colorSpace)
      add('inspect.bits', o.bitsPerComponent)
      add('inspect.compression', o.filters?.join(', ') || '—')
      add('inspect.bytes', o.bytes ? `${(o.bytes / 1024).toFixed(1)} KB` : '—')
      add('inspect.masks', o.mask ? t('inspect.yes') : t('inspect.no'))
      break
    case 'vector':
      add('objects.paint', o.stroked ? t('objects.stroke') : t('objects.fill'))
      add('objects.color', swatch(o.color), o.color)
      add('objects.shape', o.rectangle ? t('objects.rectangle') : t('objects.path'))
      break
    case 'annotation':
      add('inspect.type', o.type)
      add('objects.contents', o.contents || '—')
      add('annot.author', o.author || '—')
      add('NM', o.annotId)
      break
    case 'widget':
      add('inspect.fieldName', o.name)
      add('inspect.type', o.fieldType)
      add('inspect.value', o.value || '—')
      add('inspect.flags', o.field?.flags.join(', ') || '—')
      if (o.field?.font) add('inspect.textStyle', `/${o.field.font.resource} ${o.field.font.size || t('inspect.autoSize')}${o.field.font.size ? ' pt' : ''}`)
      if (o.field?.maxLen !== undefined) add('MaxLen', o.field.maxLen)
      break
    case 'link':
      add('objects.target', o.targetPage !== undefined ? t('objects.toPage', { page: doc.info.pages[o.targetPage]?.label ?? o.targetPage + 1 }) : o.uri)
      break
  }
  return rows
}
