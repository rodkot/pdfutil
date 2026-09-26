/**
 * История переходов своя для каждого документа. При переходе из оглавления, по ссылке, результату
 * поиска или миниатюре запоминаем исходную позицию для команд «Назад» и «Вперёд». Простую прокрутку
 * не учитываем.
 */
import { create } from 'zustand'

export interface Position {
  page: number
  y?: number
}

interface Stacks {
  back: Position[]
  forward: Position[]
}

interface History {
  docs: Record<string, Stacks>
  record(docId: string, from: Position): void
  back(docId: string, current: Position): Position | null
  forward(docId: string, current: Position): Position | null
  forget(docId: string): void
}

const LIMIT = 100
const empty = (): Stacks => ({ back: [], forward: [] })
const same = (a: Position | undefined, b: Position) => !!a && a.page === b.page && (a.y ?? null) === (b.y ?? null)

export const useHistory = create<History>((set, get) => ({
  docs: {},
  record: (docId, from) => {
    const s = get().docs[docId] ?? empty()
    if (same(s.back.at(-1), from)) return
    set({ docs: { ...get().docs, [docId]: { back: [...s.back.slice(-LIMIT + 1), from], forward: [] } } })
  },
  back: (docId, current) => {
    const s = get().docs[docId]
    if (!s?.back.length) return null
    const target = s.back.at(-1)!
    set({ docs: { ...get().docs, [docId]: { back: s.back.slice(0, -1), forward: [current, ...s.forward] } } })
    return target
  },
  forward: (docId, current) => {
    const s = get().docs[docId]
    if (!s?.forward.length) return null
    const [target, ...rest] = s.forward
    set({ docs: { ...get().docs, [docId]: { back: [...s.back, current], forward: rest } } })
    return target
  },
  forget: (docId) => set((st) => {
    const { [docId]: _gone, ...docs } = st.docs
    void _gone
    return { docs }
  }),
}))

export const canGoBack = (docs: History['docs'], docId: string | null) => !!docId && (docs[docId]?.back.length ?? 0) > 0
export const canGoForward = (docs: History['docs'], docId: string | null) => !!docId && (docs[docId]?.forward.length ?? 0) > 0
