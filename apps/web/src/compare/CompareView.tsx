import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowLeftRight, ChevronDown, ChevronUp, Columns2, FileDown, FileUp, Grid3x3, Layers, ListTree, Loader2, MousePointerClick, RefreshCw, ScanSearch, ZoomIn, ZoomOut } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { engine, renderPage } from '../engine/client'
import type { Box, PageInfo } from '../engine/types'
import { useDocuments, type OpenDoc } from '../store/documents'
import { pickFiles } from '../ui/files'
import type { Change, ChangeKind } from './diff'
import { buildReport, describeShift } from './report'
import { ALL_KINDS, useCompare } from './store'
import { Exclusions } from './Exclusions'
import { StructureView } from './StructureView'
import { detailRows } from '../inspect/detailRows'
import { createPageInspect, type Picked } from '../inspect/pageInspectStore'
import { ObjectDetails, ObjectsLayer } from '../inspect/PageObjectsTab'
import type { PageObject } from '../inspect/pageObjects'

const GAP = 16
const PAD = 24

// Состояние инспектора объектов для каждой стороны сравнения.
const inspectA = createPageInspect()
const inspectB = createPageInspect()

/** Степень совпадения областей — отношение площади пересечения к площади объединения. */
function overlap(a: PageObject['bbox'], b: PageObject['bbox']): number {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]))
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
  const inter = ix * iy
  const union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
  return union > 0 ? inter / union : 0
}

/** Ищем наиболее похожий объект на другой стороне по типу, положению и тексту. */
function counterpart(o: PageObject, candidates: PageObject[]): PageObject | null {
  let best: PageObject | null = null
  let bestScore = 0.15
  for (const c of candidates) {
    if (c.kind !== o.kind) continue
    let score = overlap(o.bbox, c.bbox)
    if (o.kind === 'text' && c.kind === 'text') {
      if (c.text === o.text) score += 0.5
      else if (Math.abs(c.origin[1] - o.origin[1]) < 2) score += 0.2
    }
    if (score > bestScore) {
      bestScore = score
      best = c
    }
  }
  return best
}

function useInputs() {
  const tabs = useDocuments((s) => s.docs)
  const original = useCompare((s) => s.original)
  return useMemo(() => original ? [original.doc, ...tabs] : tabs, [tabs, original])
}

export function CompareView() {
  const docs = useInputs()
  const { status, result, aId, bId, versions } = useCompare()
  const a = docs.find((d) => d.id === aId) ?? null
  const b = docs.find((d) => d.id === bId) ?? null

  // По умолчанию выбираем два последних документа.
  useEffect(() => {
    const s = useCompare.getState()
    const ids = docs.map((d) => d.id)
    const patch: { aId?: string | null; bId?: string | null } = {}
    if (!s.aId || !ids.includes(s.aId)) patch.aId = ids.length >= 2 ? ids.at(-2)! : (ids[0] ?? null)
    const aNext = patch.aId !== undefined ? patch.aId : s.aId
    if (!s.bId || !ids.includes(s.bId) || s.bId === aNext) patch.bId = ids.filter((id) => id !== aNext).at(-1) ?? null
    if (Object.keys(patch).length) s.set(patch)
  }, [docs])

  if (status === 'running' || !a || !b || (status !== 'done' && !result)) return <Setup />
  // После правки прежний результат может ссылаться на удалённые страницы. Не рисуем его.
  if (!result || !versions || versions.a !== a.version || versions.b !== b.version) return <Stale />
  return <Results a={a} b={b} />
}

function Stale() {
  const { t } = useTranslation()
  const { run, reset } = useCompare()
  return (
    <div role="status" className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
      <p>{t('compare.stale')}</p>
      <div className="flex gap-2">
        <button className="btn-primary flex items-center gap-2" onClick={() => void run()}><RefreshCw size={14} /> {t('compare.rerun')}</button>
        <button className="btn" onClick={reset}>{t('compare.change')}</button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------

function Setup() {
  const { t } = useTranslation()
  const docs = useInputs()
  const openFiles = useDocuments((s) => s.openFiles)
  const c = useCompare()
  const locked = (id: string | null) => !!docs.find((d) => d.id === id)?.info.needsPassword
  const ready = c.aId && c.bId && c.aId !== c.bId && !locked(c.aId) && !locked(c.bId)

  const openInto = async (slot: 'aId' | 'bId') => {
    const files = await pickFiles({ accept: 'application/pdf' })
    if (!files.length) return
    await openFiles(files)
    const last = useDocuments.getState().docs.at(-1)
    if (last) c.set({ [slot]: last.id })
    useDocuments.getState().setMode('compare')
  }

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-2xl px-4 py-10">
        <h1 className="text-2xl font-semibold tracking-tight">{t('compare.title')}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{t('compare.intro')}</p>
        <div className="mt-6 flex flex-col items-stretch gap-4 sm:flex-row sm:items-end">
          <Slot slot="aId" label={t('compare.base')} docs={docs} onOpen={openInto} />
          <button className="icon-btn self-center sm:mb-12" onClick={c.swap} title={t('compare.swap')} aria-label={t('compare.swap')}>
            <ArrowLeftRight size={18} />
          </button>
          <Slot slot="bId" label={t('compare.revised')} docs={docs} onOpen={openInto} />
        </div>
        <fieldset className="mt-6 space-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={c.formatting} onChange={(e) => c.set({ formatting: e.target.checked })} /> {t('compare.optFormatting')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={c.layout} onChange={(e) => c.set({ layout: e.target.checked })} /> {t('compare.optLayout')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={c.visual} onChange={(e) => c.set({ visual: e.target.checked })} /> {t('compare.optVisual')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={c.pixel} onChange={(e) => c.set({ pixel: e.target.checked })} /> {t('compare.optPixel')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={c.ignoreCase} onChange={(e) => c.set({ ignoreCase: e.target.checked })} /> {t('compare.optIgnoreCase')}</label>
        </fieldset>
        {ready && <Exclusions key={c.aId} doc={docs.find((d) => d.id === c.aId)!} />}
        {c.aId && c.aId === c.bId && <p className="mt-4 text-sm text-[var(--accent)]">{t('compare.sameDoc')}</p>}
        {c.status === 'error' && <p role="alert" className="mt-4 rounded-md bg-red-500/10 p-3 text-sm text-red-600">{c.error}</p>}
        <div className="mt-6 flex items-center gap-3">
          <button className="btn-primary disabled:opacity-40" disabled={!ready || c.status === 'running'} onClick={() => void c.run()}>
            {c.status === 'running' ? <Loader2 size={16} className="animate-spin" /> : t('compare.run')}
          </button>
          {c.status === 'running' && (
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--hover)]" role="progressbar" aria-valuenow={Math.round(c.progress * 100)}>
              <div className="h-full rounded-full bg-[var(--accent)] transition-[width]" style={{ width: `${c.progress * 100}%` }} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Slot({ slot, label, docs, onOpen }: { slot: 'aId' | 'bId'; label: string; docs: OpenDoc[]; onOpen: (slot: 'aId' | 'bId') => void }) {
  const { t } = useTranslation()
  const value = useCompare((s) => s[slot])
  const set = useCompare((s) => s.set)
  return (
    <div className="flex-1 space-y-2">
      <label className="block text-xs font-medium tracking-wide text-[var(--muted)] uppercase" htmlFor={`cmp-${slot}`}>{label}</label>
      <select id={`cmp-${slot}`} className="input w-full" value={value ?? ''} onChange={(e) => set({ [slot]: e.target.value || null })}>
        <option value="">—</option>
        {docs.map((d) => (
          <option key={d.id} value={d.id} disabled={d.info.needsPassword}>
            {d.name}{d.info.needsPassword ? ` (${t('compare.locked')})` : ''}
          </option>
        ))}
      </select>
      <button className="btn w-full justify-center border border-dashed border-[var(--border)]" onClick={() => onOpen(slot)}>
        <FileUp size={16} /> {t('compare.openFile')}
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------------------

/** Изменения на странице одной стороны и их области для отрисовки. */
type Marks = { id: number; kind: ChangeKind; boxes: Box[] }[]

function indexMarks(changes: Change[], side: 'a' | 'b'): Map<number, Marks> {
  const map = new Map<number, Marks>()
  for (const c of changes) {
    for (const s of c[side]) {
      const list = map.get(s.page) ?? []
      list.push({ id: c.id, kind: c.kind, boxes: s.boxes })
      map.set(s.page, list)
    }
  }
  return map
}

function Results({ a, b }: { a: OpenDoc; b: OpenDoc }) {
  const { t } = useTranslation()
  const c = useCompare()
  const result = c.result!
  const scrollRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(1000)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const pagesA = a.info.pages
  const pagesB = b.info.pages
  const maxW = (pages: PageInfo[]) => Math.max(1, ...pages.map((p) => p.width))
  const fit = c.view === 'side' ? (width - PAD * 2 - GAP) / (maxW(pagesA) + maxW(pagesB)) : (width - PAD * 2) / Math.max(maxW(pagesA), maxW(pagesB))
  const zoom = Math.max(0.1, Math.min(fit, 2.5) * c.zoom)

  const visible = useMemo(() => result.changes.filter((ch) => c.kinds.includes(ch.kind)), [result, c.kinds])
  const marksA = useMemo(() => indexMarks(visible, 'a'), [visible])
  const marksB = useMemo(() => indexMarks(visible, 'b'), [visible])
  const rowOfA = useMemo(() => new Map(result.pairs.flatMap((p, i) => (p.a === null ? [] : [[p.a, i] as const]))), [result])
  const rowOfB = useMemo(() => new Map(result.pairs.flatMap((p, i) => (p.b === null ? [] : [[p.b, i] as const]))), [result])

  const rowHeight = (i: number) => {
    const p = result.pairs[i]
    const h = Math.max(p.a !== null ? pagesA[p.a].height : 0, p.b !== null ? pagesB[p.b].height : 0)
    return h * zoom + GAP + 20
  }
  const v = useVirtualizer({ count: result.pairs.length, getScrollElement: () => scrollRef.current, estimateSize: rowHeight, overscan: 2, paddingStart: PAD, paddingEnd: PAD })
  useEffect(() => v.measure(), [zoom, c.view, v])

  // Прокручиваем до текущего изменения.
  useEffect(() => {
    const ch = result.changes.find((x) => x.id === c.active)
    if (!ch) return
    const side = ch.b[0] ? { s: ch.b[0], row: rowOfB.get(ch.b[0].page), page: pagesB[ch.b[0].page] } : { s: ch.a[0], row: rowOfA.get(ch.a[0].page), page: pagesA[ch.a[0].page] }
    if (side.row === undefined) return
    const top = v.getOffsetForIndex(side.row, 'start')?.[0] ?? 0
    const y = (side.s.boxes[0]?.[1] ?? side.page.y) - side.page.y
    v.scrollToOffset(Math.max(0, top + 20 + y * zoom - (scrollRef.current?.clientHeight ?? 600) / 3))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.active])

  // N и Shift+N или Alt со стрелками вниз и вверх переключают изменения.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return
      if (e.key === 'n' || e.key === 'N' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) {
        e.preventDefault()
        c.step(e.key === 'N' || e.key === 'ArrowUp' ? -1 : 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [c])

  const exportReport = () => {
    const kind = Object.fromEntries(ALL_KINDS.map((k) => [k, t(`compare.kind.${k}`)])) as Record<ChangeKind, string>
    const html = buildReport(result, { a: a.name, b: b.name }, {
      title: t('compare.reportTitle') + (c.regions.length ? ' · ' + t('workspace.excluded', { count: c.regions.length }) : ''), base: t('compare.base'), revised: t('compare.revised'), generated: t('compare.generated'),
      total: t('compare.total'), page: t('compare.pages'), noChanges: t('compare.noChanges'), was: t('compare.was'), now: t('compare.now'), kind,
    }, (side, p) => (side === 'a' ? pagesA : pagesB)[p]?.label ?? String(p + 1), { lang: document.documentElement.lang })
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    Object.assign(document.createElement('a'), { href: url, download: `compare-${a.name.replace(/\.pdf$/i, '')}-${b.name.replace(/\.pdf$/i, '')}.html` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-2">
          <div role="tablist" className="flex rounded-md border border-[var(--border)] p-0.5">
            <button role="tab" aria-selected={c.view === 'side'} className={`btn py-1 ${c.view === 'side' ? 'bg-[var(--hover)] font-medium' : ''}`} onClick={() => c.set({ view: 'side' })}>
              <Columns2 size={16} /> {t('compare.side')}
            </button>
            <button role="tab" aria-selected={c.view === 'overlay'} className={`btn py-1 ${c.view === 'overlay' ? 'bg-[var(--hover)] font-medium' : ''}`} onClick={() => c.set({ view: 'overlay' })}>
              <Layers size={16} /> {t('compare.overlay')}
            </button>
            <button role="tab" aria-selected={c.view === 'pixels'} className={`btn py-1 ${c.view === 'pixels' ? 'bg-[var(--hover)] font-medium' : ''}`} onClick={() => c.set({ view: 'pixels' })}>
              <Grid3x3 size={16} /> {t('compare.pixels')}
            </button>
            <button role="tab" aria-selected={c.view === 'structure'} className={`btn py-1 ${c.view === 'structure' ? 'bg-[var(--hover)] font-medium' : ''}`} onClick={() => c.set({ view: 'structure' })}>
              <ListTree size={16} /> {t('compare.structure')}
            </button>
          </div>
          {c.view === 'side' && (
            <label className="flex items-center gap-1.5 text-sm" title={t('compare.inspectHint')}>
              <input type="checkbox" checked={c.structure} onChange={(e) => c.set({ structure: e.target.checked })} />
              <ScanSearch size={15} /> {t('compare.inspect')}
            </label>
          )}
          {c.view === 'overlay' && (
            <>
              <label className="flex items-center gap-2 text-sm">
                <span className="text-[var(--muted)]">A</span>
                <input type="range" min={0} max={1} step={0.01} value={c.opacity} disabled={c.difference} onChange={(e) => c.set({ opacity: Number(e.target.value) })} aria-label={t('compare.opacity')} />
                <span className="text-[var(--muted)]">B</span>
              </label>
              <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={c.difference} onChange={(e) => c.set({ difference: e.target.checked })} /> {t('compare.difference')}</label>
            </>
          )}
          {c.view === 'pixels' && (
            <>
              <label className="flex items-center gap-2 text-sm" title={t('compare.sensitivityHint')}>
                {t('compare.sensitivity')}
                <input type="range" min={1} max={128} value={129 - c.threshold} onChange={(e) => c.set({ threshold: 129 - Number(e.target.value) })} aria-label={t('compare.sensitivity')} />
              </label>
              <span className="flex items-center gap-2 text-xs text-[var(--muted)]">
                <i className="swatch" style={{ background: 'rgb(0 160 80)' }} /> {t('compare.pxAdded')}
                <i className="swatch" style={{ background: 'rgb(229 50 60)' }} /> {t('compare.pxRemoved')}
              </span>
            </>
          )}
          <span className="sep" />
          <button className="icon-btn" onClick={() => c.set({ zoom: c.zoom / 1.25 })} aria-label={t('toolbar.zoomOut')}><ZoomOut size={18} /></button>
          <button className="icon-btn" onClick={() => c.set({ zoom: c.zoom * 1.25 })} aria-label={t('toolbar.zoomIn')}><ZoomIn size={18} /></button>
          <div className="ml-auto flex items-center gap-1">
            <button className="btn" onClick={exportReport}><FileDown size={16} /> {t('compare.export')}</button>
            {c.regions.length > 0 && <span className="text-xs">{t('workspace.excluded', { count: c.regions.length })}</span>}
            <button className="btn" onClick={c.reset}>{t('compare.change')}</button>
          </div>
        </div>
        {c.view === 'structure' && <StructureView a={a} b={b} />}
        <div ref={scrollRef} className={`compare min-h-0 flex-1 overflow-auto bg-[var(--canvas)] ${c.view === 'structure' ? 'hidden' : ''}`} aria-label={t('compare.title')}>
          <div style={{ height: v.getTotalSize(), position: 'relative' }}>
            {v.getVirtualItems().map((it) => {
              const pair = result.pairs[it.index]
              return (
                <div key={it.key} className="absolute left-0 flex w-full justify-center" style={{ transform: `translateY(${it.start}px)`, gap: GAP, paddingInline: PAD }} data-row={it.index}>
                  {c.view === 'side' ? (
                    <>
                      <Cell doc={a} page={pair.a} zoom={zoom} marks={pair.a !== null ? marksA.get(pair.a) : undefined} active={c.active} side="a" placeholder={t('compare.pageInserted')} width={maxW(pagesA)}
                        inspect={c.structure ? { store: inspectA, other: inspectB, otherPage: pair.b } : undefined} />
                      <Cell doc={b} page={pair.b} zoom={zoom} marks={pair.b !== null ? marksB.get(pair.b) : undefined} active={c.active} side="b" placeholder={t('compare.pageDeleted')} width={maxW(pagesB)}
                        inspect={c.structure ? { store: inspectB, other: inspectA, otherPage: pair.a } : undefined} />
                    </>
                  ) : c.view === 'pixels' ? (
                    <PixelCell a={a} b={b} pa={pair.a} pb={pair.b} zoom={zoom} threshold={c.threshold} marks={pair.b !== null ? marksB.get(pair.b) : undefined} active={c.active} />
                  ) : (
                    <OverlayCell a={a} b={b} pa={pair.a} pb={pair.b} zoom={zoom} marksA={pair.a !== null ? marksA.get(pair.a) : undefined} marksB={pair.b !== null ? marksB.get(pair.b) : undefined} active={c.active} opacity={c.opacity} difference={c.difference} />
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      {c.structure && c.view === 'side' ? <InspectPanel a={a} b={b} /> : <ChangesPanel a={a} b={b} />}
    </div>
  )
}

/** Определяет, что выделится на другой стороне при щелчке в режиме сравнения. */
interface CellInspect {
  store: typeof inspectA
  other: typeof inspectA
  otherPage: number | null
}

function pickCounterpart(picked: Picked | null, ins: CellInspect) {
  const other = ins.other.getState()
  if (!picked || ins.otherPage === null) return other.set({ selected: null })
  const match = counterpart(picked.object, other.objects[ins.otherPage] ?? [])
  other.set({ selected: match ? { page: ins.otherPage, object: match } : null })
}

function InspectPanel({ a, b }: { a: OpenDoc; b: OpenDoc }) {
  const { t } = useTranslation()
  const sa = inspectA()
  const sb = inspectB()
  const shownA = sa.selected ?? sa.hovered
  const shownB = sb.selected ?? sb.hovered
  // Различающиеся строки свойств для двух объектов одного типа.
  const differs = useMemo(() => {
    if (!shownA || !shownB || shownA.object.kind !== shownB.object.kind) return undefined
    const ra = new Map(detailRows(shownA.object, shownA.page, a, t).map(({ key, plain }) => [key, plain]))
    const rb = new Map(detailRows(shownB.object, shownB.page, b, t).map(({ key, plain }) => [key, plain]))
    return new Set([...ra.keys()].filter((k) => k !== 'objects.page' && ra.get(k) !== rb.get(k)))
  }, [shownA, shownB, a, b, t])

  useEffect(() => () => {
    inspectA.getState().set({ hovered: null, selected: null })
    inspectB.getState().set({ hovered: null, selected: null })
  }, [])

  const column = (doc: OpenDoc, picked: Picked | null, pinned: boolean, side: 'A' | 'B') => (
    <section className="flex min-w-0 flex-1 flex-col" aria-label={`${t('compare.inspect')} ${side}`}>
      <h3 className="border-b border-[var(--border)] px-3 py-2 text-xs font-medium"><span className="text-[var(--muted)]">{side} ·</span> <span className="truncate">{doc.name}</span></h3>
      {picked ? (
        <ObjectDetails doc={doc} picked={picked} pinned={pinned} differs={differs} compact />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center text-xs text-[var(--muted)]"><MousePointerClick size={22} />{t('objects.empty')}</div>
      )}
    </section>
  )

  return (
    <aside className="flex w-[34rem] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel)]" aria-label={t('compare.inspectPanel')}>
      <p className="border-b border-[var(--border)] px-3 py-2 text-xs text-[var(--muted)]">
        {differs ? (differs.size ? t('compare.inspectDiffers', { count: differs.size }) : t('compare.inspectSame')) : t('compare.inspectHint')}
      </p>
      <div className="flex min-h-0 flex-1 divide-x divide-[var(--border)] overflow-auto">
        {column(a, shownA, !!sa.selected, 'A')}
        {column(b, shownB, !!sb.selected, 'B')}
      </div>
    </aside>
  )
}

// ---------------------------------------------------------------------------------------

/** Параметр opaque подложит белый фон под прозрачный растр страницы для смешивания. */
const Canvas = memo(function Canvas({ doc, page, zoom, className, style, opaque }: { doc: OpenDoc; page: number; zoom: number; className?: string; style?: React.CSSProperties; opaque?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let cancelled = false
    renderPage(doc.id, doc.version, page, zoom * (window.devicePixelRatio || 1), true, (bmp) => {
      const el = ref.current
      if (cancelled || !el) return
      el.width = bmp.width
      el.height = bmp.height
      const ctx = el.getContext('2d')!
      if (opaque) {
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, el.width, el.height)
      }
      ctx.drawImage(bmp, 0, 0)
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version, page, zoom, opaque])
  return <canvas ref={ref} className={className} style={style} />
})

function MarkLayer({ marks, page, zoom, active }: { marks?: Marks; page: PageInfo; zoom: number; active: number | null }) {
  const setActive = useCompare((s) => s.setActive)
  return (
    <div className="absolute inset-0">
      {marks?.flatMap((m) =>
        m.boxes.map((bx, j) => (
          <button
            key={`${m.id}-${j}`}
            className={`mark mark-${m.kind} ${m.id === active ? 'mark-active' : ''}`}
            style={{ left: (bx[0] - page.x) * zoom - 2, top: (bx[1] - page.y) * zoom - 1, width: (bx[2] - bx[0]) * zoom + 4, height: (bx[3] - bx[1]) * zoom + 2 }}
            onClick={() => setActive(m.id)}
            aria-label={`#${m.id + 1}`}
            data-change={m.id}
          />
        )),
      )}
    </div>
  )
}

function Cell({ doc, page, zoom, marks, active, side, placeholder, width, inspect }: {
  doc: OpenDoc; page: number | null; zoom: number; marks?: Marks; active: number | null; side: 'a' | 'b'; placeholder: string; width: number; inspect?: CellInspect
}) {
  if (page === null) {
    return (
      <div className="flex shrink-0 flex-col gap-1" style={{ width: width * zoom }}>
        <span className="h-4 text-xs text-[var(--muted)]" />
        <div className="flex flex-1 items-center justify-center rounded border-2 border-dashed border-[var(--border)] text-sm text-[var(--muted)]" style={{ minHeight: 120 }}>{placeholder}</div>
      </div>
    )
  }
  const p = doc.info.pages[page]
  return (
    <div className="flex shrink-0 flex-col gap-1" data-side={side} data-page={page}>
      <span className="h-4 truncate text-xs text-[var(--muted)]">{side.toUpperCase()} · {p.label}</span>
      <div className="relative bg-white shadow-md ring-1 ring-black/10" style={{ width: p.width * zoom, height: p.height * zoom }}>
        <Canvas doc={doc} page={page} zoom={zoom} className="absolute inset-0 h-full w-full" />
        <MarkLayer marks={marks} page={p} zoom={zoom} active={active} />
        {inspect && <ObjectsLayer doc={doc} index={page} page={p} zoom={zoom} store={inspect.store} onPick={(picked) => pickCounterpart(picked, inspect)} />}
      </div>
    </div>
  )
}

function OverlayCell({ a, b, pa, pb, zoom, marksA, marksB, active, opacity, difference }: {
  a: OpenDoc; b: OpenDoc; pa: number | null; pb: number | null; zoom: number; marksA?: Marks; marksB?: Marks; active: number | null; opacity: number; difference: boolean
}) {
  const { t } = useTranslation()
  const pageA = pa !== null ? a.info.pages[pa] : null
  const pageB = pb !== null ? b.info.pages[pb] : null
  const base = pageB ?? pageA!
  const label = pa === null ? t('compare.pageInserted') : pb === null ? t('compare.pageDeleted') : `A · ${pageA!.label}  ↔  B · ${pageB!.label}`
  return (
    <div className="flex shrink-0 flex-col gap-1">
      <span className="h-4 text-xs text-[var(--muted)]">{label}</span>
      <div className="relative bg-white shadow-md ring-1 ring-black/10" style={{ width: base.width * zoom, height: base.height * zoom }}>
        {/* В режиме разности обе страницы непрозрачны. При вычитании белых фонов получается чёрный, который инвертируем в белый. Видны только различия. */}
        <div className="absolute inset-0 bg-white" style={difference ? { filter: 'invert(1)' } : undefined}>
          {pa !== null && <Canvas doc={a} page={pa} zoom={zoom} opaque={difference} className="absolute top-0 left-0" style={{ width: pageA!.width * zoom, height: pageA!.height * zoom, opacity: pb === null || difference ? 1 : 1 - opacity }} />}
          {pb !== null && (
            <Canvas doc={b} page={pb} zoom={zoom} opaque={difference} className="absolute top-0 left-0" style={{ width: pageB!.width * zoom, height: pageB!.height * zoom, opacity: pa === null || difference ? 1 : opacity, mixBlendMode: difference ? 'difference' : 'normal' }} />
          )}
        </div>
        {!difference && pageA && <MarkLayer marks={marksA?.filter((m) => m.kind === 'delete' || m.kind === 'replace' || m.kind === 'layout')} page={pageA} zoom={zoom} active={active} />}
        {!difference && pageB && <MarkLayer marks={marksB} page={pageB} zoom={zoom} active={active} />}
      </div>
    </div>
  )
}

/** Попиксельная тепловая карта пары страниц. Движок вычисляет её в разрешении экрана. */
function PixelCell({ a, b, pa, pb, zoom, threshold, marks, active }: {
  a: OpenDoc; b: OpenDoc; pa: number | null; pb: number | null; zoom: number; threshold: number; marks?: Marks; active: number | null
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLCanvasElement>(null)
  const regions = useCompare((s) => s.regions)
  const [stats, setStats] = useState<{ ratio: number; mismatch: boolean } | null>(null)
  const pageA = pa !== null ? a.info.pages[pa] : null
  const pageB = pb !== null ? b.info.pages[pb] : null
  const width = Math.max(pageA?.width ?? 0, pageB?.width ?? 0)
  const height = Math.max(pageA?.height ?? 0, pageB?.height ?? 0)

  useEffect(() => {
    if (pa === null || pb === null) return
    let cancelled = false
    // Ограничиваем разрешение, поскольку сравнение обходит каждый пиксель, а экрану больше не нужно.
    const scale = Math.min(zoom * (window.devicePixelRatio || 1), 2)
    const id = setTimeout(() => {
      engine()
        .pixelCompare(a.id, pa, b.id, pb, scale, threshold, regions)
        .then((r) => {
          const el = ref.current
          if (cancelled || !el) return r.bitmap.close()
          el.width = r.width
          el.height = r.height
          el.getContext('2d')!.drawImage(r.bitmap, 0, 0)
          r.bitmap.close()
          setStats({ ratio: r.changedRatio, mismatch: r.sizeMismatch })
        }, () => {})
    }, 120) // Ждём окончания перемещения ползунка.
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [a.id, a.version, b.id, b.version, pa, pb, zoom, threshold, regions])

  if (pa === null || pb === null) {
    return (
      <div className="flex shrink-0 flex-col gap-1">
        <span className="h-4 text-xs text-[var(--muted)]">{pa === null ? t('compare.pageInserted') : t('compare.pageDeleted')}</span>
        <div className="relative bg-white shadow-md ring-1 ring-black/10" style={{ width: width * zoom, height: height * zoom }}>
          <Canvas doc={pa === null ? b : a} page={(pa ?? pb)!} zoom={zoom} className="absolute inset-0 h-full w-full opacity-40" />
        </div>
      </div>
    )
  }
  const pct = stats ? stats.ratio * 100 : null
  return (
    <div className="flex shrink-0 flex-col gap-1">
      <span className="h-4 text-xs text-[var(--muted)]" data-testid="pixel-stats">
        A · {pageA!.label} ↔ B · {pageB!.label}
        {pct !== null && ` — ${t('compare.pxChanged', { pct: pct === 0 ? '0' : pct < 0.01 ? '<0.01' : pct.toFixed(2) })}`}
        {stats?.mismatch && ` · ${t('compare.pxSizeMismatch')}`}
      </span>
      <div className="relative bg-white shadow-md ring-1 ring-black/10" style={{ width: width * zoom, height: height * zoom }}>
        <canvas ref={ref} className="absolute inset-0 h-full w-full" data-testid="pixel-canvas" />
        {pageB && <MarkLayer marks={marks?.filter((m) => m.kind === 'visual')} page={pageB} zoom={zoom} active={active} />}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------

function ChangesPanel({ a, b }: { a: OpenDoc; b: OpenDoc }) {
  const { t } = useTranslation()
  const c = useCompare()
  const result = c.result!
  const listRef = useRef<HTMLUListElement>(null)
  const counts = useMemo(() => {
    const m = new Map<ChangeKind, number>()
    for (const ch of result.changes) m.set(ch.kind, (m.get(ch.kind) ?? 0) + 1)
    return m
  }, [result])
  const visible = result.changes.filter((ch) => c.kinds.includes(ch.kind))

  useEffect(() => {
    listRef.current?.querySelector(`[data-id="${c.active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [c.active])

  const where = (ch: Change) => {
    const pa = ch.a.map((s) => a.info.pages[s.page]?.label).join(', ')
    const pb = ch.b.map((s) => b.info.pages[s.page]?.label).join(', ')
    return `${pa || '—'} → ${pb || '—'}`
  }

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel)]" aria-label={t('compare.changes')}>
      <div className="border-b border-[var(--border)] p-3">
        <div className="flex items-center justify-between">
          <h2 className="font-medium">{t('compare.changes')} <span className="text-[var(--muted)]">{result.changes.length}</span></h2>
          <div className="flex">
            <button className="icon-btn" onClick={() => c.step(-1)} title={`${t('compare.prev')} (Shift+N)`} aria-label={t('compare.prev')} disabled={!visible.length}><ChevronUp size={18} /></button>
            <button className="icon-btn" onClick={() => c.step(1)} title={`${t('compare.next')} (N)`} aria-label={t('compare.next')} disabled={!visible.length}><ChevronDown size={18} /></button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {ALL_KINDS.filter((k) => counts.get(k)).map((k) => (
            <button key={k} onClick={() => c.toggleKind(k)} aria-pressed={c.kinds.includes(k)} className={`chip chip-${k} ${c.kinds.includes(k) ? '' : 'opacity-40'}`}>
              {t(`compare.kind.${k}`)} {counts.get(k)}
            </button>
          ))}
        </div>
      </div>
      {result.changes.length === 0 ? (
        <p className="p-4 text-sm text-[var(--muted)]">{t('compare.noChanges')}</p>
      ) : (
        <ul ref={listRef} className="flex-1 overflow-auto text-sm">
          {visible.map((ch) => (
            <li key={ch.id} data-id={ch.id}>
              <button
                onClick={() => c.setActive(ch.id)}
                className={`w-full border-l-4 px-3 py-2 text-left hover:bg-[var(--hover)] border-kind-${ch.kind} ${ch.id === c.active ? 'bg-[var(--hover)]' : ''}`}
              >
                <span className="flex justify-between text-xs text-[var(--muted)]">
                  <span>{t(`compare.kind.${ch.kind}`)}</span>
                  <span>{t('compare.pages')} {where(ch)}</span>
                </span>
                <ChangeText change={ch} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}

const clip = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n)}…` : s)
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`

function ChangeText({ change: ch }: { change: Change }) {
  const { t } = useTranslation()
  switch (ch.kind) {
    case 'insert':
      return <span className="line-clamp-3"><ins className="diff-ins">{clip(ch.bText)}</ins></span>
    case 'delete':
      return <span className="line-clamp-3"><del className="diff-del">{clip(ch.aText)}</del></span>
    case 'replace':
      return (
        <span className="line-clamp-4">
          <del className="diff-del">{clip(ch.aText, 80)}</del> → <ins className="diff-ins">{clip(ch.bText, 80)}</ins>
        </span>
      )
    case 'format': {
      const f = ch.format ?? {}
      return (
        <span className="block">
          <span className="line-clamp-2">{clip(ch.bText, 80)}</span>
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--muted)]">
            {f.font && <span>{t('compare.font')}: {f.font[0]} → {f.font[1]}</span>}
            {f.size && <span>{t('compare.size')}: {f.size[0]} → {f.size[1]} pt</span>}
            {f.color && (
              <span className="flex items-center gap-1">
                {t('compare.color')}: <i className="swatch" style={{ background: hex(f.color[0]) }} /> → <i className="swatch" style={{ background: hex(f.color[1]) }} />
              </span>
            )}
          </span>
        </span>
      )
    }
    case 'layout':
      return (
        <span className="block">
          <span className="line-clamp-2">{clip(ch.bText, 80)}</span>
          <span className="block text-xs tabular-nums text-[var(--muted)]">{describeShift(ch.shift)}</span>
        </span>
      )
    case 'visual':
      return <span className="text-[var(--muted)]">{t('compare.visualChange')}</span>
  }
}
