import { create } from 'zustand'
import { engine } from '../engine/client'
import type { SearchHit } from '../engine/types'

interface SearchState {
  query: string
  caseSensitive: boolean
  regex: boolean
  hits: SearchHit[]
  active: number
  busy: boolean
  set(patch: Partial<Pick<SearchState, 'query' | 'caseSensitive' | 'regex'>>): void
  run(docId: string): Promise<void>
  step(delta: number): void
  clear(): void
}

let token = 0

export const useSearch = create<SearchState>((set, get) => ({
  query: '',
  caseSensitive: false,
  regex: false,
  hits: [],
  active: 0,
  busy: false,
  set: (patch) => set(patch),
  run: async (docId) => {
    const { query, caseSensitive, regex } = get()
    const mine = ++token
    set({ busy: true })
    try {
      const hits = await engine().search(docId, query, { caseSensitive, regex })
      if (mine === token) set({ hits, active: 0 })
    } catch {
      // Незаконченное регулярное выражение при вводе допустимо. Пока показываем пустой результат.
      if (mine === token) set({ hits: [], active: 0 })
    } finally {
      if (mine === token) set({ busy: false })
    }
  },
  step: (delta) => {
    const { hits, active } = get()
    if (hits.length) set({ active: (active + delta + hits.length) % hits.length })
  },
  clear: () => set({ query: '', hits: [], active: 0 }),
}))
