import { beforeEach, expect, it, vi } from 'vitest'
import type { SearchHit } from '../engine/types'

const worker = vi.hoisted(() => ({ search: vi.fn(), cancelSearch: vi.fn(async () => {}), close: vi.fn(async () => {}) }))
vi.mock('../engine/client', () => ({ engine: () => worker, invalidateRenders: vi.fn() }))
vi.mock('./session', () => ({ deleteDoc: vi.fn(async () => {}) }))
vi.mock('../i18n', () => ({ default: { t: (key: string) => key } }))
import { useSearch } from './search'
import { useDocuments } from './documents'

const hits: SearchHit[] = [{ page: 0, context: 'text', boxes: [[0, 0, 10, 10]] }]
beforeEach(() => {
  useSearch.getState().clear()
  useSearch.setState(useSearch.getInitialState())
  useDocuments.setState({ docs: ['a', 'b'].map((id) => ({ id, uid: id, name: id, version: 0,
    info: { id, pages: [], needsPassword: false, meta: {}, outline: [] }, history: [], future: [], savedAt: 0 })), activeId: 'a' })
  vi.clearAllMocks()
  worker.search.mockResolvedValue(hits)
  useSearch.getState().set({ query: 'text' })
})

it('clears old highlights immediately when changing the query', async () => {
  await useSearch.getState().run('a')
  useSearch.getState().set({ query: 'other' })
  expect(useSearch.getState()).toMatchObject({ query: 'other', hits: [], active: 0, busy: false })
})

it.each(['switch', 'close', 'edit'])('invalidates results on document %s even without a search panel', async (action) => {
  await useSearch.getState().run('a')
  if (action === 'switch') useDocuments.getState().activate('b')
  if (action === 'close') useDocuments.getState().close('a')
  if (action === 'edit') useDocuments.setState((s) => ({ docs: s.docs.map((d) => d.id === 'a' ? { ...d, version: 1 } : d) }))
  expect(useSearch.getState()).toMatchObject({ query: 'text', hits: [], busy: false })
})

it('ignores a late response after switching documents', async () => {
  let resolve!: (hits: SearchHit[]) => void
  worker.search.mockReturnValueOnce(new Promise<SearchHit[]>((r) => { resolve = r }))
  const pending = useSearch.getState().run('a')
  useDocuments.getState().activate('b')
  resolve(hits)
  await pending
  expect(useSearch.getState()).toMatchObject({ hits: [], busy: false })
})

it('preserves search results when closing an unrelated document', async () => {
  await useSearch.getState().run('a')
  useDocuments.getState().close('b')
  expect(useSearch.getState().hits).toEqual(hits)
})
