import type { Change, PagePair } from './diff'

export const STATUSES = ['pending', 'checked', 'accepted', 'error'] as const
export type Status = typeof STATUSES[number]
export interface Review { status: Status; comment: string }
export type Reviews = Record<number, Review>
export const pending: Review = { status: 'pending', comment: '' }

export function toPoints(value: number, unit: 'pt' | 'mm') {
  return Math.max(0, value) * (unit === 'mm' ? 72 / 25.4 : 1)
}

export function groupChanges(changes: Change[], grouped: boolean) {
  const groups = new Map<string, Change[]>()
  for (const ch of changes) {
    let key = String(ch.id)
    if (grouped && ch.shift?.some(Boolean)) key = ch.kind + ch.shift.map((x) => x.toFixed(1)).join('/')
    if (grouped && ch.format) key = JSON.stringify(ch.format)
    const group = groups.get(key)
    if (group) group.push(ch)
    else groups.set(key, [ch])
  }
  return Array.from(groups.values())
}

/** Учитываем обе стороны переноса, а также вставленные и удалённые пустые страницы. */
export function changedPairs(pairs: PagePair[], changes: Change[]) {
  const a = new Set(changes.flatMap((c) => c.a.map((s) => s.page)))
  const b = new Set(changes.flatMap((c) => c.b.map((s) => s.page)))
  return pairs.filter((p) => p.a === null || p.b === null || a.has(p.a) || b.has(p.b))
}

export interface Marker { change: Change; offset: number }

/** Объединяем только метки, которые физически перекрылись бы на карте. */
export function clusterMarkers(markers: Marker[], total: number, height: number) {
  const groups: { position: number; changes: Change[] }[] = []
  for (const { change, offset } of [...markers].sort((a, b) => a.offset - b.offset)) {
    const position = Math.max(0, Math.min(1, offset / total))
    const previous = groups.at(-1)
    if (previous && (position - previous.position) * height < 10) previous.changes.push(change)
    else groups.push({ position, changes: [change] })
  }
  return groups
}

/** Карта и просмотр используют одни и те же координаты. Держим по две запасные пары с каждой стороны. */
export function visibleRows(rows: { index: number; start: number }[], top: number, height: number) {
  function at(y: number) {
    let lo = 0, hi = rows.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (rows[mid].start <= y) lo = mid + 1
      else hi = mid
    }
    return Math.max(0, lo - 1)
  }
  return rows.slice(Math.max(0, at(top) - 2), at(top + height) + 3)
}
