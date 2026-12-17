import { EyeOff, MousePointer2, Search, Square, TextSelect, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { usePageAnnots } from '../annotate/hooks'
import { newId } from '../annotate/store'
import { engine } from '../engine/client'
import type { ImageRedaction, Point, Quad, RedactPattern, TextMatch } from '../engine/annots'
import type { Op } from '../engine/ops'
import type { Box, PageInfo } from '../engine/types'
import { useDocuments, type OpenDoc } from '../store/documents'
import { Sidebar } from '../viewer/Sidebar'
import { Viewer } from '../viewer/Viewer'
import { gotoPage } from '../viewer/navigation'

type Tool = 'area' | 'text' | 'select'

const useRedact = create<{ tool: Tool; findOpen: boolean; confirm: boolean; set(p: Partial<{ tool: Tool; findOpen: boolean; confirm: boolean }>): void }>((set) => ({
  tool: 'area',
  findOpen: false,
  confirm: false,
  set: (p) => set(p),
}))

const PATTERNS: RedactPattern[] = ['email', 'phone', 'card', 'passport', 'snils', 'inn', 'ip']

export function RedactView({ doc }: { doc: OpenDoc }) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let cancelled = false
    engine().allAnnotations(doc.id).then((a) => !cancelled && setCount(a.filter((x) => x.kind === 'redact').length), () => {})
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <RedactBar count={count} />
      <FindMarks key={`${doc.id}:${doc.version}`} doc={doc} />
      <div className="flex min-h-0 flex-1">
        <div className="hidden md:block"><Sidebar doc={doc} /></div>
        <div className="min-w-0 flex-1 bg-[var(--canvas)]">
          <Viewer doc={doc} overlay={(index, page, zoom) => <RedactLayer doc={doc} index={index} page={page} zoom={zoom} />} />
        </div>
      </div>
      <ApplyDialog count={count} />
    </div>
  )
}

function RedactBar({ count }: { count: number }) {
  const { t } = useTranslation()
  const { tool, findOpen, set } = useRedact()
  const tools: [Tool, typeof Square][] = [['area', Square], ['text', TextSelect], ['select', MousePointer2]]
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-1.5" role="toolbar" aria-label={t('redact.toolbar')}>
      {tools.map(([id, Icon]) => (
        <button key={id} className={`btn ${tool === id ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : ''}`} aria-pressed={tool === id} onClick={() => set({ tool: id })}>
          <Icon size={16} /> {t(`redact.tool.${id}`)}
        </button>
      ))}
      <button className={`btn ${findOpen ? 'bg-[var(--hover)]' : ''}`} aria-expanded={findOpen} onClick={() => set({ findOpen: !findOpen })}>
        <Search size={16} /> {t('redact.find')}
      </button>
      <span className="ml-auto text-sm text-[var(--muted)]" role="status">{t('redact.count', { count })}</span>
      <button className="btn-primary flex items-center gap-1.5 py-1 disabled:opacity-40" disabled={!count} onClick={() => set({ confirm: true })}>
        <EyeOff size={15} /> {t('redact.apply')}
      </button>
      <p className="w-full text-xs text-[var(--muted)]">{t('redact.hint')}</p>
    </div>
  )
}

// ---------------------------------------------------------------------------------------

function RedactLayer({ doc, index, page, zoom }: { doc: OpenDoc; index: number; page: PageInfo; zoom: number }) {
  const { t } = useTranslation()
  const tool = useRedact((s) => s.tool)
  const apply = useDocuments((s) => s.apply)
  const marks = usePageAnnots(doc, index).filter((a) => a.kind === 'redact')
  const ref = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<{ a: Point; b: Point; quads: Quad[] } | null>(null)
  const busy = useRef(false)

  const toPage = (e: { clientX: number; clientY: number }): Point => {
    const r = ref.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / zoom + page.x, (e.clientY - r.top) / zoom + page.y]
  }
  const px = (b: Box) => ({ left: (b[0] - page.x) * zoom, top: (b[1] - page.y) * zoom, width: (b[2] - b[0]) * zoom, height: (b[3] - b[1]) * zoom })
  const norm = (a: Point, b: Point): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
  const quadBox = (q: Quad): Box => [Math.min(q[0], q[4]), Math.min(q[1], q[3]), Math.max(q[2], q[6]), Math.max(q[5], q[7])]

  const drawing = tool !== 'select'
  return (
    <div
      ref={ref}
      className="absolute inset-0"
      style={{ pointerEvents: drawing ? 'auto' : 'none', cursor: tool === 'text' ? 'text' : drawing ? 'crosshair' : undefined }}
      data-testid={`redact-layer-${index}`}
      onPointerDown={(e) => {
        if (!drawing || e.button !== 0) return
        ;(e.target as Element).setPointerCapture(e.pointerId)
        const p = toPage(e)
        setDraft({ a: p, b: p, quads: [] })
      }}
      onPointerMove={(e) => {
        if (!draft) return
        const b = toPage(e)
        setDraft({ ...draft, b })
        if (tool === 'text' && !busy.current) {
          busy.current = true
          engine().textQuads(doc.id, index, draft.a, b).then((quads) => setDraft((d) => (d ? { ...d, quads } : d))).finally(() => (busy.current = false))
        }
      }}
      onPointerUp={async (e) => {
        const d = draft
        setDraft(null)
        if (!d) return
        const b = toPage(e)
        if (tool === 'text') {
          const quads = await engine().textQuads(doc.id, index, d.a, b)
          if (quads.length) await apply({ type: 'addAnnot', page: index, annot: { id: newId(), kind: 'redact', quads } })
        } else {
          const rect = norm(d.a, b)
          if (rect[2] - rect[0] > 3 && rect[3] - rect[1] > 3) await apply({ type: 'addAnnot', page: index, annot: { id: newId(), kind: 'redact', rect } })
        }
      }}
    >
      {marks.map((m) => (
        <div key={m.id} className="redact-mark" style={px(m.bounds)} data-redact={m.id} title={m.markedText || undefined}>
          <button
            className="redact-remove"
            aria-label={t('redact.remove')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => void apply({ type: 'deleteAnnot', page: index, id: m.id })}
          >
            <X size={12} />
          </button>
        </div>
      ))}
      {draft && tool === 'area' && <div className="redact-mark redact-draft" style={px(norm(draft.a, draft.b))} />}
      {draft && tool === 'text' && draft.quads.map((q, i) => <div key={i} className="redact-mark redact-draft" style={px(quadBox(q))} />)}
    </div>
  )
}

// ---------------------------------------------------------------------------------------

function FindMarks({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const open = useRedact((s) => s.findOpen)
  const applyTo = useDocuments((s) => s.applyTo)
  const request = useRef(0)
  const [text, setText] = useState('')
  const [patterns, setPatterns] = useState<RedactPattern[]>([])
  const [matches, setMatches] = useState<TextMatch[] | null>(null)
  const [picked, setPicked] = useState<Set<number>>(new Set())

  if (!open) return null
  const clear = () => {
    request.current++
    setMatches(null)
  }
  const search = async () => {
    const current = ++request.current
    const m = await engine().findForRedaction(doc.id, { text: text.trim() || undefined, patterns })
    if (current !== request.current) return
    setMatches(m)
    setPicked(new Set(m.map((_, i) => i)))
  }
  const markPicked = async () => {
    if (!matches) return
    const ops: Op[] = matches.filter((_, i) => picked.has(i)).map((m) => ({ type: 'addAnnot', page: m.page, annot: { id: newId(), kind: 'redact', quads: m.quads, contents: m.text } }))
    if (ops.length) await applyTo(doc.id, { type: 'batch', label: 'Mark for redaction', ops })
    setMatches(null)
  }

  return (
    <div className="max-h-[40vh] space-y-2 overflow-auto border-b border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm">
      <form className="flex flex-wrap items-center gap-2" onChange={clear} onSubmit={(e) => { e.preventDefault(); void search() }}>
        <input className="input w-56 py-1" placeholder={t('redact.textPlaceholder')} aria-label={t('redact.textPlaceholder')} value={text} onChange={(e) => setText(e.target.value)} />
        {PATTERNS.map((p) => (
          <label key={p} className="flex items-center gap-1">
            <input type="checkbox" checked={patterns.includes(p)} onChange={(e) => setPatterns((s) => (e.target.checked ? [...s, p] : s.filter((x) => x !== p)))} />
            {t(`redact.pattern.${p}`)}
          </label>
        ))}
        <button className="btn border border-[var(--border)]" type="submit" disabled={!text.trim() && !patterns.length}><Search size={14} /> {t('redact.search')}</button>
      </form>
      {matches && (
        matches.length === 0 ? <p className="text-[var(--muted)]">{t('search.none')}</p> : (
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <span>{t('redact.found', { count: matches.length })}</span>
              <button className="btn-primary py-1" onClick={() => void markPicked()} disabled={!picked.size}>{t('redact.markPicked', { count: picked.size })}</button>
            </div>
            <ul className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
              {matches.map((m, i) => (
                <li key={i} className="flex items-center gap-2">
                  <input type="checkbox" aria-label={m.text} checked={picked.has(i)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(i); else n.delete(i); return n })} />
                  <button className="truncate text-left hover:underline" onClick={() => gotoPage({ page: m.page, y: m.quads[0][1], flash: [m.quads[0][0], m.quads[0][1], m.quads[0][6], m.quads[0][7]] })}>
                    <span className="text-[var(--muted)]">{t('search.page', { page: doc.info.pages[m.page]?.label ?? m.page + 1 })}</span> {m.text}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )
      )}
    </div>
  )
}

function ApplyDialog({ count }: { count: number }) {
  const { t } = useTranslation()
  const { confirm, set } = useRedact()
  const apply = useDocuments((s) => s.apply)
  const [boxes, setBoxes] = useState(true)
  const [images, setImages] = useState<ImageRedaction>('pixels')
  const [meta, setMeta] = useState(true)
  if (!confirm) return null
  const run = async () => {
    set({ confirm: false })
    const ops: Op[] = [{ type: 'applyRedactions', boxes, images }]
    if (meta) ops.push({ type: 'stripMetadata' })
    await apply({ type: 'batch', label: 'Apply redactions', ops })
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => set({ confirm: false })}>
      <div role="dialog" aria-modal="true" aria-labelledby="redact-title" className="w-full max-w-md space-y-3 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 id="redact-title" className="font-medium">{t('redact.applyTitle', { count })}</h2>
        <p className="text-sm text-[var(--muted)]">{t('redact.applyText')}</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={boxes} onChange={(e) => setBoxes(e.target.checked)} /> {t('redact.boxes')}</label>
        <label className="block text-sm">
          {t('redact.images')}
          <select className="input mt-1 w-full" value={images} onChange={(e) => setImages(e.target.value as ImageRedaction)}>
            {(['pixels', 'remove', 'none'] as const).map((v) => <option key={v} value={v}>{t(`redact.imageMode.${v}`)}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={meta} onChange={(e) => setMeta(e.target.checked)} /> {t('redact.meta')}</label>
        <div className="flex justify-end gap-2 pt-2">
          <button className="btn" onClick={() => set({ confirm: false })}>{t('server.cancel')}</button>
          <button className="btn-primary flex items-center gap-1.5" onClick={() => void run()}><Trash2 size={15} /> {t('redact.applyConfirm')}</button>
        </div>
      </div>
    </div>
  )
}
