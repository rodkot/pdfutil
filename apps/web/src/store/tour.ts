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
export const STEPS: { id: string; target?: string }[] = [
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
