import { RefreshCw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { registerSW } from 'virtual:pwa-register'

/**
 * Сервис-воркер кэширует интерфейс, движок PDF и ресурсы OCR. При выходе новой сборки панель
 * предлагает перезагрузить страницу. Готовность к автономной работе отдельно не показываем. Кэш
 * описан в настройках конфиденциальности. Документы остаются в зашифрованном хранилище вкладки.
 */
export function UpdateToast() {
  const { t } = useTranslation()
  const [state, setState] = useState<'idle' | 'update'>('idle')
  const [update, setUpdate] = useState<(() => Promise<void>) | null>(null)

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const run = registerSW({
      immediate: true,
      onNeedRefresh: () => {
        setUpdate(() => () => run(true))
        setState('update')
      },
    })
  }, [])

  if (state === 'idle') return null
  return (
    <div aria-live="polite" className="fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-2 text-sm shadow-xl" data-testid="pwa-toast" data-state={state}>
      <span>{t('pwa.update')}</span>
      <button className="btn-primary flex items-center gap-1" onClick={() => void update?.()}><RefreshCw size={14} /> {t('pwa.reload')}</button>
      <button className="icon-btn" onClick={() => setState('idle')} aria-label={t('toolbar.close')}><X size={14} /></button>
    </div>
  )
}
