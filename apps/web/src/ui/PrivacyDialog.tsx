import { Laptop, Lock, Server, ShieldCheck, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { useDocuments } from '../store/documents'
import { usePrivacy } from '../store/privacy'
import { wipeAll } from '../store/session'
import { wipeFacsimiles } from '../facsimile/store'
import { tools } from '../tools/registry'

export const usePrivacyDialog = create<{ open: boolean; show(): void; hide(): void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}))

/** Удаляет с устройства документы и запомненные настройки инструментов. */
export async function wipeEverything() {
  const s = useDocuments.getState()
  for (const d of [...s.docs]) s.close(d.id)
  await wipeAll()
  await wipeFacsimiles()
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('pdfutil.ctool.')) localStorage.removeItem(k)
  } catch {
    /* Хранилище пусто. */
  }
}

export function PrivacyDialog() {
  const { t } = useTranslation()
  const { open, hide } = usePrivacyDialog()
  const { localOnly, persist, setLocalOnly, setPersist } = usePrivacy()
  const [wiped, setWiped] = useState(false)
  if (!open) return null
  const serverTools = tools.filter((x) => x.runsOn === 'server')

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={hide}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="privacy-title"
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && hide()}
      >
        <header className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <ShieldCheck size={18} className="text-[var(--accent)]" />
          <h2 id="privacy-title" className="flex-1 font-medium">{t('privacy.title')}</h2>
          <button className="icon-btn" onClick={hide} aria-label={t('toolbar.close')}><X size={16} /></button>
        </header>
        <div className="space-y-4 overflow-auto p-4 text-sm">
          <ul className="space-y-2">
            <li className="flex gap-2"><Laptop size={16} className="mt-0.5 shrink-0 text-emerald-600" /><span>{t('privacy.local')}</span></li>
            <li className="flex gap-2"><Lock size={16} className="mt-0.5 shrink-0 text-emerald-600" /><span>{t('privacy.storage')}</span></li>
            <li className="flex gap-2"><Lock size={16} className="mt-0.5 shrink-0 text-emerald-600" /><span>{t('privacy.offline')}</span></li>
            <li className="flex gap-2"><Server size={16} className="mt-0.5 shrink-0 text-amber-600" /><span>{t('privacy.server', { tools: serverTools.map((x) => t(`tool.${x.id}`)).join(', ') })}</span></li>
            <li className="flex gap-2"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-600" /><span>{t('privacy.signing')}</span></li>
          </ul>

          <label className="flex items-start gap-2 rounded-lg border border-[var(--border)] p-3">
            <input type="checkbox" className="mt-0.5" checked={localOnly} onChange={(e) => setLocalOnly(e.target.checked)} />
            <span><b>{t('privacy.localOnly')}</b><span className="block text-xs text-[var(--muted)]">{t('privacy.localOnlyHint')}</span></span>
          </label>
          <label className="flex items-start gap-2 rounded-lg border border-[var(--border)] p-3">
            <input type="checkbox" className="mt-0.5" checked={persist} onChange={(e) => setPersist(e.target.checked)} />
            <span><b>{t('privacy.persist')}</b><span className="block text-xs text-[var(--muted)]">{t('privacy.persistHint')}</span></span>
          </label>

          <div className="flex items-center gap-3">
            <button
              className="btn border border-red-500/50 text-red-600"
              onClick={async () => {
                if (!confirm(t('privacy.wipeConfirm'))) return
                await wipeEverything()
                setWiped(true)
              }}
            >
              <Trash2 size={16} /> {t('privacy.wipe')}
            </button>
            {wiped && <span role="status" className="text-xs text-emerald-600">{t('privacy.wiped')}</span>}
          </div>
        </div>
      </div>
    </div>
  )
}
