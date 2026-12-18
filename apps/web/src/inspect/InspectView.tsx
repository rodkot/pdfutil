import { AlertTriangle, ChevronRight, Download, ExternalLink, Eye, Loader2 } from 'lucide-react'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { engine } from '../engine/client'
import { useDocuments, type OpenDoc } from '../store/documents'
import { saveBytes } from '../ui/files'
import { toolFilter } from '../ui/filter'
import { gotoPage } from '../viewer/navigation'
import type { DocInfo, FieldInfo, FontInfo, ImageInfo, ObjNode } from './inspect'
import { PdfaTab } from './PdfaTab'
import { PageObjectsTab } from './PageObjectsTab'
import type { ColourInventory, IccProfile } from '../engine/icc'
import { fontutilCanOpen, FONTUTIL_URL, openInFontutil } from './fontutil'
import { usePrivacy } from '../store/privacy'

type Tab = 'page' | 'doc' | 'fonts' | 'fields' | 'images' | 'colour' | 'objects' | 'pdfa'

interface Overview {
  info: DocInfo
  fonts: FontInfo[]
  fields: FieldInfo[]
  images: ImageInfo[]
}

/** Нажатие на ссылку «obj N» задаёт начальную позицию просмотрщика объектов. */
type ObjTarget = { start: number | 'trailer'; path: (string | number)[] }

export function InspectView({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>('page')
  const [data, setData] = useState<{ key: string; value: Overview } | { key: string; error: string } | null>(null)
  const [target, setTarget] = useState<ObjTarget>({ start: 'trailer', path: [] })
  const key = `${doc.id}:${doc.version}`

  useEffect(() => {
    let cancelled = false
    engine()
      .inspect(doc.id)
      .then(
        (value) => !cancelled && setData({ key, value }),
        (e) => !cancelled && setData({ key, error: String(e?.message ?? e) }),
      )
    return () => {
      cancelled = true
    }
  }, [doc.id, key])

  const openObject = (ref: number) => {
    setTarget({ start: ref, path: [] })
    setTab('objects')
  }

  if (tab !== 'pdfa' && (!data || data.key !== key)) return <div className="flex h-full items-center justify-center"><Loader2 className="animate-spin text-[var(--muted)]" /></div>
  if (tab !== 'pdfa' && data && 'error' in data) return <p role="alert" className="m-6 rounded-md bg-red-500/10 p-3 text-sm text-red-600">{data.error}</p>
  const o = data && 'value' in data ? data.value : null
  const fontWarnings = o?.fonts.filter((f) => f.warnings.length).length ?? 0
  const tabs: { id: Tab; label: string; count?: number; warn?: number }[] = [
    { id: 'page', label: t('inspect.tabPage') },
    { id: 'pdfa', label: 'PDF/A' },
    { id: 'doc', label: t('inspect.tabDoc') },
    { id: 'fonts', label: t('inspect.tabFonts'), count: o?.fonts.length, warn: fontWarnings },
    { id: 'fields', label: t('inspect.tabFields'), count: o?.fields.length, warn: o?.fields.filter((f) => f.fontMissing).length },
    { id: 'images', label: t('inspect.tabImages'), count: o?.images.length },
    { id: 'colour', label: t('inspect.tabColour') },
    { id: 'objects', label: t('inspect.tabObjects') },
  ]

  return (
    <div className="flex h-full flex-col">
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-[var(--border)] bg-[var(--panel)] px-3">
        {tabs.map((x) => (
          <button
            key={x.id}
            role="tab"
            aria-selected={tab === x.id}
            onClick={() => setTab(x.id)}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap ${tab === x.id ? 'border-[var(--accent)] font-medium' : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'}`}
          >
            {x.label}
            {x.count !== undefined && <span className="rounded-full bg-[var(--hover)] px-1.5 text-xs">{x.count}</span>}
            {!!x.warn && <AlertTriangle size={13} className="text-amber-500" aria-label={t('inspect.warnings', { count: x.warn })} />}
          </button>
        ))}
      </div>
      {tab === 'page' && <div className="min-h-0 flex-1"><PageObjectsTab doc={doc} onObject={openObject} /></div>}
      <div className={`min-h-0 flex-1 overflow-auto ${tab === 'page' ? 'hidden' : ''}`}>
        {tab === 'pdfa' && <PdfaTab key={doc.id} doc={doc} />}
        {tab === 'doc' && o && <DocTab doc={doc} info={o.info} />}
        {tab === 'fonts' && o && <FontsTab doc={doc} fonts={o.fonts} onObject={openObject} />}
        {tab === 'fields' && o && <FieldsTab doc={doc} fields={o.fields} onObject={openObject} />}
        {tab === 'images' && o && <ImagesTab doc={doc} images={o.images} onObject={openObject} />}
        {tab === 'colour' && <ColourTab doc={doc} onObject={openObject} />}
        {tab === 'objects' && <ObjectsTab doc={doc} target={target} onNavigate={setTarget} />}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------
// Общие вспомогательные компоненты.

const pagesText = (doc: OpenDoc, pages: number[]) => {
  if (!pages.length) return '—'
  const labels = pages.slice(0, 12).map((p) => doc.info.pages[p]?.label ?? p + 1)
  return labels.join(', ') + (pages.length > 12 ? ` … (${pages.length})` : '')
}

const formatSize = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

function Ref({ n, onObject }: { n: number | null | undefined; onObject: (n: number) => void }) {
  if (n === null || n === undefined) return <span className="text-[var(--muted)]">—</span>
  return <button className="font-mono text-xs text-[var(--accent)] hover:underline" onClick={() => onObject(n)}>{n} 0 R</button>
}

function Badge({ children, tone = 'neutral', title }: { children: React.ReactNode; tone?: 'neutral' | 'ok' | 'warn' | 'bad'; title?: string }) {
  const tones = { neutral: 'bg-[var(--hover)]', ok: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400', warn: 'bg-amber-500/15 text-amber-700', bad: 'bg-red-500/15 text-red-600' }
  return <span title={title} className={`inline-block rounded px-1.5 py-px text-xs whitespace-nowrap ${tones[tone]}`}>{children}</span>
}

function Filter({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return <input className="input w-full max-w-xs py-1 text-sm" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
}

const Th = ({ children, className = '' }: { children?: React.ReactNode; className?: string }) => (
  <th className={`sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-left text-xs font-medium tracking-wide text-[var(--muted)] uppercase ${className}`}>{children}</th>
)
const Td = ({ children, className = '', ...rest }: React.TdHTMLAttributes<HTMLTableCellElement>) => <td className={`border-b border-[var(--border)] px-3 py-2 align-top ${className}`} {...rest}>{children}</td>

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
      <h3 className="mb-3 text-sm font-medium">{title}</h3>
      {children}
    </section>
  )
}

function KV({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([k, v]) => (
        <Fragment key={k}>
          <dt className="text-[var(--muted)]">{k}</dt>
          <dd className="min-w-0 break-words">{v === '' || v === undefined || v === null ? '—' : v}</dd>
        </Fragment>
      ))}
    </dl>
  )
}

// ---------------------------------------------------------------------------------------

function DocTab({ doc, info }: { doc: OpenDoc; info: DocInfo }) {
  const { t } = useTranslation()
  const yes = (b: boolean) => (b ? <Badge tone="ok">{t('inspect.yes')}</Badge> : <Badge>{t('inspect.no')}</Badge>)
  return (
    <div className="grid gap-4 p-4 lg:grid-cols-2">
      <Section title={t('inspect.general')}>
        <KV rows={[
          [t('inspect.version'), `PDF ${info.version}`],
          [t('info.pages'), info.pages.length],
          [t('inspect.objects'), info.objects],
          [t('info.encryption'), info.encryption === 'None' ? t('inspect.no') : info.encryption],
          [t('inspect.linearized'), yes(info.linearized)],
          [t('inspect.tagged'), yes(info.tagged)],
          [t('inspect.language'), info.language ?? ''],
          ['PDF/A', info.pdfa ? <Badge key="kv1" tone="ok">PDF/A-{info.pdfa}</Badge> : t('inspect.no')],
          ['XMP', yes(info.xmp)],
          [t('inspect.layout'), [info.pageLayout, info.pageMode].filter(Boolean).join(' · ')],
          [t('inspect.repaired'), info.repaired ? <Badge key="kv2" tone="warn">{t('inspect.repairedYes')}</Badge> : <Badge key="kv2b" tone="ok">{t('inspect.repairedNo')}</Badge>],
        ]} />
      </Section>
      <Section title={t('inspect.metadata')}>
        <KV rows={Object.entries(info.info).map(([k, v]) => [k, v] as [string, React.ReactNode])} />
      </Section>
      <Section title={t('inspect.permissions')}>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(info.permissions).map(([p, ok]) => (
            <Badge key={p} tone={ok ? 'ok' : 'bad'}>{ok ? '✓' : '✕'} {t(`inspect.perm.${p}`)}</Badge>
          ))}
        </div>
      </Section>
      <Section title={`${t('inspect.layers')} (${info.layers.length})`}>
        {info.layers.length ? (
          <ul className="space-y-1 text-sm">{info.layers.map((l, i) => <li key={i} className="flex justify-between gap-2"><span>{l.name}</span>{l.visible ? <Badge tone="ok">{t('inspect.visible')}</Badge> : <Badge>{t('inspect.hidden')}</Badge>}</li>)}</ul>
        ) : <p className="text-sm text-[var(--muted)]">—</p>}
      </Section>
      <Section title={`${t('inspect.attachments')} (${info.attachments.length})`}>
        {info.attachments.length ? (
          <ul className="space-y-1.5 text-sm">
            {info.attachments.map((a) => (
              <li key={a.name} className="flex items-center gap-2">
                <span className="min-w-0 flex-1"><span className="block truncate">{a.name}</span>{a.description && <span className="block text-xs text-[var(--muted)]">{a.description}</span>}</span>
                <span className="text-xs text-[var(--muted)]">{formatSize(a.size)}</span>
                {a.ref !== null && (
                  <button className="icon-btn" aria-label={`${t('inspect.download')} ${a.name}`} onClick={async () => saveBytes(a.name, await engine().streamBytes(doc.id, a.ref!))}>
                    <Download size={15} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-[var(--muted)]">—</p>}
      </Section>
      <Section title={`JavaScript (${info.javascript.length})`}>
        {info.javascript.length ? (
          <div className="space-y-2">{info.javascript.map((j, i) => <div key={i}><div className="text-xs text-[var(--muted)]">{j.name}</div><pre className="code">{j.script}</pre></div>)}</div>
        ) : <p className="text-sm text-[var(--muted)]">{t('inspect.noScripts')}</p>}
      </Section>
      <div className="lg:col-span-2">
        <Section title={t('inspect.pagesTitle')}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><Th>#</Th><Th>{t('inspect.size')}</Th><Th>{t('inspect.rotation')}</Th><Th>CropBox</Th><Th>{t('inspect.annotations')}</Th><Th /></tr></thead>
              <tbody>
                {info.pages.map((p) => (
                  <tr key={p.index}>
                    <Td>{p.label}</Td>
                    <Td className="whitespace-nowrap">{p.widthMm} × {p.heightMm} mm <span className="text-[var(--muted)]">{paperName(p.widthMm, p.heightMm)}</span></Td>
                    <Td>{p.rotation}°</Td>
                    <Td>{p.cropped ? <Badge tone="warn">{t('inspect.cropped')}</Badge> : '—'}</Td>
                    <Td>{Object.entries(p.annotations).map(([k, n]) => `${k} ×${n}`).join(', ') || '—'}</Td>
                    <Td><button className="icon-btn" aria-label={t('inspect.showPage')} title={t('inspect.showPage')} onClick={() => show(p.index)}><Eye size={15} /></button></Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </div>
    </div>
  )
}

const PAPERS: [string, number, number][] = [['A3', 297, 420], ['A4', 210, 297], ['A5', 148, 210], ['Letter', 215.9, 279.4], ['Legal', 215.9, 355.6]]
function paperName(w: number, h: number) {
  const [a, b] = [Math.min(w, h), Math.max(w, h)]
  const hit = PAPERS.find(([, pw, ph]) => Math.abs(pw - a) < 2 && Math.abs(ph - b) < 2)
  return hit ? `${hit[0]}${w > h ? ' ↔' : ''}` : ''
}

function show(page: number, box?: [number, number, number, number]) {
  useDocuments.getState().setMode('view')
  gotoPage({ page, y: box?.[1], flash: box })
}

// ---------------------------------------------------------------------------------------

function FontsTab({ doc, fonts, onObject }: { doc: OpenDoc; fonts: FontInfo[]; onObject: (n: number) => void }) {
  const { t } = useTranslation()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const shown = fonts.filter((f) => toolFilter(f.name, q, [f.type, f.encoding, f.program ?? '']) > 0)
  const embedded = fonts.filter((f) => f.embedded).length

  return (
    <div className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Filter value={q} onChange={setQ} placeholder={t('inspect.filterFonts')} />
        <span className="text-sm text-[var(--muted)]">{t('inspect.fontsSummary', { embedded, total: fonts.length })}</span>
      </div>
      {!fonts.length ? <p className="text-sm text-[var(--muted)]">{t('inspect.noFonts')}</p> : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--panel)]">
          <table className="w-full text-sm">
            <thead><tr><Th /><Th>{t('inspect.font')}</Th><Th>{t('inspect.type')}</Th><Th>{t('inspect.embedding')}</Th><Th>{t('inspect.encoding')}</Th><Th>ToUnicode</Th><Th>{t('inspect.usedOn')}</Th><Th /></tr></thead>
            <tbody>
              {shown.map((f) => {
                const id = `${f.ref ?? f.name}`
                const expanded = open === id
                return (
                  <Fragment key={id}>
                    <tr className="cursor-pointer hover:bg-[var(--hover)]" onClick={() => setOpen(expanded ? null : id)} aria-expanded={expanded}>
                      <Td><ChevronRight size={14} className={`transition-transform ${expanded ? 'rotate-90' : ''}`} /></Td>
                      <Td>
                        <span className="font-medium">{f.baseName}</span>{' '}
                        {f.subset && <Badge title={f.name}>{t('inspect.subset')}</Badge>}{' '}
                        {f.warnings.map((w) => <Badge key={w} tone="warn" title={t(`inspect.fontWarn.${w}_hint`)}>⚠ {t(`inspect.fontWarn.${w}`)}</Badge>)}
                      </Td>
                      <Td className="whitespace-nowrap">{f.type}</Td>
                      <Td className="whitespace-nowrap">
                        {f.embedded ? <Badge tone="ok">✓ {f.program}</Badge> : f.standard14 ? <Badge title={t('inspect.standard14_hint')}>{t('inspect.standard14')}</Badge> : <Badge tone="bad">✕ {t('inspect.notEmbedded')}</Badge>}
                        {f.programSize ? <span className="ml-1 text-xs text-[var(--muted)]">{formatSize(f.programSize)}</span> : null}
                      </Td>
                      <Td>{f.encoding}</Td>
                      <Td>{f.toUnicode ? '✓' : '—'}</Td>
                      <Td>{pagesText(doc, f.pages)}{f.forms && <> <Badge>{t('inspect.inForms')}</Badge></>}</Td>
                      <Td onClick={(e) => e.stopPropagation()}>
                        {f.programRef !== undefined && (
                          <button className="icon-btn" title={t('inspect.downloadFont')} aria-label={`${t('inspect.downloadFont')} ${f.baseName}`}
                            onClick={async () => {
                              const { data, ext } = await engine().fontProgram(doc.id, f.programRef!)
                              saveBytes(`${f.baseName}.${ext}`, data, 'font/' + (ext === 'otf' ? 'otf' : 'ttf'))
                            }}>
                            <Download size={15} />
                          </button>
                        )}
                        {FONTUTIL_URL && f.programRef !== undefined && <FontutilButton doc={doc} font={f} />}
                      </Td>
                    </tr>
                    {expanded && (
                      <tr><td colSpan={8} className="border-b border-[var(--border)] bg-[var(--bg)] px-10 py-3">
                        <KV rows={[
                          [t('inspect.fullName'), <span key="kv3" className="font-mono text-xs">{f.name}</span>],
                          [t('inspect.object'), <Ref key="kv4" n={f.ref} onObject={onObject} />],
                          [t('inspect.program'), f.programRef !== undefined ? <Ref key="kv5" n={f.programRef} onObject={onObject} /> : '—'],
                          ['CIDSystemInfo', f.cidSystemInfo ?? ''],
                          [t('inspect.flags'), f.flags.join(', ')],
                          ...f.warnings.map((w) => [t(`inspect.fontWarn.${w}`), t(`inspect.fontWarn.${w}_hint`)] as [string, string]),
                        ]} />
                      </td></tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------

function FieldsTab({ doc, fields, onObject }: { doc: OpenDoc; fields: FieldInfo[]; onObject: (n: number) => void }) {
  const { t } = useTranslation()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const shown = useMemo(() => fields.filter((f) => toolFilter(f.name, q, [f.value, t(`inspect.kind.${f.kind}`)]) > 0), [fields, q, t])

  if (!fields.length) return <p className="p-4 text-sm text-[var(--muted)]">{t('inspect.noFields')}</p>
  return (
    <div className="p-4">
      <div className="mb-3"><Filter value={q} onChange={setQ} placeholder={t('inspect.filterFields')} /></div>
      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--panel)]">
        <table className="w-full text-sm">
          <thead><tr><Th /><Th>{t('inspect.fieldName')}</Th><Th>{t('inspect.type')}</Th><Th>{t('inspect.value')}</Th><Th>{t('inspect.textStyle')}</Th><Th>{t('inspect.flags')}</Th><Th>{t('inspect.page')}</Th><Th /></tr></thead>
          <tbody>
            {shown.map((f) => {
              const id = `${f.ref ?? f.name}`
              const expanded = open === id
              const w = f.widgets[0]
              return (
                <Fragment key={id}>
                  <tr className="cursor-pointer hover:bg-[var(--hover)]" onClick={() => setOpen(expanded ? null : id)} aria-expanded={expanded}>
                    <Td><ChevronRight size={14} className={`transition-transform ${expanded ? 'rotate-90' : ''}`} /></Td>
                    <Td className="font-medium">{f.name}</Td>
                    <Td className="whitespace-nowrap">{t(`inspect.kind.${f.kind}`)}</Td>
                    <Td className="max-w-56 truncate">{f.value || <span className="text-[var(--muted)]">—</span>}</Td>
                    <Td className="whitespace-nowrap"><FieldFont f={f} /></Td>
                    <Td><div className="flex flex-wrap gap-1">{f.flags.map((fl) => <Badge key={fl}>{t(`inspect.flag.${fl}`, { defaultValue: fl })}</Badge>)}{f.maxLen !== undefined && <Badge>max {f.maxLen}</Badge>}</div></Td>
                    <Td>{pagesText(doc, [...new Set(f.widgets.map((x) => x.page))])}</Td>
                    <Td onClick={(e) => e.stopPropagation()}>
                      {w && <button className="icon-btn" title={t('inspect.showOnPage')} aria-label={`${t('inspect.showOnPage')} ${f.name}`} onClick={() => show(w.page, w.box)}><Eye size={15} /></button>}
                    </Td>
                  </tr>
                  {expanded && (
                    <tr><td colSpan={8} className="border-b border-[var(--border)] bg-[var(--bg)] px-10 py-3">
                      <KV rows={[
                        [t('inspect.tooltip'), f.tooltip ?? ''],
                        [t('inspect.defaultValue'), f.defaultValue],
                        [t('inspect.align'), t(`inspect.alignment.${f.align}`)],
                        [t('inspect.textStyle'), <FieldFont key="kv6" f={f} long />],
                        [t('inspect.appearanceFonts'), f.appearanceFonts.join(', ')],
                        ['Ff', <span key="kv7" className="font-mono text-xs">{f.flagsRaw}</span>],
                        ...(f.options ? [[t('inspect.options'), f.options.map((o) => (o.value !== o.label ? `${o.label} (${o.value})` : o.label)).join(', ')] as [string, string]] : []),
                        ...(f.exportName ? [[t('inspect.exportName'), f.exportName] as [string, string]] : []),
                        [t('inspect.object'), <Ref key="kv8" n={f.ref} onObject={onObject} />],
                        [t('inspect.widgets'), (
                          <ul key="kv-widgets" className="space-y-0.5">
                            {f.widgets.map((x, i) => (
                              <li key={i} className="flex items-center gap-2">
                                <span>{t('inspect.page')} {doc.info.pages[x.page]?.label}</span>
                                <span className="font-mono text-xs text-[var(--muted)]">[{x.box.map((v) => Math.round(v)).join(' ')}]</span>
                                {x.state && <Badge>{x.state}</Badge>}
                                <Ref n={x.ref} onObject={onObject} />
                                <button className="icon-btn" aria-label={t('inspect.showOnPage')} onClick={() => show(x.page, x.box)}><Eye size={14} /></button>
                              </li>
                            ))}
                          </ul>
                        )],
                        ...f.actions.map((a) => [`JS · ${t(`inspect.event.${a.event}`, { defaultValue: a.event })}`, <pre key={a.event} className="code">{a.script}</pre>] as [string, React.ReactNode]),
                      ]} />
                    </td></tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function FieldFont({ f, long }: { f: FieldInfo; long?: boolean }) {
  const { t } = useTranslation()
  if (!f.font) return <span className="text-[var(--muted)]">—</span>
  const { resource, baseFont, size, color } = f.font
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span>{baseFont ?? `/${resource}`}</span>
      {long && baseFont && <span className="font-mono text-xs text-[var(--muted)]">/{resource}</span>}
      <span className="text-[var(--muted)]">{size === 0 ? t('inspect.autoSize') : `${size} pt`}</span>
      {color && <i className="swatch" style={{ background: color }} title={color} />}
      {f.fontMissing && <Badge tone="warn" title={t('inspect.fontMissing_hint')}>⚠ {t('inspect.fontMissing')}</Badge>}
    </span>
  )
}

// ---------------------------------------------------------------------------------------

function ImagesTab({ doc, images, onObject }: { doc: OpenDoc; images: ImageInfo[]; onObject: (n: number) => void }) {
  const { t } = useTranslation()
  if (!images.length) return <p className="p-4 text-sm text-[var(--muted)]">{t('inspect.noImages')}</p>
  return (
    <div className="p-4">
      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--panel)]">
        <table className="w-full text-sm">
          <thead><tr><Th>{t('inspect.pixels')}</Th><Th>{t('inspect.colorSpace')}</Th><Th>{t('inspect.bits')}</Th><Th>{t('inspect.compression')}</Th><Th>{t('inspect.bytes')}</Th><Th>{t('inspect.masks')}</Th><Th>{t('inspect.usedOn')}</Th><Th>{t('inspect.object')}</Th></tr></thead>
          <tbody>
            {images.map((im, i) => (
              <tr key={im.ref ?? i}>
                <Td className="whitespace-nowrap">{im.width} × {im.height}</Td>
                <Td>{im.colorSpace}</Td>
                <Td>{im.bitsPerComponent}</Td>
                <Td>{im.filters.join(', ') || '—'}</Td>
                <Td className="whitespace-nowrap">{formatSize(im.size)}</Td>
                <Td>{[im.mask && 'Mask', im.softMask && 'SMask'].filter(Boolean).join(', ') || '—'}</Td>
                <Td>{pagesText(doc, im.pages)}</Td>
                <Td><Ref n={im.ref} onObject={onObject} /></Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------

function ObjectsTab({ doc, target, onNavigate }: { doc: OpenDoc; target: ObjTarget; onNavigate: (t: ObjTarget) => void }) {
  const { t } = useTranslation()
  const [node, setNode] = useState<ObjNode | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<ObjTarget[]>([])
  const [jump, setJump] = useState('')

  useEffect(() => {
    let cancelled = false
    engine()
      .inspectObject(doc.id, target.start, target.path)
      .then(
        (n) => {
          if (cancelled) return
          setNode(n)
          setError(null)
        },
        (e) => !cancelled && setError(String(e?.message ?? e)),
      )
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version, target])

  const go = (next: ObjTarget) => {
    setHistory((h) => [...h, target])
    onNavigate(next)
  }
  const crumbs: { label: string; target: ObjTarget }[] = [
    { label: target.start === 'trailer' ? 'trailer' : `${target.start} 0 R`, target: { start: target.start, path: [] } },
    ...target.path.map((k, i) => ({ label: typeof k === 'number' ? `[${k}]` : `/${k}`, target: { start: target.start, path: target.path.slice(0, i + 1) } })),
  ]

  return (
    <div className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button className="btn" disabled={!history.length} onClick={() => { onNavigate(history.at(-1)!); setHistory((h) => h.slice(0, -1)) }}>← {t('inspect.back')}</button>
        <button className="btn" onClick={() => go({ start: 'trailer', path: [] })}>trailer</button>
        <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); const n = parseInt(jump, 10); if (n > 0) go({ start: n, path: [] }) }}>
          <input className="input w-28 py-1 text-sm" inputMode="numeric" value={jump} onChange={(e) => setJump(e.target.value)} placeholder={t('inspect.objectNumber')} aria-label={t('inspect.objectNumber')} />
          <button className="btn" type="submit">{t('inspect.go')}</button>
        </form>
      </div>
      <nav aria-label="breadcrumbs" className="mb-3 flex flex-wrap items-center gap-1 font-mono text-sm">
        {crumbs.map((c, i) => (
          <Fragment key={i}>
            {i > 0 && <ChevronRight size={12} className="text-[var(--muted)]" />}
            <button className={i === crumbs.length - 1 ? 'font-semibold' : 'text-[var(--accent)] hover:underline'} onClick={() => go(c.target)}>{c.label}</button>
          </Fragment>
        ))}
      </nav>
      {error && <p role="alert" className="rounded-md bg-red-500/10 p-3 text-sm text-red-600">{error}</p>}
      {node && !error && (
        <div className="space-y-4">
          <div className="text-sm"><Badge>{node.kind}</Badge> <span className="font-mono">{node.summary}</span></div>
          {node.entries.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--panel)]">
              <table className="w-full font-mono text-sm">
                <tbody>
                  {node.entries.map((e) => (
                    <tr key={String(e.key)} className={e.expandable ? 'cursor-pointer hover:bg-[var(--hover)]' : ''}
                      onClick={() => e.expandable && go(e.ref !== undefined ? { start: e.ref, path: [] } : { start: target.start, path: [...target.path, e.key] })}>
                      <Td className="w-48 whitespace-nowrap text-[var(--accent)]">{typeof e.key === 'number' ? `[${e.key}]` : `/${e.key}`}</Td>
                      <Td className="break-all">{e.summary}</Td>
                      <Td className="w-8">{e.expandable && <ChevronRight size={14} className="text-[var(--muted)]" />}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {node.stream && (
            <Section title={t('inspect.stream')}>
              <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
                <span>{t('inspect.filters')}: {node.stream.filters.join(', ') || '—'}</span>
                <span>{t('inspect.stored')}: {formatSize(node.stream.rawLength)}</span>
                <span>{t('inspect.decoded')}: {formatSize(node.stream.length)}</span>
                {node.ref !== null && !target.path.length && (
                  <>
                    <button className="btn" onClick={async () => saveBytes(`object-${node.ref}.bin`, await engine().streamBytes(doc.id, node.ref!))}><Download size={14} /> {t('inspect.decoded')}</button>
                    <button className="btn" onClick={async () => saveBytes(`object-${node.ref}.raw`, await engine().streamBytes(doc.id, node.ref!, true))}><Download size={14} /> {t('inspect.raw')}</button>
                  </>
                )}
              </div>
              {node.stream.text !== null ? <pre className="code max-h-[50vh]">{node.stream.text}</pre> : <p className="text-sm text-[var(--muted)]">{t('inspect.binary')}</p>}
            </Section>
          )}
        </div>
      )}
    </div>
  )
}

/** Открывает встроенный шрифт в отдельном сервисе Fontutil после явного подтверждения. */
function FontutilButton({ doc, font }: { doc: OpenDoc; font: FontInfo }) {
  const { t } = useTranslation()
  const localOnly = usePrivacy((s) => s.localOnly)
  const setError = useDocuments((s) => s.setError)
  const host = new URL(FONTUTIL_URL).host
  const supported = font.program === 'TrueType' || font.program === 'OpenType'
  const title = localOnly ? t('privacy.blocked') : supported ? t('inspect.openFontutil', { host }) : t('inspect.fontutilUnsupported', { format: font.program })
  return (
    <button
      className="icon-btn disabled:opacity-40"
      disabled={localOnly || !supported}
      title={title}
      aria-label={`${t('inspect.openFontutil', { host })} ${font.baseName}`}
      onClick={() => {
        if (!confirm(t('inspect.fontutilConfirm', { font: font.baseName, host }))) return
        const bytes = engine().fontProgram(doc.id, font.programRef!)
        // Благодаря ToUnicode сервис Fontutil восстанавливает cmap, которую iText и OpenPDF убирают из
        // подмножеств CID-шрифтов.
        const unicode = font.ref !== null ? engine().fontGlyphUnicode(doc.id, font.ref) : Promise.resolve(null)
        const pending = Promise.all([bytes, unicode]).then(([{ data, ext }, glyphUnicode]) => {
          if (!fontutilCanOpen(ext)) throw new Error(t('inspect.fontutilUnsupported', { format: ext }))
          return { data, name: `${font.baseName}.${ext}`, glyphUnicode }
        })
        openInFontutil(pending).catch((e: Error) => {
          const m = e.message
          setError(m === 'popup' ? t('inspect.fontutilPopup') : m === 'timeout' ? t('inspect.fontutilTimeout', { host }) : m === 'localOnly' ? t('privacy.blocked') : m)
        })
      }}
    >
      <ExternalLink size={15} />
    </button>
  )
}

// ---------------------------------------------------------------------------------------

/** Управление цветом — профили ICC, условия вывода, плашечные цвета и пространства устройств. */
function ColourTab({ doc, onObject }: { doc: OpenDoc; onObject: (n: number) => void }) {
  const { t, i18n } = useTranslation()
  const [inv, setInv] = useState<ColourInventory | null>(null)
  useEffect(() => {
    let cancelled = false
    engine().colours(doc.id).then((c) => !cancelled && setInv(c), () => !cancelled && setInv({ profiles: [], outputIntents: [], spots: [], spaces: [] }))
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version])
  if (!inv) return <div className="flex h-full items-center justify-center"><Loader2 className="animate-spin text-[var(--muted)]" /></div>
  const xyz = (v?: [number, number, number]) => (v ? v.map((x) => x.toFixed(4)).join(', ') : '—')
  const profileRows = (p: IccProfile): [string, React.ReactNode][] => [
    [t('icc.class'), t(`icc.classes.${p.deviceClass}`, { defaultValue: p.deviceClass })],
    [t('icc.space'), `${p.colorSpace} → ${p.pcs}`],
    [t('icc.version'), `ICC ${p.version}`],
    [t('icc.intent'), p.renderingIntent],
    [t('icc.created'), p.created ? p.created.toLocaleDateString(i18n.language) : '—'],
    [t('icc.platform'), [p.platform, p.cmm && `CMM ${p.cmm}`, p.creator && `${t('icc.creator')} ${p.creator}`].filter(Boolean).join(' · ') || '—'],
    [t('icc.device'), [p.deviceManufacturer ?? p.manufacturer, p.deviceModel ?? p.model].filter(Boolean).join(' ') || '—'],
    [t('icc.whitePoint'), xyz(p.whitePoint)],
    ...(p.primaries ? [[t('icc.primaries'), `R ${xyz(p.primaries.r)} · G ${xyz(p.primaries.g)} · B ${xyz(p.primaries.b)}`] as [string, React.ReactNode]] : []),
    ...(p.trc ? [[t('icc.trc'), p.trc.join(' · ')] as [string, React.ReactNode]] : []),
    [t('icc.model'), p.lut ? t('icc.lut') : p.primaries ? t('icc.matrix') : '—'],
    [t('icc.copyright'), p.copyright || '—'],
    [t('icc.tags'), p.tags.join(' ')],
  ]
  return (
    <div className="space-y-6 p-4 text-sm" data-testid="colour-tab">
      <section>
        <h3 className="mb-2 font-medium">{t('icc.profiles')} <span className="text-[var(--muted)]">{inv.profiles.length}</span></h3>
        {!inv.profiles.length && <p className="text-[var(--muted)]">{t('icc.noProfiles')}</p>}
        <div className="space-y-3">
          {inv.profiles.map((u) => (
            <details key={u.ref} className="rounded-xl border border-[var(--border)] bg-[var(--panel)]" data-icc={u.ref} open={inv.profiles.length === 1}>
              <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2">
                <span className="font-medium">{u.profile?.description || t('icc.unnamed')}</span>
                {u.profile && <Badge>{u.profile.colorSpace} · {u.n} {t('icc.components')}</Badge>}
                {u.outputIntent && <Badge tone="ok">{t('icc.outputIntent')}</Badge>}
                {u.error && <Badge tone="bad">{u.error}</Badge>}
                <span className="ml-auto text-xs text-[var(--muted)]">{u.profile ? formatSize(u.profile.size) : ''}</span>
              </summary>
              <div className="border-t border-[var(--border)] p-3">
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  {u.profile && profileRows(u.profile).map(([k, v]) => (
                    <div key={k} className="contents"><dt className="text-[var(--muted)]">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>
                  ))}
                  <div className="contents"><dt className="text-[var(--muted)]">{t('icc.usage')}</dt><dd>{[
                    u.names.length && `${t('icc.resources')} ${u.names.join(', ')}`,
                    u.images && t('icc.images', { count: u.images }),
                    u.pages.length && `${t('inspect.usedOn')}: ${pagesText(doc, u.pages)}`,
                  ].filter(Boolean).join(' · ') || '—'}</dd></div>
                  <div className="contents"><dt className="text-[var(--muted)]">{t('icc.alternate')}</dt><dd>{u.alternate}</dd></div>
                  <div className="contents"><dt className="text-[var(--muted)]">{t('inspect.object')}</dt><dd><Ref n={u.ref} onObject={onObject} /></dd></div>
                </dl>
                {u.profile?.warning && <p className="mt-2 text-xs text-amber-700">{u.profile.warning}</p>}
                <button className="btn mt-2 border border-[var(--border)] text-xs" onClick={async () => saveBytes(`${(u.profile?.description || 'profile').replace(/[^\w\d.-]+/g, '_')}.icc`, await engine().iccProfile(doc.id, u.ref), 'application/vnd.iccprofile')}>
                  <Download size={13} /> {t('icc.download')}
                </button>
              </div>
            </details>
          ))}
        </div>
      </section>

      {inv.outputIntents.length > 0 && (
        <section>
          <h3 className="mb-2 font-medium">{t('icc.outputIntents')}</h3>
          <ul className="space-y-1">
            {inv.outputIntents.map((oi, i) => (
              <li key={i} className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-xs" data-output-intent={oi.subtype}>
                <span className="font-medium">{oi.subtype}</span> · {oi.identifier || '—'}{oi.info ? ` · ${oi.info}` : ''}{oi.condition ? ` · ${oi.condition}` : ''}{oi.registry ? ` · ${oi.registry}` : ''}
                {oi.profileRef !== null && <> · <Ref n={oi.profileRef} onObject={onObject} /></>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {inv.spots.length > 0 && (
        <section>
          <h3 className="mb-2 font-medium">{t('icc.spots')} <span className="text-[var(--muted)]">{inv.spots.length}</span></h3>
          <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--panel)]">
            <table className="w-full text-sm">
              <thead><tr><Th>{t('icc.spotName')}</Th><Th>{t('inspect.type')}</Th><Th>{t('icc.alternate')}</Th><Th>{t('inspect.usedOn')}</Th></tr></thead>
              <tbody>{inv.spots.map((s) => <tr key={s.kind + s.name}><Td>{s.name}</Td><Td>{s.kind}</Td><Td>{s.alternate}</Td><Td>{pagesText(doc, s.pages)}</Td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      <section>
        <h3 className="mb-2 font-medium">{t('icc.spaces')}</h3>
        {!inv.spaces.length ? <p className="text-[var(--muted)]">{t('icc.noSpaces')}</p> : (
          <ul className="flex flex-wrap gap-2 text-xs">
            {inv.spaces.map((s) => <li key={s.name} className="rounded-full border border-[var(--border)] px-2.5 py-0.5">{s.name} <span className="text-[var(--muted)]">· {pagesText(doc, s.pages)}</span></li>)}
          </ul>
        )}
        <p className="mt-2 text-xs text-[var(--muted)]">{t('icc.hint')}</p>
      </section>
    </div>
  )
}
