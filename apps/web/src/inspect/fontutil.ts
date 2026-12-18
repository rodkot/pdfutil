/**
 * Открываем Fontutil в новой вкладке с фрагментом #from=pdfutil. После сообщения о готовности
 * передаём через postMessage на точный адрес получателя только шрифт и, для CID, соответствия глифов
 * кодам из ToUnicode. Они нужны для восстановления cmap в подмножествах iText и OpenPDF. Документ не
 * передаём.
 */
import { usePrivacy } from '../store/privacy'

export function fontutilOrigin(value?: string): string {
  if (!value?.trim() || !URL.canParse(value)) return ''
  const url = new URL(value)
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return ''
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  return url.protocol === 'https:' || (local && url.protocol === 'http:') ? url.origin : ''
}

export const FONTUTIL_URL = fontutilOrigin(import.meta.env.VITE_FONTUTIL_URL)

/**
 * Fontutil через fontTools читает TrueType и OpenType. Отдельные программы CFF и Type 1 не
 * поддерживаются.
 */
export const fontutilCanOpen = (ext: string) => ext === 'ttf' || ext === 'otf'

/**
 * Вызывайте прямо из обработчика щелчка. Вкладка открывается сразу, шрифт передаётся после
 * готовности.
 */
export interface FontHandoff {
  name: string
  data: Uint8Array
  /**
   * Соответствия из ToUnicode документа. При отсутствии таблицы или наличии собственной cmap значение
   * равно null.
   */
  glyphUnicode?: [number, number][] | null
}

export function openInFontutil(font: Promise<FontHandoff>): Promise<void> {
  if (usePrivacy.getState().localOnly) return Promise.reject(new Error('localOnly'))
  if (!FONTUTIL_URL) return Promise.reject(new Error('unconfigured'))
  const origin = FONTUTIL_URL
  // Открываем вкладку синхронно при щелчке, чтобы браузер её не заблокировал.
  const win = window.open(`${FONTUTIL_URL}/#from=pdfutil`, '_blank')
  if (!win) return Promise.reject(new Error('popup'))
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMessage)
      reject(new Error('timeout'))
    }, 30_000)
    function onMessage(e: MessageEvent) {
      if (e.origin !== origin || e.source !== win || (e.data as { type?: string })?.type !== 'fontutil:ready') return
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      font.then(({ name, data, glyphUnicode }) => {
        const copy = data.slice()
        win!.postMessage({ type: 'pdfutil:font', name, data: copy.buffer, glyphUnicode: glyphUnicode ?? undefined }, origin, [copy.buffer])
        resolve()
      }, (err) => {
        win!.close()
        reject(err)
      })
    }
    window.addEventListener('message', onMessage)
  })
}
