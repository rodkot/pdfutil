import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { engine, renderPage } from '../engine/client'
import type { Box, PageInfo, PageLink, TextLine } from '../engine/types'
import { gotoPage } from './navigation'

interface Props {
  docId: string
  version: number
  index: number
  page: PageInfo
  zoom: number
  highlights: { boxes: Box[]; active: boolean }[]
  /** Рисуем поля формы на растре. Во время заполнения их заменяют интерактивные элементы. */
  widgets?: boolean
  /** Слой текущего режима поверх страницы, например аннотации или поля формы. */
  overlay?: React.ReactNode
}

/** Страница состоит из холста с растром, невидимого выделяемого текста и подсветки поиска. */
export const PageView = memo(function PageView({ docId, version, index, page, zoom, highlights, widgets = true, overlay }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [lines, setLines] = useState<TextLine[]>([])
  const [links, setLinks] = useState<PageLink[]>([])
  const width = page.width * zoom
  const height = page.height * zoom

  // После поворота или изменения размера страницы нельзя сжимать старый растр в новую рамку.
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas && canvas.width && Math.abs(canvas.width / canvas.height - page.width / page.height) > 0.01) canvas.width = 0
  }, [page.width, page.height])

  useEffect(() => {
    let cancelled = false
    const dpr = window.devicePixelRatio || 1
    renderPage(docId, version, index, zoom * dpr, widgets, (bmp) => {
      const canvas = canvasRef.current
      if (cancelled || !canvas) return
      canvas.width = bmp.width
      canvas.height = bmp.height
      canvas.getContext('2d')!.drawImage(bmp, 0, 0)
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [docId, version, index, zoom, widgets])

  useEffect(() => {
    let cancelled = false
    engine()
      .getTextLines(docId, index)
      .then((l) => !cancelled && setLines(l), () => {})
    return () => {
      cancelled = true
    }
  }, [docId, version, index])

  useEffect(() => {
    let cancelled = false
    engine()
      .pageLinks(docId, index)
      .then((l) => !cancelled && setLinks(l), () => {})
    return () => {
      cancelled = true
    }
  }, [docId, version, index])

  // При наведении на ссылку меняем курсор без рисования поверх текста. Щелчок выполняет переход.
  // Проверка координат оставляет текст доступным для выделения. Учитываем только щелчки по текстовому
  // слою и растру, пропуская инструменты поверх страницы.
  const [overLink, setOverLink] = useState(false)
  const linkAt = (e: React.MouseEvent): PageLink | undefined => {
    const target = e.target as HTMLElement
    if (!(target === e.currentTarget || target.tagName === 'CANVAS' || target.closest('.text-layer'))) return undefined
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left) / zoom + page.x
    const y = (e.clientY - r.top) / zoom + page.y
    return links.find((l) => (l.page !== undefined || l.uri) && x >= l.bbox[0] && x <= l.bbox[2] && y >= l.bbox[1] && y <= l.bbox[3])
  }
  const follow = (l: PageLink) => {
    if (l.page !== undefined) gotoPage({ page: l.page })
    else if (l.uri) window.open(l.uri, '_blank', 'noopener,noreferrer')
  }

  const box = (b: Box) => ({
    left: (b[0] - page.x) * zoom,
    top: (b[1] - page.y) * zoom,
    width: (b[2] - b[0]) * zoom,
    height: (b[3] - b[1]) * zoom,
  })

  return (
    <div
      className="page relative shrink-0 bg-white shadow-md ring-1 ring-black/10"
      style={{ width, height, cursor: overLink ? 'pointer' : undefined }}
      onMouseMove={links.length ? (e) => setOverLink(!!linkAt(e)) : undefined}
      onMouseLeave={() => setOverLink(false)}
      onClick={links.length ? (e) => {
        if (window.getSelection()?.toString()) return // Пользователь выделял текст.
        const l = linkAt(e)
        if (l) follow(l)
      } : undefined}
      data-page={index}
      aria-label={`Page ${page.label}`}
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div className="text-layer absolute inset-0 overflow-hidden">
        {lines.map((line, i) => (
          <TextLineSpan key={i} text={line.spans[0].text} style={box(line.bbox)} />
        ))}
      </div>
      {links.length > 0 && (
        // Только для клавиатуры и экранных дикторов. События мыши проходят насквозь, см. linkAt.
        <div className="link-layer pointer-events-none absolute inset-0">
          {links.map((l, i) =>
            l.page !== undefined ? (
              <button key={i} type="button" className="page-link absolute" style={box(l.bbox)} aria-label={`Link to page ${l.page + 1}`} onClick={() => gotoPage({ page: l.page! })} />
            ) : l.uri ? (
              <a key={i} className="page-link absolute" style={box(l.bbox)} href={l.uri} target="_blank" rel="noreferrer noopener" aria-label={l.uri} />
            ) : null,
          )}
        </div>
      )}
      <div className="pointer-events-none absolute inset-0">
        {highlights.flatMap((h, i) =>
          h.boxes.map((b, j) => (
            <div
              key={`${i}-${j}`}
              className={h.active ? 'hl hl-active absolute' : 'hl absolute'}
              style={box(b)}
              data-active={h.active || undefined}
            />
          )),
        )}
      </div>
      {overlay}
    </div>
  )
})

/** Растягиваем прозрачный текст до границ глифов, чтобы выделение браузера совпадало с растром. */
function TextLineSpan({ text, style }: { text: string; style: { left: number; top: number; width: number; height: number } }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.transform = ''
    const natural = el.getBoundingClientRect().width
    if (natural > 0) el.style.transform = `scaleX(${style.width / natural})`
  }, [text, style.width, style.height])
  return (
    <span
      ref={ref}
      style={{ left: style.left, top: style.top, fontSize: style.height * 0.9, lineHeight: `${style.height}px` }}
    >
      {text}
    </span>
  )
}
