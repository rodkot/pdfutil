/**
 * Хранение документов в пределах вкладки. Исходные байты и история правок хранятся в IndexedDB под
 * идентификатором из sessionStorage. Документы переживают перезагрузку и доступны только в своей
 * вкладке. Надёжного события закрытия вкладки нет. Каждая вкладка регулярно обновляет отметку
 * активности, а при запуске приложение удаляет устаревшие сессии вместе с их документами. Данные
 * остаются на устройстве.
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

interface Stored extends SessionDoc {
  key: string
  session: string
}

const DB_NAME = 'pdfutil-session'
const DOCS = 'docs'
const SESSIONS = 'sessions'
const SESSION_KEY = 'pdfutil-session-id'
export const HEARTBEAT_MS = 15_000
/** Число пропущенных интервалов активности, после которых считаем сеанс закрытым. */
export const STALE_MS = HEARTBEAT_MS * 8

let sessionId: string | null = null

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

/** Для тестов сбрасываем сохранённый идентификатор, имитируя загрузку страницы заново. */
export function resetSessionCache() {
  sessionId = null
  dbPromise = null
}

let dbPromise: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const d = req.result
      d.createObjectStore(DOCS, { keyPath: 'key' }).createIndex('session', 'session')
      d.createObjectStore(SESSIONS, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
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

export function putDoc(doc: SessionDoc): Promise<void> {
  const record: Stored = { ...doc, key: key(doc.uid), session: currentSession() }
  return tx([DOCS, SESSIONS], 'readwrite', (t) => {
    t.objectStore(DOCS).put(record)
    t.objectStore(SESSIONS).put({ id: currentSession(), lastSeen: Date.now() })
  })
}

export async function patchDoc(uid: string, patch: Partial<Pick<SessionDoc, 'history' | 'future' | 'savedAt' | 'name'>>): Promise<void> {
  await tx([DOCS], 'readwrite', (t) => {
    const store = t.objectStore(DOCS)
    const req = store.get(key(uid))
    req.onsuccess = () => req.result && store.put({ ...req.result, ...patch })
  })
}

export function deleteDoc(uid: string): Promise<void> {
  return tx([DOCS], 'readwrite', (t) => {
    t.objectStore(DOCS).delete(key(uid))
  })
}

export async function loadSession(): Promise<SessionDoc[]> {
  const rows = await tx<Stored[]>([DOCS], 'readonly', (t) => t.objectStore(DOCS).index('session').getAll(currentSession()))
  return rows
    .sort((a, b) => a.order - b.order)
    .map(({ uid, name, original, history, future, savedAt, order }) => ({ uid, name, original, history, future, savedAt, order }))
}

export function heartbeat(now = Date.now()): Promise<void> {
  return tx([SESSIONS], 'readwrite', (t) => {
    t.objectStore(SESSIONS).put({ id: currentSession(), lastSeen: now })
  })
}

/** Удаляет документы сеансов, вкладки которых перестали отмечать активность. */
export async function purgeStale(now = Date.now()): Promise<number> {
  const sessions = await tx<{ id: string; lastSeen: number }[]>([SESSIONS], 'readonly', (t) => t.objectStore(SESSIONS).getAll())
  const stale = sessions.filter((s) => s.id !== currentSession() && now - s.lastSeen > STALE_MS).map((s) => s.id)
  // Документы без записи сеанса тоже считаем осиротевшими.
  const known = new Set(sessions.map((s) => s.id))
  const all = await tx<Stored[]>([DOCS], 'readonly', (t) => t.objectStore(DOCS).getAll())
  const doomed = all.filter((d) => stale.includes(d.session) || (!known.has(d.session) && d.session !== currentSession()))
  await tx([DOCS, SESSIONS], 'readwrite', (t) => {
    for (const d of doomed) t.objectStore(DOCS).delete(d.key)
    for (const id of stale) t.objectStore(SESSIONS).delete(id)
  })
  return doomed.length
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
