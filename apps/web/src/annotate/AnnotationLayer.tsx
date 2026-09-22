import { useRef, useState } from 'react'
import { engine } from '../engine/client'
import type { AnnotInfo, AnnotSpec, Point, Quad } from '../engine/annots'
import type { Box, PageInfo } from '../engine/types'
import { useDocuments, type OpenDoc } from '../store/documents'
import { usePageAnnots } from './hooks'
import { newId, toCss, useAnnotate, type Tool } from './store'
import { fitStrokes, useHandwriting } from '../sign/handwriting'

const MARKUP: Tool[] = ['highlight', 'underline', 'strikeout', 'squiggly']
const RECT_TOOLS: Tool[] = ['square', 'circle', 'freetext', 'stamp', 'signature']
/** Размер в пунктах при создании прямоугольника щелчком без перетаскивания. */
const CLICK_SIZE: Partial<Record<Tool, [number, number]>> = { freetext: [200, 40], stamp: [150, 50], square: [80, 60], circle: [70, 70], signature: [160, 60] }

type Draft =
  | { kind: 'rect'; a: Point; b: Point }
  | { kind: 'line'; a: Point; b: Point }
  | { kind: 'ink'; points: Point[] }
  | { kind: 'text'; from: Point; quads: Quad[] }
  | { kind: 'move'; id: string; from: Point; to: Point }
  | { kind: 'resize'; id: string; rect: Box; corner: number; to: Point }

const norm = (a: Point, b: Point): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]

function resized(rect: Box, corner: number, [x, y]: Point): Box {
  // Углы по часовой стрелке от верхнего левого пронумерованы от 0 до 3. Противоположный угол остаётся
  // на месте.
  const [x0, y0, x1, y1] = rect
  const r: Box = corner === 0 ? [x, y, x1, y1] : corner === 1 ? [x0, y, x, y1] : corner === 2 ? [x0, y0, x, y] : [x, y0, x1, y]
  return norm([r[0], r[1]], [r[2], r[3]])
}

export function AnnotationLayer({ doc, index, page, zoom }: { doc: OpenDoc; index: number; page: PageInfo; zoom: number }) {
  const tool = useAnnotate((s) => s.tool)
  const style = useAnnotate((s) => s.style)
  const selected = useAnnotate((s) => s.selected)
  const stamp = useAnnotate((s) => s.stamp)
  const apply = useDocuments((s) => s.apply)
  const annots = usePageAnnots(doc, index)
  const ref = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [editing, setEditing] = useState<AnnotInfo | null>(null)
  const quadsBusy = useRef(false)

  const toPage = (e: { clientX: number; clientY: number }): Point => {
    const r = ref.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / zoom + page.x, (e.clientY - r.top) / zoom + page.y]
  }
  const px = (b: Box) => ({ left: (b[0] - page.x) * zoom, top: (b[1] - page.y) * zoom, width: (b[2] - b[0]) * zoom, height: (b[3] - b[1]) * zoom })

  const create = async (spec: Omit<AnnotSpec, 'id' | 'author'>) => {
    const id = newId()
    const { author, setTool, select } = useAnnotate.getState()
    await apply({ type: 'addAnnot', page: index, annot: { ...spec, id, author: author || undefined } })
    // После создания одиночного объекта возвращаемся к выделению для немедленной правки.
    if (spec.kind === 'note' || spec.kind === 'freetext' || spec.kind === 'stamp') setTool('select')
    select({ page: index, id })
    if (spec.kind === 'freetext') {
      const created = (await engine().annotations(doc.id, index)).find((a) => a.id === id)
      if (created) setEditing(created)
    }
  }

  const styleFor = (kind: Tool): Partial<AnnotSpec> => {
    const s = style
    switch (kind) {
      case 'highlight':
      case 'underline':
      case 'strikeout':
      case 'squiggly':
        return { color: s.color, opacity: s.opacity }
      case 'freetext':
        return { color: s.color, fontSize: s.fontSize, opacity: s.opacity }
      case 'square':
      case 'circle':
        return { color: s.color, fill: s.fill, width: s.width, opacity: s.opacity }
      case 'note':
      case 'stamp':
        return { color: s.color, opacity: s.opacity }
      default:
        return { color: s.color, width: s.width, opacity: s.opacity }
    }
  }

  // При создании объекта указатель захватывает вся поверхность страницы.
  const onDown = (e: React.PointerEvent) => {
    if (tool === 'select' || e.button !== 0) return
    e.preventDefault()
    ;(e.target as Element).setPointerCapture(e.pointerId)
    const p = toPage(e)
    if (MARKUP.includes(tool)) setDraft({ kind: 'text', from: p, quads: [] })
    else if (RECT_TOOLS.includes(tool)) setDraft({ kind: 'rect', a: p, b: p })
    else if (tool === 'line' || tool === 'arrow') setDraft({ kind: 'line', a: p, b: p })
    else if (tool === 'ink') setDraft({ kind: 'ink', points: [p] })
    else if (tool === 'note') void create({ kind: 'note', rect: [p[0] - 10, p[1] - 10, p[0] + 10, p[1] + 10], ...styleFor('note') })
  }

  const onMove = (e: React.PointerEvent) => {
    if (!draft) return
    const p = toPage(e)
    switch (draft.kind) {
      case 'rect':
      case 'line':
        setDraft({ ...draft, b: p })
        break
      case 'ink':
        setDraft({ ...draft, points: [...draft.points, p] })
        break
      case 'text':
        // Запрашиваем у движка текст между точками. Одновременно выполняем только один запрос.
        if (quadsBusy.current) return
        quadsBusy.current = true
        engine()
          .textQuads(doc.id, index, draft.from, p)
          .then((quads) => setDraft((d) => (d?.kind === 'text' ? { ...d, quads } : d)))
          .finally(() => (quadsBusy.current = false))
        break
      case 'move':
      case 'resize':
        setDraft({ ...draft, to: p })
        break
    }
  }

  const onUp = async (e: React.PointerEvent) => {
    const d = draft
    setDraft(null)
    if (!d) return
    const p = toPage(e)
    switch (d.kind) {
      case 'text': {
        const quads = await engine().textQuads(doc.id, index, d.from, p)
        if (quads.length) await create({ kind: tool as AnnotSpec['kind'], quads, ...styleFor(tool) })
        break
      }
      case 'rect': {
        let rect = norm(d.a, p)
        if (rect[2] - rect[0] < 4 && rect[3] - rect[1] < 4) {
          const [w, h] = CLICK_SIZE[tool] ?? [80, 60]
          rect = [p[0], p[1], p[0] + w, p[1] + h]
        }
        if (tool === 'signature') {
          const hw = useHandwriting.getState().value
          if (hw) await create({ kind: 'ink', ink: fitStrokes(hw, rect, 2), color: style.color, width: Math.max(1, Math.min(2.5, (rect[3] - rect[1]) / 30)), opacity: 1 })
          useAnnotate.getState().setTool('select')
          break
        }
        await create({ kind: tool as AnnotSpec['kind'], rect, stamp: tool === 'stamp' ? stamp : undefined, contents: tool === 'freetext' ? '' : undefined, ...styleFor(tool) })
        break
      }
      case 'line':
        if (Math.hypot(p[0] - d.a[0], p[1] - d.a[1]) > 3) await create({ kind: tool as 'line' | 'arrow', line: [d.a, p], ...styleFor(tool) })
        break
      case 'ink':
        if (d.points.length > 1) await create({ kind: 'ink', ink: [[...d.points, p]], ...styleFor('ink') })
        break
      case 'move': {
        const move: Point = [p[0] - d.from[0], p[1] - d.from[1]]
        if (Math.hypot(...move) > 0.5) await apply({ type: 'updateAnnot', page: index, id: d.id, patch: { move } })
        break
      }
      case 'resize': {
        const rect = resized(d.rect, d.corner, p)
        if (rect[2] - rect[0] > 2 && rect[3] - rect[1] > 2) await apply({ type: 'updateAnnot', page: index, id: d.id, patch: { rect } })
        break
      }
    }
  }

  // В режиме выделения указатель обрабатывают сами аннотации, на остальной странице можно выделять
  // текст.
  const startMove = (e: React.PointerEvent, a: AnnotInfo) => {
    if (tool !== 'select' || e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    useAnnotate.getState().select({ page: index, id: a.id })
    // Захватываем указатель на дочернем элементе. События всплывают до обработчиков слоя даже за
    // границами элемента. Сам слой здесь пропускает события указателя.
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    const p = toPage(e)
    setDraft({ kind: 'move', id: a.id, from: p, to: p })
  }
  const startResize = (e: React.PointerEvent, a: AnnotInfo, corner: number) => {
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    setDraft({ kind: 'resize', id: a.id, rect: a.rect!, corner, to: toPage(e) })
  }

  const creating = tool !== 'select'
  const cursor = MARKUP.includes(tool) ? 'text' : creating ? 'crosshair' : undefined
  const visible = annots.filter((a) => !a.replyTo)

  return (
    <div
      ref={ref}
      className="annot-layer absolute inset-0"
      style={{ pointerEvents: creating || draft ? 'auto' : 'none', cursor }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={(e) => void onUp(e)}
      onPointerCancel={() => setDraft(null)}
      data-testid={`annot-layer-${index}`}
    >
      {visible.map((a) => {
        const isSel = selected?.page === index && selected.id === a.id
        const moving = draft?.kind === 'move' && draft.id === a.id ? draft : null
        const resizing = draft?.kind === 'resize' && draft.id === a.id ? draft : null
        let box = a.bounds
        if (moving) box = [box[0] + moving.to[0] - moving.from[0], box[1] + moving.to[1] - moving.from[1], box[2] + moving.to[0] - moving.from[0], box[3] + moving.to[1] - moving.from[1]]
        if (resizing) box = resized(resizing.rect, resizing.corner, resizing.to)
        return (
          <div
            key={a.id}
            className={`annot-hit ${isSel ? 'annot-selected' : ''}`}
            style={{ ...px(box), pointerEvents: tool === 'select' ? 'auto' : 'none' }}
            onPointerDown={(e) => startMove(e, a)}
            onDoubleClick={() => a.kind === 'freetext' && setEditing(a)}
            data-annot={a.id}
            data-kind={a.kind ?? a.type}
            title={a.contents || a.markedText || undefined}
          >
            {isSel && a.resizable && tool === 'select' && [0, 1, 2, 3].map((c) => (
              <span key={c} className={`annot-handle h${c}`} onPointerDown={(e) => startResize(e, a, c)} />
            ))}
          </div>
        )
      })}

      {/* Предпросмотр при рисовании */}
      {draft?.kind === 'text' && draft.quads.map((q, i) => (
        <div key={i} className="absolute" style={{ ...px([Math.min(q[0], q[4]), Math.min(q[1], q[3]), Math.max(q[2], q[6]), Math.max(q[5], q[7])]), background: toCss(style.color, 0.35), mixBlendMode: 'multiply' }} />
      ))}
      {draft?.kind === 'rect' && (
        <div className="absolute" style={{ ...px(norm(draft.a, draft.b)), border: `${Math.max(1, style.width * zoom)}px ${tool === 'freetext' || tool === 'stamp' ? 'dashed' : 'solid'} ${toCss(style.color)}`, borderRadius: tool === 'circle' ? '50%' : undefined, background: style.fill ? toCss(style.fill, 0.5) : undefined }} />
      )}
      {(draft?.kind === 'line' || draft?.kind === 'ink') && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          <polyline
            points={(draft.kind === 'line' ? [draft.a, draft.b] : draft.points).map(([x, y]) => `${(x - page.x) * zoom},${(y - page.y) * zoom}`).join(' ')}
            fill="none" stroke={toCss(style.color, style.opacity)} strokeWidth={Math.max(1, style.width * zoom)} strokeLinecap="round" strokeLinejoin="round"
            markerEnd={tool === 'arrow' ? `url(#arrow-${index})` : undefined}
          />
          <defs>
            <marker id={`arrow-${index}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10" fill="none" stroke={toCss(style.color)} strokeWidth="2" />
            </marker>
          </defs>
        </svg>
      )}

      {editing && (
        <FreeTextEditor
          annot={editing}
          style={px(editing.rect ?? editing.bounds)}
          zoom={zoom}
          onDone={async (text) => {
            setEditing(null)
            if (text !== null && text !== editing.contents) await apply({ type: 'updateAnnot', page: index, id: editing.id, patch: { contents: text } })
          }}
        />
      )}
    </div>
  )
}

function FreeTextEditor({ annot, style, zoom, onDone }: { annot: AnnotInfo; style: React.CSSProperties; zoom: number; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(annot.contents)
  return (
    <textarea
      autoFocus
      aria-label="text"
      className="absolute resize-none border border-[var(--accent)] bg-white p-0.5 text-black outline-none"
      style={{ ...style, fontSize: (annot.fontSize ?? 12) * zoom, lineHeight: 1.15, color: annot.color ? toCss(annot.color) : undefined, pointerEvents: 'auto' }}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={() => onDone(text)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') onDone(null)
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) (e.target as HTMLTextAreaElement).blur()
      }}
    />
  )
}
