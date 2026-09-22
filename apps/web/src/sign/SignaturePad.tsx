import { Eraser, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Point } from '../engine/annots'
import { fitStrokes, normalise, useHandwriting, type Handwriting } from './handwriting'

const W = 520
const H = 200

/** Окно рисования подписи мышью, пером или пальцем. */
export function SignaturePad({ onDone, onCancel }: { onDone(hw: Handwriting): void; onCancel(): void }) {
  const { t } = useTranslation()
  const previous = useHandwriting((s) => s.value)
  const [strokes, setStrokes] = useState<Point[][]>(() => (previous ? fitStrokes(previous, [20, 20, W - 20, H - 20]) : []))
  const drawing = useRef(false)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const c = canvas.current!
    const dpr = window.devicePixelRatio || 1
    c.width = W * dpr
    c.height = H * dpr
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, W, H)
    g.strokeStyle = '#1a2f80'
    g.lineWidth = 2.5
    g.lineCap = 'round'
    g.lineJoin = 'round'
    for (const s of strokes) {
      g.beginPath()
      s.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
      if (s.length === 1) g.lineTo(s[0][0] + 0.1, s[0][1])
      g.stroke()
    }
  }, [strokes])

  const at = (e: React.PointerEvent): Point => {
    const r = canvas.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]
  }

  const done = () => {
    const hw = normalise(strokes)
    if (!hw) return
    useHandwriting.getState().set(hw)
    onDone(hw)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pad-title"
        className="w-full max-w-xl rounded-xl border border-[var(--border)] bg-[var(--panel)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      >
        <header className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <h2 id="pad-title" className="flex-1 font-medium">{t('pad.title')}</h2>
          <button className="icon-btn" onClick={onCancel} aria-label={t('toolbar.close')}><X size={16} /></button>
        </header>
        <div className="p-4">
          <canvas
            ref={canvas}
            aria-label={t('pad.area')}
            className="w-full touch-none rounded-lg border border-dashed border-[var(--border)] bg-white"
            style={{ aspectRatio: `${W} / ${H}` }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              drawing.current = true
              setStrokes((s) => [...s, [at(e)]])
            }}
            onPointerMove={(e) => {
              if (!drawing.current) return
              const p = at(e)
              setStrokes((s) => [...s.slice(0, -1), [...s[s.length - 1], p]])
            }}
            onPointerUp={() => (drawing.current = false)}
          />
          <p className="mt-2 text-xs text-[var(--muted)]">{t('pad.hint')}</p>
        </div>
        <footer className="flex items-center gap-2 border-t border-[var(--border)] px-4 py-3">
          <button className="btn" onClick={() => setStrokes([])}><Eraser size={16} /> {t('pad.clear')}</button>
          <span className="flex-1" />
          <button className="btn" onClick={onCancel}>{t('server.cancel')}</button>
          <button className="btn-primary disabled:opacity-40" disabled={!strokes.some((s) => s.length > 1)} onClick={done}>{t('pad.done')}</button>
        </footer>
      </div>
    </div>
  )
}
