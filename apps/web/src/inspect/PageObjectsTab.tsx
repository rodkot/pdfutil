import { Copy, ExternalLink, ImageUp, MousePointerClick, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { create, type StoreApi, type UseBoundStore } from 'zustand'
import { engine } from '../engine/client'
import type { Box, PageInfo } from '../engine/types'
import { useDocuments, type OpenDoc } from '../store/documents'
import { pickFiles } from '../ui/files'
import { imageBytes } from '../ui/images'
import { Viewer } from '../viewer/Viewer'
import { gotoPage } from '../viewer/navigation'
import { hitTest, type PageObject, type PageObjectKind } from './pageObjects'

const KINDS: PageObjectKind[] = ['text', 'image', 'vector', 'annotation', 'widget', 'link']

/** Для каждого типа объекта контур, метка и заголовок карточки имеют общий цвет. */
export const KIND_COLOR: Record<PageObjectKind, string> = {
  text: '59 110 230', image: '142 78 198', vector: '230 140 0', annotation: '229 72 77', widget: '0 150 110', link: '0 140 200',
}

export interface Picked {
  page: number
  object: PageObject
}

export interface PageInspectState {
  kinds: PageObjectKind[]
  showAll: boolean
  hovered: Picked | null
  selected: Picked | null
  /** Объекты по страницам для отображения количества в панели. */
  counts: Record<number, Partial<Record<PageObjectKind, number>>>
  /** Загруженные объекты страниц для поиска соответствий при сравнении. */
  objects: Record<number, PageObject[]>
  set(p: Partial<Omit<PageInspectState, 'set'>>): void
}

export type PageInspectStore = UseBoundStore<StoreApi<PageInspectState>>

/**
 * У каждого просмотрщика своё хранилище. В структуре оно одно, при сравнении — по одному на сторону.
 */
export function createPageInspect(): PageInspectStore {
  return create<PageInspectState>((set) => ({
    kinds: KINDS,
    showAll: false,
    hovered: null,
    selected: null,
    counts: {},
    objects: {},
    set: (p) => set(p),
  }))
}

const usePageInspect = createPageInspect()

export function PageObjectsTab({ doc, onObject }: { doc: OpenDoc; onObject: (ref: number) => void }) {
  // Привязываем выделение к версии документа, поскольку правка может переместить или удалить объект.
  useEffect(() => usePageInspect.getState().set({ hovered: null, selected: null, counts: {}, objects: {} }), [doc.id, doc.version])
  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 bg-[var(--canvas)]">
        <Viewer doc={doc} overlay={(index, page, zoom) => <ObjectsLayer doc={doc} index={index} page={page} zoom={zoom} store={usePageInspect} />} />
      </div>
      <ObjectPanel doc={doc} onObject={onObject} />
    </div>
  )
}

/**
 * Слой определения объекта под указателем на одной странице. Обработчик onPick передаёт щелчки
 * родительскому компоненту при сравнении.
 */
export function ObjectsLayer({ doc, index, page, zoom, store, onPick }: { doc: OpenDoc; index: number; page: PageInfo; zoom: number; store: PageInspectStore; onPick?: (p: Picked | null) => void }) {
  const [objects, setObjects] = useState<PageObject[]>([])
  const { kinds, showAll, hovered, selected, set } = store()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    engine()
      .pageObjects(doc.id, index)
      .then((list) => {
        if (cancelled) return
        setObjects(list)
        const counts: Partial<Record<PageObjectKind, number>> = {}
        for (const o of list) counts[o.kind] = (counts[o.kind] ?? 0) + 1
        store.setState((s) => ({ counts: { ...s.counts, [index]: counts }, objects: { ...s.objects, [index]: list } }))
      }, () => {})
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version, index, store])

  const at = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect()
    return hitTest(objects, (e.clientX - r.left) / zoom + page.x, (e.clientY - r.top) / zoom + page.y, kinds)
  }
  const px = (b: Box) => ({ left: (b[0] - page.x) * zoom - 1, top: (b[1] - page.y) * zoom - 1, width: (b[2] - b[0]) * zoom + 2, height: (b[3] - b[1]) * zoom + 2 })
  const isHere = (p: Picked | null) => (p && p.page === index ? p.object : null)
  const hov = isHere(hovered)
  const sel = isHere(selected)

  return (
    <div
      ref={ref}
      className="absolute inset-0 cursor-crosshair"
      data-testid={`objects-layer-${index}`}
      onPointerMove={(e) => {
        const o = at(e)
        if (o?.id !== hovered?.object.id) set({ hovered: o ? { page: index, object: o } : null })
      }}
      onPointerLeave={() => hovered?.page === index && set({ hovered: null })}
      onClick={(e) => {
        const o = at(e)
        const picked = o ? { page: index, object: o } : null
        set({ selected: picked })
        onPick?.(picked)
      }}
    >
      {showAll && objects.filter((o) => kinds.includes(o.kind)).map((o) => (
        <div key={o.id} className="obj-box" style={{ ...px(o.bbox), borderColor: `rgb(${KIND_COLOR[o.kind]} / 0.45)` }} />
      ))}
      {hov && hov.id !== sel?.id && <div className="obj-box obj-hover" style={{ ...px(hov.bbox), borderColor: `rgb(${KIND_COLOR[hov.kind]})`, background: `rgb(${KIND_COLOR[hov.kind]} / 0.08)` }} />}
      {sel && <div className="obj-box obj-selected" data-testid="selected-object" style={{ ...px(sel.bbox), borderColor: `rgb(${KIND_COLOR[sel.kind]})`, background: `rgb(${KIND_COLOR[sel.kind]} / 0.14)` }} />}
    </div>
  )
}

// ---------------------------------------------------------------------------------------

function ObjectPanel({ doc, onObject }: { doc: OpenDoc; onObject: (ref: number) => void }) {
  const { t } = useTranslation()
  const { kinds, showAll, hovered, selected, counts, set } = usePageInspect()
  const shown = selected ?? hovered
  const total = (k: PageObjectKind) => Object.values(counts).reduce((n, c) => n + (c[k] ?? 0), 0)

  return (
    <aside className="flex w-80 shrink-0 flex-col overflow-auto border-l border-[var(--border)] bg-[var(--panel)]" aria-label={t('objects.panel')}>
      <div className="space-y-2 border-b border-[var(--border)] p-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('objects.kinds')}>
          {KINDS.map((k) => {
            const on = kinds.includes(k)
            return (
              <button
                key={k}
                aria-pressed={on}
                onClick={() => set({ kinds: on ? kinds.filter((x) => x !== k) : [...kinds, k] })}
                className={`rounded-full border px-2.5 py-0.5 text-xs ${on ? '' : 'opacity-40'}`}
                style={{ borderColor: `rgb(${KIND_COLOR[k]})`, background: `rgb(${KIND_COLOR[k]} / 0.12)` }}
              >
                {t(`objects.kind.${k}`)} {total(k)}
              </button>
            )
          })}
        </div>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={showAll} onChange={(e) => set({ showAll: e.target.checked })} /> {t('objects.showAll')}</label>
        <p className="text-xs text-[var(--muted)]">{t('objects.hint')}</p>
      </div>
      {!shown ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-[var(--muted)]">
          <MousePointerClick size={28} />
          {t('objects.empty')}
        </div>
      ) : (
        <ObjectDetails doc={doc} picked={shown} pinned={!!selected} onObject={onObject} />
      )}
    </aside>
  )
}

export type DetailRow = [label: string, node: React.ReactNode, plain: string]

/** Строки метаданных объекта. Значение plain используется при сравнении двух сторон. */
export function detailRows(o: PageObject, pageIndex: number, doc: OpenDoc, t: (k: string, o?: Record<string, unknown>) => string): DetailRow[] {
  const [x0, y0, x1, y1] = o.bbox
  const swatch = (c: string | null) => (c ? <span className="inline-flex items-center gap-1.5"><i className="swatch" style={{ background: c }} />{c}</span> : '—')
  const rows: DetailRow[] = []
  const add = (label: string, node: React.ReactNode, plain?: string | number | null) =>
    rows.push([label, node, plain === undefined ? (typeof node === 'string' || typeof node === 'number' ? String(node) : '') : String(plain ?? '')])
  add(t('objects.page'), doc.info.pages[pageIndex]?.label ?? pageIndex + 1)
  add(t('objects.position'), `${x0}, ${y0}`)
  add(t('objects.size'), `${Math.round((x1 - x0) * 100) / 100} × ${Math.round((y1 - y0) * 100) / 100} pt`)
  switch (o.kind) {
    case 'text':
      add(t('objects.font'), o.font)
      add(t('objects.fontSize'), `${o.size} pt`)
      add(t('objects.color'), swatch(o.color), o.color)
      add(t('objects.baseline'), `${o.origin[0]}, ${o.origin[1]}`)
      add(t('objects.chars'), [...o.text].length)
      if (o.fontInfo) {
        add(t('inspect.type'), o.fontInfo.type)
        add(t('inspect.embedding'), o.fontInfo.embedded ? `${t('inspect.yes')} · ${o.fontInfo.program}${o.fontInfo.subset ? ` · ${t('inspect.subset')}` : ''}` : o.fontInfo.standard14 ? t('inspect.standard14') : t('inspect.notEmbedded'))
        add(t('inspect.encoding'), o.fontInfo.encoding)
        add('ToUnicode', o.fontInfo.toUnicode ? '✓' : '—')
      }
      break
    case 'image':
      add(t('inspect.pixels'), `${o.width} × ${o.height}`)
      add(t('objects.dpi'), o.dpi[0] === o.dpi[1] ? `${o.dpi[0]}` : `${o.dpi[0]} × ${o.dpi[1]}`)
      add(t('inspect.colorSpace'), o.colorSpace)
      add(t('inspect.bits'), o.bitsPerComponent)
      add(t('inspect.compression'), o.filters?.join(', ') || '—')
      add(t('inspect.bytes'), o.bytes ? `${(o.bytes / 1024).toFixed(1)} KB` : '—')
      add(t('inspect.masks'), o.mask ? t('inspect.yes') : t('inspect.no'))
      break
    case 'vector':
      add(t('objects.paint'), o.stroked ? t('objects.stroke') : t('objects.fill'))
      add(t('objects.color'), swatch(o.color), o.color)
      add(t('objects.shape'), o.rectangle ? t('objects.rectangle') : t('objects.path'))
      break
    case 'annotation':
      add(t('inspect.type'), o.type)
      add(t('objects.contents'), o.contents || '—')
      add(t('annot.author'), o.author || '—')
      add('NM', o.annotId)
      break
    case 'widget':
      add(t('inspect.fieldName'), o.name)
      add(t('inspect.type'), o.fieldType)
      add(t('inspect.value'), o.value || '—')
      add(t('inspect.flags'), o.field?.flags.join(', ') || '—')
      if (o.field?.font) add(t('inspect.textStyle'), `/${o.field.font.resource} ${o.field.font.size || t('inspect.autoSize')}${o.field.font.size ? ' pt' : ''}`)
      if (o.field?.maxLen !== undefined) add('MaxLen', o.field.maxLen)
      break
    case 'link':
      add(t('objects.target'), o.targetPage !== undefined ? t('objects.toPage', { page: doc.info.pages[o.targetPage]?.label ?? o.targetPage + 1 }) : o.uri)
      break
  }
  return rows
}

/**
 * Свойства одного объекта. При сравнении differs отмечает отличия, compact скрывает кнопки правки.
 */
export function ObjectDetails({ doc, picked, pinned, onObject, differs, compact }: {
  doc: OpenDoc; picked: Picked; pinned: boolean; onObject?: (ref: number) => void; differs?: Set<string>; compact?: boolean
}) {
  const { t } = useTranslation()
  const o = picked.object
  const rows = detailRows(o, picked.page, doc, t)
  return (
    <div className="p-3 text-sm" data-testid="object-details">
      <div className="mb-2 flex items-center gap-2">
        <span className="rounded px-1.5 py-0.5 text-xs font-medium" style={{ background: `rgb(${KIND_COLOR[o.kind]} / 0.15)`, color: `rgb(${KIND_COLOR[o.kind]})` }}>{t(`objects.kind.${o.kind}`)}</span>
        {!pinned && <span className="text-xs text-[var(--muted)]">{t('objects.hovering')}</span>}
      </div>
      {o.kind === 'text' && (
        <div className="mb-3 flex items-start gap-2 rounded-md bg-[var(--bg)] p-2">
          <p className="min-w-0 flex-1 break-words" style={{ color: o.color }}>{o.text}</p>
          <button className="icon-btn h-6 w-6 shrink-0" aria-label={t('objects.copy')} title={t('objects.copy')} onClick={() => void navigator.clipboard?.writeText(o.text)}><Copy size={13} /></button>
        </div>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="contents" data-differs={differs?.has(k) || undefined}>
            <dt className={differs?.has(k) ? 'rounded-l bg-amber-500/15 px-1 text-amber-800 dark:text-amber-300' : 'text-[var(--muted)]'}>{k}</dt>
            <dd className={`min-w-0 break-words ${differs?.has(k) ? 'rounded-r bg-amber-500/15 px-1 font-medium' : ''}`}>{v}</dd>
          </div>
        ))}
      </dl>
      {!compact && <div className="mt-3 flex flex-wrap gap-2">
        {o.ref !== undefined && onObject && (
          <button className="btn border border-[var(--border)] text-xs" onClick={() => onObject(o.ref!)}>
            {t(o.kind === 'text' ? 'objects.openFont' : 'objects.openObject', { ref: `${o.ref} 0 R` })}
          </button>
        )}
        {o.kind === 'image' && o.ref !== undefined && (
          <button className="btn border border-[var(--border)] text-xs" onClick={async () => {
            const [file] = await pickFiles({ accept: 'image/*' })
            if (file) await useDocuments.getState().apply({ type: 'replaceImage', ref: o.ref!, data: await imageBytes(file) })
          }}>
            <ImageUp size={13} /> {t('objects.replaceImage')}
          </button>
        )}
        {o.kind === 'image' && (
          <button className="btn border border-[var(--border)] text-xs" onClick={() => void useDocuments.getState().apply({ type: 'deleteImage', page: picked.page, bbox: o.bbox })}>
            <Trash2 size={13} /> {t('objects.deleteImage')}
          </button>
        )}
        {o.kind === 'link' && o.targetPage !== undefined && <button className="btn border border-[var(--border)] text-xs" onClick={() => gotoPage({ page: o.targetPage! })}>{t('objects.goTo')}</button>}
        {o.kind === 'link' && o.targetPage === undefined && /^https?:/i.test(o.uri) && (
          <a className="btn border border-[var(--border)] text-xs" href={o.uri} target="_blank" rel="noreferrer noopener"><ExternalLink size={13} /> {t('objects.openLink')}</a>
        )}
      </div>}
    </div>
  )
}
