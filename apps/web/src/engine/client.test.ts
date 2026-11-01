import { vi } from 'vitest'
import { BitmapCache } from './client'

function bitmap(width = 10, height = 10) {
  return { width, height, close: vi.fn() } as unknown as ImageBitmap
}
it('keeps an evicted pending bitmap alive until every consumer has drawn', async () => {
  const cache = new BitmapCache(0)
  const bmp = bitmap()
  let resolve!: (bmp: ImageBitmap) => void
  const pending = new Promise<ImageBitmap>((r) => { resolve = r })
  const consume = vi.fn((b: ImageBitmap) => expect(b.close).not.toHaveBeenCalled())
  const a = cache.draw('a:0:0', () => pending, consume)
  const b = cache.draw('a:0:0', () => pending, consume)
  cache.invalidate('a')
  resolve(bmp)
  await Promise.all([a, b])
  expect(consume).toHaveBeenCalledTimes(2)
  expect(bmp.close).toHaveBeenCalledTimes(1)
})
it('evicts according to pixel memory rather than image count', async () => {
  const cache = new BitmapCache(400)
  const a = bitmap()
  const b = bitmap()
  await cache.draw('a:0:0', async () => a, () => {})
  expect(a.close).not.toHaveBeenCalled()
  await cache.draw('a:0:1', async () => b, () => {})
  expect(a.close).toHaveBeenCalledTimes(1)
  expect(b.close).not.toHaveBeenCalled()
  cache.invalidate('a')
  expect(b.close).toHaveBeenCalledTimes(1)
})
it('retries a failed render', async () => {
  const cache = new BitmapCache()
  await expect(cache.draw('a', async () => { throw new Error('render') }, () => {})).rejects.toThrow('render')
  const consume = vi.fn()
  await cache.draw('a', async () => bitmap(), consume)
  expect(consume).toHaveBeenCalledTimes(1)
})
