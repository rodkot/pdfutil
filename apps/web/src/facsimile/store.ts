/**
 * Библиотека факсимиле хранит изображения подписей и печатей только на этом устройстве. Шифруем их
 * AES-GCM с неизвлекаемым ключом из IndexedDB и никуда не отправляем. В режиме работы в памяти
 * библиотека доступна до перезагрузки.
 */
import { create } from 'zustand'
import { usePrivacy } from '../store/privacy'
import { pack, unpack } from '../store/session'

export type FacsimileKind = 'signature' | 'seal'

export interface Facsimile {
  id: string
  name: string
  kind: FacsimileKind
  /** PNG с прозрачным фоном. */
  png: Uint8Array
  width: number
  height: number
  /** Ширина при печати. */
  widthMm: number
}

const DB_NAME = 'pdfutil-facsimile'
const ITEMS = 'items'
const KEYS = 'keys'

/** Обычно подпись занимает около 45 мм по ширине, круглая печать — 40 мм в диаметре. */
export const DEFAULT_WIDTH_MM: Record<FacsimileKind, number> = { signature: 45, seal: 40 }

/** Почти квадратное изображение обычно содержит печать, широкое — подпись. */
export const guessKind = (width: number, height: number): FacsimileKind => (width / height < 1.6 ? 'seal' : 'signature')

let dbPromise: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(ITEMS)
      req.result.createObjectStore(KEYS)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

async function key(): Promise<CryptoKey> {
  const d = await db()
  const existing = await request(d.transaction(KEYS).objectStore(KEYS).get('k') as IDBRequest<CryptoKey | undefined>)
  if (existing) return existing
  const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  await request(d.transaction(KEYS, 'readwrite').objectStore(KEYS).put(k, 'k'))
  return k
}

async function save(items: Facsimile[]): Promise<void> {
  if (!usePrivacy.getState().persist) return
  try {
    const k = await key()
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, pack(items) as BufferSource))
    const blob = new Uint8Array(12 + ct.length)
    blob.set(iv)
    blob.set(ct, 12)
    const d = await db()
    await request(d.transaction(ITEMS, 'readwrite').objectStore(ITEMS).put(blob.buffer, 'library'))
  } catch {
    /* Без хранилища библиотека доступна до перезагрузки. */
  }
}

async function load(): Promise<Facsimile[]> {
  try {
    const d = await db()
    const blob = await request(d.transaction(ITEMS).objectStore(ITEMS).get('library') as IDBRequest<ArrayBuffer | undefined>)
    if (!blob) return []
    const u = new Uint8Array(blob)
    const k = await key()
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, k, u.subarray(12)))
    return unpack<Facsimile[]>(plain)
  } catch {
    return []
  }
}

/** Удаляет библиотеку и ключ с устройства. */
export async function wipeFacsimiles(): Promise<void> {
  useFacsimiles.setState({ items: [], selectedId: null })
  const d = await dbPromise?.catch(() => null)
  d?.close()
  dbPromise = null
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME)
    req.onsuccess = req.onerror = req.onblocked = () => resolve()
  })
}

interface Library {
  items: Facsimile[]
  loaded: boolean
  selectedId: string | null
  /** Однократно загружает библиотеку с устройства. */
  init(): Promise<void>
  add(item: Omit<Facsimile, 'id'>): Facsimile
  update(id: string, patch: Partial<Pick<Facsimile, 'name' | 'kind' | 'widthMm'>>): void
  remove(id: string): void
  select(id: string | null): void
}

export const useFacsimiles = create<Library>((set, get) => ({
  items: [],
  loaded: false,
  selectedId: null,
  init: async () => {
    if (get().loaded) return
    const items = await load()
    // Добавленные во время загрузки элементы остаются в начале списка.
    set((s) => ({ items: [...s.items, ...items.filter((i) => !s.items.some((x) => x.id === i.id))], loaded: true }))
  },
  add: (item) => {
    const created: Facsimile = { ...item, id: crypto.randomUUID() }
    const items = [...get().items, created]
    set({ items, selectedId: created.id })
    void save(items)
    return created
  },
  update: (id, patch) => {
    const items = get().items.map((i) => (i.id === id ? { ...i, ...patch } : i))
    set({ items })
    void save(items)
  },
  remove: (id) => {
    const items = get().items.filter((i) => i.id !== id)
    set((s) => ({ items, selectedId: s.selectedId === id ? null : s.selectedId }))
    void save(items)
  },
  select: (selectedId) => set({ selectedId }),
}))
