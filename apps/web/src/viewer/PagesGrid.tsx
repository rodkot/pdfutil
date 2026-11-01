import { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useTranslation } from 'react-i18next'
import { useDocuments, type OpenDoc } from '../store/documents'
import { tools } from '../tools/registry'
import { formatShortcut } from '../tools/shortcuts'
import { moveOrder, nextSelection } from './selection'
import { Thumbnail } from './Thumbnail'

const CARD_W = 160

export function PagesGrid({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const selection = useDocuments((s) => s.selection)
  const setSelection = useDocuments((s) => s.setSelection)
  const setCurrentPage = useDocuments((s) => s.setCurrentPage)
  const apply = useDocuments((s) => s.apply)
  const anchor = useRef(0)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const dragging = useRef<number[]>([])
  const pages = doc.info.pages
  const scrollRef = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState(1)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const observer = new ResizeObserver(() => setColumns(Math.max(1, Math.floor((el.clientWidth - 32 + 24) / (CARD_W + 16 + 24)))))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const rowHeights = useMemo(() => {
    const heights: number[] = []
    pages.forEach((page, i) => {
      const row = Math.floor(i / columns)
      heights[row] = Math.max(heights[row] ?? 0, page.height * CARD_W / page.width + 48)
    })
    return heights
  }, [pages, columns])
  const virtualizer = useVirtualizer({
    count: rowHeights.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (row) => rowHeights[row],
    overscan: 2,
  })
  useEffect(() => { virtualizer.measure() }, [rowHeights, virtualizer])
  const selectedPages = useMemo(() => new Set(selection), [selection])
  const actions = tools.filter((tool) => tool.category === 'pages' && !tool.soon && tool.id !== 'merge' && tool.id !== 'split')

  const onDrop = () => {
    const target = dropAt
    setDropAt(null)
    if (target === null || !dragging.current.length) return
    const order = moveOrder(pages.length, dragging.current, target)
    if (order.every((p, i) => p === i)) return
    // Сохраняем выделение перемещённых страниц на новых позициях.
    const moved = new Set(dragging.current)
    void apply({ type: 'rearrange', order }).then(() => setSelection(order.flatMap((p, i) => (moved.has(p) ? [i] : []))))
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-2">
        {actions.map((tool) => (
          <button
            key={tool.id}
            className="btn"
            onClick={() => void tool.run?.()}
            title={tool.shortcut ? `${t(`tool.${tool.id}`)} (${formatShortcut(tool.shortcut)})` : t(`tool.${tool.id}`)}
          >
            <tool.icon size={16} />
            <span className="hidden lg:inline">{t(`tool.${tool.id}`)}</span>
          </button>
        ))}
        <span className="ml-auto text-sm text-[var(--muted)]">{t('pages.selected', { count: selection.length })}</span>
        <button className="btn" onClick={() => setSelection(pages.map((_, i) => i))}>
          {t('pages.selectAll')}
        </button>
        <button className="btn" onClick={() => setSelection([])} disabled={!selection.length}>
          {t('pages.clear')}
        </button>
      </div>
      <p className="px-4 pt-3 text-xs text-[var(--muted)]">{t('pages.dragHint')}</p>
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-auto p-4"
        onClick={(e) => e.target === e.currentTarget && setSelection([])}
        onDragOver={(e) => e.preventDefault()}
        onDrop={onDrop}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((row) => (
          <div key={row.index} className="absolute left-0 top-0 grid w-full gap-6" style={{ transform: `translateY(${row.start}px)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {pages.slice(row.index * columns, (row.index + 1) * columns).map((page, column) => {
          const i = row.index * columns + column
          const selected = selectedPages.has(i)
          return (
            <div
              key={i}
              draggable
              onDragStart={(e) => {
                dragging.current = selected ? selection : [i]
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(e) => {
                e.preventDefault()
                const r = e.currentTarget.getBoundingClientRect()
                setDropAt(e.clientX < r.left + r.width / 2 ? i : i + 1)
              }}
              onDragEnd={() => setDropAt(null)}
              onClick={(e) => {
                setSelection(nextSelection(selection, i, e, anchor.current))
                if (!e.shiftKey) anchor.current = i
                setCurrentPage(i)
              }}
              className="relative flex cursor-grab flex-col items-center gap-2 select-none"
            >
              {dropAt === i && <div className="drop-marker absolute -left-3.5 top-0 h-full w-1 rounded bg-[var(--accent)]" />}
              {dropAt === i + 1 && i === pages.length - 1 && (
                <div className="drop-marker absolute -right-3.5 top-0 h-full w-1 rounded bg-[var(--accent)]" />
              )}
              <div
                className={`rounded-sm shadow ring-offset-2 ring-offset-[var(--bg)] ${selected ? 'ring-2 ring-[var(--accent)]' : 'ring-1 ring-black/10'}`}
              >
                <Thumbnail docId={doc.id} version={doc.version} index={i} page={page} width={CARD_W} />
              </div>
              <span className={`text-xs ${selected ? 'font-medium text-[var(--accent)]' : 'text-[var(--muted)]'}`}>{page.label}</span>
            </div>
          )
          })}
          </div>
        ))}
        </div>
      </div>
    </div>
  )
}
