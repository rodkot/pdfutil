import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowDown, ArrowUp, BookmarkPlus, ChevronDown, ChevronRight, Crosshair, IndentDecrease, IndentIncrease, Info, Layers, List, Paperclip, Pencil, Plus, Search, LayoutGrid, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { OutlineNode } from '../engine/types'
import { useDocuments, type OpenDoc } from '../store/documents'
import { useSearch } from '../store/search'
import { gotoPage } from './navigation'
import { indentAt, insertAt, moveAt, nodeAt, outdentAt, removeAt, updateAt, type Path } from './outlineEdit'
import { nextSelection } from './selection'
import { Thumbnail } from './Thumbnail'
import { AttachmentsPanel, LayersPanel } from './DocPanels'

type Tab = 'thumbs' | 'outline' | 'search' | 'files' | 'layers' | 'info'

const THUMB_W = 132

export function Sidebar({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>('thumbs')

  useEffect(() => {
    const focus = () => setTab('search')
    window.addEventListener('pdfutil:focus-search', focus)
    return () => window.removeEventListener('pdfutil:focus-search', focus)
  }, [])

  const tabs: { id: Tab; icon: typeof List; label: string }[] = [
    { id: 'thumbs', icon: LayoutGrid, label: t('sidebar.thumbs') },
    { id: 'outline', icon: List, label: t('sidebar.outline') },
    { id: 'search', icon: Search, label: t('sidebar.search') },
    { id: 'files', icon: Paperclip, label: t('sidebar.attachments') },
    { id: 'layers', icon: Layers, label: t('sidebar.layers') },
    { id: 'info', icon: Info, label: t('sidebar.info') },
  ]

  return (
    <aside className="sidebar flex h-full w-64 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--panel)]">
      <div role="tablist" className="flex border-b border-[var(--border)]">
        {tabs.map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            title={label}
            onClick={() => setTab(id)}
            className={`flex flex-1 justify-center py-2.5 ${tab === id ? 'border-b-2 border-[var(--accent)] text-[var(--accent)]' : 'text-[var(--muted)] hover:text-[var(--text)]'}`}
          >
            <Icon size={18} />
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {tab === 'thumbs' && <ThumbStrip doc={doc} />}
        {tab === 'outline' && <Outline doc={doc} />}
        {tab === 'search' && <SearchPanel doc={doc} />}
        {tab === 'files' && <AttachmentsPanel doc={doc} />}
        {tab === 'layers' && <LayersPanel doc={doc} />}
        {tab === 'info' && <InfoPanel doc={doc} />}
      </div>
    </aside>
  )
}

function ThumbStrip({ doc }: { doc: OpenDoc }) {
  const currentPage = useDocuments((s) => s.currentPage)
  const selection = useDocuments((s) => s.selection)
  const setSelection = useDocuments((s) => s.setSelection)
  const ref = useRef<HTMLDivElement>(null)
  const pages = doc.info.pages
  const v = useVirtualizer({
    count: pages.length,
    getScrollElement: () => ref.current,
    estimateSize: (i) => (pages[i].height * THUMB_W) / pages[i].width + 40,
    overscan: 4,
  })

  // При прокрутке основного окна сохраняем текущую страницу в видимой области.
  useEffect(() => {
    v.scrollToIndex(currentPage, { align: 'auto' })
  }, [currentPage, v])

  return (
    <div ref={ref} className="h-full overflow-auto">
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((it) => {
          const i = it.index
          const selected = selection.includes(i)
          return (
            <button
              key={it.key}
              className="absolute left-0 flex w-full flex-col items-center gap-1 pt-3"
              style={{ transform: `translateY(${it.start}px)` }}
              onClick={(e) => {
                setSelection(e.shiftKey || e.ctrlKey || e.metaKey ? nextSelection(selection, i, e, currentPage) : [])
                gotoPage({ page: i })
              }}
            >
              <div
                className={`rounded-sm ring-offset-2 ring-offset-[var(--panel)] ${selected ? 'ring-2 ring-[var(--accent)]' : i === currentPage ? 'ring-2 ring-[var(--accent)]/40' : 'ring-1 ring-black/10'}`}
              >
                <Thumbnail docId={doc.id} version={doc.version} index={i} page={pages[i]} width={THUMB_W} />
              </div>
              <span className="text-xs text-[var(--muted)]">{pages[i].label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Outline({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const currentPage = useDocuments((s) => s.currentPage)
  const outline = doc.info.outline
  const apply = (next: OutlineNode[]) => void useDocuments.getState().apply({ type: 'setOutline', outline: next })
  const bookmark = (): OutlineNode => ({ title: t('outline.newTitle', { page: doc.info.pages[currentPage]?.label ?? currentPage + 1 }), page: currentPage, children: [] })
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-[var(--border)] px-2 py-1.5">
        <button className="btn text-xs" onClick={() => apply([...outline, bookmark()])} title={t('outline.add')} aria-label={t('outline.add')}><BookmarkPlus size={14} /> {t('outline.addShort')}</button>
        <span className="flex-1" />
        <button className={`btn text-xs ${editing ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : ''}`} onClick={() => setEditing(!editing)} aria-pressed={editing}>
          <Pencil size={14} /> {editing ? t('outline.done') : t('outline.edit')}
        </button>
      </div>
      {!outline.length ? (
        <p className="p-4 text-sm text-[var(--muted)]">{t('sidebar.noOutline')}</p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-auto p-2 text-sm" data-testid="outline">
          {outline.map((n, i) => (
            <OutlineItem key={i} node={n} depth={0} path={[i]} tree={outline} editing={editing} currentPage={currentPage} labels={doc.info.pages} onChange={apply} newNode={bookmark} />
          ))}
        </ul>
      )}
    </div>
  )
}

interface ItemProps {
  node: OutlineNode
  depth: number
  path: Path
  tree: OutlineNode[]
  editing: boolean
  currentPage: number
  labels: { label: string }[]
  onChange(next: OutlineNode[]): void
  newNode(): OutlineNode
}

function OutlineItem({ node, depth, path, tree, editing, currentPage, labels, onChange, newNode }: ItemProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(depth === 0)
  const [title, setTitle] = useState(node.title)
  useEffect(() => setTitle(node.title), [node.title])
  const hasChildren = node.children.length > 0
  const commitTitle = () => {
    const clean = title.trim()
    if (clean && clean !== node.title) onChange(updateAt(tree, path, { title: clean }))
    else setTitle(node.title)
  }
  const where = node.page !== null ? t('outline.page', { page: labels[node.page]?.label ?? node.page + 1 }) : node.uri ? t('outline.external') : '—'
  const act = (label: string, icon: React.ReactNode, run: () => void, disabled = false) => (
    <button className="icon-btn h-6 w-6 disabled:opacity-30" title={label} aria-label={`${label}: ${node.title}`} onClick={run} disabled={disabled}>{icon}</button>
  )
  return (
    <li data-outline-title={node.title}>
      <div className="flex items-center rounded hover:bg-[var(--hover)]" style={{ paddingLeft: depth * 12 }}>
        <button className="w-5 shrink-0 text-[var(--muted)]" onClick={() => setOpen(!open)} aria-label="toggle" disabled={!hasChildren}>
          {hasChildren && (open ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
        </button>
        {editing ? (
          <input
            className="input min-w-0 flex-1 px-1 py-0.5 text-sm"
            value={title}
            aria-label={t('outline.rename')}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setTitle(node.title)
            }}
          />
        ) : (
          <button
            className="flex-1 truncate py-1 text-left"
            title={`${node.title} · ${where}`}
            disabled={node.page === null && !node.uri}
            onClick={() => (node.page !== null ? gotoPage({ page: node.page }) : node.uri && window.open(node.uri, '_blank', 'noopener,noreferrer'))}
          >
            {node.title}
          </button>
        )}
      </div>
      {editing && (
        <div className="mb-1 flex flex-wrap items-center gap-0.5 text-xs text-[var(--muted)]" style={{ paddingLeft: depth * 12 + 20 }}>
          <span className="mr-1">{where}</span>
          {act(t('outline.here'), <Crosshair size={13} />, () => onChange(updateAt(tree, path, { page: currentPage })), node.page === currentPage)}
          {act(t('outline.child'), <Plus size={13} />, () => { onChange(insertAt(tree, [...path, node.children.length], newNode())); setOpen(true) })}
          {act(t('outline.up'), <ArrowUp size={13} />, () => onChange(moveAt(tree, path, -1)), path.at(-1) === 0)}
          {act(t('outline.down'), <ArrowDown size={13} />, () => onChange(moveAt(tree, path, 1)), (nodeAt(tree, path.slice(0, -1))?.children ?? tree).length - 1 === path.at(-1))}
          {act(t('outline.indent'), <IndentIncrease size={13} />, () => onChange(indentAt(tree, path)), path.at(-1) === 0)}
          {act(t('outline.outdent'), <IndentDecrease size={13} />, () => onChange(outdentAt(tree, path)), path.length < 2)}
          {act(t('outline.delete'), <Trash2 size={13} />, () => onChange(removeAt(tree, path)))}
        </div>
      )}
      {open && hasChildren && (
        <ul>
          {node.children.map((c, i) => (
            <OutlineItem key={i} node={c} depth={depth + 1} path={[...path, i]} tree={tree} editing={editing} currentPage={currentPage} labels={labels} onChange={onChange} newNode={newNode} />
          ))}
        </ul>
      )}
    </li>
  )
}

function SearchPanel({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const s = useSearch()
  const inputRef = useRef<HTMLInputElement>(null)
  const resultsRef = useRef<HTMLUListElement>(null)
  const results = useVirtualizer({
    count: s.hits.length,
    getScrollElement: () => resultsRef.current,
    estimateSize: () => 80,
    overscan: 4,
  })

  useEffect(() => {
    inputRef.current?.focus()
    const focus = () => inputRef.current?.select()
    window.addEventListener('pdfutil:focus-search', focus)
    return () => window.removeEventListener('pdfutil:focus-search', focus)
  }, [])

  // После изменения ввода или документа повторяем поиск с небольшой задержкой.
  useEffect(() => {
    const id = setTimeout(() => void s.run(doc.id), 200)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.query, s.caseSensitive, s.regex, doc.id, doc.version])

  // Прокручиваем к активному совпадению.
  useEffect(() => {
    const hit = s.hits[s.active]
    if (hit) {
      gotoPage({ page: hit.page, y: hit.boxes[0][1] })
      results.scrollToIndex(s.active, { align: 'auto' })
    }
  }, [s.hits, s.active, results])

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 border-b border-[var(--border)] p-3">
        <input
          ref={inputRef}
          value={s.query}
          onChange={(e) => s.set({ query: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') s.step(e.shiftKey ? -1 : 1)
            if (e.key === 'Escape') s.clear()
          }}
          placeholder={t('search.placeholder')}
          className="input w-full"
        />
        <div className="flex gap-3 text-xs text-[var(--muted)]">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={s.caseSensitive} onChange={(e) => s.set({ caseSensitive: e.target.checked })} />
            Aa
          </label>
          <label className="flex items-center gap-1" title={t('search.regex')}>
            <input type="checkbox" checked={s.regex} onChange={(e) => s.set({ regex: e.target.checked })} />
            .*
          </label>
          <span className="ml-auto">
            {s.query && (s.hits.length ? t('search.results', { count: s.hits.length }) : s.busy ? '…' : t('search.none'))}
          </span>
        </div>
      </div>
      <ul ref={resultsRef} className="min-h-0 flex-1 overflow-auto text-sm">
        <li aria-hidden="true" style={{ height: results.getVirtualItems()[0]?.start ?? 0 }} />
        {results.getVirtualItems().map((item) => {
          const i = item.index
          const h = s.hits[i]
          return <li key={i} data-index={i} ref={results.measureElement}>
            <button
              onClick={() => useSearch.setState({ active: i })}
              className={`w-full px-3 py-1.5 text-left hover:bg-[var(--hover)] ${i === s.active ? 'bg-[var(--hover)] font-medium' : ''}`}
            >
              <span className="block text-xs text-[var(--muted)]">
                {t('search.page', { page: doc.info.pages[h.page]?.label ?? h.page + 1 })}
              </span>
              <Snippet text={h.context} query={s.query} regex={s.regex} caseSensitive={s.caseSensitive} />
            </button>
          </li>
        })}
        <li aria-hidden="true" style={{ height: results.getTotalSize() - (results.getVirtualItems().at(-1)?.end ?? 0) }} />
      </ul>
    </div>
  )
}

function InfoPanel({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const m = doc.info.meta
  const rows: [string, string | number | undefined][] = [
    [t('info.title'), m.title],
    [t('info.author'), m.author],
    [t('info.subject'), m.subject],
    [t('info.keywords'), m.keywords],
    [t('info.creator'), m.creator],
    [t('info.producer'), m.producer],
    [t('info.format'), m.format],
    [t('info.encryption'), m.encryption],
    [t('info.pages'), doc.info.pages.length],
  ]
  return (
    <dl className="h-full space-y-3 overflow-auto p-4 text-sm">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-[var(--muted)]">{k}</dt>
          <dd className="break-words">{v || '—'}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Строка контекста с выделенным совпадением. */
function Snippet({ text, query, regex, caseSensitive }: { text: string; query: string; regex: boolean; caseSensitive: boolean }) {
  let re: RegExp
  try {
    re = new RegExp(regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? '' : 'i')
  } catch {
    return <span className="line-clamp-2">{text}</span>
  }
  const m = re.exec(text)
  if (!m || !m[0]) return <span className="line-clamp-2">{text}</span>
  const start = Math.max(0, m.index - 40)
  return (
    <span className="line-clamp-2">
      {start > 0 && '…'}
      {text.slice(start, m.index)}
      <mark className="rounded-sm bg-[var(--hl)] text-inherit">{m[0]}</mark>
      {text.slice(m.index + m[0].length)}
    </span>
  )
}
