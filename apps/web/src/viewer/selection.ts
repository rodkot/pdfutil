/**
 * Порядок страниц после переноса moving перед target. Значение target — прежний индекс или n для
 * вставки в конец.
 */
export function moveOrder(n: number, moving: number[], target: number): number[] {
  const set = new Set(moving)
  const rest = Array.from({ length: n }, (_, i) => i).filter((i) => !set.has(i))
  const insertAt = rest.filter((i) => i < target).length
  const sorted = [...set].sort((a, b) => a - b)
  return [...rest.slice(0, insertAt), ...sorted, ...rest.slice(insertAt)]
}

/** Общее обновление выделения щелчком, Ctrl и Shift для боковой панели и сетки страниц. */
export function nextSelection(prev: number[], index: number, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, anchor: number): number[] {
  if (e.shiftKey) {
    const [a, b] = [Math.min(anchor, index), Math.max(anchor, index)]
    return Array.from({ length: b - a + 1 }, (_, i) => a + i)
  }
  if (e.ctrlKey || e.metaKey) return prev.includes(index) ? prev.filter((p) => p !== index) : [...prev, index]
  return [index]
}
