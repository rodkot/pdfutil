import { create } from 'zustand'

/**
 * Признак открытия диалога пакетной обработки хранится отдельно для загрузки его кода по требованию.
 */
export const useBatch = create<{ open: boolean; show(): void; hide(): void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}))
