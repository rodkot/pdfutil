import { ChevronDown, Download, Eraser, Plus, SquareCheck, Stamp, TextCursorInput, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { engine } from '../engine/client'
import type { NewField, WidgetInfo } from '../engine/annots'
import type { Op } from '../engine/ops'
import type { Box, PageInfo } from '../engine/types'
import { useDocuments, type OpenDoc } from '../store/documents'
import { pickFiles, saveBytes } from '../ui/files'
import { Sidebar } from '../viewer/Sidebar'
import { Viewer } from '../viewer/Viewer'
import { downloadXfdf, importXfdfFile } from '../annotate/xfdfFiles'
import { useForms } from './store'

export function FormsView({ doc }: { doc: OpenDoc }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <FormsBar doc={doc} />
      <div className="flex min-h-0 flex-1">
        <div className="hidden md:block"><Sidebar doc={doc} /></div>
        <div className="min-w-0 flex-1 bg-[var(--canvas)]">
          <Viewer doc={doc} widgets={false} overlay={(index, page, zoom) => <FormLayer doc={doc} index={index} page={page} zoom={zoom} />} />
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------

function FormsBar({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const apply = useDocuments((s) => s.apply)
  const setError = useDocuments((s) => s.setError)
  const { highlight, adding, setHighlight, setAdding, message, setMessage } = useForms()
  const [menu, setMenu] = useState(false)
  const [count, setCount] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    engine().formValues(doc.id).then((v) => !cancelled && setCount(Object.keys(v).length), () => {})
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version])

  useEffect(() => {
    if (!message) return
    const id = setTimeout(() => setMessage(null), 4000)
    return () => clearTimeout(id)
  }, [message, setMessage])

  const exportData = async () => {
    const values = await engine().formValues(doc.id)
    saveBytes(`${doc.name.replace(/\.pdf$/i, '')}-data.json`, JSON.stringify(values, null, 2), 'application/json')
  }

  const importData = async () => {
    const [file] = await pickFiles({ accept: 'application/json,.json' })
    if (!file) return
    let data: Record<string, unknown>
    try {
      data = JSON.parse(await file.text())
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object')
    } catch (e) {
      setError(`${file.name}: ${(e as Error).message}`)
      return
    }
    const known = await engine().formValues(doc.id)
    const unknown = Object.keys(data).filter((k) => !(k in known))
    const ops: Op[] = Object.entries(data)
      .filter(([k, v]) => k in known && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'))
      .map(([name, v]) => ({ type: 'setField', name, value: typeof v === 'boolean' ? (v ? 'Yes' : 'Off') : String(v) }))
    if (ops.length) await apply({ type: 'batch', label: 'Import form data', ops })
    setMessage([t('forms.importDone', { count: ops.length }), unknown.length ? t('forms.importUnknown', { names: unknown.join(', ') }) : ''].filter(Boolean).join('. '))
  }

  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-1.5" role="toolbar" aria-label={t('forms.toolbar')}>
      <label className="flex items-center gap-1.5 px-2 text-sm">
        <input type="checkbox" checked={highlight} onChange={(e) => setHighlight(e.target.checked)} /> {t('forms.highlight')}
      </label>
      <span className="sep" />
      <div className="relative">
        <button className={`btn ${adding ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : ''}`} onClick={() => setMenu((v) => !v)} aria-expanded={menu}>
          <Plus size={16} /> {t('forms.add')} <ChevronDown size={14} />
        </button>
        {menu && (
          <div className="absolute top-9 left-0 z-30 w-52 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-1 shadow-lg" role="menu">
            {([['text', TextCursorInput, 'forms.addText'], ['checkbox', SquareCheck, 'forms.addCheckbox'], ['combo', ChevronDown, 'forms.addCombo']] as const).map(([kind, Icon, label]) => (
              <button key={kind} role="menuitem" className="btn w-full justify-start" onClick={() => { setAdding(kind); setMenu(false); setMessage(t('forms.drawHint')) }}>
                <Icon size={16} /> {t(label)}
              </button>
            ))}
          </div>
        )}
      </div>
      <button className="btn" onClick={() => void exportData()} disabled={!count}><Download size={16} /> {t('forms.export')}</button>
      <button className="btn" onClick={() => void importData()} disabled={!count}><Upload size={16} /> {t('forms.import')}</button>
      <button className="btn" onClick={() => void downloadXfdf()} disabled={!count} title={t('tool.exportXfdf')}>{t('annot.xfdfExport')}</button>
      <button className="btn" onClick={() => void importXfdfFile()} disabled={!count} title={t('tool.importXfdf')}>{t('annot.xfdfImport')}</button>
      <button className="btn" disabled={!count} onClick={() => confirm(t('forms.resetConfirm')) && void apply({ type: 'resetForm' })}><Eraser size={16} /> {t('forms.reset')}</button>
      <button className="btn" disabled={!count} onClick={() => confirm(t('forms.flattenConfirm')) && void apply({ type: 'flatten', annots: false, widgets: true })}><Stamp size={16} /> {t('forms.flatten')}</button>
      <span className="ml-auto text-sm text-[var(--muted)]" role="status">
        {message ?? (count === 0 ? t('forms.noFields') : count !== null ? t('forms.count', { count }) : '')}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------------------

function FormLayer({ doc, index, page, zoom }: { doc: OpenDoc; index: number; page: PageInfo; zoom: number }) {
  const [widgets, setWidgets] = useState<WidgetInfo[]>([])
  const highlight = useForms((s) => s.highlight)
  const adding = useForms((s) => s.adding)
  const ref = useRef<HTMLDivElement>(null)
  const [draw, setDraw] = useState<{ a: [number, number]; b: [number, number] } | null>(null)
  const [pending, setPending] = useState<Box | null>(null)
  const apply = useDocuments((s) => s.apply)
  const setValue = (name: string, value: string, current: string) => {
    if (value === current) {
      setOptimistic(({ [name]: _drop, ...rest }) => rest)
      return
    }
    setOptimistic((o) => ({ ...o, [name]: value }))
    // Об ошибке сообщает apply(). Здесь убираем неподтверждённое значение.
    void apply({ type: 'setField', name, value }).then(() => {
      if (useDocuments.getState().error) setOptimistic(({ [name]: _drop, ...rest }) => rest)
    })
  }

  // До подтверждения документом отображаем введённое значение. Привязываем его к имени поля для
  // согласования группы переключателей. Независимость от версии документа предотвращает сброс выбора
  // при завершении посторонней правки.
  const [optimistic, setOptimistic] = useState<Record<string, string>>({})

  useEffect(() => {
    let cancelled = false
    engine()
      .widgets(doc.id, index)
      .then((list) => {
        if (cancelled) return
        setWidgets(list)
        setOptimistic((o) => Object.fromEntries(Object.entries(o).filter(([name, v]) => !list.some((w) => w.name === name && w.value === v))))
      }, () => {})
    return () => {
      cancelled = true
    }
  }, [doc.id, doc.version, index])

  const px = (b: Box) => ({ left: (b[0] - page.x) * zoom, top: (b[1] - page.y) * zoom, width: (b[2] - b[0]) * zoom, height: (b[3] - b[1]) * zoom })
  const toPage = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / zoom + page.x, (e.clientY - r.top) / zoom + page.y]
  }
  const norm = (a: [number, number], b: [number, number]): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]

  return (
    <div
      ref={ref}
      className={`form-layer absolute inset-0 ${highlight ? 'form-highlight' : ''}`}
      style={{ pointerEvents: adding ? 'auto' : 'none', cursor: adding ? 'crosshair' : undefined }}
      onPointerDown={(e) => {
        if (!adding) return
        ;(e.target as Element).setPointerCapture(e.pointerId)
        const p = toPage(e)
        setDraw({ a: p, b: p })
      }}
      onPointerMove={(e) => draw && setDraw({ ...draw, b: toPage(e) })}
      onPointerUp={(e) => {
        if (!draw) return
        let r = norm(draw.a, toPage(e))
        setDraw(null)
        // Щелчок создаёт поле стандартного размера.
        if (r[2] - r[0] < 5 || r[3] - r[1] < 5) r = adding === 'checkbox' ? [r[0], r[1], r[0] + 14, r[1] + 14] : [r[0], r[1], r[0] + 180, r[1] + 22]
        setPending(r)
      }}
    >
      {widgets.map((w, i) => (
        <FieldInput key={`${w.name}-${i}`} w={w} value={optimistic[w.name] ?? w.value} onSet={(v) => setValue(w.name, v, w.value)} style={px(w.box)} zoom={zoom} />
      ))}
      {draw && <div className="absolute border-2 border-dashed border-[var(--accent)] bg-[var(--accent)]/10" style={px(norm(draw.a, draw.b))} />}
      {pending && <NewFieldPopover doc={doc} index={index} rect={pending} style={px(pending)} existing={widgets.map((w) => w.name)} onClose={() => setPending(null)} />}
    </div>
  )
}

/**
 * Поверх каждого виджета размещаем элемент ввода. Текст сохраняется при потере фокуса или по Enter,
 * выбор — сразу.
 */
function FieldInput({ w, value, onSet, style, zoom }: { w: WidgetInfo; value: string; onSet: (v: string) => void; style: React.CSSProperties; zoom: number }) {
  // Текст меняется локально до потери фокуса, остальные значения сохраняются сразу.
  const [text, setText] = useState(value)
  const [prev, setPrev] = useState(value)
  if (prev !== value) {
    // Показываем значение, изменённое извне при отмене или импорте.
    setPrev(value)
    setText(value)
  }
  const set = onSet
  const height = Number(style.height)
  // Нулевой размер означает автоматическую подгонку под рамку, как в просмотрщиках.
  const fontSize = w.fontSize ? w.fontSize * zoom : Math.max(8, Math.min(height * 0.65, 14 * zoom))
  const common = {
    'aria-label': w.tooltip || w.name,
    title: w.tooltip || w.name,
    disabled: w.readOnly,
    'data-field': w.name,
    className: `field-input ${w.required ? 'field-required' : ''}`,
  }

  switch (w.kind) {
    case 'text': {
      const props = {
        ...common,
        value: text,
        maxLength: w.maxLen,
        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setText(e.target.value),
        onBlur: () => text !== value && set(text),
        style: { ...style, fontSize, letterSpacing: w.comb && w.maxLen ? `${(Number(style.width) / w.maxLen - fontSize * 0.6)}px` : undefined },
      }
      return w.multiline ? (
        <textarea {...props} />
      ) : (
        <input {...props} type={w.password ? 'password' : 'text'} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      )
    }
    case 'checkbox':
      return <input {...common} type="checkbox" style={style} checked={value !== 'Off' && value !== ''} onChange={(e) => set(e.target.checked ? (w.onState ?? 'Yes') : 'Off')} />
    case 'radio':
      return <input {...common} type="radio" name={`radio-${w.name}`} style={style} checked={!!w.onState && value === w.onState} onChange={() => w.onState && set(w.onState)} aria-label={`${w.tooltip || w.name}: ${w.onState}`} />
    case 'combo':
    case 'list':
      return (
        <select {...common} style={{ ...style, fontSize }} size={w.kind === 'list' ? Math.max(2, w.options?.length ?? 2) : undefined} value={value} onChange={(e) => set(e.target.value)}>
          {w.kind === 'combo' && !w.options?.includes(value) && <option value={value}>{value}</option>}
          {w.options?.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      )
    default:
      // Кнопки действий и подписи здесь доступны только для просмотра.
      return <div className="field-static" style={style} title={w.name} />
  }
}

function NewFieldPopover({ doc, index, rect, style, existing, onClose }: { doc: OpenDoc; index: number; rect: Box; style: React.CSSProperties; existing: string[]; onClose: () => void }) {
  const { t } = useTranslation()
  const kind = useForms((s) => s.adding)!
  const apply = useDocuments((s) => s.apply)
  const [name, setName] = useState(() => {
    let i = 1
    while (existing.includes(`${kind}_${i}`)) i++
    return `${kind}_${i}`
  })
  const [options, setOptions] = useState('')
  const [required, setRequired] = useState(false)
  const [multiline, setMultiline] = useState(false)
  const [taken, setTaken] = useState(false)

  const submit = async () => {
    // Имена полей общие для документа. Проверяем все страницы.
    const all = await engine().formValues(doc.id)
    if (name in all) return setTaken(true)
    const field: NewField = { kind, name, rect, required, multiline: kind === 'text' && multiline, fontSize: 0, options: kind === 'combo' ? options.split('\n').map((s) => s.trim()).filter(Boolean) : undefined }
    await apply({ type: 'addField', page: index, field })
    useForms.getState().setAdding(null)
    onClose()
  }

  return (
    <form
      className="absolute z-20 w-64 space-y-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3 text-sm text-[var(--text)] shadow-xl"
      style={{ left: style.left, top: Number(style.top) + Number(style.height) + 6, pointerEvents: 'auto' }}
      onPointerDown={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <label className="block">
        <span className="text-xs text-[var(--muted)]">{t('forms.fieldName')}</span>
        <input autoFocus className="input w-full py-1" value={name} onChange={(e) => { setName(e.target.value); setTaken(false) }} required pattern="[^.]+" />
      </label>
      {taken && <p className="text-xs text-red-600">{t('forms.nameTaken')}</p>}
      {kind === 'combo' && (
        <label className="block">
          <span className="text-xs text-[var(--muted)]">{t('forms.options')}</span>
          <textarea className="input w-full py-1" rows={3} value={options} onChange={(e) => setOptions(e.target.value)} />
        </label>
      )}
      {kind === 'text' && <label className="flex items-center gap-2"><input type="checkbox" checked={multiline} onChange={(e) => setMultiline(e.target.checked)} /> {t('forms.multiline')}</label>}
      <label className="flex items-center gap-2"><input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> {t('forms.required')}</label>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn" onClick={() => { useForms.getState().setAdding(null); onClose() }}>{t('forms.cancel')}</button>
        <button type="submit" className="btn-primary py-1">{t('forms.create')}</button>
      </div>
    </form>
  )
}
