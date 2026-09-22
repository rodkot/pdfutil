/**
 * Сортируем результаты палитры и поиска инструментов. Точная подстрока важнее совпадений начала слов.
 * Разрозненные буквы совпадением не считаем.
 */
export function toolFilter(value: string, search: string, keywords: string[] = []): number {
  const q = search.trim().toLowerCase()
  if (!q) return 1
  const hay = [value, ...keywords].join(' ').toLowerCase()
  const at = hay.indexOf(q)
  if (at === 0) return 1
  if (at > 0) return /[\s(→/-]/.test(hay[at - 1]) ? 0.9 : 0.7
  const words = hay.split(/[\s()→/,.-]+/).filter(Boolean)
  const parts = q.split(/\s+/)
  return parts.every((p) => words.some((w) => w.startsWith(p))) ? 0.5 : 0
}
