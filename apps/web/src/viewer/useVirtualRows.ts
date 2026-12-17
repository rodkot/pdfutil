import { elementScroll, observeElementOffset, observeElementRect, Virtualizer, type VirtualizerOptions } from '@tanstack/react-virtual'
import { useLayoutEffect, useState, useSyncExternalStore } from 'react'

type RowOptions<T extends HTMLElement> = Pick<VirtualizerOptions<T, Element>,
  'count' | 'getScrollElement' | 'estimateSize' | 'overscan'>

/** Подписываемся на видимые строки и общую высоту, поскольку ссылка на виртуализатор стабильна. */
export function useVirtualRows<T extends HTMLElement>(options: RowOptions<T>) {
  const [{ list, subscribe }] = useState(() => {
    const listeners = new Set<() => void>()
    const list = new Virtualizer<T, Element>({
      ...options,
      observeElementRect,
      observeElementOffset,
      scrollToFn: elementScroll,
      onChange: () => listeners.forEach((notify) => notify()),
    })
    const subscribe = (notify: () => void) => {
      listeners.add(notify)
      return () => { listeners.delete(notify) }
    }
    return { list, subscribe }
  })

  // Обновляем количество до чтения строк, чтобы при сокращении списка не отображать устаревшие
  // индексы.
  list.setOptions({ ...list.options, ...options })
  useLayoutEffect(() => list._didMount(), [list])
  useLayoutEffect(() => list._willUpdate())

  const items = useSyncExternalStore(subscribe, list.getVirtualItems)
  const totalSize = useSyncExternalStore(subscribe, list.getTotalSize)
  return { items, totalSize, measure: list.measure, measureElement: list.measureElement, scrollToIndex: list.scrollToIndex }
}
