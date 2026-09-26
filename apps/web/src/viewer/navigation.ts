import type { Box } from '../engine/types'
import { useDocuments } from '../store/documents'
import { useHistory } from './history'

/** Канал команды перехода к странице от боковой панели, поиска и инспектора к просмотрщику. */
export interface GotoDetail {
  page: number
  /** Необязательное смещение по вертикали в пунктах PDF для показа результатов поиска. */
  y?: number
  /** Кратко обводим область, когда она становится видимой, например поле формы. */
  flash?: Box
  /** При переходах назад и вперёд не записываем покидаемую позицию повторно. */
  silent?: boolean
}

let pending: GotoDetail | null = null

export function gotoPage(detail: GotoDetail) {
  if (!detail.silent) {
    const s = useDocuments.getState()
    if (s.activeId && s.currentPage !== detail.page) useHistory.getState().record(s.activeId, { page: s.currentPage })
  }
  // Храним запрос до обработки, поскольку при смене режима просмотрщик монтируется позже.
  pending = detail
  window.dispatchEvent(new CustomEvent<GotoDetail>('pdfutil:goto', { detail }))
}

/** Просмотрщик вызывает функцию при монтировании и каждом событии goto. */
export function takePendingGoto(): GotoDetail | null {
  const p = pending
  pending = null
  return p
}

/** Возвращает к позиции до последнего перехода. */
export function goBack() {
  const s = useDocuments.getState()
  if (!s.activeId) return
  const target = useHistory.getState().back(s.activeId, { page: s.currentPage })
  if (target) gotoPage({ ...target, silent: true })
}

export function goForward() {
  const s = useDocuments.getState()
  if (!s.activeId) return
  const target = useHistory.getState().forward(s.activeId, { page: s.currentPage })
  if (target) gotoPage({ ...target, silent: true })
}
