import { Check, Download, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { engine } from '../engine/client'
import type { Breakdown, PageMatch } from '../engine/analysis'
import type { Op } from '../engine/ops'
import { useDocuments, type OpenDoc } from '../store/documents'
import { useWorkspace, type Panel } from '../store/workspace'
import { Thumbnail } from '../viewer/Thumbnail'
import { saveBytes } from './files'

type Props = { doc: OpenDoc }
const close = () => useWorkspace.getState().close()

export default function WorkspaceDialog({ doc, panel }: Props & { panel: Panel }) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} role="dialog" aria-labelledby="workspace-title" onCancel={close}
    onKeyDown={(e) => e.stopPropagation()}
    className="m-auto max-h-[85dvh] w-[min(94vw,36rem)] overflow-auto rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 text-sm text-[var(--text)] shadow-2xl backdrop:bg-black/40">
    <header className="mb-4 flex items-start justify-between">
      <div className="min-w-0"><h2 id="workspace-title" className="text-lg font-semibold">{t('tool.' + panel)}</h2>
        <p className="truncate text-xs text-[var(--muted)]">{doc.name}</p></div>
      <button className="icon-btn" onClick={close} aria-label={t('toolbar.close')}><X size={16} /></button>
    </header>
    {panel === 'revisions' && <Revisions doc={doc} />}
    {panel === 'duplicates' && <Duplicates doc={doc} />}
    {panel === 'sizeReport' && <SizeReport doc={doc} />}
    {panel === 'targetSize' && <TargetSize doc={doc} />}
  </dialog>
}

function Revisions({ doc }: Props) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const title = (op: Op) => {
    const name = t('workspace.ops.' + op.type)
    if (op.type === 'batch') return name + ' × ' + op.ops.length
    const pages = 'page' in op ? [op.page] : 'pages' in op ? op.pages : undefined
    const detail = pages?.length ? ' · ' + t('workspace.pages') + ' ' + pages.map((p) => p + 1).join(', ') : ''
    return name + (op.type === 'rotate' ? ' · ' + op.delta + '°' : '') + detail
  }
  const steps = [t('workspace.original'), ...[...doc.history, ...doc.future].map(title)]
  return <>
    <p className="mb-3 text-[var(--muted)]">{t('workspace.jumpHint')}</p>
    {steps.map((label, i) => <button key={i} disabled={busy || i === doc.history.length}
      aria-current={i === doc.history.length ? 'step' : undefined}
      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-[var(--hover)] aria-current:bg-[var(--hover)] aria-current:font-semibold"
      onClick={async () => {
        setBusy(true)
        await useDocuments.getState().jumpTo(i)
        close()
      }}>
      <span className="font-mono text-xs text-[var(--muted)]">{i}</span>
      <span className={i > doc.history.length ? 'opacity-60' : ''}>{label}</span>
      {doc.savedAt === i && i > 0 && <small>{t('workspace.saved')}</small>}
      {i === doc.history.length && <Check size={16} className="ml-auto text-[var(--accent)]" />}
    </button>)}
  </>
}

function Duplicates({ doc }: Props) {
  const { t } = useTranslation()
  const [min, setMin] = useState(90)
  const [matches, show] = useState<PageMatch[]>()
  const [picked, pick] = useState<number[]>([])
  const [error, fail] = useState(false)
  useEffect(() => {
    let active = true
    engine().duplicates(doc.id, min / 100).then((items) => { if (active) show(items) }, () => { if (active) fail(true) })
    return () => { active = false }
  }, [doc.id, min])
  const state = useDocuments.getState()
  return <>
    <p className="mb-3 text-[var(--muted)]">{t('workspace.checkDuplicates')}</p>
    <label>{t('workspace.similarity')} <select className="input" value={min} onChange={(e) => {
      setMin(Number(e.target.value)); show(undefined); pick([]); fail(false)
    }}>{[100, 95, 90, 80].map((v) => <option value={v} key={v}>{v}%</option>)}</select></label>
    {error ? <p role="alert">{t('workspace.failed')}</p> : !matches ? <p role="status">{t('workspace.busy')}</p> :
      !matches.length ? <p role="status" className="mt-4">{t('workspace.noDuplicates')}</p> : <>
        <div className="my-3 max-h-[42vh] overflow-auto">
          {matches.map(({ first, copy, similarity }) => <label key={copy} className="flex cursor-pointer items-center gap-4 border-b border-[var(--border)] py-3">
            <input type="checkbox" checked={picked.includes(copy)} onChange={(e) => pick(e.target.checked ? [...picked, copy] : picked.filter((i) => i !== copy))} />
            {[first, copy].map((i) => <span key={i} className="text-center">
              <Thumbnail docId={doc.id} version={doc.version} index={i} width={Math.min(74, 110 * doc.info.pages[i].width / doc.info.pages[i].height)} page={doc.info.pages[i]} />
              {i + 1}
            </span>)}
            <span>{(similarity * 100).toFixed(1)}%</span>
          </label>)}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button className="btn" onClick={() => pick(matches.map((m) => m.copy))}>{t('workspace.allCopies')}</button>
          <button className="btn-primary disabled:opacity-40" disabled={!picked.length} onClick={() => {
            state.setSelection(picked)
            state.setMode('pages')
            close()
          }}>{t('workspace.toGrid')} ({picked.length})</button>
        </div>
      </>}
  </>
}

function SizeReport({ doc }: Props) {
  const { t } = useTranslation()
  const [report, show] = useState<{ total: number; sizes: Breakdown }>()
  const [error, fail] = useState(false)
  useEffect(() => {
    let active = true
    engine().sizeBreakdown(doc.id).then((r) => { if (active) show(r) }, () => { if (active) fail(true) })
    return () => { active = false }
  }, [doc.id])
  if (error) return <p role="alert">{t('workspace.failed')}</p>
  if (!report) return <p role="status">{t('workspace.busy')}</p>
  return <>
    <p className="mb-4 text-2xl font-semibold tabular-nums">{report.total.toLocaleString()} {t('workspace.bytes')}</p>
    {Object.entries(report.sizes).sort((a, b) => b[1] - a[1]).map(([kind, n]) => <div key={kind} className="mb-3">
      <div className="mb-1 flex justify-between gap-3">
        <span>{t('workspace.' + kind)}</span><span className="tabular-nums">{n.toLocaleString()} · {(n / report.total * 100).toFixed(1)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--hover)]"><div className="h-full bg-[var(--accent)]" style={{ width: n / report.total * 100 + '%' }} /></div>
    </div>)}
    <button className="btn-primary mt-2" onClick={() => useWorkspace.getState().open('targetSize')}>{t('tool.targetSize')}</button>
  </>
}

function TargetSize({ doc }: Props) {
  const { t } = useTranslation()
  const [limit, change] = useState('5')
  const [factor, unit] = useState(1000000)
  const [result, show] = useState<{ before: number; bytes: Uint8Array; reached: boolean }>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState(false)
  const target = Math.floor(Number(limit.replace(',', '.')) * factor)
  const valid = Number.isSafeInteger(target) && target > 0
  return <form onSubmit={async (e) => {
    e.preventDefault()
    if (busy || !valid) return
    wait(true); fail(false); show(undefined)
    try { show(await engine().compressTo(doc.id, target)) }
    catch { fail(true) }
    finally { wait(false) }
  }}>
    <p className="mb-4 text-[var(--muted)]">{t('workspace.budgetHint')}</p>
    <div className="flex flex-wrap items-center gap-2">
      <input className="input w-28" aria-label={t('workspace.limit')} inputMode="decimal" value={limit} disabled={busy}
        onChange={(e) => { change(e.target.value); show(undefined) }} />
      <select className="input" aria-label={t('workspace.units')} value={factor} disabled={busy}
        onChange={(e) => { unit(Number(e.target.value)); show(undefined) }}>
        <option value={1000000}>MB</option><option value={1000}>KB</option>
      </select>
      <button type="submit" className="btn-primary disabled:opacity-40" disabled={!valid || busy}>{t(busy ? 'workspace.busy' : 'workspace.run')}</button>
    </div>
    {error && <p role="alert">{t('workspace.failed')}</p>}
    {result && <div className="mt-5 space-y-3">
      <div role="status" className="rounded-lg bg-[var(--hover)] p-3">
        <p className="font-semibold">{t(!result.reached ? 'workspace.missed' : result.before <= target ? 'workspace.already' : 'workspace.reached')}</p>
        <span>{result.before.toLocaleString()} → {result.bytes.length.toLocaleString()} {t('workspace.bytes')}</span>
      </div>
      {result.before > result.bytes.length && <button type="button" className="btn flex items-center gap-2" onClick={() =>
        saveBytes(doc.name.replace(/\.pdf$/i, '') + '-compressed.pdf', result.bytes, 'application/pdf')}>
        <Download size={16} /> {t('workspace.download')}
      </button>}
    </div>}
  </form>
}
