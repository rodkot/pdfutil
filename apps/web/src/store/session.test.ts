import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { deleteDoc, heartbeat, loadSession, patchDoc, purgeStale, putDoc, resetSessionCache, STALE_MS, type SessionDoc } from './session'

// Минимальная реализация sessionStorage для каждой тестовой вкладки.
function useTab(storage: Map<string, string>) {
  resetSessionCache()
  globalThis.sessionStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
  } as Storage
}

const doc = (uid: string, order = 0): SessionDoc => ({
  uid, name: `${uid}.pdf`, original: new Uint8Array([37, 80, 68, 70]), history: [], future: [], savedAt: 0, order,
})

describe('session persistence', () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory() // Отдельная пустая база на каждый тест
  })

  it('restores documents after a reload of the same tab, in order', async () => {
    const tab = new Map<string, string>()
    useTab(tab)
    await putDoc(doc('b', 2))
    await putDoc(doc('a', 1))
    await patchDoc('a', { history: [{ type: 'rotate', pages: [0], delta: 90 }], savedAt: 1 })

    useTab(tab) // При перезагрузке сохраняется прежнее sessionStorage.
    const docs = await loadSession()
    expect(docs.map((d) => d.uid)).toEqual(['a', 'b'])
    expect(docs[0].history).toEqual([{ type: 'rotate', pages: [0], delta: 90 }])
    expect([...docs[0].original]).toEqual([37, 80, 68, 70])
  })

  it('keeps tabs isolated from each other', async () => {
    useTab(new Map())
    await putDoc(doc('secret'))
    useTab(new Map()) // Другая вкладка
    expect(await loadSession()).toEqual([])
  })

  it('removes closed documents', async () => {
    const tab = new Map<string, string>()
    useTab(tab)
    await putDoc(doc('x'))
    await deleteDoc('x')
    expect(await loadSession()).toEqual([])
  })

  it('purges tabs that stopped sending heartbeats, but not live ones', async () => {
    const closed = new Map<string, string>()
    const live = new Map<string, string>()
    const t0 = Date.now()
    useTab(closed)
    await putDoc(doc('old'))
    await heartbeat(t0)
    useTab(live)
    await putDoc(doc('mine'))
    await heartbeat(t0 + STALE_MS + 1)

    expect(await purgeStale(t0 + STALE_MS / 2)).toBe(0) // Льготный период ещё не истёк.
    expect(await purgeStale(t0 + STALE_MS + 1)).toBe(1)
    expect((await loadSession()).map((d) => d.uid)).toEqual(['mine'])
    useTab(closed)
    expect(await loadSession()).toEqual([])
  })
})
