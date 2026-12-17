import { create, type StoreApi, type UseBoundStore } from 'zustand'
import type { PageObject, PageObjectKind } from './pageObjects'

export const KINDS: PageObjectKind[] = ['text', 'image', 'vector', 'annotation', 'widget', 'link']

export interface Picked {
  page: number
  object: PageObject
}

export interface PageInspectState {
  kinds: PageObjectKind[]
  showAll: boolean
  hovered: Picked | null
  selected: Picked | null
  /** Объекты по страницам для отображения количества в панели. */
  counts: Record<number, Partial<Record<PageObjectKind, number>>>
  /** Загруженные объекты страниц для поиска соответствий при сравнении. */
  objects: Record<number, PageObject[]>
  set(p: Partial<Omit<PageInspectState, 'set'>>): void
}

export type PageInspectStore = UseBoundStore<StoreApi<PageInspectState>>

/**
 * У каждого просмотрщика своё хранилище. В структуре оно одно, при сравнении — по одному на сторону.
 */
export function createPageInspect(): PageInspectStore {
  return create<PageInspectState>((set) => ({
    kinds: KINDS,
    showAll: false,
    hovered: null,
    selected: null,
    counts: {},
    objects: {},
    set: (p) => set(p),
  }))
}
