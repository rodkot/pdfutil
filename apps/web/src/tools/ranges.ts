/**
 * Диапазоны вида «1-3, 5, 8-» задаются с единицы включительно и допускают открытые границы.
 * Возвращаем уникальные индексы с нуля в заданном порядке. При ошибке выдаём исключение.
 */
export function parsePageRanges(input: string, total: number): number[] {
  const s = input.trim()
  if (!s) return Array.from({ length: total }, (_, i) => i)
  const out: number[] = []
  const seen = new Set<number>()
  for (const part of s.split(/[,;]\s*/)) {
    const m = /^\s*(\d*)\s*(?:[-–—]\s*(\d*))?\s*$/.exec(part)
    if (!m || (!m[1] && !m[2] && !part.includes('-'))) throw new RangeError(part)
    const hasDash = /[-–—]/.test(part)
    const a = m[1] ? Number(m[1]) : 1
    const b = hasDash ? (m[2] ? Number(m[2]) : total) : a
    if (a < 1 || b < 1 || a > total || b > total) throw new RangeError(part)
    const step = a <= b ? 1 : -1
    for (let p = a; step > 0 ? p <= b : p >= b; p += step) {
      if (!seen.has(p - 1)) {
        seen.add(p - 1)
        out.push(p - 1)
      }
    }
  }
  return out
}

/** При разбиении каждый диапазон из списка «1-3, 4-6» образует отдельный документ. */
export function parseRangeGroups(input: string, total: number): number[][] {
  return input
    .split(/[,;]\s*/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => parsePageRanges(p, total))
}

/** Разбить на части по n страниц. */
export function everyN(total: number, n: number): number[][] {
  const out: number[][] = []
  for (let i = 0; i < total; i += n) out.push(Array.from({ length: Math.min(n, total - i) }, (_, k) => i + k))
  return out
}

/** Разбить по целям закладок верхнего уровня, создав отдельный документ для каждой главы. */
export function byBookmarks(total: number, starts: number[]): number[][] {
  const cuts = [...new Set(starts.filter((p) => p > 0 && p < total))].sort((a, b) => a - b)
  const bounds = [0, ...cuts, total]
  return bounds.slice(0, -1).map((from, i) => Array.from({ length: bounds[i + 1] - from }, (_, k) => from + k))
}
