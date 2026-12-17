import {
  ArrowUpRight, Circle, Highlighter, MessageSquare, MessageSquareReply, MousePointer2, Pencil, Slash, Square, Stamp,
  Strikethrough, Trash2, Type, Underline, Waves,
Signature, } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { engine } from '../engine/client'
import type { AnnotInfo, Rgb } from '../engine/annots'
import { useDocuments, type OpenDoc } from '../store/documents'
import { gotoPage } from '../viewer/navigation'
import { Sidebar } from '../viewer/Sidebar'
import { Viewer } from '../viewer/Viewer'
import { AnnotationLayer } from './AnnotationLayer'
import { SignaturePad } from '../sign/SignaturePad'
import { useHandwriting } from '../sign/handwriting'
import { downloadXfdf, importXfdfFile } from './xfdfFiles'
import { newId, PALETTE, STAMPS, toCss, useAnnotate, type Tool } from './store'

const TOOLS: { id: Tool; icon: typeof Highlighter; key: string }[] = [
  { id: 'select', icon: MousePointer2, key: 'V' },
  { id: 'highlight', icon: Highlighter, key: 'H' },
  { id: 'underline', icon: Underline, key: 'U' },
  { id: 'strikeout', icon: Strikethrough, key: 'K' },
  { id: 'squiggly', icon: Waves, key: 'W' },
  { id: 'note', icon: MessageSquare, key: 'N' },
  { id: 'freetext', icon: Type, key: 'T' },
  { id: 'square', icon: Square, key: 'Q' },
  { id: 'circle', icon: Circle, key: 'O' },
  { id: 'line', icon: Slash, key: 'L' },
  { id: 'arrow', icon: ArrowUpRight, key: 'A' },
  { id: 'ink', icon: Pencil, key: 'P' },
  { id: 'stamp', icon: Stamp, key: 'S' },
  { id: 'signature', icon: Signature, key: 'G' },
]

export function AnnotateView({ doc }: { doc: OpenDoc }) {
  useAnnotateKeys(doc)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <AnnotateBar doc={doc} />
      <div className="flex min-h-0 flex-1">
        <div className="hidden md:block"><Sidebar doc={doc} /></div>
        <div className="min-w-0 flex-1 bg-[var(--canvas)]">
          <Viewer doc={doc} overlay={(index, page, zoom) => <AnnotationLayer doc={doc} index={index} page={page} zoom={zoom} />} />
        </div>
        <CommentsPanel doc={doc} />
      </div>
    </div>
  )
}

/** Обрабатываем клавиши инструментов, Delete и Escape для выделения раньше общих сочетаний. */
function useAnnotateKeys(doc: OpenDoc) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const s = useAnnotate.getState()
      if ((e.key === 'Delete' || e.key === 'Backspace') && s.selected) {
        e.preventDefault()
        e.stopImmediatePropagation() // Не удаляем страницу.
        const sel = s.selected
        s.select(null)
        void useDocuments.getState().apply({ type: 'deleteAnnot', page: sel.page, id: sel.id })
        return
      }
      if (e.key === 'Escape') {
        s.setTool('select')
        s.select(null)
        return
      }
      const tool = TOOLS.find((x) => x.key === e.key.toUpperCase())
      if (tool && !e.shiftKey) {
        e.preventDefault()
        e.stopImmediatePropagation()
        s.setTool(tool.id)
      }
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [doc.id])
}

// ---------------------------------------------------------------------------------------

function AnnotateBar({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const { tool, style, selected, stamp, setTool, setStyle, setStamp } = useAnnotate()
  const apply = useDocuments((s) => s.apply)
  const [stampMenu, setStampMenu] = useState(false)
  const [editingSignature, setEditingSignature] = useState(false)
  // Перед установкой подписи нужен рисунок, в том числе при вызове с клавиатуры.
  const hasHandwriting = useHandwriting((s) => !!s.value)
  const showPad = editingSignature || (tool === 'signature' && !hasHandwriting)

  // Каждое изменение стиля применяется и к выделенной аннотации и отменяется отдельно.
  const restyle = (patch: Partial<{ color: Rgb; fill: Rgb | null; opacity: number; width: number; fontSize: number }>) => {
    setStyle(patch as never)
    if (selected && tool === 'select') void apply({ type: 'updateAnnot', page: selected.page, id: selected.id, patch })
  }

  const showFill = tool === 'square' || tool === 'circle' || tool === 'select'
  const showWidth = ['square', 'circle', 'line', 'arrow', 'ink', 'select'].includes(tool)
  const showFont = tool === 'freetext' || tool === 'select'

  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-1.5" role="toolbar" aria-label={t('annot.toolbar')}>
      {TOOLS.map(({ id, icon: Icon, key }) => (
        <div key={id} className="relative">
          <button
            className={`icon-btn ${tool === id ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : ''}`}
            aria-pressed={tool === id}
            title={`${t(`annot.tool.${id}`)} (${key})`}
            aria-label={t(`annot.tool.${id}`)}
            onClick={() => (id === 'stamp' ? setStampMenu((v) => !v) : id === 'signature' ? setEditingSignature(true) : setTool(id))}
          >
            <Icon size={18} />
          </button>
          {id === 'stamp' && stampMenu && (
            <div className="absolute top-9 left-0 z-30 w-48 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-1 shadow-lg" role="menu">
              {STAMPS.map((s) => (
                <button key={s} role="menuitem" className={`btn w-full justify-start ${s === stamp ? 'font-medium' : ''}`} onClick={() => { setStamp(s); setStampMenu(false) }}>
                  {t(`annot.stamp.${s}`)}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
      {showPad && (
        <SignaturePad
          onCancel={() => { setEditingSignature(false); if (!hasHandwriting) setTool('select') }}
          onDone={() => { setEditingSignature(false); setTool('signature') }}
        />
      )}
      <span className="sep" />
      <div className="flex items-center gap-1" role="radiogroup" aria-label={t('annot.color')}>
        {PALETTE.map((c) => (
          <button
            key={c.join()}
            role="radio"
            aria-checked={c.join() === style.color.join()}
            aria-label={toCss(c)}
            className={`h-5 w-5 rounded-full ring-offset-1 ring-offset-[var(--panel)] ${c.join() === style.color.join() ? 'ring-2 ring-[var(--accent)]' : 'ring-1 ring-black/15'}`}
            style={{ background: toCss(c) }}
            onClick={() => restyle({ color: c })}
          />
        ))}
      </div>
      {showFill && (
        <label className="ml-2 flex items-center gap-1 text-xs text-[var(--muted)]">
          <input type="checkbox" checked={!!style.fill} onChange={(e) => restyle({ fill: e.target.checked ? ([1, 1, 1] as Rgb).map((v, i) => v - (1 - style.color[i]) * 0.2) as Rgb : null })} />
          {t('annot.fill')}
        </label>
      )}
      {showWidth && (
        <label className="ml-2 flex items-center gap-1 text-xs text-[var(--muted)]">
          {t('annot.width')}
          <select className="input py-0 text-xs" value={style.width} onChange={(e) => restyle({ width: Number(e.target.value) })}>
            {[0.5, 1, 2, 3, 5, 8].map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </label>
      )}
      {showFont && (
        <label className="ml-2 flex items-center gap-1 text-xs text-[var(--muted)]">
          {t('annot.fontSize')}
          <select className="input py-0 text-xs" value={style.fontSize} onChange={(e) => restyle({ fontSize: Number(e.target.value) })}>
            {[8, 10, 12, 14, 18, 24, 32].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      )}
      <label className="ml-2 flex items-center gap-1 text-xs text-[var(--muted)]">
        {t('annot.opacity')}
        <input type="range" min={0.1} max={1} step={0.05} value={style.opacity} onChange={(e) => setStyle({ opacity: Number(e.target.value) })}
          onPointerUp={() => restyle({ opacity: useAnnotate.getState().style.opacity })} aria-label={t('annot.opacity')} className="w-20" />
      </label>
      {selected && tool === 'select' && (
        <button className="btn ml-auto text-red-600" onClick={() => {
          useAnnotate.getState().select(null)
          void apply({ type: 'deleteAnnot', page: selected.page, id: selected.id })
        }}>
          <Trash2 size={15} /> {t('annot.delete')}
        </button>
      )}
      <span className="sr-only" aria-live="polite">{doc.name}</span>
    </div>
  )
}

// ---------------------------------------------------------------------------------------

function CommentsPanel({ doc }: { doc: OpenDoc }) {
  const { t, i18n } = useTranslation()
  const [all, setAll] = useState<AnnotInfo[]>([])
  const selected = useAnnotate((s) => s.selected)
  const author = useAnnotate((s) => s.author)
  const apply = useDocuments((s) => s.apply)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    engine().allAnnotations(doc.id).then((a) => !cancelled && setAll(a), () => {})
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version])

  const threads = useMemo(() => {
    const top = all.filter((a) => !a.replyTo && a.type !== 'Link')
    return top.map((a) => ({ a, replies: all.filter((r) => r.replyTo === a.id) }))
  }, [all])

  useEffect(() => {
    if (!selected) return
    listRef.current?.querySelector(`[data-thread="${CSS.escape(selected.id)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' }) : '')

  return (
    <aside className="hidden w-80 shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel)] lg:flex" aria-label={t('annot.comments')}>
      <div className="space-y-2 border-b border-[var(--border)] p-3">
        <div className="flex items-center gap-1">
          <h2 className="flex-1 font-medium">{t('annot.comments')} <span className="text-[var(--muted)]">{threads.length}</span></h2>
          <button className="btn px-2 py-0.5 text-xs" onClick={() => void importXfdfFile()} title={t('tool.importXfdf')}>{t('annot.xfdfImport')}</button>
          <button className="btn px-2 py-0.5 text-xs" onClick={() => void downloadXfdf()} title={t('tool.exportXfdf')}>{t('annot.xfdfExport')}</button>
        </div>
        <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
          {t('annot.author')}
          <input className="input flex-1 py-0.5 text-sm" value={author} onChange={(e) => useAnnotate.getState().setAuthor(e.target.value)} placeholder={t('annot.authorPlaceholder')} />
        </label>
      </div>
      <div ref={listRef} className="flex-1 overflow-auto">
        {!threads.length && <p className="p-4 text-sm text-[var(--muted)]">{t('annot.empty')}</p>}
        {threads.map(({ a, replies }) => (
          <Thread
            key={a.id}
            doc={doc}
            a={a}
            replies={replies}
            active={selected?.id === a.id}
            date={date}
            onSelect={() => {
              useAnnotate.getState().setTool('select')
              useAnnotate.getState().select({ page: a.page, id: a.id })
              gotoPage({ page: a.page, y: a.bounds[1] })
            }}
            onSave={(contents) => apply({ type: 'updateAnnot', page: a.page, id: a.id, patch: { contents } })}
            onReply={(contents) => apply({ type: 'addAnnot', page: a.page, annot: { id: newId(), kind: 'note', replyTo: a.id, contents, author: author || undefined } })}
            onDelete={(id) => apply({ type: 'deleteAnnot', page: a.page, id })}
          />
        ))}
      </div>
    </aside>
  )
}

function Thread({ doc, a, replies, active, date, onSelect, onSave, onReply, onDelete }: {
  doc: OpenDoc; a: AnnotInfo; replies: AnnotInfo[]; active: boolean; date: (iso: string | null) => string
  onSelect: () => void; onSave: (c: string) => Promise<void>; onReply: (c: string) => Promise<void>; onDelete: (id: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(a.contents)
  const [reply, setReply] = useState('')
  const [prev, setPrev] = useState(a.contents)
  // Обновляем редактор после внешней правки аннотации, включая отмену и повтор.
  if (prev !== a.contents) {
    setPrev(a.contents)
    setDraft(a.contents)
  }
  const label = a.kind ? t(`annot.tool.${a.kind}`) : a.type

  return (
    <div data-thread={a.id} className={`border-b border-l-4 border-[var(--border)] px-3 py-2.5 text-sm ${active ? 'bg-[var(--hover)]' : ''}`} style={{ borderLeftColor: a.color ? toCss(a.color) : 'transparent' }}>
      <button className="flex w-full items-center justify-between gap-2 text-left text-xs text-[var(--muted)]" onClick={onSelect}>
        <span>{label} · {t('search.page', { page: doc.info.pages[a.page]?.label ?? a.page + 1 })}</span>
        <span>{a.author || '—'} {date(a.modified)}</span>
      </button>
      {a.markedText && <blockquote className="my-1 border-l-2 border-[var(--border)] pl-2 text-xs italic line-clamp-3">{a.markedText}</blockquote>}
      {active ? (
        <div className="mt-1 space-y-1.5">
          <textarea
            // Только новая заметка сразу требует текста. В остальных случаях фокус в комментарии
            // перехватил бы клавиши инструментов и помешал правке на странице.
            autoFocus={a.kind === 'note' && !a.contents}
            className="input w-full text-sm"
            rows={2}
            value={draft}
            placeholder={t('annot.commentPlaceholder')}
            aria-label={t('annot.comment')}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => draft !== a.contents && void onSave(draft)}
          />
          {replies.map((r) => (
            <div key={r.id} className="group ml-3 rounded bg-[var(--bg)] px-2 py-1">
              <div className="flex justify-between text-xs text-[var(--muted)]">
                <span>{r.author || '—'} · {date(r.modified)}</span>
                <button className="opacity-0 group-hover:opacity-100" aria-label={t('annot.delete')} onClick={() => void onDelete(r.id)}><Trash2 size={12} /></button>
              </div>
              <p className="whitespace-pre-wrap">{r.contents}</p>
            </div>
          ))}
          <form className="ml-3 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) void onReply(reply.trim()).then(() => setReply('')) }}>
            <input className="input flex-1 py-1 text-sm" value={reply} onChange={(e) => setReply(e.target.value)} placeholder={t('annot.replyPlaceholder')} aria-label={t('annot.reply')} />
            <button className="icon-btn" type="submit" aria-label={t('annot.reply')}><MessageSquareReply size={16} /></button>
          </form>
        </div>
      ) : (
        <button className="mt-0.5 block w-full text-left" onClick={onSelect}>
          {a.contents ? <p className="whitespace-pre-wrap line-clamp-3">{a.contents}</p> : !a.markedText && <p className="text-[var(--muted)]">—</p>}
          {replies.length > 0 && <p className="mt-1 text-xs text-[var(--muted)]">{t('annot.replies', { count: replies.length })}</p>}
        </button>
      )}
    </div>
  )
}
