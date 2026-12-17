import { useRef, useState, type PointerEvent } from 'react'
import type { Box } from '../engine/types'
import { fraction } from './selection'

export function Rectangle({ box: [l, t, r, b] }: { box: Box }) {
  return <div className="pointer-events-none absolute border-2 border-blue-500 bg-blue-500/20"
    style={{ left: l * 100 + '%', top: t * 100 + '%', width: (r - l) * 100 + '%', height: (b - t) * 100 + '%' }} />
}

export function DragArea({ onSelect }: { onSelect: (box: Box, parent: HTMLElement) => void }) {
  const start = useRef<[number, number] | null>(null)
  const [box, setBox] = useState<Box | null>(null)
  const selection = (e: PointerEvent<HTMLDivElement>): Box => {
    const [x, y] = fraction(e)
    const [a, b] = start.current!
    return [Math.min(a, x), Math.min(b, y), Math.max(a, x), Math.max(b, y)]
  }
  return <div className="absolute inset-0 cursor-crosshair touch-none select-none" data-testid="region-drag"
    onClick={(e) => e.stopPropagation()}
    onPointerDown={(e) => {
      if (e.button || !e.isPrimary) return
      start.current = fraction(e)
      e.currentTarget.setPointerCapture(e.pointerId)
    }}
    onPointerMove={(e) => { if (start.current && e.isPrimary) setBox(selection(e)) }}
    onLostPointerCapture={() => { start.current = null; setBox(null) }}
    onPointerUp={(e) => {
      if (!start.current || !e.isPrimary) return
      const rect = selection(e)
      start.current = null
      setBox(null)
      if ((rect[2] - rect[0]) * e.currentTarget.clientWidth >= 2 && (rect[3] - rect[1]) * e.currentTarget.clientHeight >= 2) {
        onSelect(rect, e.currentTarget.parentElement!)
      }
    }}>{box && <Rectangle box={box} />}</div>
}
