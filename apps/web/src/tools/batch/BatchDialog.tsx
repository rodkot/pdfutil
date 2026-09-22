import { ArrowDown, ArrowUp, CheckCircle2, FileUp, Loader2, Server, Trash2, X, XCircle } from 'lucide-react'
import { zipSync } from 'fflate'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useBatch } from './store'
import { usePrivacy } from '../../store/privacy'
import { useDocuments } from '../../store/documents'
import { pickFiles, saveBytes } from '../../ui/files'
import { Field } from '../dialogs/ClientToolDialog'
import { newStep, PRESETS, runPipeline, stepDef, STEP_DEFS, validate, type BatchResult, type Step } from './pipeline'


const STORAGE = 'pdfutil.batch'

/** Для удобства запоминаем последнюю цепочку без паролей в текущем просмотрщике. */
function loadSteps(): Step[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) ?? '[]') as Step[]
    return saved.filter((s) => stepDef(s.tool)).map((s) => ({ tool: s.tool, values: { ...newStep(s.tool).values, ...s.values } }))
  } catch {
    return []
  }
}
function saveSteps(steps: Step[]) {
  try {
    const clean = steps.map((s) => ({
      tool: s.tool,
      values: Object.fromEntries(Object.entries(s.values).filter(([k]) => !/password/i.test(k) && k !== 'pages' && k !== 'ranges')),
    }))
    localStorage.setItem(STORAGE, JSON.stringify(clean))
  } catch {
    /* Состояние не сохраняется. */
  }
}

type FileState = { file: File; status: 'waiting' | 'running' | 'done' | 'error'; step?: number; error?: string; result?: BatchResult }

export default function BatchDialog() {
  const open = useBatch((s) => s.open)
  return open ? <Dialog /> : null
}

function Dialog() {
  const { t } = useTranslation()
  const hide = useBatch((s) => s.hide)
  const localOnly = usePrivacy((s) => s.localOnly)
  const [files, setFiles] = useState<FileState[]>([])
  const [steps, setSteps] = useState<Step[]>(loadSteps)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [output, setOutput] = useState<'zip' | 'tabs'>('zip')
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const move = (i: number, d: number) => setSteps((s) => {
    const next = [...s]
    const [x] = next.splice(i, 1)
    next.splice(Math.max(0, Math.min(next.length, i + d)), 0, x)
    return next
  })

  const run = async () => {
    const problem = validate(steps, localOnly)
    if (problem) return setError(t(`batch.err_${problem}`))
    if (!files.length) return setError(t('batch.err_noFiles'))
    setError(null)
    setRunning(true)
    saveSteps(steps)
    const results: BatchResult[] = []
    for (let i = 0; i < files.length; i++) {
      const update = (patch: Partial<FileState>) => setFiles((fs) => fs.map((f, k) => (k === i ? { ...f, ...patch } : f)))
      update({ status: 'running', step: 0, error: undefined })
      try {
        const bytes = new Uint8Array(await files[i].file.arrayBuffer())
        const r = await runPipeline(files[i].file.name, bytes, steps, (step) => update({ step }))
        results.push(r)
        update({ status: 'done', result: r })
      } catch (e) {
        const msg = (e as Error).message
        update({ status: 'error', error: msg === 'password' ? t('batch.err_password') : msg === 'localOnly' ? t('privacy.blocked') : msg })
      }
    }
    setRunning(false)
    if (!results.length) return
    if (output === 'tabs') {
      for (const r of results) await useDocuments.getState().openBytes(r.name.replace(/\.pdf$/i, '') + '-processed.pdf', r.data)
      hide()
    } else {
      const names = new Set<string>()
      const entries = results.map((r) => {
        let n = r.name.replace(/\.pdf$/i, '') + '.pdf'
        for (let k = 2; names.has(n); k++) n = `${r.name.replace(/\.pdf$/i, '')} (${k}).pdf`
        names.add(n)
        return [n, r.data] as const
      })
      saveBytes('processed.zip', zipSync(Object.fromEntries(entries), { level: 0 }), 'application/zip')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !running && hide()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-title"
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && !running && hide()}
      >
        <header className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <h2 id="batch-title" className="flex-1 font-medium">{t('tool.batch')}</h2>
          <button className="icon-btn" onClick={hide} disabled={running} aria-label={t('toolbar.close')}><X size={16} /></button>
        </header>
        <div className="grid min-h-0 flex-1 gap-4 overflow-auto p-4 md:grid-cols-2">
          <section className="space-y-2">
            <h3 className="text-xs font-medium tracking-wide text-[var(--muted)] uppercase">{t('batch.files')}</h3>
            <button
              className="btn w-full justify-center border border-dashed border-[var(--border)] py-3"
              disabled={running}
              onClick={async () => {
                const picked = await pickFiles({ accept: 'application/pdf', multiple: true })
                if (picked.length) setFiles((fs) => [...fs, ...picked.map((file) => ({ file, status: 'waiting' as const }))])
              }}
            >
              <FileUp size={16} /> {t('batch.addFiles')}
            </button>
            <ul className="space-y-1 text-sm" aria-label={t('batch.files')}>
              {files.map((f, i) => (
                <li key={i} className="flex items-center gap-2" data-status={f.status}>
                  {f.status === 'running' ? <Loader2 size={14} className="animate-spin" /> : f.status === 'done' ? <CheckCircle2 size={14} className="text-green-600" /> : f.status === 'error' ? <XCircle size={14} className="text-red-600" /> : <span className="w-3.5" />}
                  <span className="min-w-0 flex-1 truncate" title={f.error ?? f.file.name}>{f.file.name}</span>
                  {f.status === 'running' && f.step !== undefined && <span className="text-xs text-[var(--muted)]">{t(`tool.${steps[f.step]?.tool}`)}</span>}
                  {f.status === 'error' && <span className="max-w-40 truncate text-xs text-red-600" title={f.error}>{f.error}</span>}
                  {!running && f.status !== 'running' && <button className="icon-btn" onClick={() => setFiles((fs) => fs.filter((_, k) => k !== i))} aria-label={`${t('sidebar.removeAttachment')} ${f.file.name}`}><Trash2 size={13} /></button>}
                </li>
              ))}
            </ul>
            <label className="block space-y-1 pt-2 text-sm">
              <span>{t('ctool.output')}</span>
              <select className="input w-full" value={output} onChange={(e) => setOutput(e.target.value as 'zip' | 'tabs')}>
                <option value="zip">{t('ctool.output_zip')}</option>
                <option value="tabs">{t('ctool.output_tabs')}</option>
              </select>
            </label>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-medium tracking-wide text-[var(--muted)] uppercase">{t('batch.steps')}</h3>
            <div className="flex gap-2">
              <select className="input min-w-0 flex-1" aria-label={t('batch.addStep')} value="" disabled={running} onChange={(e) => {
                if (!e.target.value) return
                setSteps((s) => [...s, newStep(e.target.value)])
                setExpanded(steps.length)
              }}>
                <option value="">{t('batch.addStep')}</option>
                {STEP_DEFS.map((d) => <option key={d.id} value={d.id}>{t(`tool.${d.id}`)}{d.server ? ` (${t('server.badge')})` : ''}</option>)}
              </select>
              <select className="input w-32" aria-label={t('batch.preset')} value="" disabled={running} onChange={(e) => {
                if (!e.target.value) return
                setSteps(PRESETS[e.target.value].map(newStep))
                setExpanded(null)
              }}>
                <option value="">{t('batch.preset')}</option>
                {Object.keys(PRESETS).map((p) => <option key={p} value={p}>{t(`batch.presets.${p}`)}</option>)}
              </select>
            </div>
            <ol className="space-y-1.5" aria-label={t('batch.steps')}>
              {steps.map((s, i) => {
                const def = stepDef(s.tool)!
                return (
                  <li key={i} className="rounded-lg border border-[var(--border)]" data-step={s.tool}>
                    <div className="flex items-center gap-1 px-2 py-1.5 text-sm">
                      <button className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => setExpanded(expanded === i ? null : i)} aria-expanded={expanded === i}>
                        <span className="text-[var(--muted)]">{i + 1}.</span>
                        <span className="truncate">{t(`tool.${s.tool}`)}</span>
                        {def.server && <Server size={12} className="shrink-0 text-amber-600" aria-label={t('server.badge')} />}
                      </button>
                      <button className="icon-btn" disabled={running || i === 0} onClick={() => move(i, -1)} aria-label={t('batch.up')}><ArrowUp size={14} /></button>
                      <button className="icon-btn" disabled={running || i === steps.length - 1} onClick={() => move(i, 1)} aria-label={t('batch.down')}><ArrowDown size={14} /></button>
                      <button className="icon-btn" disabled={running} onClick={() => setSteps((st) => st.filter((_, k) => k !== i))} aria-label={t('batch.remove')}><Trash2 size={14} /></button>
                    </div>
                    {expanded === i && def.fields.length > 0 && (
                      <fieldset disabled={running} className="space-y-2 border-t border-[var(--border)] p-2">
                        {def.fields.filter((f) => f.kind !== 'files' && (!f.when || f.when(s.values))).map((f) => (
                          <Field key={f.name} def={f} total={0} value={s.values[f.name]} onChange={(v) => setSteps((st) => st.map((x, k) => (k === i ? { ...x, values: { ...x.values, [f.name]: v } } : x)))} />
                        ))}
                      </fieldset>
                    )}
                  </li>
                )
              })}
            </ol>
            {!steps.length && <p className="text-sm text-[var(--muted)]">{t('batch.noSteps')}</p>}
          </section>
        </div>
        <footer className="flex items-center gap-2 border-t border-[var(--border)] px-4 py-3">
          {error && <p role="alert" className="flex-1 text-sm text-red-600">{error}</p>}
          {!error && <p className="flex-1 text-xs text-[var(--muted)]">{steps.some((s) => stepDef(s.tool)?.server) ? t('batch.serverNote') : t('batch.localNote')}</p>}
          <button className="btn" onClick={hide} disabled={running}>{t('server.cancel')}</button>
          <button className="btn-primary flex items-center gap-1 disabled:opacity-40" disabled={running} onClick={() => void run()}>
            {running && <Loader2 size={16} className="animate-spin" />} {t('batch.run')}
          </button>
        </footer>
      </div>
    </div>
  )
}
