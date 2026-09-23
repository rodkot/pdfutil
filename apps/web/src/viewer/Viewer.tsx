import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Box, PageInfo } from '../engine/types'
import { useDocuments, type OpenDoc } from '../store/documents'
import { useSearch } from '../store/search'
import { takePendingGoto, type GotoDetail } from './navigation'
import { PageView } from './PageView'

import { fitZoom, GAP, PAD } from './layout'
import { pageRows, useView } from './viewSettings'

/** При непрерывной вертикальной прокрутке монтируем только видимые страницы. */
export interface ViewerProps {
  doc: OpenDoc
  widgets?: boolean
  /** Слой над каждой страницей, например для аннотаций или полей формы. */
  overlay?: (index: number, page: PageInfo, zoom: number) => React.ReactNode
}

export function Viewer({ doc, widgets = true, overlay }: ViewerProps) {
  const zoom = useDocuments((s) => s.zoom)
  const setZoom = useDocuments((s) => s.setZoom)
  const setCurrentPage = useDocuments((s) => s.setCurrentPage)
  const hits = useSearch((s) => s.hits)
  const activeHit = useSearch((s) => s.active)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pages = doc.info.pages
  const layout = useView((s) => s.layout)
  const night = useView((s) => s.night)
  // Виртуализация работает со строками из одной страницы или пары страниц разворота.
  const rows = useMemo(() => pageRows(pages.length, layout), [pages.length, layout])
  const rowOf = useMemo(() => {
    const m: number[] = []
    rows.forEach((r, i) => r.forEach((p) => (m[p] = i)))
    return m
  }, [rows])

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => Math.max(...rows[i].map((p) => pages[p].height)) * zoom + GAP,
    overscan: 2,
    paddingStart: PAD,
    paddingEnd: PAD,
  })

  // При смене масштаба, повороте, вставке или удалении сохраняем текущую страницу в поле зрения.
  // Правки содержимого, включая аннотации и значения полей, не должны сдвигать область просмотра.
  const anchor = useRef(0)
  const geometry = pages.map((p) => `${p.width}x${p.height}`).join(',')
  useEffect(() => {
    virtualizer.measure()
    virtualizer.scrollToIndex(rowOf[anchor.current] ?? 0, { align: 'start' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, geometry, layout])

  const items = virtualizer.getVirtualItems()
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !items.length) return
    // Текущей считаем страницу на уровне верхней трети видимой области.
    const probe = el.scrollTop + el.clientHeight / 3
    const current = items.find((it) => it.start <= probe && it.end >= probe) ?? items[0]
    const page = rows[current.index]?.[0] ?? 0
    anchor.current = page
    setCurrentPage(page)
  }, [items, rows, setCurrentPage])

  const [flash, setFlash] = useState<{ page: number; box: Box } | null>(null)
  useEffect(() => {
    if (!flash) return
    const id = setTimeout(() => setFlash(null), 2000)
    return () => clearTimeout(id)
  }, [flash])

  useEffect(() => {
    const go = (detail: GotoDetail) => {
      const { page, y, flash: box } = detail
      if (page < 0 || page >= pages.length) return
      if (box) setFlash({ page, box })
      anchor.current = page
      if (y === undefined) {
        virtualizer.scrollToIndex(rowOf[page], { align: 'start' })
      } else {
        const offset = virtualizer.getOffsetForIndex(rowOf[page], 'start')?.[0] ?? 0
        const el = scrollRef.current!
        virtualizer.scrollToOffset(offset + (y - pages[page].y) * zoom - el.clientHeight / 3)
      }
    }
    const onGoto = () => {
      const detail = takePendingGoto()
      if (detail) go(detail)
    }
    onGoto() // Запрос поступил при смене режима до монтирования просмотрщика.
    window.addEventListener('pdfutil:goto', onGoto)
    return () => window.removeEventListener('pdfutil:goto', onGoto)
  }, [pages, zoom, virtualizer, rowOf])

  // На узких экранах изначально вписываем широкую страницу по ширине, чтобы она не обрезалась.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const widest = Math.max(...pages.map((p) => p.width)) * (layout === 'single' ? 1 : 2)
    if (widest * useDocuments.getState().zoom > el.clientWidth - PAD * 2) setZoom(fitZoom(doc, 'width'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id])

  // Ctrl/⌘ и колесо мыши меняют масштаб. Такое же событие отправляет жест масштабирования на трекпаде.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setZoom(useDocuments.getState().zoom * Math.exp(-e.deltaY * 0.002))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setZoom])

  const hitsByPage = useMemo(() => {
    const map = new Map<number, { boxes: [number, number, number, number][]; active: boolean }[]>()
    hits.forEach((h, i) => {
      const list = map.get(h.page) ?? []
      list.push({ boxes: h.boxes, active: i === activeHit })
      map.set(h.page, list)
    })
    return map
  }, [hits, activeHit])

  return (
    <div ref={scrollRef} className={`viewer h-full overflow-auto ${night ? 'night' : ''}`} tabIndex={0} aria-label="Document" data-layout={layout}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative', minWidth: '100%' }}>
        {items.map((item) => (
          <div
            key={item.key}
            className="absolute left-0 flex w-full items-start justify-center"
            style={{ transform: `translateY(${item.start}px)`, paddingInline: PAD, gap: GAP / 2 }}
          >
            {rows[item.index].map((index) => (
              <PageView
                key={index}
                docId={doc.id}
                version={doc.version}
                index={index}
                page={pages[index]}
                zoom={zoom}
                widgets={widgets}
                overlay={overlay?.(index, pages[index], zoom)}
                highlights={
                  flash?.page === index
                    ? [...(hitsByPage.get(index) ?? []), { boxes: [flash.box], active: true }]
                    : (hitsByPage.get(index) ?? [])
                }
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
