import { create } from 'zustand'
import type { Align, FontPlan, TextStyle } from '../engine/textedit'
import type { Point } from '../engine/annots'
import type { Box } from '../engine/types'

export type EditTool = 'edit' | 'add' | 'image'

/** Изображение выбрано и ожидает указания места вставки. */
export interface PendingImage {
  data: Uint8Array
  width: number
  height: number
  name: string
}

/** Абзац или новый текст в редакторе на странице. */
export interface Editing {
  page: number
  /** Область исходного текста. У нового текста её нет. */
  region?: Box
  /** Положение рамки редактора в экранных координатах. */
  box: Box
  origin: Point
  /** Ширина для переноса. Ноль означает одну строку. */
  width: number
  lineHeight: number
  align: Align
  style: TextStyle
  /** Исходный шрифт доступен как «Как в документе» даже после смены шрифта. */
  originalFont: string
  original: string
  text: string
  mixed: boolean
  /** Изменения шрифта, размера, цвета и выравнивания применяем даже при прежнем тексте. */
  dirtyStyle: boolean
}

interface EditState {
  tool: EditTool
  /** Стиль нового текста. */
  newStyle: TextStyle
  editing: Editing | null
  plan: FontPlan | null
  findOpen: boolean
  image: PendingImage | null
  setImage(image: PendingImage | null): void
  setTool(tool: EditTool): void
  setNewStyle(patch: Partial<TextStyle>): void
  start(e: Editing): void
  update(patch: Partial<Pick<Editing, 'text' | 'align' | 'lineHeight' | 'dirtyStyle'>> & { style?: Partial<TextStyle> }): void
  stop(): void
  setPlan(plan: FontPlan | null): void
  setFindOpen(open: boolean): void
}

export const useEdit = create<EditState>((set) => ({
  tool: 'edit',
  newStyle: { font: 'Helvetica', size: 12, color: [0, 0, 0] },
  editing: null,
  plan: null,
  findOpen: false,
  image: null,
  setImage: (image) => set({ image, tool: image ? 'image' : 'edit' }),
  setTool: (tool) => set({ tool }),
  setNewStyle: (patch) => set((s) => ({ newStyle: { ...s.newStyle, ...patch } })),
  start: (editing) => set({ editing, plan: null }),
  update: (patch) => set((s) => (s.editing ? { editing: { ...s.editing, ...patch, style: { ...s.editing.style, ...patch.style } } } : {})),
  stop: () => set({ editing: null, plan: null }),
  setPlan: (plan) => set({ plan }),
  setFindOpen: (findOpen) => set({ findOpen }),
}))

/** Набор шрифтов CSS для отображения в редакторе текста, близкого к шрифту PDF. */
export function cssFont(name: string): React.CSSProperties {
  const n = name.replace(/^[A-Z]{6}\+/, '')
  const weight = /bold|black|heavy|semibold/i.test(n) ? 'bold' : 'normal'
  const style = /italic|oblique/i.test(n) ? 'italic' : 'normal'
  const family = /courier|mono|consol/i.test(n)
    ? '"Courier New", Courier, monospace'
    : /times|serif(?!.*sans)|roman|georgia|garamond/i.test(n) && !/sans/i.test(n)
      ? '"Times New Roman", Times, serif'
      : /dejavu/i.test(n)
        ? '"DejaVu Sans", Verdana, sans-serif'
        : 'Helvetica, Arial, sans-serif'
  return { fontStyle: style, fontWeight: weight, fontFamily: family }
}
