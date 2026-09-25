import { AlignCenter, AlignLeft, AlignRight, AlertTriangle, Check, ImagePlus, Plus, Replace, TextCursor, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toCss } from '../annotate/store'
import { engine } from '../engine/client'
import type { Rgb } from '../engine/annots'
import { BASE_FONTS, type Align, type TextBlock } from '../engine/textedit'
import type { ImageObject } from '../inspect/pageObjects'
import type { Box, PageInfo } from '../engine/types'
import { useDocuments, type OpenDoc } from '../store/documents'
import { Sidebar } from '../viewer/Sidebar'
import { Viewer } from '../viewer/Viewer'
import { pickFiles } from '../ui/files'
import { imageBytes, imageSize } from '../ui/images'
import { cssFont, useEdit, type Editing } from './store'

export function EditView({ doc }: { doc: OpenDoc }) {
  const editing = useEdit((s) => s.editing)
  useFontPlan(doc)
  useCommitOnOutsideClick(doc)
  // Выход из режима или смена документа завершает текущую правку.
  useEffect(() => () => void commit(), [doc.id])
  return (
    <div className="flex h-full min-h-0 flex-col">
      <EditBar doc={doc} />
      <FindReplace doc={doc} />
      <div className="flex min-h-0 flex-1">
        <div className="hidden md:block"><Sidebar doc={doc} /></div>
        <div className="min-w-0 flex-1 bg-[var(--canvas)]">
          <Viewer doc={doc} overlay={(index, page, zoom) => <EditLayer doc={doc} index={index} page={page} zoom={zoom} editing={editing?.page === index ? editing : null} />} />
        </div>
      </div>
    </div>
  )
}

/** Передаёт текущую правку как операцию и ждёт обновления документа. */
async function commit() {
  const { editing: e, stop } = useEdit.getState()
  if (!e) return
  stop()
  const unchanged = e.text === e.original && !e.dirtyStyle
  if (e.region ? unchanged : !e.text.trim()) return
  await useDocuments.getState().apply({
    type: 'editText',
    page: e.page,
    edit: { region: e.region, text: e.text, origin: e.origin, width: e.width, lineHeight: e.lineHeight, align: e.align, style: e.style },
  })
}

function useCommitOnOutsideClick(doc: OpenDoc) {
  useEffect(() => {
    const onDown = (ev: PointerEvent) => {
      if (!useEdit.getState().editing) return
      const target = ev.target as HTMLElement
      // Действия внутри редактора и на его панели не завершают правку.
      if (target.closest('[data-edit-ui]')) return
      void commit()
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [doc.id])
}

/** При вводе уточняем у движка, какой шрифт фактически будет использоваться. */
function useFontPlan(doc: OpenDoc) {
  const editing = useEdit((s) => s.editing)
  const setPlan = useEdit((s) => s.setPlan)
  const text = editing?.text
  const style = editing?.style
  const page = editing?.page
  useEffect(() => {
    if (page === undefined || !style || text === undefined) return
    let cancelled = false
    const id = setTimeout(() => {
      engine()
        .planFont(doc.id, page, style, text)
        .then((p) => !cancelled && setPlan(p), () => {})
    }, 200)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [doc.id, page, style, text, setPlan])
}

// ---------------------------------------------------------------------------------------

const hex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`
const fromHex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb
const shortName = (n: string) => n.replace(/^[A-Z]{6}\+/, '')

function EditBar({ doc: _doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const { tool, setTool, editing, update, newStyle, setNewStyle, plan, findOpen, setFindOpen } = useEdit()
  const style = editing?.style ?? newStyle
  const setStyle = (patch: Partial<typeof style>) => {
    if (!editing) return setNewStyle(patch)
    // Масштабируем межстрочное расстояние вместе со шрифтом.
    const lineHeight = patch.size ? (editing.lineHeight * patch.size) / editing.style.size : editing.lineHeight
    update({ style: patch, lineHeight, dirtyStyle: true })
  }
  const docFont = editing && !(BASE_FONTS as readonly string[]).includes(editing.originalFont) ? editing.originalFont : null

  return (
    <div data-edit-ui className="flex flex-wrap items-center gap-1 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-1.5" role="toolbar" aria-label={t('edit.toolbar')}>
      <button className={`btn ${tool === 'edit' ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : ''}`} aria-pressed={tool === 'edit'} onClick={() => setTool('edit')}>
        <TextCursor size={16} /> {t('edit.editText')}
      </button>
      <button className={`btn ${tool === 'add' ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : ''}`} aria-pressed={tool === 'add'} onClick={() => setTool('add')}>
        <Plus size={16} /> {t('edit.addText')}
      </button>
      <button
        className={`btn ${tool === 'image' ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : ''}`}
        aria-pressed={tool === 'image'}
        onClick={async () => {
          const [file] = await pickFiles({ accept: 'image/*' })
          if (!file) return
          await commit()
          const [width, height] = await imageSize(file)
          useEdit.getState().setImage({ data: await imageBytes(file), width, height, name: file.name })
        }}
      >
        <ImagePlus size={16} /> {t('edit.addImage')}
      </button>
      <span className="sep" />
      <select className="input max-w-52 py-0.5 text-sm" aria-label={t('edit.font')} value={style.font} onChange={(e) => setStyle({ font: e.target.value })}>
        {docFont && <option value={docFont}>{t('edit.docFont', { name: shortName(docFont) })}</option>}
        {BASE_FONTS.map((f) => <option key={f} value={f}>{t(`edit.fonts.${f}`)}</option>)}
      </select>
      <input className="input w-16 py-0.5 text-sm" type="number" min={4} max={144} step={0.5} aria-label={t('edit.size')} value={style.size} onChange={(e) => Number(e.target.value) > 0 && setStyle({ size: Number(e.target.value) })} />
      <input className="h-7 w-8 cursor-pointer rounded border border-[var(--border)] bg-transparent" type="color" aria-label={t('edit.color')} value={hex(style.color)} onChange={(e) => setStyle({ color: fromHex(e.target.value) })} />
      <div className="flex" role="radiogroup" aria-label={t('edit.align')}>
        {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([a, Icon]) => (
          <button key={a} role="radio" aria-checked={editing?.align === a} aria-label={t(`edit.alignments.${a}`)} disabled={!editing}
            className={`icon-btn ${editing?.align === a ? 'bg-[var(--hover)]' : ''}`} onClick={() => update({ align: a as Align, dirtyStyle: true })}>
            <Icon size={16} />
          </button>
        ))}
      </div>
      {editing && (
        <>
          <span className="sep" />
          <button className="btn-primary flex items-center gap-1 py-1" onClick={() => void commit()}><Check size={15} /> {t('edit.apply')}</button>
          <button className="btn" onClick={() => useEdit.getState().stop()}><X size={15} /> {t('edit.cancel')}</button>
        </>
      )}
      <button className={`btn ml-auto ${findOpen ? 'bg-[var(--hover)]' : ''}`} aria-expanded={findOpen} onClick={() => setFindOpen(!findOpen)}>
        <Replace size={16} /> {t('edit.findReplace')}
      </button>
      <div className="w-full text-xs" role="status">
        {editing && plan?.substituted && (
          <span className="mr-3 inline-flex items-center gap-1 text-amber-700">
            <AlertTriangle size={13} />
            {plan.missing.length
              ? t('edit.substituted', { font: shortName(style.font), used: t(`edit.fonts.${plan.used}`), chars: plan.missing.slice(0, 8).join(' ') })
              : t('edit.notFound', { font: shortName(style.font), used: t(`edit.fonts.${plan.used}`) })}
          </span>
        )}
        {editing?.mixed && <span className="inline-flex items-center gap-1 text-[var(--muted)]"><AlertTriangle size={13} /> {t('edit.mixed')}</span>}
        {!editing && <span className="text-[var(--muted)]">{t(tool === 'edit' ? 'edit.hintEdit' : tool === 'image' ? 'edit.hintImage' : 'edit.hintAdd')}</span>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------

/** Состояние перетаскивания абзаца или изображения в координатах экрана. */
interface Drag {
  kind: 'text' | 'image'
  id: string
  start: [number, number]
  dx: number
  dy: number
  moved: boolean
}
const DRAG_THRESHOLD = 4

function EditLayer({ doc, index, page, zoom, editing }: { doc: OpenDoc; index: number; page: PageInfo; zoom: number; editing: Editing | null }) {
  const { t } = useTranslation()
  const tool = useEdit((s) => s.tool)
  const [blocks, setBlocks] = useState<TextBlock[]>([])
  const [images, setImages] = useState<ImageObject[]>([])
  const [drag, setDrag] = useState<Drag | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  // Перемещаем только изображения с собственным объектом. Встроенные в поток изображения нельзя
  // нарисовать повторно.
  useEffect(() => {
    let cancelled = false
    engine().pageObjects(doc.id, index).then((list) => !cancelled && setImages(list.filter((o): o is ImageObject => o.kind === 'image' && o.ref !== undefined)), () => {})
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version, index])

  useEffect(() => {
    let cancelled = false
    engine().textBlocks(doc.id, index).then((b) => !cancelled && setBlocks(b), () => {})
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version, index])

  const px = (b: Box) => ({ left: (b[0] - page.x) * zoom, top: (b[1] - page.y) * zoom, width: (b[2] - b[0]) * zoom, height: (b[3] - b[1]) * zoom })
  const shifted = (b: Box, d: Drag | null, id: string): Box => (d && d.id === id && d.moved ? [b[0] + d.dx / zoom, b[1] + d.dy / zoom, b[2] + d.dx / zoom, b[3] + d.dy / zoom] : b)

  // Для перемещения абзаца или изображения нажимаем кнопку, преодолеваем небольшой порог сдвига и
  // отпускаем.
  const startDrag = (e: React.PointerEvent, kind: Drag['kind'], id: string) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    setDrag({ kind, id, start: [e.clientX, e.clientY], dx: 0, dy: 0, moved: false })
  }
  const onDragMove = (e: React.PointerEvent) => {
    if (!drag) return
    const dx = e.clientX - drag.start[0]
    const dy = e.clientY - drag.start[1]
    setDrag({ ...drag, dx, dy, moved: drag.moved || Math.hypot(dx, dy) > DRAG_THRESHOLD })
  }
  const endDrag = async (e: React.PointerEvent, onClick: () => void) => {
    const d = drag
    setDrag(null)
    if (!d) return
    if (!d.moved) return onClick()
    const dx = (e.clientX - d.start[0]) / zoom
    const dy = (e.clientY - d.start[1]) / zoom
    if (d.kind === 'text') {
      const b = blocks.find((x) => x.id === d.id)
      if (!b) return
      await commit()
      await useDocuments.getState().apply({
        type: 'editText',
        page: index,
        edit: { region: b.bbox, text: b.text, origin: [b.lines[0].origin[0] + dx, b.lines[0].origin[1] + dy], width: b.lines.length > 1 ? b.bbox[2] - b.bbox[0] : 0, lineHeight: b.lineHeight, align: b.align, style: b.style },
      })
    } else {
      const im = images.find((x) => x.id === d.id)
      if (!im || im.ref === undefined) return
      await commit()
      await useDocuments.getState().apply({ type: 'moveImage', page: index, ref: im.ref, bbox: im.bbox, dx, dy })
    }
  }

  const open = async (b: TextBlock) => {
    await commit() // Одновременно редактируем только один объект.
    useEdit.getState().start({
      page: index,
      region: b.bbox,
      box: b.bbox,
      origin: b.lines[0].origin,
      width: b.lines.length > 1 ? b.bbox[2] - b.bbox[0] : 0,
      lineHeight: b.lineHeight,
      align: b.align,
      style: b.style,
      originalFont: b.style.font,
      original: b.text,
      text: b.text,
      mixed: b.mixed,
      dirtyStyle: false,
    })
  }

  const add = async (e: React.PointerEvent) => {
    if (tool !== 'add' || editing) return
    await commit()
    const r = ref.current!.getBoundingClientRect()
    const x = (e.clientX - r.left) / zoom + page.x
    const y = (e.clientY - r.top) / zoom + page.y
    const style = useEdit.getState().newStyle
    // Щелчок задаёт верхний левый угол. Базовая линия ниже на высоту верхнего выноса шрифта.
    const origin: [number, number] = [x, y + style.size * 0.8]
    useEdit.getState().start({
      page: index, box: [x, y, x + 200, y + style.size * 1.2], origin, width: 0, lineHeight: style.size * 1.2,
      align: 'left', style, originalFont: style.font, original: '', text: '', mixed: false, dirtyStyle: false,
    })
  }

  // При вставке растягиваем рамку или ставим изображение щелчком в исходном размере, ограниченном
  // половиной страницы.
  const [drawing, setDrawing] = useState<Box | null>(null)
  const toPage = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / zoom + page.x, (e.clientY - r.top) / zoom + page.y]
  }
  const placeImage = async (box: Box) => {
    const img = useEdit.getState().image
    if (!img) return
    let rect = box
    if (box[2] - box[0] < 5 || box[3] - box[1] < 5) {
      const w0 = (img.width * 72) / 96
      const h0 = (img.height * 72) / 96
      const s = Math.min(1, (page.width * 0.5) / w0, (page.height * 0.5) / h0)
      rect = [box[0], box[1], box[0] + w0 * s, box[1] + h0 * s]
    }
    useEdit.getState().setImage(null)
    await useDocuments.getState().apply({ type: 'insertImage', spec: { page: index, data: img.data, rect } })
  }

  return (
    <div
      ref={ref}
      className="edit-layer absolute inset-0"
      style={{ pointerEvents: tool === 'add' || tool === 'image' ? 'auto' : 'none', cursor: tool === 'add' ? 'text' : tool === 'image' ? 'crosshair' : undefined }}
      onPointerDown={(e) => {
        if (tool !== 'image') return void add(e)
        const [x, y] = toPage(e)
        ref.current!.setPointerCapture(e.pointerId)
        setDrawing([x, y, x, y])
      }}
      onPointerMove={(e) => {
        if (!drawing) return
        const [x, y] = toPage(e)
        setDrawing([drawing[0], drawing[1], x, y])
      }}
      onPointerUp={() => {
        if (!drawing) return
        const [x0, y0, x1, y1] = drawing
        setDrawing(null)
        void placeImage([Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)])
      }}
      data-testid={`edit-layer-${index}`}
    >
      {tool === 'edit' && blocks.map((b) => (
        <div
          key={b.id}
          className={`edit-block ${drag?.id === b.id && drag.moved ? 'edit-dragging' : ''}`}
          style={{ ...px(shifted(b.bbox, drag, b.id)), visibility: editing?.region === b.bbox ? 'hidden' : undefined }}
          onPointerDown={(e) => startDrag(e, 'text', b.id)}
          onPointerMove={onDragMove}
          onPointerUp={(e) => void endDrag(e, () => void open(b))}
          title={b.text}
          data-block={b.text}
        />
      ))}
      {tool === 'edit' && images.map((im) => (
        <div
          key={im.id}
          className={`edit-block edit-image ${drag?.id === im.id && drag.moved ? 'edit-dragging' : ''}`}
          style={px(shifted(im.bbox, drag, im.id))}
          onPointerDown={(e) => startDrag(e, 'image', im.id)}
          onPointerMove={onDragMove}
          onPointerUp={(e) => void endDrag(e, () => {})}
          title={t('edit.imageHint')}
          data-image={im.ref}
        />
      ))}
      {drawing && (
        <div
          className="pointer-events-none absolute border-2 border-dashed border-[var(--accent)] bg-[var(--accent)]/10"
          style={px([Math.min(drawing[0], drawing[2]), Math.min(drawing[1], drawing[3]), Math.max(drawing[0], drawing[2]), Math.max(drawing[1], drawing[3])])}
        />
      )}
      {/* При вводе замены скрываем исходный текст. */}
      {editing?.region && <div className="absolute bg-white" style={{ ...px(editing.region), margin: -1, padding: 1, boxSizing: 'content-box' }} />}
      {editing && <TextEditor editing={editing} page={page} zoom={zoom} />}
    </div>
  )
}

function TextEditor({ editing, page, zoom }: { editing: Editing; page: PageInfo; zoom: number }) {
  const { t } = useTranslation()
  const ref = useRef<HTMLTextAreaElement>(null)
  const update = useEdit((s) => s.update)
  const { style, origin, lineHeight, width, align, box } = editing
  const size = style.size * zoom
  // Верх первой строки примерно на высоту верхнего выноса выше базовой линии, чтобы редактор совпадал
  // с исходным текстом.
  const top = (origin[1] - page.y) * zoom - (lineHeight * zoom + size) / 2 - size * 0.1
  const left = (origin[0] - page.x) * zoom

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  // Увеличиваем высоту по содержимому, для одной строки также расширяем поле.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
    if (!width) {
      el.style.width = '0px'
      el.style.width = `${Math.max(el.scrollWidth + 4, (box[2] - box[0]) * zoom, 40)}px`
    }
  })

  return (
    <textarea
      ref={ref}
      data-edit-ui
      aria-label={t('edit.editor')}
      className="text-editor absolute"
      spellCheck
      wrap={width ? 'soft' : 'off'}
      style={{
        left, top, width: width ? width * zoom + 2 : undefined,
        font: cssFont(style.font), fontSize: size, lineHeight: `${lineHeight * zoom}px`,
        color: toCss(style.color), textAlign: align, pointerEvents: 'auto',
      }}
      value={editing.text}
      onChange={(e) => update({ text: e.target.value })}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') useEdit.getState().stop()
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || !width)) {
          e.preventDefault()
          void commit()
        }
      }}
    />
  )
}

// ---------------------------------------------------------------------------------------

function FindReplace({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const open = useEdit((s) => s.findOpen)
  const apply = useDocuments((s) => s.apply)
  const [find, setFind] = useState('')
  const [replacement, setReplacement] = useState('')
  const [caseSensitive, setCase] = useState(false)
  const [wholeWord, setWhole] = useState(false)
  const [count, setCount] = useState<number | null>(null)
  const [done, setDone] = useState<number | null>(null)

  useEffect(() => {
    if (!open || !find) return
    let cancelled = false
    const id = setTimeout(() => {
      engine()
        .replaceAll(doc.id, find, replacement, { caseSensitive, wholeWord })
        .then((r) => !cancelled && setCount(r.count), () => {})
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [open, find, replacement, caseSensitive, wholeWord, doc.id, doc.version])

  if (!open) return null
  const shownCount = find ? count : null
  return (
    <form
      data-edit-ui
      className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
      onSubmit={async (e) => {
        e.preventDefault()
        await commit()
        const r = await engine().replaceAll(doc.id, find, replacement, { caseSensitive, wholeWord })
        if (r.ops.length) await apply({ type: 'batch', label: `Replace "${find}"`, ops: r.ops })
        setDone(r.count)
      }}
    >
      <input className="input w-48 py-1" placeholder={t('edit.find')} aria-label={t('edit.find')} value={find} onChange={(e) => { setFind(e.target.value); setDone(null) }} />
      <input className="input w-48 py-1" placeholder={t('edit.replaceWith')} aria-label={t('edit.replaceWith')} value={replacement} onChange={(e) => { setReplacement(e.target.value); setDone(null) }} />
      <label className="flex items-center gap-1"><input type="checkbox" checked={caseSensitive} onChange={(e) => setCase(e.target.checked)} /> Aa</label>
      <label className="flex items-center gap-1" title={t('edit.wholeWord')}><input type="checkbox" checked={wholeWord} onChange={(e) => setWhole(e.target.checked)} /> {t('edit.wholeWordShort')}</label>
      <button className="btn-primary py-1 disabled:opacity-40" type="submit" disabled={!shownCount}>{t('edit.replaceAll', { count: shownCount ?? 0 })}</button>
      <span className="text-[var(--muted)]" role="status">
        {done !== null ? t('edit.replaced', { count: done }) : find && shownCount === 0 ? t('search.none') : ''}
      </span>
      <span className="w-full text-xs text-[var(--muted)]">{t('edit.replaceHint')}</span>
    </form>
  )
}
