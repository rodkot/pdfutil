import { create } from 'zustand'

/** В режиме single одна страница в строке, в spread две, в book обложка отдельно, затем пары. */
export type PageLayout = 'single' | 'spread' | 'book'

interface ViewSettings {
  layout: PageLayout
  night: boolean
  presenting: boolean
  setLayout(layout: PageLayout): void
  toggleNight(): void
  setPresenting(on: boolean): void
}

const KEY = 'pdfutil.view'

function load(): Pick<ViewSettings, 'layout' | 'night'> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ViewSettings>
    return { layout: v.layout === 'spread' || v.layout === 'book' ? v.layout : 'single', night: v.night === true }
  } catch {
    return { layout: 'single', night: false }
  }
}

function save(v: Pick<ViewSettings, 'layout' | 'night'>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(v))
  } catch {
    /* Только до перезагрузки страницы */
  }
}

export const useView = create<ViewSettings>((set, get) => ({
  ...load(),
  presenting: false,
  setLayout: (layout) => {
    set({ layout })
    save({ layout, night: get().night })
  },
  toggleNight: () => {
    const night = !get().night
    set({ night })
    save({ layout: get().layout, night })
  },
  setPresenting: (presenting) => set({ presenting }),
}))

/** Строки индексов страниц для выбранного макета. */
export function pageRows(count: number, layout: PageLayout): number[][] {
  const rows: number[][] = []
  let i = 0
  if (layout === 'book' && count > 0) rows.push([i++])
  const per = layout === 'single' ? 1 : 2
  while (i < count) {
    rows.push(Array.from({ length: Math.min(per, count - i) }, (_, k) => i + k))
    i += per
  }
  return rows
}
