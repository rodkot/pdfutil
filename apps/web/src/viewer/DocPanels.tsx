import { Download, Layers, Paperclip, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { engine } from '../engine/client'
import type { AttachmentInfo } from '../engine/pageops'
import { useDocuments, type OpenDoc } from '../store/documents'
import { pickFiles, saveBytes } from '../ui/files'

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Перечитываем данные движка при изменении документа. */
function useDocData<T>(doc: OpenDoc, load: (id: string) => Promise<T>, initial: T): T {
  const [data, setData] = useState<T>(initial)
  useEffect(() => {
    let live = true
    load(doc.id).then((d) => live && setData(d), () => {})
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, doc.version])
  return data
}

export function AttachmentsPanel({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const apply = useDocuments((s) => s.apply)
  const files = useDocData<AttachmentInfo[]>(doc, (id) => engine().attachments(id), [])

  const add = async () => {
    for (const f of await pickFiles({ multiple: true })) {
      await apply({ type: 'attach', spec: { name: f.name, data: new Uint8Array(await f.arrayBuffer()), mimeType: f.type } })
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-[var(--border)] p-2">
        <Paperclip size={14} className="text-[var(--muted)]" />
        <span className="flex-1 text-xs font-medium">{t('sidebar.attachments')}</span>
        <button className="icon-btn" onClick={() => void add()} title={t('sidebar.attach')} aria-label={t('sidebar.attach')}><Plus size={16} /></button>
      </div>
      {files.length === 0 ? (
        <p className="p-4 text-sm text-[var(--muted)]">{t('sidebar.noAttachments')}</p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-auto p-2 text-sm">
          {files.map((f) => (
            <li key={f.name} className="group flex items-center gap-1 rounded-md px-2 py-1.5 hover:bg-[var(--hover)]" data-attachment={f.name}>
              <span className="min-w-0 flex-1">
                <span className="block truncate" title={f.name}>{f.name}</span>
                <span className="block truncate text-xs text-[var(--muted)]">{[formatSize(f.size), f.description].filter(Boolean).join(' · ')}</span>
              </span>
              <button
                className="icon-btn"
                title={t('sidebar.saveAttachment')}
                aria-label={`${t('sidebar.saveAttachment')} ${f.name}`}
                onClick={async () => {
                  const data = await engine().attachmentData(doc.id, f.name)
                  if (data) saveBytes(f.name, data, f.mimeType || 'application/octet-stream')
                }}
              >
                <Download size={14} />
              </button>
              <button className="icon-btn" title={t('sidebar.removeAttachment')} aria-label={`${t('sidebar.removeAttachment')} ${f.name}`} onClick={() => void apply({ type: 'detach', name: f.name })}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function LayersPanel({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const apply = useDocuments((s) => s.apply)
  const layers = useDocData(doc, (id) => engine().layers(id), [] as { name: string; visible: boolean }[])

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-[var(--border)] p-2">
        <Layers size={14} className="text-[var(--muted)]" />
        <span className="flex-1 text-xs font-medium">{t('sidebar.layers')}</span>
      </div>
      {layers.length === 0 ? (
        <p className="p-4 text-sm text-[var(--muted)]">{t('sidebar.noLayers')}</p>
      ) : (
        <ul className="min-h-0 flex-1 space-y-1 overflow-auto p-2 text-sm">
          {layers.map((l, i) => (
            <li key={i}>
              <label className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-[var(--hover)]">
                <input
                  type="checkbox"
                  checked={l.visible}
                  onChange={(e) => void apply({ type: 'setLayers', visible: layers.map((x, k) => (k === i ? e.target.checked : x.visible)) })}
                />
                <span className="truncate">{l.name || `#${i + 1}`}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {layers.length > 0 && <p className="border-t border-[var(--border)] p-2 text-xs text-[var(--muted)]">{t('sidebar.layersHint')}</p>}
    </div>
  )
}
