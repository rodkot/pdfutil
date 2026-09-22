import { create } from 'zustand'

type Adding = 'text' | 'checkbox' | 'combo'

interface FormsState {
  /** Подкрашиваем поля для наглядности, как при подсветке полей в Acrobat. */
  highlight: boolean
  /** Тип создаваемого поля, если оно есть. */
  adding: Adding | null
  message: string | null
  setHighlight(on: boolean): void
  setAdding(kind: Adding | null): void
  setMessage(m: string | null): void
}

export const useForms = create<FormsState>((set) => ({
  highlight: true,
  adding: null,
  message: null,
  setHighlight: (highlight) => set({ highlight }),
  setAdding: (adding) => set({ adding }),
  setMessage: (message) => set({ message }),
}))
