/**
 * Команда «Открыть в Fontutil» передаёт встроенный шрифт сервису Fontutil в новой вкладке. Сервис
 * открывается с #from=pdfutil и сообщает о готовности. Через postMessage передаём только байты
 * шрифта, указывая точный адрес получателя. Документ остаётся в браузере.
 */
import { usePrivacy } from '../store/privacy'

export const FONTUTIL_URL = (import.meta.env.VITE_FONTUTIL_URL as string | undefined) ?? 'https://fontutil.example'

/**
 * Fontutil через fontTools читает TrueType и OpenType. Отдельные программы CFF и Type 1 не
 * поддерживаются.
 */
export const fontutilCanOpen = (ext: string) => ext === 'ttf' || ext === 'otf'

/**
 * Вызывайте прямо из обработчика щелчка. Вкладка открывается сразу, шрифт передаётся после
 * готовности.
 */
export function openInFontutil(font: Promise<{ name: string; data: Uint8Array }>): Promise<void> {
  if (usePrivacy.getState().localOnly) return Promise.reject(new Error('localOnly'))
  const origin = new URL(FONTUTIL_URL).origin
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
      font.then(({ name, data }) => {
        const copy = data.slice()
        win!.postMessage({ type: 'pdfutil:font', name, data: copy.buffer }, origin, [copy.buffer])
        resolve()
      }, (err) => {
        win!.close()
        reject(err)
      })
    }
    window.addEventListener('message', onMessage)
  })
}
