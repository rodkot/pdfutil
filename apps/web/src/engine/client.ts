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
 * Небольшой LRU-кеш готовых страниц избавляет от повторной отрисовки при прокрутке туда и обратно.
 */
class BitmapCache {
  private map = new Map<string, Promise<ImageBitmap>>()
  private limit: number
  constructor(limit: number) {
    this.limit = limit
  }

  get(key: string, make: () => Promise<ImageBitmap>): Promise<ImageBitmap> {
    const hit = this.map.get(key)
    if (hit) {
      this.map.delete(key)
      this.map.set(key, hit)
      return hit
    }
    const p = make()
    p.catch(() => this.map.delete(key))
    this.map.set(key, p)
    while (this.map.size > this.limit) {
      const [oldest, bmp] = this.map.entries().next().value!
      this.map.delete(oldest)
      bmp.then((b) => b.close()).catch(() => {})
    }
    return p
  }
}

const cache = new BitmapCache(120)

/**
 * После каждой правки меняется `version`, поэтому устаревшие изображения не используются повторно.
 */
export function renderPage(docId: string, version: number, page: number, scale: number, widgets = true): Promise<ImageBitmap> {
  const s = Math.round(scale * 100) / 100
  return cache.get(`${docId}:${version}:${page}:${s}:${widgets ? 1 : 0}`, () => engine().renderPage(docId, page, s, widgets))
}
