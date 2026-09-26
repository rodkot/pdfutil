import { Download, FileUp, Loader2, Server, ShieldCheck, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { engine } from '../engine/client'
import { useActiveDoc, useDocuments } from '../store/documents'
import { pickFiles } from '../ui/files'
import { useServerTool } from './store'
import { fetchTools, runTool, ServerError, type JsonSchemaProp, type Progress, type ResultFile, type ServerTool } from './api'

type Values = Record<string, unknown>

function defaults(tool: ServerTool): Values {
  const v: Values = {}
  for (const [k, p] of Object.entries(tool.params.properties ?? {})) v[k] = p.default ?? (p.type === 'boolean' ? false : '')
  return v
}

type Download = ResultFile & { url: string }

type Phase = { kind: 'form' } | { kind: 'running'; progress: Progress } | { kind: 'done'; downloads: Download[] } | { kind: 'error'; message: string }

/** Для инструментов с локальной версией здесь используем название серверного варианта. */
const SERVER_NAME: Record<string, string> = { ocr: 'ocrServer', compress: 'compressServer', toWord: 'toWordServer' }

export function ServerToolDialog() {
  const id = useServerTool((s) => s.id)
  // Ключ по инструменту обеспечивает новую форму при каждом открытии.
  return id ? <Dialog key={id} id={id} /> : null
}

function Dialog({ id }: { id: string }) {
  const { t } = useTranslation()
  const close = useServerTool((s) => s.close)
  const doc = useActiveDoc()
  const openBytes = useDocuments((s) => s.openBytes)
  const [tool, setTool] = useState<ServerTool | null>(null)
  const [values, setValues] = useState<Values>({})
  const [files, setFiles] = useState<File[]>([])
  const [phase, setPhase] = useState<Phase>({ kind: 'form' })
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    fetchTools().then(
      (list) => {
        const found = list.find((x) => x.id === id)
        if (!found) return setPhase({ kind: 'error', message: t('server.unknownTool') })
        setTool(found)
        setValues(defaults(found))
      },
      (e) => setPhase({ kind: 'error', message: serverMessage(e as Error, t) }),
    )
  }, [id, t])

  const takesPdf = tool?.accepts.includes('application/pdf') ?? true
  const useCurrent = takesPdf && !!doc && files.length === 0
  const required = new Set(tool?.params.required ?? [])
  const missing = [...required].filter((k) => values[k] === '' || values[k] === undefined)
  const canRun = !!tool && (useCurrent || files.length >= tool.minFiles) && missing.length === 0

  const dismiss = () => {
    abort.current?.abort()
    close()
  }

  const run = async () => {
    if (!tool) return
    const ctrl = new AbortController()
    abort.current = ctrl
    setPhase({ kind: 'running', progress: { stage: 'upload', fraction: 0 } })
    try {
      let inputs: { name: string; blob: Blob }[]
      if (useCurrent && doc) {
        const bytes = await engine().save(doc.id)
        inputs = [{ name: doc.name, blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }) }]
      } else {
        inputs = files.map((f) => ({ name: f.name, blob: f }))
      }
      const params = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== '' || required.has(k)))
      const results = await runTool(tool.id, inputs, params, (progress) => setPhase({ kind: 'running', progress }), ctrl.signal)
      // PDF открываем в редакторе текущей вкладки, остальные форматы предлагаем скачать.
      const others: Download[] = []
      for (const r of results) {
        if (r.mediaType === 'application/pdf') await openBytes(r.name, r.data)
        else others.push({ ...r, url: URL.createObjectURL(new Blob([r.data as BlobPart], { type: r.mediaType })) })
      }
      if (others.length) setPhase({ kind: 'done', downloads: others })
      else close()
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      setPhase({ kind: 'error', message: serverMessage(e as Error, t) })
    }
  }

  // При закрытии диалога освобождаем двоичные данные результатов.
  useEffect(() => () => {
    if (phase.kind === 'done') phase.downloads.forEach((d) => URL.revokeObjectURL(d.url))
  }, [phase])

  const running = phase.kind === 'running'
  const progress = running && phase.progress.stage !== 'process' ? phase.progress.fraction : 0

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !running && dismiss()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="server-tool-title"
        className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && !running && dismiss()}
      >
        <header className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <h2 id="server-tool-title" className="flex-1 font-medium">{t(`tool.${SERVER_NAME[id] ?? id}`)}</h2>
          <span className="flex items-center gap-1 text-xs text-[var(--muted)]" title={t('server.badgeHint')}>
            <Server size={12} /> {t('server.badge')}
          </span>
          <button className="icon-btn" onClick={dismiss} aria-label={t('toolbar.close')}>
            <X size={16} />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-auto p-4">
          {phase.kind === 'form' && (
            <p className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              <Server size={14} className="mt-0.5 shrink-0 text-amber-600" />
              <span>{t('server.uploadNotice')}</span>
            </p>
          )}
          {phase.kind === 'error' && <p role="alert" className="rounded-md bg-red-500/10 p-3 text-sm text-red-600">{phase.message}</p>}
          {!tool && phase.kind === 'form' && <Loader2 className="mx-auto animate-spin text-[var(--muted)]" />}

          {tool && phase.kind !== 'done' && (
            <>
              <section>
                <h3 className="mb-1.5 text-xs font-medium tracking-wide text-[var(--muted)] uppercase">{t('server.input')}</h3>
                {useCurrent ? (
                  <p className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate">{doc!.name}</span>
                    {tool.maxFiles > 1 && <button className="btn" onClick={async () => setFiles(await pickFiles({ accept: tool.accepts.join(','), multiple: true }))}>{t('server.chooseOther')}</button>}
                  </p>
                ) : (
                  <div className="space-y-2">
                    <button
                      className="btn w-full justify-center border border-dashed border-[var(--border)] py-3"
                      disabled={running}
                      onClick={async () => setFiles(await pickFiles({ accept: tool.accepts.join(','), multiple: tool.maxFiles > 1 }))}
                    >
                      <FileUp size={16} /> {files.length ? t('server.filesChosen', { count: files.length }) : t('home.choose')}
                    </button>
                    {files.length > 0 && <ul className="max-h-24 overflow-auto text-xs text-[var(--muted)]">{files.map((f, i) => <li key={i} className="truncate">{f.name}</li>)}</ul>}
                  </div>
                )}
              </section>

              {Object.keys(tool.params.properties ?? {}).length > 0 && (
                <fieldset disabled={running} className="space-y-3">
                  {Object.entries(tool.params.properties ?? {}).map(([name, prop]) => (
                    <Field key={name} name={name} prop={prop} required={required.has(name)} value={values[name]} onChange={(v) => setValues((s) => ({ ...s, [name]: v }))} />
                  ))}
                </fieldset>
              )}
            </>
          )}

          {running && (
            <div aria-live="polite">
              <div className="mb-1 flex justify-between text-xs text-[var(--muted)]">
                <span>{t(`server.${phase.progress.stage}`)}</span>
                {progress > 0 && <span>{Math.round(progress * 100)}%</span>}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--hover)]">
                <div
                  className={`h-full rounded-full bg-[var(--accent)] transition-[width] ${progress === 0 ? 'w-1/3 animate-pulse' : ''}`}
                  style={progress > 0 ? { width: `${progress * 100}%` } : undefined}
                />
              </div>
            </div>
          )}

          {phase.kind === 'done' && (
            <ul className="space-y-2">
              {phase.downloads.map((f) => (
                <li key={f.url}>
                  <a className="btn w-full justify-between border border-[var(--border)]" href={f.url} download={f.name}>
                    <span className="truncate">{f.name}</span>
                    <span className="flex shrink-0 items-center gap-1 text-xs text-[var(--muted)]">{formatSize(f.data.length)} <Download size={14} /></span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        {phase.kind !== 'done' && (
          <footer className="flex items-center justify-end gap-2 border-t border-[var(--border)] px-4 py-3">
            <span className="mr-auto flex items-center gap-1 text-xs text-[var(--muted)]"><ShieldCheck size={12} /> {t('server.privacy')}</span>
            <button className="btn" onClick={dismiss}>{t('server.cancel')}</button>
            <button className="btn-primary disabled:opacity-40" disabled={!canRun || running} onClick={() => void run()}>
              {running ? <Loader2 size={16} className="animate-spin" /> : t('server.sendAndRun')}
            </button>
          </footer>
        )}
      </div>
    </div>
  )
}

function serverMessage(e: Error, t: (k: string) => string): string {
  if (e instanceof ServerError && e.message === 'offline') return t('server.offline')
  if (e instanceof ServerError && e.message === 'localOnly') return t('privacy.blocked')
  return e.message
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Тип параметра в JSON Schema определяет элемент управления. */
function Field({ name, prop, value, required, onChange }: { name: string; prop: JsonSchemaProp; value: unknown; required: boolean; onChange: (v: unknown) => void }) {
  const { t, i18n } = useTranslation()
  const label = i18n.exists(`param.${name}`) ? t(`param.${name}`) : (prop.title ?? name)
  const option = (v: string) => (i18n.exists(`param.${name}_${v}`) ? t(`param.${name}_${v}`) : v)
  const hint = i18n.exists(`param.${name}_hint`) ? t(`param.${name}_hint`) : undefined
  const id = `param-${name}`

  if (prop.type === 'boolean') {
    return (
      <label className="flex items-start gap-2 text-sm" title={hint}>
        <input type="checkbox" className="mt-0.5" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
    )
  }
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm">
        {label}
        {required && <span className="text-[var(--accent)]"> *</span>}
      </label>
      {prop.enum ? (
        <select id={id} className="input w-full" value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {prop.enum.map((v) => <option key={v} value={v}>{option(v)}</option>)}
        </select>
      ) : prop.type === 'integer' || prop.type === 'number' ? (
        <input id={id} type="number" className="input w-full" min={prop.minimum} max={prop.maximum} value={value as number} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
      ) : prop.type === 'array' ? (
        <input id={id} className="input w-full" value={(value as string[] | undefined)?.join(', ') ?? ''} onChange={(e) => onChange(e.target.value.split(/[\s,]+/).filter(Boolean))} />
      ) : (
        <input id={id} type={/password/.test(name) ? 'password' : 'text'} autoComplete="new-password" className="input w-full" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint && <p className="text-xs text-[var(--muted)]">{hint}</p>}
    </div>
  )
}
