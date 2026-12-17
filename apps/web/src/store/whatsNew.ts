import { create } from 'zustand'
import { LATEST_RELEASE, RELEASES, type Release } from '../changelog'
import { tourDone, useTour } from './tour'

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
