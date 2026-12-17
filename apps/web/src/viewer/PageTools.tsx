import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { renderPage } from '../engine/client'
import type { Box, PageInfo } from '../engine/types'
import type { OpenDoc } from '../store/documents'
import { useWorkspace } from '../store/workspace'
import { saveBytes } from '../ui/files'
import { DragArea, Rectangle } from './DragArea'
import { fraction } from './selection'
import { Viewer } from './Viewer'

type Point = [number, number]
const units = { mm: 25.4 / 72, cm: 2.54 / 72, pt: 1, px: 96 / 72 }

async function capture(doc: OpenDoc, index: number, [l, t, r, b]: Box): Promise<Blob> {
  const canvas = document.createElement('canvas')
  await renderPage(doc.id, doc.version, index, 2, true, (bitmap) => {
    const x = Math.floor(l * bitmap.width), y = Math.floor(t * bitmap.height)
    canvas.width = Math.ceil(r * bitmap.width) - x
    canvas.height = Math.ceil(b * bitmap.height) - y
    canvas.getContext('2d')!.drawImage(bitmap, -x, -y)
  })
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('PNG')), 'image/png'))
}

export function ReadingView({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const { interaction, close, axis, unit, guides } = useWorkspace()
  const [snapshot, setSnapshot] = useState<{ box: Box; page: number; png?: Blob; copied?: boolean; error?: boolean }>()
  const sequence = useRef<symbol | null>(null)
  useEffect(() => {
    if (!interaction) return
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', escape)
    return () => {
      sequence.current = null
      setSnapshot(undefined)
      window.removeEventListener('keydown', escape)
    }
  }, [interaction, close, doc.id, doc.version])

  const copy = async (box: Box, page: number) => {
    const token = Symbol()
    sequence.current = token
    setSnapshot({ box, page })
    const png = capture(doc, page, box)
    let copied = false
    // Начинаем запись во время действия указателя, чтобы пройти строгую проверку активации в браузере.
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      copied = true
    } catch { /* Пользователь по-прежнему может скачать PNG. */ }
    try {
      const blob = await png
      if (sequence.current === token) setSnapshot({ box, page, copied, png: blob })
    } catch {
      if (sequence.current === token) setSnapshot({ box, page, error: true })
    }
  }

  return <div className="flex h-full min-w-0 flex-1 flex-col">
    {interaction && <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-1 text-xs">
      {interaction === 'snapshot' ? <>
        <span role="status">{t(snapshot?.error ? 'workspace.failed' : !snapshot ? 'workspace.drag' : !snapshot.png ? 'workspace.busy' : snapshot.copied ? 'workspace.copied' : 'workspace.denied')}</span>
        {snapshot?.png && <button className="btn" onClick={async () => saveBytes('snapshot.png', new Uint8Array(await snapshot.png!.arrayBuffer()), 'image/png')}>{t('workspace.png')}</button>}
      </> : <>
        <select className="input" aria-label={t('workspace.units')} value={unit} onChange={(e) => useWorkspace.setState({ unit: e.target.value as keyof typeof units })}>
          {Object.keys(units).map((u) => <option key={u}>{u}</option>)}
        </select>
        {([null, 'x', 'y'] as const).map((key) => <button key={key ?? 'line'} className="btn aria-pressed:bg-[var(--hover)]" aria-pressed={axis === key}
          onClick={() => useWorkspace.setState({ axis: key })}>{t(key === 'x' ? 'workspace.vertical' : key === 'y' ? 'workspace.horizontal' : 'workspace.distance')}</button>)}
        <button className="btn" disabled={!guides.length} onClick={() => useWorkspace.setState({ guides: [] })}>{t('workspace.clearGuides')}</button>
        <span className="text-[var(--muted)]">{t(axis ? 'workspace.guideHint' : 'workspace.measureHint')}</span>
      </>}
      <button className="icon-btn ml-auto" aria-label={t('workspace.finish')} onClick={close}><X size={16} /></button>
    </div>}
    <div className="min-h-0 flex-1">
      <Viewer doc={doc} overlay={!interaction ? undefined : (i, page, zoom) => interaction === 'measure'
        ? <Measure key={doc.version} page={page} index={i} zoom={zoom} />
        : <>{snapshot?.page === i && <Rectangle box={snapshot.box} />}<DragArea onSelect={(box) => void copy(box, i)} /></>} />
    </div>
  </div>
}

function Measure({ page, index, zoom }: { page: PageInfo; index: number; zoom: number }) {
  const { unit, axis, guides } = useWorkspace()
  const [cursor, setCursor] = useState<Point>()
  const [line, setLine] = useState<[Point, Point]>()
  const fmt = (n: number) => (n * units[unit]).toFixed(2)
  const length = line && Math.hypot(line[0][0] - line[1][0], line[0][1] - line[1][1])
  const ticks = (max: number) => {
    const base = 10 ** Math.floor(Math.log10(48 * units[unit] / zoom))
    const step = base * [1, 2, 5, 10].find((s) => s * base * zoom / units[unit] >= 48)!
    return Array.from({ length: Math.min(500, Math.ceil(5 * max * units[unit] / step)) }, (_, i) => ({ major: i % 5 === 0, value: i * step / 5 }))
  }
  const point = (e: React.PointerEvent<HTMLDivElement>): Point => {
    const [x, y] = fraction(e)
    return [x * page.width, y * page.height]
  }
  return <div data-testid="measure" className="absolute inset-0 cursor-crosshair touch-none overflow-hidden text-[10px] text-slate-900 select-none"
    onClick={(e) => e.stopPropagation()}
    onPointerDown={(e) => {
      if (!e.isPrimary || e.button) return
      const p = point(e)
      setCursor(p)
      if (axis) {
        useWorkspace.setState({ guides: [...guides, { page: index, axis, point: p[axis === 'x' ? 0 : 1] }] })
      } else {
        e.currentTarget.setPointerCapture(e.pointerId)
        setLine([p, p])
      }
    }}
    onPointerMove={(e) => {
      const p = point(e)
      setCursor(p)
      if (line && e.currentTarget.hasPointerCapture(e.pointerId) && !axis) setLine([line[0], p])
    }}
    onPointerUp={(e) => {
      if (line && !axis && e.isPrimary) setLine([line[0], point(e)])
    }}>
    {ticks(page.width).map(({ value, major }) => <span key={value} className="absolute top-0 border-l bg-white/90 px-1"
      style={{ left: value / units[unit] * zoom, height: major ? 15 : 5 }}>{major && value}</span>)}
    {ticks(page.height).slice(1).map(({ value, major }) => <span key={value} className="absolute left-0 border-t bg-white/90"
      style={{ top: value / units[unit] * zoom, width: major ? 22 : 5 }}>{major && value}</span>)}
    {guides.filter((g) => g.page === index).map((g, i) => <div key={i} data-testid="guide"
      className="absolute bg-cyan-500" style={g.axis === 'x' ? { left: g.point * zoom, width: 1, height: '100%' } : { top: g.point * zoom, height: 1, width: '100%' }} />)}
    {line && <svg className="pointer-events-none absolute inset-0 h-full w-full"><line x1={line[0][0] * zoom} y1={line[0][1] * zoom} x2={line[1][0] * zoom} y2={line[1][1] * zoom} stroke="#2563eb" strokeWidth="2" /></svg>}
    {cursor && <output className="pointer-events-none absolute rounded bg-slate-900 px-2 py-1 font-mono text-xs whitespace-nowrap text-white"
      style={{ left: Math.max(0, Math.min(cursor[0] * zoom + 10, page.width * zoom - 269)), top: Math.max(0, cursor[1] * zoom - 32) }}>
      X {fmt(cursor[0])} · Y {fmt(cursor[1])}{length !== undefined && ' · ↔ ' + fmt(length)} {unit}
    </output>}
  </div>
}
