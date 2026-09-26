import { Check, ClipboardPaste, ImagePlus, PenTool, Stamp, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import type { Box, PageInfo } from '../engine/types'
import { SignaturePad } from '../sign/SignaturePad'
import { useDocuments, type OpenDoc } from '../store/documents'
import { usePrivacy } from '../store/privacy'
import { parsePageRanges } from '../tools/ranges'
import { readClipboard, typingTarget } from '../ui/clipboard'
import { pickFiles } from '../ui/files'
import { Sidebar } from '../viewer/Sidebar'
import { Viewer } from '../viewer/Viewer'
import { mmToPt, prepareFacsimile, ptToMm, strokesToImage, type PreparedImage } from './image'
import { DEFAULT_WIDTH_MM, guessKind, useFacsimiles, type Facsimile, type FacsimileKind } from './store'

type Scope = 'current' | 'all' | 'range'

interface Placement {
  page: number | null
  rect: Box | null
  scope: Scope
  range: string
  opacity: number
  set(p: Partial<Placement>): void
  clear(): void
}

/** Положение выбранного факсимиле. До команды «Разместить» перемещается только образец. */
const usePlacement = create<Placement>((set) => ({
  page: null,
  rect: null,
  scope: 'current',
  range: '',
  opacity: 1,
  set: (p) => set(p),
  clear: () => set({ page: null, rect: null }),
}))

const MIN_WIDTH_PT = 20

export function FacsimileView({ doc }: { doc: OpenDoc }) {
  const init = useFacsimiles((s) => s.init)
  useEffect(() => void init(), [init])
  useEffect(() => usePlacement.getState().clear(), [doc.id])
  return (
    <div className="flex h-full min-h-0">
      <div className="hidden md:block"><Sidebar doc={doc} /></div>
      <div className="min-w-0 flex-1 bg-[var(--canvas)]">
        <Viewer doc={doc} overlay={(index, page, zoom) => <FacsimileLayer index={index} page={page} zoom={zoom} />} />
      </div>
      <Panel doc={doc} />
    </div>
  )
}

/**
 * Создаём и освобождаем объектный URL сохранённого PNG внутри эффекта. При повторном запуске в
 * StrictMode получаем новый адрес.
 */
function useImageUrl(png: Uint8Array | undefined): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!png) return setUrl(undefined)
    const u = URL.createObjectURL(new Blob([png as BlobPart], { type: 'image/png' }))
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [png])
  return url
}

/** Встраивает изображение из предпросмотра в содержимое выбранных страниц. */
async function place(doc: OpenDoc, item: Facsimile): Promise<void> {
  const p = usePlacement.getState()
  if (p.page === null || !p.rect) return
  const total = doc.info.pages.length
  let pages: number[]
  try {
    pages = p.scope === 'all' ? Array.from({ length: total }, (_, i) => i) : p.scope === 'range' ? parsePageRanges(p.range, total) : [p.page]
  } catch {
    return
  }
  if (!pages.length) return
  await useDocuments.getState().apply({ type: 'facsimile', pages, data: item.png, rect: p.rect, opacity: p.opacity })
  p.clear()
}

/** Щелчок задаёт положение факсимиле, перетаскивание сдвигает его, угловой маркер меняет размер. */
function FacsimileLayer({ index, page, zoom }: { index: number; page: PageInfo; zoom: number }) {
  const { t } = useTranslation()
  const items = useFacsimiles((s) => s.items)
  const selectedId = useFacsimiles((s) => s.selectedId)
  const item = items.find((i) => i.id === selectedId) ?? null
  const { page: placedPage, rect, opacity, set } = usePlacement()
  const url = useImageUrl(item?.png)
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ kind: 'move' | 'resize'; start: [number, number]; rect: Box } | null>(null)
  const shown = placedPage === index && rect && item ? rect : null

  const toPage = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / zoom + page.x, (e.clientY - r.top) / zoom + page.y]
  }
  const px = (b: Box) => ({ left: (b[0] - page.x) * zoom, top: (b[1] - page.y) * zoom, width: (b[2] - b[0]) * zoom, height: (b[3] - b[1]) * zoom })
  const clamp = (b: Box): Box => {
    const w = b[2] - b[0]
    const h = b[3] - b[1]
    const x = Math.min(Math.max(b[0], page.x), page.x + page.width - w)
    const y = Math.min(Math.max(b[1], page.y), page.y + page.height - h)
    return [x, y, x + w, y + h]
  }

  const put = (e: React.PointerEvent) => {
    if (!item) return
    const [cx, cy] = toPage(e)
    const w = Math.min(mmToPt(item.widthMm), page.width)
    const h = (w * item.height) / item.width
    set({ page: index, rect: clamp([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]) })
  }

  const onHandleDown = (e: React.PointerEvent, kind: 'move' | 'resize') => {
    if (!shown) return
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture(e.pointerId)
    drag.current = { kind, start: toPage(e), rect: shown }
  }
  const onHandleMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || !item) return
    const [x, y] = toPage(e)
    const [dx, dy] = [x - d.start[0], y - d.start[1]]
    const [x0, y0, x1, y1] = d.rect
    if (d.kind === 'move') return set({ rect: clamp([x0 + dx, y0 + dy, x1 + dx, y1 + dy]) })
    const w = Math.min(Math.max(MIN_WIDTH_PT, x1 - x0 + dx), page.x + page.width - x0)
    const h = (w * item.height) / item.width
    set({ rect: [x0, y0, x0 + w, y0 + h] })
  }
  const onHandleUp = () => {
    const d = drag.current
    drag.current = null
    const r = usePlacement.getState().rect
    if (d?.kind === 'resize' && item && r) useFacsimiles.getState().update(item.id, { widthMm: Math.round(ptToMm(r[2] - r[0]) * 10) / 10 })
  }

  return (
    <div
      ref={ref}
      className="absolute inset-0"
      style={{ pointerEvents: item ? 'auto' : 'none', cursor: item ? 'copy' : undefined }}
      data-testid={`facsimile-layer-${index}`}
      onPointerDown={put}
    >
      {shown && url && (
        <div
          className="absolute cursor-move rounded border border-dashed border-[var(--accent)] ring-2 ring-[var(--accent)]/30"
          style={px(shown)}
          data-testid="facsimile-preview"
          title={t('facsimile.moveHint')}
          onPointerDown={(e) => onHandleDown(e, 'move')}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
        >
          <img src={url} alt="" draggable={false} className="pointer-events-none h-full w-full select-none" style={{ opacity }} />
          <div
            className="absolute -right-1.5 -bottom-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-white bg-[var(--accent)]"
            data-testid="facsimile-resize"
            onPointerDown={(e) => onHandleDown(e, 'resize')}
            onPointerMove={onHandleMove}
            onPointerUp={onHandleUp}
          />
        </div>
      )}
    </div>
  )
}

function Panel({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const { items, loaded, selectedId, add, update, remove, select } = useFacsimiles()
  const placement = usePlacement()
  const persist = usePrivacy((s) => s.persist)
  const [pad, setPad] = useState(false)
  const [removePaper, setRemovePaper] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const selected = items.find((i) => i.id === selectedId) ?? null
  const total = doc.info.pages.length
  const ready = !!selected && placement.page !== null && !!placement.rect

  const addImage = (prepared: PreparedImage | null, name: string, kind?: FacsimileKind) => {
    if (!prepared) return setError(t('facsimile.blank'))
    const k = kind ?? guessKind(prepared.width, prepared.height)
    add({ name, kind: k, png: prepared.png, width: prepared.width, height: prepared.height, widthMm: DEFAULT_WIDTH_MM[k] })
    setError(null)
  }
  const fromFiles = async (files: File[]) => {
    for (const f of files) {
      try {
        addImage(await prepareFacsimile(f, { removePaper }), f.name.replace(/\.[^.]+$/, '') || t('facsimile.signature'))
      } catch {
        setError(t('facsimile.badImage'))
      }
    }
  }
  const fromClipboard = async () => {
    try {
      const payload = await readClipboard()
      const images = payload.files.filter((f) => f.type.startsWith('image/'))
      if (!images.length) return setError(t('facsimile.noImage'))
      await fromFiles(images.map((f, i) => new File([f], `${t('facsimile.signature')} ${items.length + i + 1}`, { type: f.type })))
    } catch {
      setError(t('clipboard.denied'))
    }
  }

  // Enter размещает факсимиле, Escape отменяет предпросмотр. При вводе в поля панели клавиши не
  // перехватываем.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typingTarget(e.target) || placement.page === null) return
      if (e.key === 'Enter' && selected) void place(doc, selected)
      else if (e.key === 'Escape') placement.clear()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [doc, selected, placement])

  return (
    <aside className="flex w-96 shrink-0 flex-col gap-4 overflow-auto border-l border-[var(--border)] bg-[var(--panel)] p-4" aria-label={t('facsimile.title')}>
      <div>
        <h2 className="flex items-center gap-2 font-medium"><Stamp size={16} /> {t('facsimile.title')}</h2>
        <p className="mt-1 text-xs text-[var(--muted)]">{persist ? t('facsimile.stored') : t('facsimile.memoryOnly')}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button className="btn" onClick={() => void pickFiles({ accept: 'image/*', multiple: true }).then(fromFiles)}><ImagePlus size={16} /> {t('facsimile.fromFile')}</button>
        <button className="btn" onClick={() => setPad(true)}><PenTool size={16} /> {t('facsimile.draw')}</button>
        <button className="btn" onClick={() => void fromClipboard()}><ClipboardPaste size={16} /> {t('facsimile.fromClipboard')}</button>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={removePaper} onChange={(e) => setRemovePaper(e.target.checked)} />
        {t('facsimile.removePaper')}
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {pad && (
        <SignaturePad
          onCancel={() => setPad(false)}
          onDone={(hw) => {
            setPad(false)
            void strokesToImage(hw).then((img) => addImage(img, `${t('facsimile.signature')} ${items.length + 1}`, 'signature'))
          }}
        />
      )}

      {loaded && !items.length && <p className="text-sm text-[var(--muted)]">{t('facsimile.empty')}</p>}
      {items.length > 0 && (
        <ul className="space-y-2" aria-label={t('facsimile.library')}>
          {items.map((item) => (
            <Card key={item.id} item={item} selected={item.id === selectedId} onSelect={() => { select(item.id === selectedId ? null : item.id); placement.clear() }} onRemove={() => confirm(t('facsimile.removeConfirm', { name: item.name })) && remove(item.id)} onChange={(patch) => update(item.id, patch)} />
          ))}
        </ul>
      )}

      {selected && (
        <div className="space-y-3 border-t border-[var(--border)] pt-3">
          <p className="text-sm">{placement.rect ? t('facsimile.placedHint') : t('facsimile.clickHint')}</p>
          <fieldset className="space-y-1 text-sm">
            <legend className="mb-1 text-xs text-[var(--muted)]">{t('facsimile.pages')}</legend>
            {(['current', 'all', 'range'] as Scope[]).map((s) => (
              <label key={s} className="flex items-center gap-2">
                <input type="radio" name="facsimile-scope" checked={placement.scope === s} onChange={() => placement.set({ scope: s })} />
                {t(`facsimile.scope_${s}`)}
              </label>
            ))}
            {placement.scope === 'range' && (
              <input className="input mt-1 w-full" placeholder={`1-3, ${total}`} value={placement.range} onChange={(e) => placement.set({ range: e.target.value })} aria-label={t('facsimile.range')} />
            )}
          </fieldset>
          <label className="block text-sm">
            <span className="text-xs text-[var(--muted)]">{t('facsimile.opacity')}: {Math.round(placement.opacity * 100)}%</span>
            <input type="range" min={20} max={100} value={Math.round(placement.opacity * 100)} onChange={(e) => placement.set({ opacity: Number(e.target.value) / 100 })} className="w-full" />
          </label>
          <div className="flex gap-2">
            <button className="btn-primary flex items-center gap-1 disabled:opacity-40" disabled={!ready} onClick={() => void place(doc, selected)}><Check size={16} /> {t('facsimile.place')}</button>
            <button className="btn" disabled={!placement.rect} onClick={placement.clear}><X size={16} /> {t('server.cancel')}</button>
          </div>
        </div>
      )}
    </aside>
  )
}

function Card({ item, selected, onSelect, onRemove, onChange }: {
  item: Facsimile
  selected: boolean
  onSelect(): void
  onRemove(): void
  onChange(patch: Partial<Pick<Facsimile, 'name' | 'kind' | 'widthMm'>>): void
}) {
  const { t } = useTranslation()
  const url = useImageUrl(item.png)
  return (
    <li className={`rounded-lg border p-2 ${selected ? 'border-[var(--accent)] bg-[var(--accent)]/10' : 'border-[var(--border)]'}`} data-testid="facsimile-card" data-selected={selected || undefined}>
      <button className="flex w-full items-center gap-3 text-left" onClick={onSelect} aria-pressed={selected} aria-label={item.name}>
        <span className="flex h-14 w-24 shrink-0 items-center justify-center rounded bg-white p-1">
          {url && <img src={url} alt="" className="max-h-full max-w-full object-contain" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{item.name}</span>
          <span className="block text-xs text-[var(--muted)]">{t(`facsimile.${item.kind}`)} · {item.widthMm} {t('facsimile.mm')}</span>
        </span>
      </button>
      {selected && (
        <div className="mt-2 grid grid-cols-[1fr_auto_auto] items-center gap-2 text-sm">
          <input className="input w-full" value={item.name} onChange={(e) => onChange({ name: e.target.value })} aria-label={t('facsimile.name')} />
          <select className="input" value={item.kind} onChange={(e) => onChange({ kind: e.target.value as FacsimileKind })} aria-label={t('facsimile.kind')}>
            <option value="signature">{t('facsimile.signature')}</option>
            <option value="seal">{t('facsimile.seal')}</option>
          </select>
          <label className="flex items-center gap-1 text-xs text-[var(--muted)]">
            <input type="number" className="input w-16" min={5} max={200} step={1} value={item.widthMm} onChange={(e) => onChange({ widthMm: Math.max(5, Math.min(200, Number(e.target.value) || 5)) })} aria-label={t('facsimile.width')} />
            {t('facsimile.mm')}
          </label>
          <button className="btn col-span-3 justify-self-start text-red-600" onClick={onRemove}><Trash2 size={14} /> {t('facsimile.remove')}</button>
        </div>
      )}
    </li>
  )
}
