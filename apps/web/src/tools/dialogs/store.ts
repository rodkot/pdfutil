import { create } from 'zustand'

/** Открытый диалог локального инструмента, если он есть. */
export const useClientTool = create<{ id: string | null; open(id: string): void; close(): void }>((set) => ({
  id: null,
  open: (id) => set({ id }),
  close: () => set({ id: null }),
}))
