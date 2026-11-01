import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { renderPage } from '../engine/client'
import { useActiveDoc, useDocuments } from '../store/documents'
import { gotoPage } from './navigation'
import { useView } from './viewSettings'

/** Полноэкранная презентация активного документа с подгонкой одной страницы под экран. */
export function Presentation() {
  const presenting = useView((s) => s.presenting)
  const doc = useActiveDoc()
  if (!presenting || !doc || doc.info.needsPassword) return null
  return <Slides key={doc.id} />
}

function Slides() {
  const { t } = useTranslation()
  const doc = useActiveDoc()!
  const setPresenting = useView((s) => s.setPresenting)
  const [index, setIndex] = useState(() => useDocuments.getState().currentPage)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  const [idle, setIdle] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const count = doc.info.pages.length
  const page = doc.info.pages[index]
  const scale = Math.min(size.w / page.width, size.h / page.height)

  const exit = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    setPresenting(false)
    gotoPage({ page: index })
  }, [index, setPresenting])
  const go = useCallback((d: number) => setIndex((i) => Math.min(count - 1, Math.max(0, i + d))), [count])

  // Запрашиваем полный экран там, где это разрешено. В любом случае слой занимает всё окно.
  useEffect(() => {
    root.current?.requestFullscreen?.().catch(() => {})
    const onFs = () => !document.fullscreenElement && setPresenting(false)
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [setPresenting])

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(e.key)) go(1)
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(e.key)) go(-1)
      else if (e.key === 'Home') setIndex(0)
      else if (e.key === 'End') setIndex(count - 1)
      else if (e.key === 'Escape') exit()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [go, exit, count])

  // При бездействии скрываем элементы управления и курсор.
  useEffect(() => {
    let timer = setTimeout(() => setIdle(true), 2000)
    const move = () => {
      setIdle(false)
      clearTimeout(timer)
      timer = setTimeout(() => setIdle(true), 2000)
    }
    window.addEventListener('mousemove', move)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('mousemove', move)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    renderPage(doc.id, doc.version, index, scale * (window.devicePixelRatio || 1), true, (bmp) => {
      const c = canvas.current
      if (cancelled || !c) return
      c.width = bmp.width
      c.height = bmp.height
      c.getContext('2d')!.drawImage(bmp, 0, 0)
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version, index, scale])

  return (
    <div
      ref={root}
      role="dialog"
      aria-label={t('view.presentation')}
      className={`fixed inset-0 z-[60] flex items-center justify-center bg-black ${idle ? 'cursor-none' : ''}`}
      onClick={(e) => go(e.clientX < window.innerWidth / 3 ? -1 : 1)}
    >
      <canvas ref={canvas} data-slide={index} style={{ width: page.width * scale, height: page.height * scale }} className="page-raster bg-white" />
      <div className={`absolute right-4 bottom-4 flex items-center gap-2 rounded-lg bg-black/60 px-3 py-1.5 text-sm text-white transition-opacity ${idle ? 'opacity-0' : ''}`} onClick={(e) => e.stopPropagation()}>
        <button onClick={() => go(-1)} aria-label={t('toolbar.prev')}><ChevronLeft size={18} /></button>
        <span aria-live="polite">{index + 1} / {count}</span>
        <button onClick={() => go(1)} aria-label={t('toolbar.next')}><ChevronRight size={18} /></button>
        <button onClick={exit} aria-label={t('view.exitPresentation')}><X size={18} /></button>
      </div>
    </div>
  )
}
