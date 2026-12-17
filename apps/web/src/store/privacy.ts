/**
 * В настройках просмотрщика локальный режим блокирует все запросы с данными документа, а persist
 * сохраняет открытые документы в зашифрованном виде до закрытия вкладки.
 */
import { create } from 'zustand'
import { setPersistence } from './session'

interface Privacy {
  localOnly: boolean
  persist: boolean
  setLocalOnly(on: boolean): void
  setPersist(on: boolean): void
}

const KEY = 'pdfutil.privacy'

// В старых версиях настройки преобразования HTML включали вставленный документ.
try {
  const key = 'pdfutil.ctool.fromHtml'
  const settings = JSON.parse(localStorage.getItem(key) ?? '{}')
  if ('markdown' in settings) {
    delete settings.markdown
    localStorage.setItem(key, JSON.stringify(settings))
  }
} catch {
  /* Хранилище недоступно. */
}

function load(): Pick<Privacy, 'localOnly' | 'persist'> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Privacy>
    return { localOnly: v.localOnly === true, persist: v.persist !== false }
  } catch {
    return { localOnly: false, persist: true }
  }
}

function save(p: Pick<Privacy, 'localOnly' | 'persist'>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    /* Настройки действуют до перезагрузки. */
  }
}

const initial = load()
setPersistence(initial.persist)

export const usePrivacy = create<Privacy>((set, get) => ({
  ...initial,
  setLocalOnly: (localOnly) => {
    set({ localOnly })
    save({ localOnly, persist: get().persist })
  },
  setPersist: (persist) => {
    set({ persist })
    setPersistence(persist)
    save({ localOnly: get().localOnly, persist })
  },
}))

/** Сетевые функции выбрасывают эту ошибку при включённом локальном режиме. */
export class LocalOnlyError extends Error {
  constructor() {
    super('localOnly')
  }
}

export function assertNetworkAllowed() {
  if (usePrivacy.getState().localOnly) throw new LocalOnlyError()
}

export const usePrivacyDialog = create<{ open: boolean; show(): void; hide(): void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}))
