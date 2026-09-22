import { useEffect } from 'react'
import { engine } from '../engine/client'
import type { AnnotInfo } from '../engine/annots'
import type { OpenDoc } from '../store/documents'
import { cacheKey, useAnnotate } from './store'

/**
 * Загружает аннотации страницы и кэширует их по версии документа. Пока новый список не готов,
 * показывает прежний, чтобы рамки выделения не мигали.
 */
export function usePageAnnots(doc: OpenDoc, index: number): AnnotInfo[] {
  const key = cacheKey(doc.id, doc.version, index)
  const list = useAnnotate((s) => s.cache[key])
  const previous = useAnnotate((s) => s.latest[`${doc.id}:${index}`])
  useEffect(() => {
    if (list) return
    let cancelled = false
    engine()
      .annotations(doc.id, index)
      .then((l) => !cancelled && useAnnotate.getState().put(key, l), () => {})
    return () => {
      cancelled = true
    }
  }, [doc.id, index, key, list])
  return list ?? previous ?? []
}
