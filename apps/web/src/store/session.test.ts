import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { deleteDoc, heartbeat, loadSession, pack, patchDoc, purgeStale, putDoc, resetSessionCache, setPersistence, STALE_MS, unpack, wipeAll, type SessionDoc } from './session'

// Минимальная реализация sessionStorage для каждой тестовой вкладки.
function useTab(storage: Map<string, string>) {
  resetSessionCache()
  globalThis.sessionStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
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

  it('stores only ciphertext and keeps binary op data', async () => {
    const tab = new Map<string, string>()
    useTab(tab)
    const secret = new TextEncoder().encode('%PDF secret payload')
    await putDoc({ ...doc('enc'), original: secret })
    await patchDoc('enc', { history: [{ type: 'insertFrom', at: 0, data: new Uint8Array([1, 2, 3]) }] })

    // В записях нет открытого текста.
    const raw = await new Promise<unknown[]>((resolve) => {
      const req = indexedDB.open('pdfutil-session')
      req.onsuccess = () => {
        const all = req.result.transaction('blobs').objectStore('blobs').getAll()
        all.onsuccess = () => resolve(all.result)
      }
    })
    const bytes = new Uint8Array((raw[0] as { data: ArrayBuffer }).data)
    expect(new TextDecoder().decode(bytes)).not.toContain('secret')

    useTab(tab)
    const [back] = await loadSession()
    expect(new TextDecoder().decode(back.original)).toBe('%PDF secret payload')
    expect(back.history).toEqual([{ type: 'insertFrom', at: 0, data: new Uint8Array([1, 2, 3]) }])
  })

  it('cannot read leftovers without the tab key', async () => {
    const tab = new Map<string, string>()
    useTab(tab)
    await putDoc(doc('k'))
    tab.delete('pdfutil-session-key') // Вкладка закрылась, ключ утрачен, но данные остались.
    useTab(tab)
    expect(await loadSession()).toEqual([])
  })

  it('keeps nothing when persistence is off, and wipes everything', async () => {
    const tab = new Map<string, string>()
    useTab(tab)
    await putDoc(doc('kept'))
    setPersistence(false)
    await putDoc(doc('memory'))
    setPersistence(true)
    useTab(tab)
    expect((await loadSession()).map((d) => d.uid)).toEqual(['kept'])
    await wipeAll()
    useTab(tab)
    expect(await loadSession()).toEqual([])
  })

  it('packs nested binary data', () => {
    const v = { a: 1, b: [new Uint8Array([9, 8]), { c: new Uint8Array(0) }], s: 'тест' }
    expect(unpack(pack(v))).toEqual(v)
  })
})
