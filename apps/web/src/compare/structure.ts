/**
 * Сравниваем структуру двух PDF помимо содержимого страниц — свойства, шрифты, поля, пометки,
 * закладки, вложения, слои и страницы.
 */

export interface StructSnapshot {
  properties: Record<string, string>
  fonts: Record<string, string>
  fields: Record<string, string>
  annotations: Record<string, string>
  bookmarks: Record<string, string>
  attachments: Record<string, string>
  layers: Record<string, string>
  pages: Record<string, string>
}

export type Section = keyof StructSnapshot
export const SECTIONS: Section[] = ['properties', 'pages', 'fonts', 'fields', 'annotations', 'bookmarks', 'attachments', 'layers']

export type ItemStatus = 'added' | 'removed' | 'changed' | 'same'

export interface StructItem {
  key: string
  a: string | null
  b: string | null
  status: ItemStatus
}

export interface StructDiff {
  sections: { section: Section; items: StructItem[]; changed: number }[]
  changed: number
}

export function diffStructure(a: StructSnapshot, b: StructSnapshot): StructDiff {
  const sections = SECTIONS.map((section) => {
    const [ma, mb] = [a[section], b[section]]
    const keys = [...new Set([...Object.keys(ma), ...Object.keys(mb)])].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }))
    const items: StructItem[] = keys.map((key) => {
      const [va, vb] = [key in ma ? ma[key] : null, key in mb ? mb[key] : null]
      const status: ItemStatus = va === null ? 'added' : vb === null ? 'removed' : va === vb ? 'same' : 'changed'
      return { key, a: va, b: vb, status }
    })
    return { section, items, changed: items.filter((i) => i.status !== 'same').length }
  })
  return { sections, changed: sections.reduce((n, s) => n + s.changed, 0) }
}

/** Обеспечиваем уникальность ключей в коллекции суффиксами « (2)», « (3)» и далее. */
export function uniqueKey(map: Record<string, string>, key: string): string {
  if (!(key in map)) return key
  for (let i = 2; ; i++) if (!(`${key} (${i})` in map)) return `${key} (${i})`
}
