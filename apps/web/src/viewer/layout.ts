import { useDocuments, type OpenDoc } from '../store/documents'
import { useView } from './viewSettings'

export const GAP = 16
export const PAD = 24

/** Масштаб для подгонки самой широкой страницы или страницы целиком под область просмотра. */
export function fitZoom(doc: OpenDoc, mode: 'width' | 'page'): number {
  const el = document.querySelector<HTMLElement>('.viewer')
  if (!el) return 1
  // В развороте две страницы стоят рядом.
  const perRow = useView.getState().layout === 'single' ? 1 : 2
  const w = Math.max(...doc.info.pages.map((p) => p.width)) * perRow + (perRow - 1) * (GAP / 2)
  const page = doc.info.pages[useDocuments.getState().currentPage] ?? doc.info.pages[0]
  const byWidth = (el.clientWidth - PAD * 2 - 16) / w
  return mode === 'width' ? byWidth : Math.min(byWidth, (el.clientHeight - PAD * 2) / page.height)
}
