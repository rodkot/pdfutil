import { AlertTriangle, CheckCircle2, FileUp, Info, Laptop, Loader2, X, XCircle } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useActiveDoc, useDocuments, type OpenDoc } from '../../store/documents'
import { pickFiles } from '../../ui/files'
import { dialogById, runDialog, type DialogSpec, type FieldDef, type Report, type Values } from './specs'
import { useClientTool } from './store'

const STORAGE = 'pdfutil.ctool.'

/**
 * Для удобства запоминаем последние значения каждого инструмента. Сбой сохранения не мешает работе.
 */
function remembered(id: string): Values {
  try {
    const values = JSON.parse(localStorage.getItem(STORAGE + id) ?? '{}') as Values
    delete values.markdown
    return values
  } catch {
    return {}
  }
}
function remember(spec: DialogSpec, v: Values) {
  try {
    // Сохраняем только обычные настройки без паролей, файлов и диапазонов страниц конкретного
    // документа.
    const keep = spec.fields.filter((f) => !['password', 'files', 'pages', 'textarea'].includes(f.kind) && f.name !== 'ranges')
    localStorage.setItem(STORAGE + spec.id, JSON.stringify(Object.fromEntries(keep.map((f) => [f.name, v[f.name]]))))
  } catch {
    /* Хранилище недоступно. */
  }
}

/** Строка «1-3, 5» из индексов с отсчётом от нуля. */
export function formatRanges(pages: number[]): string {
  const s = [...pages].sort((a, b) => a - b)
  const out: string[] = []
  for (let i = 0; i < s.length; ) {
    let j = i
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++
    out.push(i === j ? `${s[i] + 1}` : `${s[i] + 1}-${s[j] + 1}`)
    i = j + 1
  }
  return out.join(', ')
}

export default function ClientToolDialog() {
  const id = useClientTool((s) => s.id)
  const doc = useActiveDoc()
  const spec = id ? dialogById(id) : undefined
  if (!spec || (!doc && !spec.noDoc)) return null
  // Ключ зависит только от инструмента, чтобы результат оставался виден при его открытии в новой
  // вкладке.
  return <Dialog key={id} spec={spec} doc={doc} />
}

function Dialog({ spec, doc: current }: { spec: DialogSpec; doc: OpenDoc | null }) {
  // Документ, для которого открыт диалог, даже если активной стала вкладка результата.
  const [doc] = useState(current)
  const { t, i18n } = useTranslation()
  const close = useClientTool((s) => s.close)
  const selection = useDocuments((s) => s.selection)
  const [values, setValues] = useState<Values>(() => {
    const v: Values = Object.fromEntries(spec.fields.map((f) => [f.name, f.default]))
    Object.assign(v, remembered(spec.id))
    if (spec.fields.some((f) => f.kind === 'pages') && selection.length) v.pages = formatRanges(selection)
    for (const f of spec.fields) if (f.choices) { const c = f.choices(); if (!c.some((o) => o.value === v[f.name])) v[f.name] = c[0]?.value ?? '' }
    return v
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | Report | null>(null)
  const [progress, setProgress] = useState<[number, number] | null>(null)

  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      const message = await runDialog(spec, values, doc as OpenDoc, (d, total) => setProgress([d, total]))
      remember(spec, values)
      if (message) setDone(message)
      else close()
    } catch (e) {
      const msg = (e as Error).message
      setError(
        e instanceof RangeError
          ? i18n.exists(`ctool.err_${msg}`) ? t(`ctool.err_${msg}`) : t('ctool.err_range', { part: msg })
          : msg,
      )
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  const visible = spec.fields.filter((f) => !f.when || f.when(values))

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !busy && close()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="client-tool-title"
        className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) close()
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !busy) void run()
        }}
      >
        <header className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <h2 id="client-tool-title" className="flex-1 font-medium">{t(`tool.${spec.id}`)}</h2>
          <span className="flex items-center gap-1 text-xs text-[var(--muted)]" title={t('ctool.localHint')}>
            <Laptop size={12} /> {t('ctool.local')}
          </span>
          <button className="icon-btn" onClick={close} aria-label={t('toolbar.close')}>
            <X size={16} />
          </button>
        </header>
        {done ? (
          <div className="space-y-4 p-4">
            {typeof done === 'string' ? (
              <p role="status" className="flex items-start gap-2 text-sm"><CheckCircle2 size={18} className="shrink-0 text-green-600" /> {done}</p>
            ) : (
              <>
                <p role="status" className="text-sm font-medium">{done.summary}</p>
                <ul className="max-h-[60vh] space-y-1.5 overflow-auto text-sm" aria-label={t('ctool.report')}>
                  {done.items.map((it, i) => (
                    <li key={i} className="flex items-start gap-2" data-status={it.status}>
                      {it.status === 'pass' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-green-600" />
                        : it.status === 'fail' ? <XCircle size={16} className="mt-0.5 shrink-0 text-red-600" />
                          : it.status === 'warn' ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
                            : <Info size={16} className="mt-0.5 shrink-0 text-[var(--muted)]" />}
                      <span>{it.text}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="flex justify-end"><button className="btn-primary" onClick={close} autoFocus>{t('ctool.ok')}</button></div>
          </div>
        ) : (
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault()
            void run()
          }}
        >
          <fieldset disabled={busy} className="flex-1 space-y-3 overflow-auto p-4">
            {i18n.exists(`ctool.${spec.id}_intro`) && <p className="text-sm text-[var(--muted)]">{t(`ctool.${spec.id}_intro`)}</p>}
            {visible.map((f) => (
              <Field key={f.name} def={f} total={doc?.info.pages.length ?? 0} value={values[f.name]} onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))} />
            ))}
            {error && <p role="alert" className="rounded-md bg-red-500/10 p-3 text-sm text-red-600">{error}</p>}
          </fieldset>
          <footer className="flex items-center justify-end gap-2 border-t border-[var(--border)] px-4 py-3">
            <button type="button" className="btn" onClick={close}>{t('server.cancel')}</button>
            {busy && progress && progress[1] > 0 && (
              <div className="mr-2 flex flex-1 items-center gap-2 text-xs text-[var(--muted)]" role="progressbar" aria-valuemin={0} aria-valuemax={progress[1]} aria-valuenow={progress[0]} aria-label={t('ctool.progress')}>
                <div className="h-1.5 flex-1 overflow-hidden rounded bg-[var(--hover)]"><div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${Math.round((progress[0] / progress[1]) * 100)}%` }} /></div>
                <span>{progress[0]} / {progress[1]}</span>
              </div>
            )}
            <button type="submit" className="btn-primary disabled:opacity-40" disabled={busy}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : t('ctool.apply')}
            </button>
          </footer>
        </form>
        )}
      </div>
    </div>
  )
}

export function Field({ def, value, total, onChange }: { def: FieldDef; value: Values[string] | undefined; total: number; onChange: (v: Values[string]) => void }) {
  const { t, i18n } = useTranslation()
  const id = `ctool-${def.name}`
  const label = t(`ctool.${def.name}`)
  const hintKey = `ctool.${def.name}_hint`
  const hint = def.kind === 'pages' ? t('ctool.pages_hint', { total }) : i18n.exists(hintKey) ? t(hintKey) : undefined
  const option = (o: string) => (i18n.exists(`ctool.${def.name}_${o}`) ? t(`ctool.${def.name}_${o}`) : o)

  if (def.kind === 'files') {
    const files = (value as File[] | undefined) ?? []
    return (
      <div className="space-y-1">
        <span className="block text-sm">{label}</span>
        <button type="button" className="btn w-full justify-center border border-dashed border-[var(--border)] py-3" onClick={async () => {
          const picked = await pickFiles({ accept: def.accept, multiple: true })
          if (picked.length) onChange(picked)
        }}>
          <FileUp size={16} /> {files.length ? t('server.filesChosen', { count: files.length }) : t('home.choose')}
        </button>
        {files.length > 0 && <ul className="max-h-24 overflow-auto text-xs text-[var(--muted)]">{files.map((f, i) => <li key={i} className="truncate">{f.name}</li>)}</ul>}
        {hint && <p className="text-xs text-[var(--muted)]">{hint}</p>}
      </div>
    )
  }
  if (def.kind === 'checkbox') {
    return (
      <label className="flex items-start gap-2 text-sm" title={hint}>
        <input type="checkbox" className="mt-0.5" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
    )
  }
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm">{label}</label>
      {def.kind === 'select' ? (
        <select id={id} className="input w-full" value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {(def.choices ? def.choices() : def.options!.map((o) => ({ value: o, label: option(o) }))).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : def.kind === 'number' ? (
        <input id={id} type="number" className="input w-full" min={def.min} max={def.max} step={def.step} value={value as number} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
      ) : def.kind === 'color' ? (
        <input id={id} type="color" className="h-8 w-16 cursor-pointer rounded border border-[var(--border)] bg-transparent" value={String(value)} onChange={(e) => onChange(e.target.value)} />
      ) : def.kind === 'password' ? (
        <input id={id} type="password" autoComplete="new-password" className="input w-full" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      ) : def.kind === 'textarea' ? (
        <textarea id={id} rows={3} className="input w-full" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input id={id} className="input w-full" placeholder={def.kind === 'pages' ? t('ctool.allPages') : undefined} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint && <p className="text-xs text-[var(--muted)]">{hint}</p>}
    </div>
  )
}
