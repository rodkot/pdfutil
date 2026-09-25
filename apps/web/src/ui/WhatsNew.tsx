import { Sparkles, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { LATEST_RELEASE, RELEASES, type Release } from '../changelog'
import { tourDone, useTour } from './Tour'

const KEY = 'pdfutil.seenRelease'

const seenRelease = (): string | null => {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}
const markSeen = () => {
  try {
    localStorage.setItem(KEY, LATEST_RELEASE)
  } catch {
    /* Состояние не сохраняется. */
  }
}

export const useWhatsNew = create<{ releases: Release[] | null; show(all?: boolean): void; hide(): void }>((set) => ({
  releases: null,
  show: (all = true) => set({ releases: all ? RELEASES : RELEASES.filter((r) => r.id > (seenRelease() ?? '')) }),
  hide: () => {
    markSeen()
    set({ releases: null })
  },
}))

/**
 * После обновления один раз показываем изменения после предыдущего посещения. При первом посещении
 * только запоминаем текущую версию.
 */
export function checkWhatsNew() {
  const seen = seenRelease()
  if (!seen) {
    markSeen()
    if (!tourDone()) useTour.getState().start()
    return
  }
  if (seen < LATEST_RELEASE) useWhatsNew.getState().show(false)
}

export function WhatsNewDialog() {
  const { t, i18n } = useTranslation()
  const { releases, hide } = useWhatsNew()
  if (!releases?.length) return null
  const lang: 'ru' | 'en' = i18n.language.startsWith('ru') ? 'ru' : 'en'
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={hide}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="whats-new-title"
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && hide()}
      >
        <header className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <Sparkles size={18} className="text-[var(--accent)]" />
          <h2 id="whats-new-title" className="flex-1 font-medium">{t('whatsNew.title')}</h2>
          <button className="icon-btn" onClick={hide} aria-label={t('toolbar.close')}><X size={16} /></button>
        </header>
        <div className="space-y-5 overflow-auto p-4 text-sm">
          {releases.map((r) => (
            <section key={r.id} data-release={r.id}>
              <h3 className="mb-1.5 font-medium">
                {r.title[lang]} <span className="font-normal text-[var(--muted)]">· {new Date(r.id).toLocaleDateString(i18n.language, { dateStyle: 'long' })}</span>
              </h3>
              <ul className="list-disc space-y-1 pl-5">
                {r.items[lang].map((item, i) => <li key={i}>{item}</li>)}
              </ul>
            </section>
          ))}
        </div>
        <footer className="flex justify-end border-t border-[var(--border)] px-4 py-3">
          <button className="btn-primary" onClick={hide} autoFocus>{t('whatsNew.ok')}</button>
        </footer>
      </div>
    </div>
  )
}
