import { create } from 'zustand'
import { useDocuments } from './documents'

export type Panel = 'revisions' | 'duplicates' | 'sizeReport' | 'targetSize'
export type Interaction = 'snapshot' | 'measure'
type Axis = 'x' | 'y'
type Guide = { axis: Axis; point: number; page: number }
const key = 'pdfutil.favorites'
function readFavorites(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
  } catch { return [] }
}

interface Workspace {
  favorites: string[]
  toggleFavorite(id: string): void
  panel: Panel | null
  interaction: Interaction | null
  unit: 'mm' | 'cm' | 'pt' | 'px'
  axis: Axis | null
  guides: Guide[]
  open(panel: Panel): void
  start(mode: Interaction): void
  close(): void
}

export const useWorkspace = create<Workspace>((set, get) => ({
  favorites: readFavorites(),
  toggleFavorite: (id) => {
    const list = get().favorites
    const favorites = list.includes(id) ? list.filter((i) => i !== id) : [...list, id]
    try { localStorage.setItem(key, JSON.stringify(favorites)) } catch { /* Только в памяти */ }
    set({ favorites })
  },
  panel: null,
  interaction: null,
  axis: null,
  unit: 'mm',
  guides: [],
  open: (panel) => set({ panel, interaction: null, guides: [] }),
  start: (mode) => {
    useDocuments.getState().setMode('view')
    set({ interaction: get().interaction === mode ? null : mode, panel: null, axis: null, guides: [] })
  },
  close: () => set({ interaction: null, panel: null, axis: null, guides: [] }),
}))

const unsubscribe = useDocuments.subscribe((s, prev) => {
  if (s.activeId !== prev.activeId || s.mode !== prev.mode) useWorkspace.getState().close()
  else if (s.docs !== prev.docs && s.docs.find((d) => d.id === s.activeId)?.version !== prev.docs.find((d) => d.id === prev.activeId)?.version) {
    useWorkspace.setState({ guides: [] })
  }
})
if (import.meta.hot) import.meta.hot.dispose(unsubscribe)
