import { transfer } from 'comlink'
import { create } from 'zustand'
import { engine, invalidateRenders } from '../engine/client'
import type { Op } from '../engine/ops'
import type { OpenResult } from '../engine/types'
import i18n from '../i18n'
import * as session from './session'

export type Mode = 'view' | 'pages' | 'annotate' | 'edit' | 'forms' | 'compare' | 'inspect' | 'redact' | 'sign' | 'facsimile'

export interface OpenDoc {
  /** Идентификатор в воркере движка меняется при каждой загрузке страницы. */
  id: string
  /** Постоянный идентификатор документа в рамках сеанса браузера. */
  uid: string
  name: string
  info: OpenResult
  /** Увеличиваем при каждой правке и включаем в ключ кэша отрисовки. */
  version: number
  history: Op[]
  future: Op[]
  /** Длина истории при скачивании. Значение −1 означает, что сохранённая ветвь отброшена. */
  savedAt: number
  /** Документ восстановлен, но заблокирован. Воспроизведём историю после разблокировки. */
  needsReplay?: boolean
}

interface DocumentsState {
  docs: OpenDoc[]
  activeId: string | null
  mode: Mode
  zoom: number
  currentPage: number
  /** Выбранные в миниатюрах или сетке страницы для операций над страницами. */
  selection: number[]
  error: string | null

  /** Заново открывает документы текущей вкладки после перезагрузки. */
  restore(): Promise<void>
  openFiles(files: File[]): Promise<void>
  openBytes(name: string, bytes: Uint8Array, ops?: Op[]): Promise<void>
  unlock(id: string, password: string): Promise<void>
  close(id: string): void
  /** Меняет имя документа для скачивания и производных файлов, сохраняя расширение .pdf. */
  rename(id: string, name: string): void
  /** Вкладка, имя которой сейчас меняют, если такая есть. */
  renamingId: string | null
  setRenaming(id: string | null): void
  activate(id: string): void
  setMode(mode: Mode): void
  setZoom(zoom: number): void
  setCurrentPage(page: number): void
  setSelection(pages: number[]): void
  apply(op: Op): Promise<void>
  /**
   * Выполняет операцию в другом открытом документе, например при передаче страниц из этой вкладки.
   */
  applyTo(id: string, op: Op): Promise<void>
  jumpTo(step: number): Promise<void>
  undo(): Promise<void>
  redo(): Promise<void>
  download(): Promise<void>
  setError(error: string | null): void
}

export const ZOOM_MIN = 0.25
export const ZOOM_MAX = 6

// Прокрутка — временное состояние интерфейса. Избегаем перерисовки всего приложения на каждом событии.
export const scrollPositions = new Map<string, { top: number; left: number; layout: string; zoom: number }>()

export const useDocuments = create<DocumentsState>((set, get) => {

  const update = (id: string, patch: Partial<OpenDoc>) => {
    const doc = get().docs.find((d) => d.id === id)
    if (doc) invalidateRenders(id, doc.version + 1)
    set((s) => ({
      docs: s.docs.map((d) => (d.id === id ? { ...d, ...patch, version: d.version + 1 } : d)),
    }))
  }

  /** Отбрасываем индексы выделенных страниц, которых после правки больше нет. */
  const clampSelection = (info: OpenResult) =>
    set((s) => ({
      selection: s.selection.filter((p) => p < info.pages.length),
      currentPage: Math.min(s.currentPage, Math.max(0, info.pages.length - 1)),
    }))

  let persistWarned = false
  /** Запись сеанса не блокирует правки. Об ошибке квоты или приватного режима сообщаем один раз. */
  const persist = (p: Promise<void>) =>
    p.catch(() => {
      if (persistWarned) return
      persistWarned = true
      set({ error: i18n.t('err.persist') })
    })

  // Явный выбор вкладки, даже уже открытой, важнее незавершённой загрузки.
  const positions = new Map<string, { currentPage: number; zoom: number }>()
  const switchTo = (s: DocumentsState, id: string) => {
    if (s.activeId === id) return {}
    if (s.activeId) positions.set(s.activeId, { currentPage: s.currentPage, zoom: s.zoom })
    const position = positions.get(id)
    const last = (s.docs.find((d) => d.id === id)?.info.pages.length ?? 1) - 1
    return { activeId: id, currentPage: Math.max(0, Math.min(position?.currentPage ?? 0, last)), zoom: position?.zoom ?? 1, selection: [] }
  }
  let activation = 0
  const add = (doc: OpenDoc, request: number) => set((s) => ({
    docs: [...s.docs, doc],
    ...(activation === request || !s.activeId ? switchTo(s, doc.id) : {}),
  }))

  /** Открывает байты в движке, регистрирует документ и сохраняет его в сеансе. */
  const openNew = async (name: string, bytes: Uint8Array, request: number) => {
    // Отдаём воркеру копию. Исходные байты нужны хранилищу сеанса.
    const copy = bytes.slice().buffer
    const info = await engine().open(transfer(copy, [copy]))
    const doc: OpenDoc = { id: info.id, uid: crypto.randomUUID(), name, info, version: 0, history: [], future: [], savedAt: 0 }
    add(doc, request)
    persist(session.putDoc({ uid: doc.uid, name, original: bytes, history: [], future: [], savedAt: 0, order: Date.now() }))
  }

  const guard = async (fn: () => Promise<void>) => {
    try {
      await fn()
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) })
    }
  }

  // Читаем состояние в начале операции после завершения предыдущих изменений.
  const queues = new Map<string, Promise<void>>()
  const enqueue = (id: string, fn: (doc: OpenDoc) => Promise<void>) => {
    const next = (queues.get(id) ?? Promise.resolve()).then(() => guard(async () => {
      const doc = get().docs.find((d) => d.id === id)
      if (doc) await fn(doc)
    }))
    queues.set(id, next)
    void next.finally(() => {
      if (queues.get(id) === next) queues.delete(id)
    })
    return next
  }

  return {
    docs: [],
    activeId: null,
    mode: 'view',
    zoom: 1,
    currentPage: 0,
    selection: [],
    error: null,

    restore: () =>
      guard(async () => {
        const request = activation
        for await (const saved of session.iterateSession()) {
          const buffer = saved.original.buffer as ArrayBuffer
          let info = await engine().open(transfer(buffer, [buffer]))
          const locked = info.needsPassword
          if (!locked && saved.history.length) info = await engine().replay(info.id, saved.history)
          add({
            id: info.id, uid: saved.uid, name: saved.name, info, version: 0,
            history: saved.history, future: saved.future, savedAt: saved.savedAt,
            needsReplay: locked && saved.history.length > 0,
          }, request)
        }
      }),

    openFiles: (files) =>
      guard(async () => {
        const request = ++activation
        for (const file of files) await openNew(file.name, new Uint8Array(await file.arrayBuffer()), request)
      }),

    openBytes: (name, bytes, ops = []) =>
      guard(async () => {
        const request = ++activation
        if (!ops.length) return openNew(name, bytes, request)
        // Операции создания, например извлечение страниц, задают начальное состояние нового документа.
        const tmp = await engine().open(bytes.slice().buffer)
        for (const op of ops) await engine().apply(tmp.id, op)
        const baked = await engine().save(tmp.id)
        await engine().close(tmp.id)
        await openNew(name, baked, request)
      }),

    unlock: (id, password) =>
      enqueue(id, async (doc) => {
        let info = await engine().unlock(id, password)
        if (doc?.needsReplay) info = await engine().replay(id, doc.history)
        if (get().docs.some((d) => d.id === id)) update(id, { info, needsReplay: false })
      }),

    close: (id) => {
      positions.delete(id)
      scrollPositions.delete(id)
      invalidateRenders(id)
      const doc = get().docs.find((d) => d.id === id)
      if (doc) persist(session.deleteDoc(doc.uid))
      void (queues.get(id) ?? Promise.resolve()).then(() => engine().close(id)).catch((e) => set({ error: String(e) }))
      set((s) => {
        const docs = s.docs.filter((d) => d.id !== id)
        const next = docs.at(-1)
        if (s.activeId === id && next) {
          positions.delete(next.id)
          scrollPositions.delete(next.id)
        }
        return {
          docs,
          ...(s.activeId === id ? { activeId: next?.id ?? null, currentPage: 0, zoom: 1, selection: [] } : {}),
          ...(s.renamingId === id ? { renamingId: null } : {}),
        }
      })
    },

    rename: (id, name) => {
      const clean = name.trim().replace(/[\\/]/g, '_').slice(0, 200)
      if (!clean || clean === '.pdf') return
      const next = /\.pdf$/i.test(clean) ? clean : `${clean}.pdf`
      const doc = get().docs.find((d) => d.id === id)
      if (!doc || doc.name === next) return
      set((s) => ({ docs: s.docs.map((d) => d.id === id ? { ...d, name: next } : d) }))
      persist(session.patchDoc(doc.uid, { name: next }))
    },
    renamingId: null,
    setRenaming: (renamingId) => set({ renamingId }),

    activate: (id) => {
      activation++
      set((s) => switchTo(s, id))
    },
    setMode: (mode) => set({ mode }),
    setZoom: (zoom) => set({ zoom: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom)) }),
    setCurrentPage: (currentPage) => set({ currentPage }),
    setSelection: (selection) => set({ selection }),
    setError: (error) => set({ error }),

    apply: (op) => get().applyTo(get().activeId ?? '', op),

    applyTo: (id, op) =>
      enqueue(id, async (doc) => {
        const info = await engine().apply(doc.id, op)
        if (!get().docs.some((d) => d.id === id)) return
        const history = [...doc.history, op]
        // Новая правка после отмены отбрасывает ветвь повтора вместе с отметкой сохранения.
        const checkpoint = doc.history.length < doc.savedAt ? { savedAt: -1 } : {}
        update(doc.id, { info, history, future: [], ...checkpoint })
        persist(session.patchDoc(doc.uid, { history, future: [], ...checkpoint }))
        if (id === get().activeId) clampSelection(info)
      }),

    jumpTo: (step) =>
      enqueue(get().activeId ?? '', async (doc) => {
        const steps = [...doc.history, ...doc.future]
        if (!Number.isInteger(step) || step < 0 || step > steps.length || step === doc.history.length) return
        const history = steps.slice(0, step)
        const future = steps.slice(step)
        const info = await engine().replay(doc.id, history)
        if (!get().docs.some((d) => d.id === doc.id)) return
        update(doc.id, { info, history, future })
        persist(session.patchDoc(doc.uid, { history, future }))
        if (doc.id === get().activeId) {
          set({ selection: [] })
          clampSelection(info)
        }
      }),

    undo: () =>
      enqueue(get().activeId ?? '', async (doc) => {
        if (doc.history.length === 0) return
        const history = doc.history.slice(0, -1)
        const info = await engine().replay(doc.id, history)
        if (!get().docs.some((d) => d.id === doc.id)) return
        const future = [doc.history.at(-1)!, ...doc.future]
        update(doc.id, { info, history, future })
        persist(session.patchDoc(doc.uid, { history, future }))
        if (doc.id === get().activeId) clampSelection(info)
      }),

    redo: () =>
      enqueue(get().activeId ?? '', async (doc) => {
        if (doc.future.length === 0) return
        const [op, ...future] = doc.future
        const info = await engine().apply(doc.id, op)
        if (!get().docs.some((d) => d.id === doc.id)) return
        const history = [...doc.history, op]
        update(doc.id, { info, history, future })
        persist(session.patchDoc(doc.uid, { history, future }))
        if (doc.id === get().activeId) clampSelection(info)
      }),

    download: () =>
      enqueue(get().activeId ?? '', async (doc) => {
        const bytes = await engine().save(doc.id)
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
        const a = Object.assign(document.createElement('a'), { href: url, download: doc.name })
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        set((s) => ({ docs: s.docs.map((d) => (d.id === doc.id ? { ...d, savedAt: d.history.length } : d)) }))
        persist(session.patchDoc(doc.uid, { savedAt: doc.history.length }))
      }),
  }
})

export const useActiveDoc = () => useDocuments((s) => s.docs.find((d) => d.id === s.activeId) ?? null)
