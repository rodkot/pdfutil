import { vi } from 'vitest'
import type { OpenResult } from '../engine/types'
import type { Op } from '../engine/ops'

const mocks = vi.hoisted(() => ({ apply: vi.fn(), replay: vi.fn(), close: vi.fn(), patchDoc: vi.fn(async () => {}) }))
vi.mock('../engine/client', () => ({ engine: () => mocks, invalidateRenders: vi.fn() }))
vi.mock('./session', () => ({ patchDoc: mocks.patchDoc, deleteDoc: vi.fn(async () => {}) }))
vi.mock('../i18n', () => ({ default: { t: (key: string) => key } }))
import { useDocuments } from './documents'

const info: OpenResult = { id: 'a', needsPassword: false, pages: [], meta: {}, outline: [] }
const first: Op = { type: 'rotate', pages: [0], delta: 90 }
const second: Op = { type: 'rotate', pages: [0], delta: 180 }
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.apply.mockResolvedValue(info)
  mocks.replay.mockResolvedValue(info)
  mocks.close.mockResolvedValue(undefined)
  useDocuments.setState({ docs: [{ id: 'a', uid: 'u', name: 'a.pdf', info, version: 0, history: [], future: [], savedAt: 0 }], activeId: 'a', error: null })
})
it('preserves both edits when the first worker response is delayed', async () => {
  const pending = deferred<OpenResult>()
  mocks.apply.mockReturnValueOnce(pending.promise)
  const a = useDocuments.getState().apply(first)
  const b = useDocuments.getState().apply(second)
  await vi.waitFor(() => expect(mocks.apply).toHaveBeenCalledTimes(1))
  pending.resolve(info)
  await Promise.all([a, b])
  expect(useDocuments.getState().docs[0].history).toEqual([first, second])
  expect(mocks.patchDoc).toHaveBeenLastCalledWith('u', { history: [first, second], future: [] })
})
it('queues undo and redo behind pending edits', async () => {
  const a = useDocuments.getState().apply(first)
  const b = useDocuments.getState().apply(second)
  const undo = useDocuments.getState().undo()
  const redo = useDocuments.getState().redo()
  await Promise.all([a, b, undo, redo])
  expect(mocks.replay).toHaveBeenCalledWith('a', [first])
  expect(useDocuments.getState().docs[0].history).toEqual([first, second])
})
it('continues after an operation fails', async () => {
  mocks.apply.mockRejectedValueOnce(new Error('broken'))
  await Promise.all([useDocuments.getState().apply(first), useDocuments.getState().apply(second)])
  expect(useDocuments.getState().docs[0].history).toEqual([second])
  expect(useDocuments.getState().error).toBe('broken')
})
it('does not persist a completed edit after the document has been closed', async () => {
  const pending = deferred<OpenResult>()
  mocks.apply.mockReturnValueOnce(pending.promise)
  const edit = useDocuments.getState().apply(first)
  await vi.waitFor(() => expect(mocks.apply).toHaveBeenCalledTimes(1))
  useDocuments.getState().close('a')
  expect(mocks.close).not.toHaveBeenCalled()
  pending.resolve(info)
  await edit
  await vi.waitFor(() => expect(mocks.close).toHaveBeenCalledWith('a'))
  expect(mocks.patchDoc).not.toHaveBeenCalled()
  expect(useDocuments.getState().docs).toEqual([])
})
