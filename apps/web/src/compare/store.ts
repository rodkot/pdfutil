import * as Comlink from 'comlink'
import { create } from 'zustand'
import type { Box } from '../engine/types'
import type { OpenDoc } from '../store/documents'
import i18n from '../i18n'
import { engine, invalidateRenders } from '../engine/client'
import { useDocuments } from '../store/documents'
import { pending, type Reviews, type Review } from './review'
import type { ChangeKind, CompareResult } from './diff'

export type CompareView = 'side' | 'overlay' | 'pixels' | 'structure'

export const ALL_KINDS: ChangeKind[] = ['replace', 'insert', 'delete', 'format', 'layout', 'visual']

interface CompareState {
  original: { doc: OpenDoc; source: string } | null
  regions: Box[]
  compareOriginal(): Promise<void>
  aId: string | null
  bId: string | null
  ignoreCase: boolean
  formatting: boolean
  layout: boolean
  tolerance: number
  unit: 'pt' | 'mm'
  align: boolean
  reviews: Reviews
  review(id: number, patch: Partial<Review>): void
  visual: boolean
  /** При построении списка изменений сравниваем все пиксели, включая текст. */
  pixel: boolean
  /** Порог различия одного канала в режиме «Пиксели» от 0 до 255. */
  threshold: number

  status: 'idle' | 'running' | 'done' | 'error'
  progress: number
  error: string | null
  result: CompareResult | null
  /** Версии документов на момент расчёта. При несовпадении результат устарел. */
  versions: { a: number; b: number } | null

  view: CompareView
  kinds: ChangeKind[]
  active: number | null
  /** Для наложения задаём прозрачность B над A или режим разности. */
  opacity: number
  difference: boolean
  /** Множитель масштаба относительно подгонки по ширине. */
  zoom: number
  /**
   * При просмотре рядом можно навести указатель на объект или нажать на него для сравнения
   * метаданных.
   */
  structure: boolean

  set(patch: Partial<Pick<CompareState, 'aId' | 'bId' | 'regions' | 'ignoreCase' | 'formatting' | 'layout' | 'tolerance' | 'unit' | 'align' | 'visual' | 'pixel' | 'threshold' | 'view' | 'opacity' | 'difference' | 'zoom' | 'structure'>>): void
  swap(): void
  run(): Promise<void>
  reset(): void
  toggleKind(kind: ChangeKind): void
  setActive(id: number | null): void
  step(delta: number): void
}

let request = 0

export const useCompare = create<CompareState>((set, get) => ({
  original: null,
  regions: [],
  aId: null,
  bId: null,
  ignoreCase: false,
  formatting: true,
  layout: true,
  tolerance: 1,
  unit: 'pt',
  align: false,
  reviews: {},
  review: (id, patch) => set((s) => {
    if (!s.result?.changes.some((ch) => ch.id === id)) return s
    return { reviews: { ...s.reviews, [id]: { ...(s.reviews[id] ?? pending), ...patch } } }
  }),
  visual: true,
  pixel: false,
  threshold: 32,
  status: 'idle',
  progress: 0,
  error: null,
  result: null,
  versions: null,
  view: 'side',
  kinds: ALL_KINDS,
  active: null,
  opacity: 0.5,
  difference: false,
  zoom: 1,
  structure: false,

  set: (patch) => {
    const current = get()
    const pairChanged = ('aId' in patch && patch.aId !== current.aId) || ('bId' in patch && patch.bId !== current.bId)
    if (pairChanged && (current.status === 'running' || current.result)) current.reset()
    set(pairChanged ? { regions: [], ...patch } : patch)
    const { original, aId, bId } = get()
    if (original && original.doc.id !== aId && original.doc.id !== bId) set({ original: null })
  },
  compareOriginal: async () => {
    const state = useDocuments.getState()
    const source = state.docs.find((d) => d.id === state.activeId)
    if (!source || source.info.needsPassword) return
    get().reset()
    const mine = request
    try {
      const info = await engine().openOriginal(source.id)
      if (request !== mine || useDocuments.getState().activeId !== source.id) {
        await engine().close(info.id)
        return
      }
      const doc = { id: info.id, uid: info.id, info, version: 0, name: i18n.t('workspace.original') + ' · ' + source.name, history: [], future: [], savedAt: 0 }
      set({ original: { doc, source: source.id }, aId: doc.id, bId: source.id, regions: [], view: 'side', kinds: ALL_KINDS, structure: false, visual: true, ignoreCase: false, formatting: true, layout: true })
      state.setMode('compare')
      await get().run()
    } catch (error) {
      if (request === mine) state.setError(String(error))
    }
  },
  swap: () => {
    if (get().status === 'running' || get().result) get().reset()
    set((s) => ({ aId: s.bId, bId: s.aId }))
  },
  reset: () => {
    request++
    void engine().cancelCompare().catch(() => {})
    set({ status: 'idle', reviews: {}, progress: 0, result: null, versions: null, active: null, error: null })
  },

  run: async () => {
    const { aId, bId, ignoreCase, formatting, layout, tolerance, align, visual, pixel, regions, original } = get()
    const docs = useDocuments.getState().docs.slice()
    if (original) docs.push(original.doc)
    const a = docs.find((d) => d.id === aId)
    const b = docs.find((d) => d.id === bId)
    if (!a || !b || a.id === b.id) return
    const mine = ++request
    set({ status: 'running', result: null, reviews: {}, progress: 0, error: null, active: null })
    try {
      const result = await engine().compare(
        a.id,
        b.id,
        { ignoreCase, formatting, layout, tolerance, align, visual, pixel, regions, reviewEdits: !!original },
        Comlink.proxy((progress: number) => { if (mine === request) set({ progress }) }),
      )
      if (mine !== request) return
      set({ status: 'done', result, versions: { a: a.version, b: b.version }, active: result.changes.find((ch) => get().kinds.includes(ch.kind))?.id ?? null })
    } catch (e) {
      if (mine !== request) return
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) })
    }
  },

  toggleKind: (kind) =>
    set((s) => {
      const kinds = s.kinds.includes(kind) ? s.kinds.filter((k) => k !== kind) : [...s.kinds, kind]
      const next = kinds.length ? kinds : ALL_KINDS
      const visible = s.result?.changes.filter((ch) => next.includes(ch.kind)) ?? []
      return { kinds: next, active: visible.some((ch) => ch.id === s.active) ? s.active : visible[0]?.id ?? null }
    }),

  setActive: (active) => set({ active }),

  step: (delta) => {
    const { result, kinds, active } = get()
    const visible = result?.changes.filter((c) => kinds.includes(c.kind)) ?? []
    if (!visible.length) return
    const at = visible.findIndex((c) => c.id === active)
    const next = at < 0 ? (delta > 0 ? 0 : visible.length - 1) : (at + delta + visible.length) % visible.length
    set({ active: visible[next].id })
  },
}))

const release = useCompare.subscribe((s, prev) => {
  if (prev.original && s.original !== prev.original) {
    invalidateRenders(prev.original.doc.id)
    void engine().close(prev.original.doc.id)
  }
})

// Отслеживаем закрытие документа независимо от того, смонтирован ли CompareView.
const unsubscribeDocuments = useDocuments.subscribe((state, previous) => {
  if (state.docs === previous.docs) return
  const comparison = useCompare.getState()
  const removed = (id: string | null) => id !== null
    && previous.docs.some((d) => d.id === id) && !state.docs.some((d) => d.id === id)
  const original = comparison.original
  const drop = original && removed(original.source)
  const closedA = removed(comparison.aId) || (drop && comparison.aId === original.doc.id)
  const closedB = removed(comparison.bId) || (drop && comparison.bId === original.doc.id)
  if (drop) useCompare.setState({ original: null })
  if (!closedA && !closedB) return
  comparison.reset() // Останавливает воркер и отбрасывает запоздалые результаты, обновления прогресса и ошибки.
  comparison.set({ aId: closedA ? null : comparison.aId, bId: closedB ? null : comparison.bId })
})

if (import.meta.hot) import.meta.hot.dispose(() => { unsubscribeDocuments(); release() })
