import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { renderPage } from '../engine/client'
import type { OpenDoc } from '../store/documents'
import type { Box, PageInfo } from '../engine/types'
import { inverse, transformPoint, type Alignment } from './alignment'
import type { Change } from './diff'

interface Focus {
  source: HTMLCanvasElement
  doc: OpenDoc
  page: number
  x: number
  y: number
  left: number
  top: number
  width: number
  height: number
}

function Lens({ focus }: { focus: Focus }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const { source, doc, page, x, y, width, height } = focus
    const ctx = el.getContext('2d')!
    const draw = (bitmap: HTMLCanvasElement | ImageBitmap) => {
      el.dataset.sourceWidth = String(bitmap.width)
      ctx.clearRect(0, 0, el.width, el.height)
      const w = el.clientWidth / 3 * bitmap.width / width, h = el.clientHeight / 3 * bitmap.height / height
      ctx.drawImage(bitmap, x * bitmap.width - w / 2, y * bitmap.height - h / 2, w, h, 0, 0, el.width, el.height)
    }
    draw(source)
    // Для неподвижной пары воркер создаёт детальный растр один раз. Ограничиваем его четырьмя мегапикселями.
    const p = doc.info.pages[page]
    const scale = Math.min(width / p.width * 4, Math.sqrt(4_000_000 / (p.width * p.height)))
    if (scale * p.width <= source.width) return
    let cancelled = false
    void renderPage(doc.id, doc.version, page, scale, true, (bitmap) => {
      if (!cancelled) draw(bitmap)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [focus])
  const width = Math.min(184, focus.width), height = width * 0.625
  const left = Math.min(focus.width - width, Math.max(0, focus.x * focus.width - width / 2))
  const top = focus.y * focus.height
  return (
    <div className="pointer-events-none absolute z-30 overflow-hidden rounded-lg border-2 border-sky-600 bg-white shadow-xl"
      style={{ width, height, left: focus.left + left, top: focus.top + top + (top > height + 22 ? -height - 18 : 18) }}>
      <canvas ref={ref} width={368} height={230} data-loupe="" className="h-full w-full" />
      <span className="absolute top-1/2 left-1/2 size-2 -translate-1/2 rounded-full border border-sky-600 ring-1 ring-white" />
      <span className="absolute right-0 bottom-0 rounded-tl bg-sky-700 px-1 text-[10px] text-white">3×</span>
    </div>
  )
}

/** Изолируем частые обновления указателя от списка и виртуализатора. */
export function PairTools({ children, cursor, loupe, alignment, documents }: {
  documents: [OpenDoc, OpenDoc]
  children: ReactNode; cursor: boolean; loupe: boolean; alignment?: Alignment
}) {
  const [points, setPoints] = useState<Focus[]>([])
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const area = ref.current?.closest('.compare')
    const clear = () => setPoints([])
    area?.addEventListener('scroll', clear)
    return () => area?.removeEventListener('scroll', clear)
  }, [])
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const row = e.currentTarget
    const canvases = Array.from(row.querySelectorAll<HTMLCanvasElement>('[data-side] canvas[data-paper]'))
    if (canvases.length !== 2) return
    const rects = canvases.map((canvas) => canvas.getBoundingClientRect())
    const side = rects.findIndex((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)
    if (side < 0) return setPoints([])
    const r = rects[side], u = e.clientX - r.left, v = e.clientY - r.top
    const t = alignment && (side === 0 ? alignment : inverse(alignment, r.width / r.height))
    const origin = row.parentElement!.getBoundingClientRect()
    setPoints(rects.map((bounds, i) => {
      const [x, y] = t && side !== i ? transformPoint(t, u, v, r.width, r.height) : [u, v]
      return { source: canvases[i], doc: documents[i], page: Number(canvases[i].closest<HTMLElement>('[data-page]')!.dataset.page), x: x / r.width, y: y / r.height, width: bounds.width, height: bounds.height,
        left: bounds.left - origin.left, top: bounds.top - origin.top }
    }))
  }
  return (
    <div className="contents" ref={ref} onPointerMove={cursor || loupe ? move : undefined} onPointerLeave={() => setPoints([])}>
      {children}
      {points.map((p, i) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && (
        <div className="contents" key={i}>
          {cursor && <svg data-crosshair="" aria-hidden="true" className="pointer-events-none absolute z-20 -translate-1/2 drop-shadow-[0_0_1px_white]"
            width="32" height="32" style={{ left: p.left + p.width * p.x, top: p.top + p.height * p.y }}>
            <path d="M16 0v12m0 8v12M0 16h12m8 0h12" stroke="#0369a1" strokeWidth="2" />
            <circle cx="16" cy="16" r="7" stroke="#0369a1" fill="none" />
          </svg>}
          {loupe && <Lens focus={p} />}
        </div>
      ))}
    </div>
  )
}

export type Marks = { id: number; kind: Change['kind']; boxes: Box[]; shift?: Change['shift'] }[]

export function MovementArrows({ marks, page, zoom, side, active }: {
  marks: Marks; page: PageInfo; zoom: number; side: 'a' | 'b'; active: number | null
}) {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
      {marks.map(({ id, shift, boxes, kind }) => {
        if (!shift?.some(Boolean) || !boxes.length) return null
        const [dx, dy] = shift.map((n) => n * zoom)
        const length = Math.hypot(dx, dy)
        const [l, top, r, b] = boxes[0]
        // Ставим стрелку у края рамки, сохраняя читаемость текста под ней.
        const horizontal = Math.abs(dx) >= Math.abs(dy)
        const offsetX = side === 'b' ? dx : 0, offsetY = side === 'b' ? dy : 0
        const left = (l - page.x) * zoom - offsetX, right = (r - page.x) * zoom - offsetX
        const upper = (top - page.y) * zoom - offsetY, lower = (b - page.y) * zoom - offsetY
        const x = horizontal ? (left + right) / 2 : Math.min(left, left + dx) > 14 ? left - 10 : right + 10
        const y = !horizontal ? (upper + lower) / 2 : Math.min(upper, upper + dy) > 14 ? upper - 10 : lower + 10
        const angle = Math.atan2(dy, dx) * 180 / Math.PI
        const color = kind === 'layout' ? '#006978' : '#7e22ce'
        const head = Math.min(8, length * 0.6)
        return (
          <g key={id} data-movement={id} opacity={active === id ? 1 : 0.72} transform={'translate(' + x + ' ' + y + ') rotate(' + angle + ')'}>
            <line x2={length} stroke="white" strokeWidth="4" />
            <line x2={length} stroke={color} strokeWidth="2" />
            <circle r="2.5" fill={color} />
            <path d={'M' + length + ' 0l-' + head + ' -4v8Z'} fill={color} />
          </g>
        )
      })}
    </svg>
  )
}
