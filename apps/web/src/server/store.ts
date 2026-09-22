import { create } from 'zustand'

/** Открытый диалог серверного инструмента, если он есть. */
export const useServerTool = create<{ id: string | null; open(id: string): void; close(): void }>((set) => ({
  id: null,
  open: (id) => set({ id }),
  close: () => set({ id: null }),
}))
