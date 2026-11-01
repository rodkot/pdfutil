import * as Comlink from 'comlink'
import type { EngineApi } from './worker'

let remote: Comlink.Remote<EngineApi> | null = null

/** Один воркер MuPDF запускается по требованию и обслуживает все открытые документы. */
export function engine(): Comlink.Remote<EngineApi> {
  if (!remote) {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    remote = Comlink.wrap<EngineApi>(worker)
  }
  return remote
}

/**
 * Кэш LRU с ограничением по байтам. Растр остаётся доступным, пока его не нарисуют все ожидающие
 * потребители.
 */
interface CachedBitmap {
  promise: Promise<ImageBitmap>
  bitmap?: ImageBitmap
  users: number
  bytes: number
  stale: boolean
}

export class BitmapCache {
  private map = new Map<string, CachedBitmap>()
  private bytes = 0
  private budget: number
  constructor(budget = 96 * 1024 * 1024) { this.budget = budget }

  async draw(key: string, make: () => Promise<ImageBitmap>, consume: (bitmap: ImageBitmap) => void): Promise<void> {
    let item = this.map.get(key)
    if (!item) {
      item = { promise: Promise.resolve(null as unknown as ImageBitmap), users: 0, bytes: 0, stale: false }
      const created = item
      this.map.set(key, created)
      created.promise = Promise.resolve().then(make).then((bitmap) => {
        created.bitmap = bitmap
        created.bytes = bitmap.width * bitmap.height * 4
        this.bytes += created.bytes
        return bitmap
      })
    }
    this.map.delete(key)
    this.map.set(key, item)
    item.users++
    try {
      consume(await item.promise)
    } catch (error) {
      item.stale = true
      throw error
    } finally {
      item.users--
      this.trim()
    }
  }

  invalidate(docId: string, version?: number): void {
    for (const [key, item] of this.map) {
      if (key.startsWith(`${docId}:`) && (version === undefined || !key.startsWith(`${docId}:${version}:`))) item.stale = true
    }
    this.trim()
  }

  private trim(): void {
    for (const [key, item] of this.map) {
      if (item.users || (!item.stale && this.bytes <= this.budget)) continue
      this.map.delete(key)
      this.bytes -= item.bytes
      item.bitmap?.close()
    }
  }
}

const cache = new BitmapCache()
export const invalidateRenders = (docId: string, version?: number) => cache.invalidate(docId, version)

/** В consume рисуем синхронно. Освобождением растра управляет кэш. */
export function renderPage(docId: string, version: number, page: number, scale: number, widgets: boolean, consume: (bitmap: ImageBitmap) => void): Promise<void> {
  const s = Math.max(0.01, Math.round(scale * 100) / 100)
  return cache.draw(`${docId}:${version}:${page}:${s}:${widgets ? 1 : 0}`, () => engine().renderPage(docId, page, s, widgets), consume)
}
