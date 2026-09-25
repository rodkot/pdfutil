import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'

const KEY = 'pdfutil.tourDone'

export const tourDone = (): boolean => {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return true
  }
}
const markDone = () => {
  try {
    localStorage.setItem(KEY, '1')
  } catch {
    /* Состояние не сохраняется. */
  }
}

/**
 * Шаги обзора. Поле target указывает на элемент с data-tour на главном экране или панели
 * инструментов.
 */
const STEPS: { id: string; target?: string }[] = [
  { id: 'welcome' },
  { id: 'drop', target: 'drop' },
  { id: 'tools', target: 'tools' },
  { id: 'palette', target: 'palette' },
  { id: 'privacy', target: 'privacy' },
  { id: 'modes' },
  { id: 'done' },
]

export const useTour = create<{ step: number | null; start(): void; next(): void; back(): void; skip(): void }>((set, get) => ({
  step: null,
  start: () => set({ step: 0 }),
  next: () => {
    const s = get().step
    if (s === null) return
    if (s >= STEPS.length - 1) get().skip()
    else set({ step: s + 1 })
  },
  back: () => set((st) => ({ step: st.step && st.step > 0 ? st.step - 1 : st.step })),
  skip: () => {
    markDone()
    set({ step: null })
  },
}))

const PAD = 8
const CARD_W = 360

/** Вводный обзор подсвечивает и объясняет элементы интерфейса. Пропустить можно на любом шаге. */
export function Tour() {
  const { t, i18n } = useTranslation()
  const { step, next, back, skip } = useTour()
  const [rect, setRect] = useState<DOMRect | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [cardH, setCardH] = useState(240)
  const current = step === null ? null : STEPS[step]

  // По фактической высоте карточки определяем, поместится ли она под подсветкой или над ней.
  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight)
  }, [step, rect])

  // Находим элемент шага, прокручиваем к нему, измеряем и отслеживаем изменение размеров окна.
  useLayoutEffect(() => {
    if (!current) return setRect(null)
    const el = current.target ? document.querySelector<HTMLElement>(`[data-tour="${current.target}"]`) : null
    if (!el || el.offsetParent === null) return setRect(null)
    el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior })
    const measure = () => setRect(el.getBoundingClientRect())
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [current])

  useEffect(() => {
    if (step === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skip()
      else if (e.key === 'ArrowRight' || e.key === 'Enter') next()
      else if (e.key === 'ArrowLeft') back()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [step, next, back, skip])

  if (step === null || !current) return null
  const last = step === STEPS.length - 1

  // Размещаем карточку под выделением, при нехватке места — над ним. Если цель занимает всё окно,
  // закрепляем карточку снизу для доступа к кнопкам.
  let cardStyle: React.CSSProperties = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
  if (rect) {
    const vw = window.innerWidth
    const vh = window.innerHeight
    const left = Math.max(12, Math.min(vw - CARD_W - 12, rect.left + rect.width / 2 - CARD_W / 2))
    const below = rect.bottom + PAD + 12
    if (below + cardH + 12 <= vh) cardStyle = { left, top: below }
    else if (rect.top - PAD - 12 - cardH >= 12) cardStyle = { left, bottom: vh - rect.top + PAD + 12 }
    else cardStyle = { left, bottom: 12 }
  }

  return (
    <div className="fixed inset-0 z-[70]" data-testid="tour" data-step={current.id}>
      {rect ? (
        <div
          data-testid="tour-spotlight"
          className="pointer-events-none absolute rounded-xl ring-2 ring-[var(--accent)]"
          style={{ left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2, boxShadow: '0 0 0 100vmax rgb(0 0 0 / 0.55)' }}
        />
      ) : (
        <div className="absolute inset-0 bg-black/55" />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        className="absolute flex flex-col gap-3 overflow-auto rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-2xl"
        style={{ width: CARD_W, maxWidth: 'calc(100vw - 24px)', maxHeight: 'calc(100vh - 24px)', ...cardStyle }}
      >
        <div className="flex items-start gap-2">
          <h2 id="tour-title" className="flex-1 font-medium">{t(`tour.steps.${current.id}.title`)}</h2>
          <button className="icon-btn -mt-1 -mr-1" onClick={skip} aria-label={t('tour.skip')}><X size={16} /></button>
        </div>
        <p className="text-sm">{t(`tour.steps.${current.id}.lead`)}</p>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {(t(`tour.steps.${current.id}.points`, { returnObjects: true }) as string[]).map((line, i) => <li key={i}>{line}</li>)}
        </ul>
        {i18n.exists(`tour.steps.${current.id}.hint`) && <p className="text-xs text-[var(--muted)]">{t(`tour.steps.${current.id}.hint`)}</p>}
        <div className="flex items-center gap-2 pt-1">
          <span className="text-xs text-[var(--muted)]">{step + 1} / {STEPS.length}</span>
          <button className="text-xs text-[var(--muted)] underline hover:text-[var(--text)]" onClick={skip}>{t('tour.skip')}</button>
          <span className="flex-1" />
          {step > 0 && <button className="btn" onClick={back}><ChevronLeft size={14} /> {t('tour.back')}</button>}
          <button className="btn-primary flex items-center gap-1" onClick={next} autoFocus>
            {last ? t('tour.finish') : t('tour.next')} {!last && <ChevronRight size={14} />}
          </button>
        </div>
      </div>
    </div>
  )
}
