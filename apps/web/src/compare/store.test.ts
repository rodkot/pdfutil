import { beforeEach, expect, it, vi } from 'vitest'
import type { OpenDoc } from '../store/documents'
import type { CompareResult } from './diff'

const worker = vi.hoisted(() => ({ openOriginal: vi.fn(), compare: vi.fn(), cancelCompare: vi.fn(async () => {}), close: vi.fn(async () => {}) }))
vi.mock('../engine/client', () => ({ engine: () => worker, invalidateRenders: vi.fn() }))
vi.mock('../store/session', () => ({ deleteDoc: vi.fn(async () => {}) }))
vi.mock('../i18n', () => ({ default: { t: (key: string) => key } }))
import { useDocuments } from '../store/documents'
import { useCompare } from './store'

const result: CompareResult = { pairs: [{ a: 0, b: 0 }], changes: [] }
const document = (id: string): OpenDoc => ({ id, uid: id, name: `${id}.pdf`, version: 0,
  info: { id, needsPassword: false, pages: [], meta: {}, outline: [] }, history: [], future: [], savedAt: 0 })

beforeEach(() => {
  useCompare.setState(useCompare.getInitialState())
  useDocuments.setState({ docs: ['a', 'b', 'c'].map(document), activeId: 'b', mode: 'view', error: null })
  vi.clearAllMocks()
  worker.compare.mockResolvedValue(result)
  useCompare.getState().set({ aId: 'a', bId: 'b' })
})

it.each(['a', 'b'])('clears the result when %s closes, even outside comparison mode', async (id) => {
  await useCompare.getState().run()
  useDocuments.getState().close(id)
  expect(useCompare.getState()).toMatchObject({ status: 'idle', result: null, versions: null, active: null, error: null, progress: 0,
    aId: id === 'a' ? null : 'a', bId: id === 'b' ? null : 'b' })
  expect(worker.cancelCompare).toHaveBeenCalledTimes(1)
})

it('keeps the result when an unrelated document closes', async () => {
  await useCompare.getState().run()
  useDocuments.getState().close('c')
  expect(useCompare.getState()).toMatchObject({ status: 'done', result, aId: 'a', bId: 'b' })
  expect(worker.cancelCompare).not.toHaveBeenCalled()
})

it.each(['resolve', 'reject'])('ignores late progress and %s after a compared document closes', async (completion) => {
  let resolve!: (value: CompareResult) => void
  let reject!: (reason: Error) => void
  worker.compare.mockReturnValueOnce(new Promise<CompareResult>((yes, no) => { resolve = yes; reject = no }))
  const running = useCompare.getState().run()
  const progress = worker.compare.mock.calls[0][3] as (fraction: number) => void
  progress(0.5)
  useDocuments.getState().close('b')
  progress(0.9)
  if (completion === 'resolve') resolve(result)
  else reject(new Error('document closed'))
  await running
  expect(useCompare.getState()).toMatchObject({ status: 'idle', progress: 0, result: null, error: null, versions: null, bId: null })
})

it('releases the temporary original on close and resets exclusions for a new pair', async () => {
  worker.openOriginal.mockResolvedValue(document('initial').info)
  await useCompare.getState().compareOriginal()
  expect(useCompare.getState()).toMatchObject({ aId: 'initial', bId: 'b', result })
  useCompare.getState().set({ regions: [[0, 0, 1, 0.2]] })
  useDocuments.getState().close('b')
  expect(worker.close).toHaveBeenCalledWith('initial')
  expect(useCompare.getState()).toMatchObject({ original: null, result: null, regions: [] })
})

it('хранит рецензии только для изменений текущего сравнения', async () => {
  const state = useCompare.getState
  const changes: CompareResult['changes'] = [0, 1].map((id) => ({ id, kind: 'visual', a: [], b: [], aText: '', bText: '' }))
  worker.compare.mockResolvedValue({ ...result, changes })
  await state().run()
  state().review(0, { status: 'accepted' })
  state().review(0, { comment: 'проверка' })
  state().review(1, { status: 'error' })
  state().review(2, { status: 'checked' })
  expect(state().reviews).toEqual({ 0: { status: 'accepted', comment: 'проверка' }, 1: { status: 'error', comment: '' } })
  await state().run()
  expect(state().reviews).toEqual({})
  state().review(0, { status: 'checked' })
  state().reset()
  expect(state().reviews).toEqual({})
})
