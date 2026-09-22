import type { Box } from '../engine/types'

/** Канал команды перехода к странице от боковой панели, поиска и инспектора к просмотрщику. */
export interface GotoDetail {
  page: number
  /** Необязательное смещение по вертикали в пунктах PDF для показа результатов поиска. */
  y?: number
  /** Кратко обводим область, когда она становится видимой, например поле формы. */
  flash?: Box
}

let pending: GotoDetail | null = null

export function gotoPage(detail: GotoDetail) {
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
