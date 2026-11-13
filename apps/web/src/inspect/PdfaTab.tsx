import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { engine } from '../engine/client'
import { runTool, type Progress } from '../server/api'
import { useDocuments, type OpenDoc } from '../store/documents'
import { usePrivacy } from '../store/privacy'

import { PDFA_PROFILES, reasonCategory, type ValidationReport } from './pdfa'

export function PdfaTab({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const localOnly = usePrivacy((s) => s.localOnly)
  const [profile, setProfile] = useState('2b')
  const [result, setResult] = useState<{ version: number; report: ValidationReport } | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => { abort.current?.abort() }, [])
  useEffect(() => {
    if (localOnly) abort.current?.abort()
  }, [localOnly])

  const run = async () => {
    const ctrl = new AbortController()
    abort.current?.abort()
    abort.current = ctrl
    setError(null)
    setResult(null)
    setProgress({ stage: 'process' })
    const version = doc.version
    try {
      const bytes = await engine().save(doc.id)
      if (ctrl.signal.aborted) return
      if (useDocuments.getState().docs.find((d) => d.id === doc.id)?.version !== version) {
        setError(t('pdfa.changed')); return
      }
      const files = await runTool('validatePdfa', [{ name: doc.name, blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }) }],
        { profile }, (p) => { if (!ctrl.signal.aborted) setProgress(p) }, ctrl.signal)
      if (ctrl.signal.aborted) return
      const report = JSON.parse(new TextDecoder().decode(files[0].data)) as ValidationReport
      if (report.schemaVersion !== 1 || report.profile !== profile || !Array.isArray(report.violations)
        || !['compliant', 'noncompliant', 'incomplete'].includes(report.status)) throw new Error('invalidReport')
      setResult({ version, report })
    } catch (e) {
      if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (abort.current === ctrl) setProgress(null)
    }
  }
  const report = result?.report
  const stale = result && (result.version !== doc.version || report?.profile !== profile)
  return <section className="space-y-4 p-4" aria-label={t('pdfa.title')}>
    <h3 className="font-medium">{t('pdfa.title')}</h3>
    <p className="text-sm text-[var(--muted)]">{t('pdfa.notice')}</p>
    <div className="flex flex-wrap items-center gap-3">
      <label>{t('pdfa.profile')} <select aria-label={t('pdfa.profile')} className="input" value={profile} disabled={!!progress} onChange={(e) => setProfile(e.target.value)}>
        {PDFA_PROFILES.map((p) => <option key={p} value={p}>PDF/A-{p}</option>)}
      </select></label>
      <button className="btn" disabled={localOnly || !!progress} onClick={() => void run()}>{t('pdfa.run')}</button>
      {progress && <span role="status">{t(`pdfa.${progress.stage}`)}{'fraction' in progress ? ` ${Math.round(progress.fraction * 100)}%` : ''}</span>}
    </div>
    {localOnly && <p role="status">{t('pdfa.localOnly')}</p>}
    {error && <p role="alert">{t('pdfa.incomplete')}: {t(`pdfa.errors.${error}`, { defaultValue: error })}</p>}
    {report && <div className="space-y-3" aria-live="polite">
      {stale && <p role="alert" className="text-amber-600">{t('pdfa.stale')}</p>}
      <h4 className="font-medium">PDF/A-{report.profile}: {t(`pdfa.${report.status}`)}</h4>
      {report.validatorVersion && <p className="text-xs">veraPDF {report.validatorVersion}</p>}
      {report.reason && <p>{t(`pdfa.errors.${report.reason}`, { defaultValue: report.reason })}</p>}
      {report.counts && <p>{t('pdfa.counts', report.counts)}</p>}
      {report.status !== 'incomplete' && <p className="text-sm text-[var(--muted)]">{t('pdfa.automatic')}</p>}
      {report.truncated && <p>{t('pdfa.truncated')}</p>}
      {report.violations.map((v) => {
        const category = reasonCategory(v)
        return <details key={`${v.specification}:${v.clause}:${v.testNumber}`} className="rounded border border-[var(--border)] p-3">
          <summary className="cursor-pointer">{category ? t(`pdfa.reasons.${category}`) : v.description} — {v.failedChecks}</summary>
          <p className="my-2 text-sm">{v.specification}, § {v.clause}, #{v.testNumber}</p>
          <p className="text-sm">{v.description}</p>
          {v.truncated && <p>{t('pdfa.truncated')}</p>}
          <ul className="space-y-2 pt-2">{v.checks.map((c, i) => <li key={i} className="break-words text-sm">
            <p>{c.message}</p><code className="break-all text-xs text-[var(--muted)]">{c.context}</code>
          </li>)}</ul>
        </details>
      })}
    </div>}
  </section>
}
