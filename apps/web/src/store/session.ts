/**
 * Исходные байты документов и историю правок храним в IndexedDB под идентификатором из sessionStorage
 * текущей вкладки. Это позволяет пережить перезагрузку. Надёжного события закрытия вкладки нет,
 * поэтому вкладки периодически отмечают активность. При запуске удаляем неактивные сеансы. Для
 * шифрования AES-GCM используем случайный ключ только из sessionStorage этой вкладки. Без него нельзя
 * прочитать данные, оставшиеся на диске после сбоя. При отключении сохранения документы живут только
 * в памяти до перезагрузки. Данные никуда не отправляются.
 */
import type { Op } from '../engine/ops'

export interface SessionDoc {
  uid: string
  name: string
  original: Uint8Array
  history: Op[]
  future: Op[]
  savedAt: number
  order: number
}

type State = Omit<SessionDoc, 'uid' | 'original'>

interface DocRow {
  key: string
  session: string
  order: number
  /** Зашифрованное состояние. */
  state: ArrayBuffer
}

interface BlobRow {
  key: string
  session: string
  /** Зашифрованные исходные байты. */
  data: ArrayBuffer
}

const DB_NAME = 'pdfutil-session'
const DOCS = 'docs'
const BLOBS = 'blobs'
const SESSIONS = 'sessions'
const SESSION_KEY = 'pdfutil-session-id'
const CRYPTO_KEY = 'pdfutil-session-key'
export const HEARTBEAT_MS = 15_000
/** Число пропущенных интервалов активности, после которых считаем сеанс закрытым. */
export const STALE_MS = HEARTBEAT_MS * 8

let sessionId: string | null = null
let keyPromise: Promise<CryptoKey> | null = null
/**
 * Держим расшифрованные состояния документов вкладки в памяти, чтобы при изменении истории не читать
 * их заново.
 */
const states = new Map<string, State>()
let enabled = true

/**
 * Включает или отключает сохранение до перезагрузки. При отключении данные остаются только в памяти.
 */
export function setPersistence(on: boolean) {
  enabled = on
}

export function currentSession(): string {
  if (sessionId) return sessionId
  try {
    sessionId = sessionStorage.getItem(SESSION_KEY)
    if (!sessionId) {
      sessionId = crypto.randomUUID()
      sessionStorage.setItem(SESSION_KEY, sessionId)
    }
  } catch {
    // В изолированном iframe может не быть sessionStorage. В этом случае данные доступны лишь до
    // перезагрузки.
    sessionId ??= crypto.randomUUID()
  }
  return sessionId
}

/** В тестах забываем кэшированные идентификатор и ключ для имитации новой загрузки. */
export function resetSessionCache() {
  sessionId = null
  void dbPromise?.then((d) => d.close()).catch(() => {})
  dbPromise = null
  keyPromise = null
  states.clear()
  enabled = true
}

// ---------------------------------------------------------------------------------------
// Шифрование.

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

function sessionKey(): Promise<CryptoKey> {
  keyPromise ??= (async () => {
    let raw: Uint8Array | null = null
    try {
      const saved = sessionStorage.getItem(CRYPTO_KEY)
      if (saved) raw = unb64(saved)
    } catch {
      /* Нет доступа к sessionStorage. */
    }
    if (!raw) {
      raw = crypto.getRandomValues(new Uint8Array(32))
      try {
        sessionStorage.setItem(CRYPTO_KEY, b64(raw))
      } catch {
        /* Ключ и зашифрованные данные доступны только до перезагрузки. */
      }
    }
    return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt'])
  })()
  return keyPromise
}

async function encrypt(data: Uint8Array): Promise<ArrayBuffer> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sessionKey(), data as BufferSource))
  const out = new Uint8Array(12 + ct.length)
  out.set(iv)
  out.set(ct, 12)
  return out.buffer
}

async function decrypt(data: ArrayBuffer): Promise<Uint8Array> {
  const u = new Uint8Array(data)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, await sessionKey(), u.subarray(12)))
}

/** Байты файлов из операций храним отдельно от JSON в формате [длина][json][двоичные блоки…]. */
export function pack(value: unknown): Uint8Array {
  const blobs: Uint8Array[] = []
  const json = JSON.stringify(value, (_k, v: unknown) => {
    if (v instanceof Uint8Array) {
      blobs.push(v)
      return { $u8: blobs.length - 1 }
    }
    return v
  })
  const head = new TextEncoder().encode(json)
  const sizes = blobs.map((b) => b.length)
  const meta = new TextEncoder().encode(JSON.stringify(sizes))
  const total = 8 + head.length + meta.length + sizes.reduce((a, b) => a + b, 0)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint32(0, head.length)
  view.setUint32(4, meta.length)
  out.set(head, 8)
  out.set(meta, 8 + head.length)
  let at = 8 + head.length + meta.length
  for (const b of blobs) {
    out.set(b, at)
    at += b.length
  }
  return out
}

export function unpack<T>(data: Uint8Array): T {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const [hl, ml] = [view.getUint32(0), view.getUint32(4)]
  const json = new TextDecoder().decode(data.subarray(8, 8 + hl))
  const sizes = JSON.parse(new TextDecoder().decode(data.subarray(8 + hl, 8 + hl + ml))) as number[]
  const blobs: Uint8Array[] = []
  let at = 8 + hl + ml
  for (const n of sizes) {
    blobs.push(data.slice(at, at + n))
    at += n
  }
  return JSON.parse(json, (_k, v: unknown) =>
    v && typeof v === 'object' && '$u8' in v && Object.keys(v).length === 1 ? blobs[(v as { $u8: number }).$u8] : v,
  ) as T
}

// ---------------------------------------------------------------------------------------
// Хранилище IndexedDB.

let dbPromise: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    // В версии 2 записи зашифрованы. При переходе удаляем незашифрованные данные версии 1.
    const req = indexedDB.open(DB_NAME, 2)
    req.onupgradeneeded = () => {
      const d = req.result
      for (const name of [...d.objectStoreNames]) d.deleteObjectStore(name)
      d.createObjectStore(DOCS, { keyPath: 'key' }).createIndex('session', 'session')
      d.createObjectStore(BLOBS, { keyPath: 'key' }).createIndex('session', 'session')
      d.createObjectStore(SESSIONS, { keyPath: 'id' })
    }
    req.onsuccess = () => {
      const d = req.result
      // Закрываем соединение для очистки или обновления базы другой вкладкой.
      d.onversionchange = () => {
        d.close()
        dbPromise = null
      }
      resolve(d)
    }
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

function tx<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(stores, mode)
        const req = fn(t)
        t.oncomplete = () => resolve(req ? req.result : (undefined as T))
        t.onerror = () => reject(t.error)
        t.onabort = () => reject(t.error ?? new Error('IndexedDB transaction aborted'))
      }),
  )
}

const key = (uid: string) => `${currentSession()}:${uid}`

/** Шифрование асинхронное. Очередь записи сохраняет порядок изменений. */
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn)
  queue = next.catch(() => {})
  return next
}

async function writeState(uid: string, state: State): Promise<void> {
  const row: DocRow = { key: key(uid), session: currentSession(), order: state.order, state: await encrypt(pack(state)) }
  await tx([DOCS], 'readwrite', (t) => {
    t.objectStore(DOCS).put(row)
  })
}

export async function putDoc(doc: SessionDoc): Promise<void> {
  const { uid, original, ...state } = doc
  states.set(uid, state)
  if (!enabled) return
  return serial(() => putRows(uid, original, state))
}

async function putRows(uid: string, original: Uint8Array, state: State): Promise<void> {
  const [data, sealed] = await Promise.all([encrypt(original), encrypt(pack(state))])
  await tx([DOCS, BLOBS, SESSIONS], 'readwrite', (t) => {
    t.objectStore(BLOBS).put({ key: key(uid), session: currentSession(), data } satisfies BlobRow)
    t.objectStore(DOCS).put({ key: key(uid), session: currentSession(), order: state.order, state: sealed } satisfies DocRow)
    t.objectStore(SESSIONS).put({ id: currentSession(), lastSeen: Date.now() })
  })
}

export async function patchDoc(uid: string, patch: Partial<Pick<SessionDoc, 'history' | 'future' | 'savedAt' | 'name'>>): Promise<void> {
  const state = states.get(uid)
  if (!state) return
  const next = { ...state, ...patch }
  states.set(uid, next)
  if (enabled) await serial(() => writeState(uid, next))
}

export function deleteDoc(uid: string): Promise<void> {
  states.delete(uid)
  return serial(() =>
    tx([DOCS, BLOBS], 'readwrite', (t) => {
      t.objectStore(DOCS).delete(key(uid))
      t.objectStore(BLOBS).delete(key(uid))
    }),
  )
}

/**
 * При восстановлении читаем и расшифровываем по одному документу, чтобы не держать все PDF в памяти.
 */
export async function* iterateSession(): AsyncGenerator<SessionDoc> {
  if (!enabled) return
  const session = currentSession()
  const rows = await tx<DocRow[]>([DOCS], 'readonly', (t) => t.objectStore(DOCS).index('session').getAll(session))
  for (const row of rows.sort((a, b) => a.order - b.order)) {
    const blob = await tx<BlobRow | undefined>([BLOBS], 'readonly', (t) => t.objectStore(BLOBS).get(row.key))
    if (!blob) continue
    try {
      const state = unpack<State>(await decrypt(row.state))
      const original = await decrypt(blob.data)
      const uid = row.key.slice(session.length + 1)
      states.set(uid, state)
      yield { uid, original, ...state }
    } catch {
      // Ключ записи утрачен этой вкладкой. Прочитать данные больше нельзя.
    }
  }
}

export async function loadSession(): Promise<SessionDoc[]> {
  const docs: SessionDoc[] = []
  for await (const doc of iterateSession()) docs.push(doc)
  return docs
}

export function heartbeat(now = Date.now()): Promise<void> {
  return tx([SESSIONS], 'readwrite', (t) => {
    t.objectStore(SESSIONS).put({ id: currentSession(), lastSeen: now })
  })
}

/** Удаляет документы сеансов, вкладки которых перестали отмечать активность. */
export async function purgeStale(now = Date.now()): Promise<number> {
  const sessions = await tx<{ id: string; lastSeen: number }[]>([SESSIONS], 'readonly', (t) => t.objectStore(SESSIONS).getAll())
  const stale = new Set(sessions.filter((s) => s.id !== currentSession() && now - s.lastSeen > STALE_MS).map((s) => s.id))
  // Документы без записи сеанса тоже считаем осиротевшими.
  const known = new Set(sessions.map((s) => s.id))
  const doomedSession = (s: string) => stale.has(s) || (!known.has(s) && s !== currentSession())
  const docKeys = await tx<IDBValidKey[]>([DOCS], 'readonly', (t) => t.objectStore(DOCS).getAllKeys())
  const blobKeys = await tx<IDBValidKey[]>([BLOBS], 'readonly', (t) => t.objectStore(BLOBS).getAllKeys())
  const sessionOf = (k: IDBValidKey) => String(k).split(':')[0]
  const doomedDocs = docKeys.filter((k) => doomedSession(sessionOf(k)))
  const doomedBlobs = blobKeys.filter((k) => doomedSession(sessionOf(k)))
  await tx([DOCS, BLOBS, SESSIONS], 'readwrite', (t) => {
    for (const k of doomedDocs) t.objectStore(DOCS).delete(k)
    for (const k of doomedBlobs) t.objectStore(BLOBS).delete(k)
    for (const id of stale) t.objectStore(SESSIONS).delete(id)
  })
  return doomedDocs.length
}

/** Удаляет данные приложения для всех вкладок устройства и сбрасывает ключ. */
export async function wipeAll(): Promise<void> {
  states.clear()
  try {
    sessionStorage.removeItem(CRYPTO_KEY)
  } catch {
    /* Удалять нечего. */
  }
  keyPromise = null
  const d = await dbPromise?.catch(() => null)
  d?.close()
  dbPromise = null
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME)
    req.onsuccess = req.onerror = req.onblocked = () => resolve()
  })
}

/**
 * Включает сигналы активности для текущей вкладки и очищает закрытые сеансы. Возвращает функцию
 * остановки.
 */
export function startSession(): () => void {
  void heartbeat().then(() => purgeStale()).catch(() => {})
  const timer = setInterval(() => void heartbeat().catch(() => {}), HEARTBEAT_MS)
  return () => clearInterval(timer)
}
