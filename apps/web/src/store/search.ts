import { create } from 'zustand'
import { engine } from '../engine/client'
import { useDocuments } from './documents'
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
let runningDoc: string | null = null

export const useSearch = create<SearchState>((set, get) => ({
  query: '',
  caseSensitive: false,
  regex: false,
  hits: [],
  active: 0,
  busy: false,
  set: (patch) => {
    token++
    if (runningDoc) void engine().cancelSearch(runningDoc).catch(() => {})
    runningDoc = null
    set({ ...patch, hits: [], active: 0, busy: false })
  },
  run: async (docId) => {
    const { query, caseSensitive, regex } = get()
    const mine = ++token
    if (runningDoc) void engine().cancelSearch(runningDoc).catch(() => {})
    runningDoc = docId
    set({ busy: true, hits: [], active: 0 })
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
  clear: () => {
    token++
    if (runningDoc) void engine().cancelSearch(runningDoc).catch(() => {})
    runningDoc = null
    set({ query: '', hits: [], active: 0, busy: false })
  },
}))

// Результаты относятся к одной редакции документа даже при скрытой панели поиска.
const unsubscribeDocuments = useDocuments.subscribe((state, previous) => {
  if (!runningDoc) return
  const before = previous.docs.find((d) => d.id === runningDoc)
  const after = state.docs.find((d) => d.id === runningDoc)
  if (state.activeId !== previous.activeId || !after || before?.version !== after.version) {
    useSearch.getState().set({}) // Сохраняем запрос, сбрасываем подсветку и игнорируем ответы на прежние запросы.
  }
})

if (import.meta.hot) import.meta.hot.dispose(unsubscribeDocuments)
