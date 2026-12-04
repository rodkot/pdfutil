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

it('clears page selection and position when closing the active document', () => {
  const a = useDocuments.getState().docs[0]
  useDocuments.setState({ docs: [a, { ...a, id: 'b', uid: 'b' }], activeId: 'a', selection: [2, 8], currentPage: 8 })
  useDocuments.getState().close('a')
  expect(useDocuments.getState()).toMatchObject({ activeId: 'b', selection: [], currentPage: 0 })
})

it('preserves page selection when closing an unrelated document', () => {
  const a = useDocuments.getState().docs[0]
  useDocuments.setState({ docs: [a, { ...a, id: 'b', uid: 'b' }], activeId: 'a', selection: [2], currentPage: 2 })
  useDocuments.getState().close('b')
  expect(useDocuments.getState()).toMatchObject({ activeId: 'a', selection: [2], currentPage: 2 })
})

it('does not invalidate document contents when renaming the file', () => {
  useDocuments.getState().rename('a', 'renamed.pdf')
  expect(useDocuments.getState().docs[0]).toMatchObject({ name: 'renamed.pdf', version: 0 })
})

it('keeps the document dirty when a saved history branch is replaced', async () => {
  await useDocuments.getState().apply(first)
  useDocuments.setState((s) => ({ docs: s.docs.map((d) => ({ ...d, savedAt: 1 })) }))
  await useDocuments.getState().undo()
  await useDocuments.getState().apply(second)
  const doc = useDocuments.getState().docs[0]
  expect(doc.history).toEqual([second])
  expect(doc.savedAt).not.toBe(doc.history.length)
  expect(mocks.patchDoc).toHaveBeenLastCalledWith('u', expect.objectContaining({ savedAt: -1 }))
})

it('preserves the saved checkpoint across undo and redo without branching', async () => {
  await useDocuments.getState().apply(first)
  useDocuments.setState((s) => ({ docs: s.docs.map((d) => ({ ...d, savedAt: 1 })) }))
  await useDocuments.getState().undo()
  await useDocuments.getState().redo()
  const doc = useDocuments.getState().docs[0]
  expect(doc.savedAt).toBe(doc.history.length)
})
