import { create } from 'zustand'
import type { AnnotInfo, AnnotKind, Rgb } from '../engine/annots'

/** Режим signature размещает нарисованную от руки подпись как рукописную аннотацию. */
export type Tool = 'select' | AnnotKind | 'signature'

export interface Style {
  color: Rgb
  fill: Rgb | null
  opacity: number
  width: number
  fontSize: number
}

/** Начальные цвета инструментов соответствуют привычным цветам бумажной разметки и Acrobat. */
export const TOOL_COLORS: Partial<Record<Tool, Rgb>> = {
  highlight: [1, 0.85, 0],
  underline: [0, 0.6, 0.3],
  strikeout: [0.9, 0.1, 0.1],
  squiggly: [0.9, 0.4, 0],
  note: [1, 0.85, 0],
  freetext: [0, 0, 0],
  square: [0.9, 0.1, 0.1],
  circle: [0.9, 0.1, 0.1],
  line: [0.9, 0.1, 0.1],
  arrow: [0.9, 0.1, 0.1],
  ink: [0.1, 0.3, 0.9],
  stamp: [0.8, 0.1, 0.1],
  signature: [0.1, 0.18, 0.5],
}

export const PALETTE: Rgb[] = [
  [1, 0.85, 0], [0.9, 0.1, 0.1], [0.95, 0.45, 0], [0, 0.6, 0.3], [0.1, 0.3, 0.9], [0.55, 0.25, 0.8], [0, 0, 0], [0.5, 0.5, 0.5],
]

const AUTHOR_KEY = 'pdfutil-author'
const readAuthor = () => {
  try {
    return localStorage.getItem(AUTHOR_KEY) ?? ''
  } catch {
    return ''
  }
}

interface AnnotateState {
  tool: Tool
  style: Style
  author: string
  selected: { page: number; id: string } | null
  /** Текст штампа из стандартного набора имён PDF. */
  stamp: string
  /** Ключ включает версию документа и страницу, поэтому после правки кэш автоматически устаревает. */
  cache: Record<string, AnnotInfo[]>
  /** Последний список на странице независимо от версии. Показываем его во время загрузки. */
  latest: Record<string, AnnotInfo[]>
  setTool(tool: Tool): void
  setStyle(patch: Partial<Style>): void
  setAuthor(author: string): void
  select(sel: { page: number; id: string } | null): void
  setStamp(stamp: string): void
  put(key: string, list: AnnotInfo[]): void
}

export const useAnnotate = create<AnnotateState>((set) => ({
  tool: 'select',
  style: { color: TOOL_COLORS.highlight!, fill: null, opacity: 1, width: 2, fontSize: 14 },
  author: readAuthor(),
  selected: null,
  stamp: 'Approved',
  cache: {},
  latest: {},
  setTool: (tool) =>
    set((s) => ({ tool, selected: tool === 'select' ? s.selected : null, style: { ...s.style, color: TOOL_COLORS[tool] ?? s.style.color } })),
  setStyle: (patch) => set((s) => ({ style: { ...s.style, ...patch } })),
  setAuthor: (author) => {
    try {
      localStorage.setItem(AUTHOR_KEY, author)
    } catch {
      // Сохранять между сеансами не требуется.
    }
    set({ author })
  },
  select: (selected) => set({ selected }),
  setStamp: (stamp) => set({ stamp, tool: 'stamp' }),
  put: (key, list) =>
    set((s) => {
      const [doc, , page] = key.split(':')
      return { cache: { ...s.cache, [key]: list }, latest: { ...s.latest, [`${doc}:${page}`]: list } }
    }),
}))

export const cacheKey = (docId: string, version: number, page: number) => `${docId}:${version}:${page}`

export const toCss = ([r, g, b]: Rgb, a = 1) => `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)} / ${a})`

export const newId = () => `pdfutil-${crypto.randomUUID()}`

/** Стандартные имена штампов, которые умеют рисовать просмотрщики. */
export const STAMPS = ['Approved', 'NotApproved', 'Draft', 'Final', 'Confidential', 'ForComment', 'Experimental', 'Expired', 'AsIs'] as const
