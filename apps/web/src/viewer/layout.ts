import { useDocuments, type OpenDoc } from '../store/documents'

export const GAP = 16
export const PAD = 24

/** Масштаб для подгонки самой широкой страницы или страницы целиком под область просмотра. */
export function fitZoom(doc: OpenDoc, mode: 'width' | 'page'): number {
  const el = document.querySelector<HTMLElement>('.viewer')
  if (!el) return 1
  const w = Math.max(...doc.info.pages.map((p) => p.width))
  const page = doc.info.pages[useDocuments.getState().currentPage] ?? doc.info.pages[0]
  const byWidth = (el.clientWidth - PAD * 2 - 16) / w
  return mode === 'width' ? byWidth : Math.min(byWidth, (el.clientHeight - PAD * 2) / page.height)
}
