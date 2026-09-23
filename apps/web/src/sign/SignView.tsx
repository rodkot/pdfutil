import { BadgeCheck, ChevronRight, Download, FileCheck2, FileKey2, KeyRound, Loader2, PenTool, Plus, ShieldAlert, ShieldCheck, ShieldX, Trash2, Usb } from 'lucide-react'
import { assertNetworkAllowed, usePrivacy } from '../store/privacy'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { engine } from '../engine/client'
import type { Box, PageInfo } from '../engine/types'
import { useDocuments, type OpenDoc } from '../store/documents'
import { pickFiles, saveBytes } from '../ui/files'
import { Viewer } from '../viewer/Viewer'
import { gotoPage } from '../viewer/navigation'
import { buildCms, digestFor, verifySignature, type SignatureCheck } from './cms'
import { certInfo, loadPkcs12, WrongPassword, type CertInfo, type SigningIdentity } from './pkcs12'
import { useHandwriting } from './handwriting'
import { SignaturePad } from './SignaturePad'
import { embed, fillByteRange, locate, signedBytes, type SignatureOptions } from './prepare'
import { pluginCertificates, pluginSignHash, type PluginCertificate } from './cryptoPro'
import { gostDigest } from './gost'
import { cmsBytes, pemCms, signFileDetached, verifyCmsFile, type FileSignatureCheck } from './sig'
import { certificatesFromFile, trustedDers, useTrust } from './trust'
import type { ChainResult } from './chain'

/** Положение видимой подписи на странице. */
const usePlacement = create<{ drawing: boolean; page: number | null; rect: Box | null; set(p: Partial<{ drawing: boolean; page: number | null; rect: Box | null }>): void }>((set) => ({
  drawing: false,
  page: null,
  rect: null,
  set: (p) => set(p),
}))

/** Просит сервер передать запрос RFC 3161 службе меток времени. */
async function fetchTimestamp(req: Uint8Array): Promise<Uint8Array> {
  // Передаётся только хеш подписи, но локальный режим запрещает и этот запрос.
  assertNetworkAllowed()
  const r = await fetch('/api/tsa', { method: 'POST', body: req as BlobPart, headers: { 'Content-Type': 'application/timestamp-query' } })
  if (!r.ok) throw new Error(`TSA: ${r.status} ${(await r.json().catch(() => ({}))).detail ?? r.statusText}`)
  return new Uint8Array(await r.arrayBuffer())
}

/**
 * Источник подписи — загруженный файл ключа или сертификат КриптоПро CSP. Расширение подписывает хеш.
 */
type Signer = { kind: 'file'; id: SigningIdentity; info: CertInfo } | { kind: 'plugin'; cert: PluginCertificate; info: CertInfo }

/** Подготавливаем PDF в движке, затем формируем CMS через WebCrypto, gost.ts или расширение. */
async function signDocument(docId: string, signer: Signer, opts: SignatureOptions, timestamp: boolean): Promise<Uint8Array> {
  const prepared = await engine().prepareSignature(docId, opts)
  const p = locate(prepared)
  const range = fillByteRange(prepared, p)
  const covered = signedBytes(prepared, range)
  const cms = signer.kind === 'file'
    ? await buildCms(signer.id, await digestFor(signer.id, covered), timestamp ? fetchTimestamp : undefined)
    : await pluginSignHash(signer.cert, gostDigest(signer.cert.digestOid, covered))
  embed(prepared, p, cms)
  return prepared
}

/** Выбранный в форме подписант используется и для подписи файлов. Хранится только в памяти. */
const useSigner = create<{ signer: Signer | null; set(s: Signer | null): void }>((set) => ({ signer: null, set: (signer) => set({ signer }) }))

/** Служба меток времени RFC 3161 работает с SHA-256, для подписи ГОСТ она недоступна. */
const canTimestamp = (s: Signer | null) => !!s && s.kind === 'file' && !s.id.gost

export function SignView({ doc }: { doc: OpenDoc }) {
  const drawing = usePlacement((s) => s.drawing)
  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 bg-[var(--canvas)]">
        <Viewer doc={doc} overlay={(index, page, zoom) => <PlacementLayer index={index} page={page} zoom={zoom} active={drawing} />} />
      </div>
      <aside className="flex w-96 shrink-0 flex-col overflow-auto border-l border-[var(--border)] bg-[var(--panel)]" aria-label="signatures">
        <Signatures doc={doc} />
        <SignForm doc={doc} />
        <FileSignatures />
        <TrustStore />
      </aside>
    </div>
  )
}

// ---------------------------------------------------------------------------------------

function Signatures({ doc }: { doc: OpenDoc }) {
  const { t, i18n } = useTranslation()
  const [state, setState] = useState<{ checks: SignatureCheck[]; edited: boolean } | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const trusted = useTrust((s) => s.certs)

  useEffect(() => {
    let cancelled = false
    const anchors = trusted.map((c) => c.der)
    engine()
      .signatures(doc.id)
      .then(async ({ bytes, signatures, edited }) => {
        const checks = await Promise.all(signatures.map((s) => verifySignature(bytes, s, anchors)))
        if (!cancelled) setState({ checks, edited })
      })
      .catch(() => !cancelled && setState({ checks: [], edited: false }))
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version, trusted])

  const fmt = (d: Date | null) => (d ? d.toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }) : '—')
  const icon = (c: SignatureCheck) =>
    c.status === 'valid' ? <ShieldCheck size={18} className="text-emerald-600" /> : c.status === 'modified' ? <ShieldAlert size={18} className="text-amber-600" /> : <ShieldX size={18} className="text-red-600" />

  return (
    <section className="border-b border-[var(--border)] p-4">
      <h2 className="mb-2 font-medium">{t('sign.present')} {state && <span className="text-[var(--muted)]">{state.checks.length}</span>}</h2>
      {!state && <Loader2 size={16} className="animate-spin text-[var(--muted)]" />}
      {state && !state.checks.length && <p className="text-sm text-[var(--muted)]">{t('sign.none')}</p>}
      {state?.edited && state.checks.length > 0 && <p className="mb-2 text-xs text-[var(--muted)]">{t('sign.editedNote')}</p>}
      <ul className="space-y-2">
        {state?.checks.map((c) => (
          <li key={c.fieldName} className="rounded-lg border border-[var(--border)]" data-signature={c.fieldName} data-status={c.status}>
            <button className="flex w-full items-start gap-2 p-2.5 text-left" onClick={() => setOpen(open === c.fieldName ? null : c.fieldName)} aria-expanded={open === c.fieldName}>
              {icon(c)}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.signer?.commonName ?? c.fieldName}</span>
                <span className="block text-xs text-[var(--muted)]">{t(`sign.status.${c.status}`)}</span>
              </span>
              <ChevronRight size={16} className={`mt-0.5 shrink-0 text-[var(--muted)] transition-transform ${open === c.fieldName ? 'rotate-90' : ''}`} />
            </button>
            {open === c.fieldName && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-[var(--border)] p-2.5 text-xs">
                <dt className="text-[var(--muted)]">{t('sign.integrity')}</dt><dd>{c.intact ? t('sign.intactYes') : t('sign.intactNo')}</dd>
                <dt className="text-[var(--muted)]">{t('sign.coverage')}</dt><dd>{c.coversWholeFile ? t('sign.coverageFull') : t('sign.coveragePartial')}</dd>
                <dt className="text-[var(--muted)]">{t('sign.signedAt')}</dt><dd>{fmt(c.claimedTime)}</dd>
                <dt className="text-[var(--muted)]">{t('sign.timestamp')}</dt><dd>{c.timestamp ? <span className="inline-flex items-center gap-1"><BadgeCheck size={12} className="text-emerald-600" />{fmt(c.timestamp)}</span> : t('sign.noTimestamp')}</dd>
                {c.signer && <>
                  <dt className="text-[var(--muted)]">{t('sign.subject')}</dt><dd className="break-words">{c.signer.subject}</dd>
                  <dt className="text-[var(--muted)]">{t('sign.issuer')}</dt><dd className="break-words">{c.signer.issuer}</dd>
                  <dt className="text-[var(--muted)]">{t('sign.validity')}</dt><dd>{fmt(c.signer.notBefore)} — {fmt(c.signer.notAfter)}</dd>
                  <dt className="text-[var(--muted)]">{t('sign.algorithm')}</dt><dd>{c.algorithm || c.signer.keyAlgorithm} · {c.subFilter}</dd>
                </>}
                {c.reason && <><dt className="text-[var(--muted)]">{t('sign.reason')}</dt><dd>{c.reason}</dd></>}
                {c.location && <><dt className="text-[var(--muted)]">{t('sign.location')}</dt><dd>{c.location}</dd></>}
                {c.error && <><dt className="text-[var(--muted)]">{t('sign.error')}</dt><dd className="text-red-600">{c.error}</dd></>}
                <dt className="text-[var(--muted)]">{t('sign.trust.label')}</dt><dd><TrustLine trust={c.trust} /></dd>
                {c.page !== null && <dd className="col-span-2"><button className="text-[var(--accent)] hover:underline" onClick={() => gotoPage({ page: c.page! })}>{t('sign.showOnPage')}</button></dd>}
              </dl>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

// ---------------------------------------------------------------------------------------

function SignForm({ doc }: { doc: OpenDoc }) {
  const { t, i18n } = useTranslation()
  const openBytes = useDocuments((s) => s.openBytes)
  const setMode = useDocuments((s) => s.setMode)
  const placement = usePlacement()
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const signer = useSigner((s) => s.signer)
  const setSigner = useSigner((s) => s.set)
  const [source, setSource] = useState<'file' | 'plugin'>('file')
  const [visible, setVisible] = useState(true)
  const handwriting = useHandwriting((s) => s.value)
  const [useDrawing, setUseDrawing] = useState(false)
  const [pad, setPad] = useState(false)
  const [reason, setReason] = useState('')
  const [location, setLocation] = useState('')
  const [contact, setContact] = useState('')
  const localOnly = usePrivacy((p) => p.localOnly)
  const [timestamp, setTimestamp] = useState(!localOnly)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Ключ остаётся в памяти компонента и удаляется при выходе.
  useEffect(() => () => setSigner(null), [setSigner])
  useEffect(() => usePlacement.getState().set({ drawing: false, page: null, rect: null }), [doc.id])

  const unlock = async () => {
    if (!file) return
    setError(null)
    try {
      const id = loadPkcs12(new Uint8Array(await file.arrayBuffer()), password)
      setSigner({ kind: 'file', id, info: certInfo(id.certificates[0]) })
      setPassword('')
    } catch (e) {
      setError(e instanceof WrongPassword ? t('sign.wrongPassword') : (e as Error).message)
    }
  }

  const sign = async () => {
    if (!signer) return
    setBusy(true)
    setError(null)
    try {
      const { signatures } = await engine().signatures(doc.id)
      let n = signatures.length + 1
      while (signatures.some((s) => s.fieldName === `Signature${n}`)) n++
      const now = new Date()
      const lines = [signer.info.commonName, t('sign.signedLine', { date: now.toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' }) })]
      if (reason) lines.push(reason)
      if (location) lines.push(location)
      const opts: SignatureOptions = {
        fieldName: `Signature${n}`,
        name: signer.info.commonName,
        reason: reason || undefined,
        location: location || undefined,
        contactInfo: contact || undefined,
        date: now,
        ...(visible && placement.rect && placement.page !== null ? { page: placement.page, rect: placement.rect, appearance: lines, handwriting: useDrawing && handwriting ? handwriting : undefined } : {}),
      }
      const signed = await signDocument(doc.id, signer, opts, timestamp && !localOnly && canTimestamp(signer))
      await openBytes(doc.name.replace(/\.pdf$/i, '') + '-signed.pdf', signed)
      setMode('sign')
      placement.set({ drawing: false, page: null, rect: null })
    } catch (e) {
      const msg = (e as Error).message
      setError(msg === 'encrypted' ? t('sign.encrypted') : msg)
    } finally {
      setBusy(false)
    }
  }

  const expired = signer && (signer.info.notAfter < new Date() || signer.info.notBefore > new Date())
  const ready = signer && (!visible || placement.rect)

  return (
    <section className="space-y-3 p-4 text-sm">
      <h2 className="font-medium">{t('sign.title')}</h2>
      <p className="text-xs text-[var(--muted)]">{t('sign.privacy')}</p>

      {!signer ? (
        <div className="space-y-2">
          <div role="tablist" className="flex rounded-md border border-[var(--border)] p-0.5 text-xs">
            <button role="tab" aria-selected={source === 'file'} className={`btn flex-1 justify-center py-1 ${source === 'file' ? 'bg-[var(--hover)] font-medium' : ''}`} onClick={() => setSource('file')}><FileKey2 size={14} /> {t('sign.source.file')}</button>
            <button role="tab" aria-selected={source === 'plugin'} className={`btn flex-1 justify-center py-1 ${source === 'plugin' ? 'bg-[var(--hover)] font-medium' : ''}`} onClick={() => setSource('plugin')}><KeyRound size={14} /> {t('sign.source.plugin')}</button>
          </div>
          {source === 'plugin' && <PluginPicker onPick={(cert) => setSigner({ kind: 'plugin', cert, info: cert.info })} />}
          {source === 'file' && <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void unlock() }}>
          <button type="button" className="btn w-full justify-center border border-dashed border-[var(--border)] py-2" onClick={async () => { const [f] = await pickFiles({ accept: '.p12,.pfx,application/x-pkcs12' }); if (f) setFile(f) }}>
            <FileKey2 size={16} /> {file ? file.name : t('sign.chooseCert')}
          </button>
          {file && (
            <>
              <input type="password" className="input w-full" placeholder={t('sign.password')} aria-label={t('sign.password')} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
              <button className="btn-primary w-full" type="submit">{t('sign.unlock')}</button>
            </>
          )}
          </form>}
        </div>
      ) : (
        <div className="rounded-lg border border-[var(--border)] p-2.5" data-testid="certificate" data-signer={signer.kind}>
          <div className="font-medium">{signer.info.commonName}</div>
          <div className="text-xs text-[var(--muted)]">{signer.info.issuer} · {t('sign.until', { date: signer.info.notAfter.toLocaleDateString(i18n.language) })}</div>
          <div className="text-xs text-[var(--muted)]">{signer.info.keyAlgorithm}{signer.kind === 'plugin' ? ` · ${t('sign.source.plugin')}` : ''}</div>
          {expired && <div className="mt-1 text-xs text-red-600">{t('sign.expired')}</div>}
          <button className="mt-1 text-xs text-[var(--accent)] hover:underline" onClick={() => { setSigner(null); setFile(null) }}>{t('sign.otherCert')}</button>
        </div>
      )}

      {signer && (
        <>
          <fieldset className="space-y-1.5">
            <label className="flex items-center gap-2"><input type="radio" checked={visible} onChange={() => setVisible(true)} /> {t('sign.visible')}</label>
            {visible && (
              <div className="ml-6 space-y-1">
                <button className={`btn border border-[var(--border)] ${placement.drawing ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : ''}`} onClick={() => placement.set({ drawing: !placement.drawing })}>
                  <PenTool size={14} /> {placement.rect ? t('sign.redraw') : t('sign.draw')}
                </button>
                <p className="text-xs text-[var(--muted)]">{placement.rect ? t('sign.placed', { page: doc.info.pages[placement.page!]?.label }) : t('sign.drawHint')}</p>
                <label className="flex items-center gap-2 pt-1">
                  <input type="checkbox" checked={useDrawing && !!handwriting} onChange={(e) => (e.target.checked && !handwriting ? setPad(true) : setUseDrawing(e.target.checked))} />
                  {t('sign.withDrawing')}
                  {handwriting && <button className="text-xs text-[var(--accent)] underline" onClick={() => setPad(true)}>{t('sign.redrawSignature')}</button>}
                </label>
                {pad && <SignaturePad onCancel={() => setPad(false)} onDone={() => { setPad(false); setUseDrawing(true) }} />}
              </div>
            )}
            <label className="flex items-center gap-2"><input type="radio" checked={!visible} onChange={() => setVisible(false)} /> {t('sign.invisible')}</label>
          </fieldset>
          <input className="input w-full" placeholder={t('sign.reason')} aria-label={t('sign.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
          <input className="input w-full" placeholder={t('sign.location')} aria-label={t('sign.location')} value={location} onChange={(e) => setLocation(e.target.value)} />
          <input className="input w-full" placeholder={t('sign.contact')} aria-label={t('sign.contact')} value={contact} onChange={(e) => setContact(e.target.value)} />
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={timestamp && !localOnly && canTimestamp(signer)} disabled={localOnly || !canTimestamp(signer)} onChange={(e) => setTimestamp(e.target.checked)} /> <span>{t('sign.timestampOpt')}<span className="block text-xs text-[var(--muted)]">{canTimestamp(signer) ? t('sign.timestampHint') : t('sign.timestampGost')}</span></span></label>
          <button className="btn-primary flex w-full items-center justify-center gap-2 disabled:opacity-40" disabled={!ready || busy} onClick={() => void sign()}>
            {busy && <Loader2 size={15} className="animate-spin" />} {t('sign.sign')}
          </button>
        </>
      )}
      {error && <p role="alert" className="rounded-md bg-red-500/10 p-2 text-xs text-red-600">{error}</p>}
    </section>
  )
}

/** Для видимой подписи выделите прямоугольник на странице. */
function PlacementLayer({ index, page, zoom, active }: { index: number; page: PageInfo; zoom: number; active: boolean }) {
  const { rect, page: placedPage, set } = usePlacement()
  const ref = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<{ a: [number, number]; b: [number, number] } | null>(null)
  const toPage = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / zoom + page.x, (e.clientY - r.top) / zoom + page.y]
  }
  const norm = (a: [number, number], b: [number, number]): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
  const px = (b: Box) => ({ left: (b[0] - page.x) * zoom, top: (b[1] - page.y) * zoom, width: (b[2] - b[0]) * zoom, height: (b[3] - b[1]) * zoom })
  const shown = draft ? norm(draft.a, draft.b) : placedPage === index ? rect : null
  return (
    <div
      ref={ref}
      className="absolute inset-0"
      style={{ pointerEvents: active ? 'auto' : 'none', cursor: active ? 'crosshair' : undefined }}
      data-testid={`sign-layer-${index}`}
      onPointerDown={(e) => {
        ;(e.target as Element).setPointerCapture(e.pointerId)
        const p = toPage(e)
        setDraft({ a: p, b: p })
      }}
      onPointerMove={(e) => draft && setDraft({ ...draft, b: toPage(e) })}
      onPointerUp={(e) => {
        if (!draft) return
        let r = norm(draft.a, toPage(e))
        setDraft(null)
        if (r[2] - r[0] < 20 || r[3] - r[1] < 10) r = [r[0], r[1], r[0] + 180, r[1] + 60] // Щелчок задаёт стандартный размер.
        set({ rect: r, page: index, drawing: false })
      }}
    >
      {shown && <div className="absolute rounded border-2 border-dashed border-[var(--accent)] bg-[var(--accent)]/10" style={px(shown)} data-testid="signature-placement" />}
    </div>
  )
}

// ---------------------------------------------------------------------------------------

/** Краткий результат проверки цепочки — доверенный корень или причина остановки. */
function TrustLine({ trust }: { trust: ChainResult | null }) {
  const { t } = useTranslation()
  if (!trust) return <span className="text-[var(--muted)]">—</span>
  const tone = trust.status === 'trusted' ? 'text-emerald-600' : trust.status === 'untrusted' ? 'text-amber-600' : 'text-red-600'
  return (
    <span data-trust={trust.status}>
      <span className={tone}>{t(`sign.trust.${trust.status}`)}</span>
      {trust.anchor && <span className="text-[var(--muted)]"> · {trust.anchor.commonName}</span>}
      {trust.problems.length > 0 && <span className="block text-[var(--muted)]">{trust.problems.map((p) => t(`sign.trust.problem.${p}`)).join('; ')}</span>}
      {trust.path.length > 1 && <span className="block text-[var(--muted)]">{trust.path.map((c) => c.commonName).join(' → ')}</span>}
    </span>
  )
}

/** Доверенные корневые и промежуточные сертификаты пользователя хранятся на устройстве. */
function TrustStore() {
  const { t, i18n } = useTranslation()
  const { certs, add, remove } = useTrust()
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  return (
    <section className="border-t border-[var(--border)] p-4 text-sm" data-testid="trust-store">
      <button className="flex w-full items-center gap-2 text-left font-medium" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronRight size={16} className={`shrink-0 text-[var(--muted)] transition-transform ${open ? 'rotate-90' : ''}`} />
        {t('sign.trust.store')} <span className="text-[var(--muted)]">{certs.length}</span>
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-[var(--muted)]">{t('sign.trust.storeHint')}</p>
          <button className="btn border border-[var(--border)]" onClick={async () => {
            const files = await pickFiles({ accept: '.cer,.crt,.pem,.der,.p7b,.p7c,application/x-x509-ca-cert,application/pkix-cert', multiple: true })
            let found = 0
            let added = 0
            for (const f of files) {
              const ders = certificatesFromFile(new Uint8Array(await f.arrayBuffer()))
              found += ders.length
              added += add(ders)
            }
            setMessage(found ? t('sign.trust.added', { count: added }) : t('sign.trust.noneFound'))
          }}>
            <Plus size={14} /> {t('sign.trust.add')}
          </button>
          {message && <p className="text-xs text-[var(--muted)]" role="status">{message}</p>}
          <ul className="space-y-1">
            {certs.map((c, i) => (
              <li key={i} className="flex items-start gap-2 rounded-md border border-[var(--border)] p-2 text-xs" data-trusted-cert={c.info.commonName}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.info.commonName}</span>
                  <span className="block truncate text-[var(--muted)]">{c.info.issuer} · {t('sign.until', { date: c.info.notAfter.toLocaleDateString(i18n.language) })}</span>
                </span>
                <button className="icon-btn" onClick={() => remove(i)} aria-label={`${t('sign.trust.remove')} ${c.info.commonName}`}><Trash2 size={13} /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/** Сертификаты КриптоПро CSP, доступные через расширение браузера. */
function PluginPicker({ onPick }: { onPick: (c: PluginCertificate) => void }) {
  const { t, i18n } = useTranslation()
  const [list, setList] = useState<PluginCertificate[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = async () => {
    setBusy(true)
    setError(null)
    try {
      const certs = await pluginCertificates()
      setList(certs)
      if (!certs.length) setError(t('sign.plugin.noCerts'))
    } catch (e) {
      setError(t('sign.plugin.unavailable', { error: (e as Error).message }))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      <p className="text-xs text-[var(--muted)]">{t('sign.plugin.hint')}</p>
      <button className="btn w-full justify-center border border-[var(--border)]" onClick={() => void load()} disabled={busy}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Usb size={14} />} {t('sign.plugin.find')}
      </button>
      {list && list.length > 0 && (
        <ul className="space-y-1" aria-label={t('sign.plugin.certs')}>
          {list.map((c) => (
            <li key={c.thumbprint}>
              <button className="w-full rounded-md border border-[var(--border)] p-2 text-left text-xs hover:border-[var(--accent)]" onClick={() => onPick(c)}>
                <span className="block font-medium">{c.info.commonName}</span>
                <span className="block text-[var(--muted)]">{c.info.issuer} · {t('sign.until', { date: c.info.notAfter.toLocaleDateString(i18n.language) })} · {c.info.keyAlgorithm}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="rounded-md bg-red-500/10 p-2 text-xs text-red-600">{error}</p>}
    </div>
  )
}

/** Проверка и создание отсоединённых подписей CMS для любых файлов (.sig). */
function FileSignatures() {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<{ name: string; check: FileSignatureCheck } | null>(null)
  /** Отсоединённая подпись в ожидании исходного файла. */
  const [pending, setPending] = useState<{ name: string; sig: Uint8Array } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const signer = useSigner((s) => s.signer)
  const fmt = (d: Date | null) => (d ? d.toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }) : '—')

  const check = async (name: string, sig: Uint8Array, data: Uint8Array | null) => {
    setBusy(true)
    try {
      const check = await verifyCmsFile(sig, data, trustedDers())
      if (!check.attached && !data) {
        setPending({ name, sig })
        setResult(null)
      } else {
        setPending(null)
        setResult({ name, check })
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  /** Файл .sig отдельно либо вместе с подписанным файлом в любом порядке. */
  const verify = async () => {
    setError(null)
    const files = await pickFiles({ multiple: true })
    if (!files.length) return
    const loaded = await Promise.all(files.map(async (f) => ({ f, bytes: new Uint8Array(await f.arrayBuffer()) })))
    const isCms = (b: Uint8Array) => {
      try {
        cmsBytes(b)
        return true
      } catch {
        return false
      }
    }
    const sigEntry = loaded.find((x) => /\.(sig|p7s|p7m|sgn)$/i.test(x.f.name) && isCms(x.bytes)) ?? loaded.find((x) => isCms(x.bytes))
    if (!sigEntry) return setError(t('sign.files.noSig'))
    const dataEntry = loaded.find((x) => x !== sigEntry)
    await check(sigEntry.f.name, sigEntry.bytes, dataEntry?.bytes ?? null)
  }

  const pickData = async () => {
    if (!pending) return
    const [f] = await pickFiles({})
    if (f) await check(pending.name, pending.sig, new Uint8Array(await f.arrayBuffer()))
  }

  const sign = async (asText: boolean) => {
    if (!signer) return
    setError(null)
    const [file] = await pickFiles({})
    if (!file) return
    setBusy(true)
    try {
      const data = new Uint8Array(await file.arrayBuffer())
      const der = signer.kind === 'file' ? await signFileDetached(signer.id, data) : await pluginSignHash(signer.cert, gostDigest(signer.cert.digestOid, data))
      saveBytes(`${file.name}.sig`, asText ? new TextEncoder().encode(pemCms(der)) : der, 'application/pkcs7-signature')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="border-t border-[var(--border)] p-4 text-sm" data-testid="file-signatures">
      <button className="flex w-full items-center gap-2 text-left font-medium" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronRight size={16} className={`shrink-0 text-[var(--muted)] transition-transform ${open ? 'rotate-90' : ''}`} />
        {t('sign.files.title')}
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-[var(--muted)]">{t('sign.files.hint')}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn border border-[var(--border)]" onClick={() => void verify()} disabled={busy}><FileCheck2 size={14} /> {t('sign.files.verify')}</button>
            {pending && <button className="btn-primary" onClick={() => void pickData()} disabled={busy}>{t('sign.files.pickData')}</button>}
            <button className="btn border border-[var(--border)]" onClick={() => void sign(false)} disabled={busy || !signer} title={signer ? undefined : t('sign.files.needKey')}><Download size={14} /> {t('sign.files.sign')}</button>
            <button className="btn border border-[var(--border)]" onClick={() => void sign(true)} disabled={busy || !signer} title={signer ? undefined : t('sign.files.needKey')}>{t('sign.files.signText')}</button>
          </div>
          {pending && <p className="text-xs text-[var(--muted)]" role="status">{t('sign.files.needData', { name: pending.name })}</p>}
          {result && (
            <div className="rounded-lg border border-[var(--border)] p-2 text-xs" data-testid="file-signature-result">
              <div className="mb-1 truncate font-medium">{result.name} · {result.check.attached ? t('sign.files.attached') : t('sign.files.detached')}</div>
              {result.check.error && <p className="text-red-600">{result.check.error}</p>}
              {result.check.signers.map((s, i) => (
                <dl key={i} className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 border-t border-[var(--border)] pt-1" data-intact={s.intact}>
                  <dt className="text-[var(--muted)]">{t('sign.integrity')}</dt><dd className={s.intact ? 'text-emerald-600' : 'text-red-600'}>{s.intact ? t('sign.intactYes') : t('sign.intactNo')}</dd>
                  <dt className="text-[var(--muted)]">{t('sign.subject')}</dt><dd className="break-words">{s.signer?.subject ?? '—'}</dd>
                  <dt className="text-[var(--muted)]">{t('sign.algorithm')}</dt><dd>{s.algorithm}</dd>
                  <dt className="text-[var(--muted)]">{t('sign.signedAt')}</dt><dd>{fmt(s.signingTime)}</dd>
                  <dt className="text-[var(--muted)]">{t('sign.timestamp')}</dt><dd>{s.timestamp ? fmt(s.timestamp) : t('sign.noTimestamp')}</dd>
                  <dt className="text-[var(--muted)]">{t('sign.trust.label')}</dt><dd><TrustLine trust={s.trust} /></dd>
                  {s.error && <><dt className="text-[var(--muted)]">{t('sign.error')}</dt><dd className="text-red-600">{s.error}</dd></>}
                </dl>
              ))}
              {result.check.attached && result.check.content && (
                <button className="mt-1 text-[var(--accent)] hover:underline" onClick={() => saveBytes(result.name.replace(/\.(sig|p7m|p7s|sgn)$/i, '') || 'content', result.check.content!)}>{t('sign.files.saveContent')}</button>
              )}
            </div>
          )}
          {error && <p role="alert" className="rounded-md bg-red-500/10 p-2 text-xs text-red-600">{error}</p>}
        </div>
      )}
    </section>
  )
}
