/**
 * Открываем из буфера PDF, изображения по одному на страницу и их представление в Base64, включая
 * data: и обрамление PEM. Поддерживаем Ctrl+V вне полей ввода и API буфера обмена.
 */
import { engine } from '../engine/client'
import i18n from '../i18n'
import { useDocuments } from '../store/documents'
import { isPdf } from './files'
import { imageBytes } from './images'

const IMAGE_SIGNATURES: [number[], string][] = [
  [[0x89, 0x50, 0x4e, 0x47], 'image/png'],
  [[0xff, 0xd8, 0xff], 'image/jpeg'],
  [[0x47, 0x49, 0x46, 0x38], 'image/gif'],
  [[0x42, 0x4d], 'image/bmp'],
  [[0x49, 0x49, 0x2a, 0x00], 'image/tiff'],
  [[0x4d, 0x4d, 0x00, 0x2a], 'image/tiff'],
]

/** Определяем тип данных по сигнатуре первых байтов. */
export function sniff(bytes: Uint8Array): 'pdf' | string | null {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024))
  if (head.includes('%PDF-')) return 'pdf'
  for (const [sig, type] of IMAGE_SIGNATURES) if (sig.every((b, i) => bytes[i] === b)) return type
  if (bytes.length > 12 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP') return 'image/webp'
  return null
}

/**
 * Извлекает байты из Base64 с необязательным префиксом data: или обрамлением PEM. При неудаче
 * возвращает null.
 */
export function decodeBase64Text(text: string): { bytes: Uint8Array; name?: string } | null {
  let body = text.trim()
  if (!body) return null
  let name: string | undefined
  const dataUrl = /^data:([^;,]*)(;[^,]*)?,/i.exec(body)
  if (dataUrl) {
    const isB64 = /;base64/i.test(dataUrl[2] ?? '')
    body = body.slice(dataUrl[0].length)
    if (!isB64) {
      try {
        const bytes = new TextEncoder().encode(decodeURIComponent(body))
        return { bytes }
      } catch {
        return null
      }
    }
    if (dataUrl[1] === 'application/pdf') name = 'clipboard.pdf'
  }
  body = body.replace(/-----(BEGIN|END)[^-]*-----/g, '')
  const compact = body.replace(/\s+/g, '')
  // В скопированных строках часто встречается вариант Base64 для URL.
  const std = compact.replace(/-/g, '+').replace(/_/g, '/')
  if (std.length < 16 || !/^[A-Za-z0-9+/]+=*$/.test(std)) return null
  try {
    const padded = std + '='.repeat((4 - (std.length % 4)) % 4)
    const bin = atob(padded)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return { bytes, name }
  } catch {
    return null
  }
}

export interface ClipboardPayload {
  files: File[]
  text: string
}

/** Открывает содержимое и возвращает результат или выбрасывает ошибку с ключом перевода. */
export async function openFromClipboard(payload: ClipboardPayload): Promise<'pdf' | 'images'> {
  const store = useDocuments.getState()
  const pdfs = payload.files.filter(isPdf)
  const images = payload.files.filter((f) => f.type.startsWith('image/'))
  if (pdfs.length) {
    await store.openFiles(pdfs)
    return 'pdf'
  }
  if (images.length) {
    await openImages(images.map((f) => ({ name: f.name || 'image', file: f })))
    return 'images'
  }
  const decoded = decodeBase64Text(payload.text)
  if (decoded) {
    const kind = sniff(decoded.bytes)
    if (kind === 'pdf') {
      await store.openBytes(decoded.name ?? 'clipboard.pdf', decoded.bytes)
      return 'pdf'
    }
    if (kind) {
      await openImages([{ name: 'clipboard', file: new File([decoded.bytes as BlobPart], 'clipboard', { type: kind }) }])
      return 'images'
    }
    throw new Error(i18n.t('clipboard.unknownData'))
  }
  if (payload.text.trim()) throw new Error(i18n.t('clipboard.notBase64'))
  throw new Error(i18n.t('clipboard.empty'))
}

async function openImages(items: { name: string; file: File }[]) {
  const bytes = await Promise.all(items.map((i) => imageBytes(i.file)))
  const pdf = await engine().imagesToPdf(bytes, { pageSize: 'fit', margin: 0 })
  const name = items.length === 1 ? items[0].name.replace(/\.[^.]+$/, '') + '.pdf' : 'clipboard.pdf'
  await useDocuments.getState().openBytes(name, pdf)
}

/** Для чтения через асинхронный API нужны действие пользователя и разрешение. */
export async function readClipboard(): Promise<ClipboardPayload> {
  const payload: ClipboardPayload = { files: [], text: '' }
  if (!navigator.clipboard?.read) {
    payload.text = (await navigator.clipboard?.readText?.()) ?? ''
    return payload
  }
  const items = await navigator.clipboard.read()
  for (const item of items) {
    for (const type of item.types) {
      if (type === 'text/plain') {
        payload.text = await (await item.getType(type)).text()
      } else if (type === 'application/pdf' || type.startsWith('image/')) {
        const blob = await item.getType(type)
        payload.files.push(new File([blob], type === 'application/pdf' ? 'clipboard.pdf' : `clipboard.${type.split('/')[1]}`, { type }))
      }
    }
  }
  return payload
}

/** Данные события вставки. */
export function payloadOf(e: ClipboardEvent): ClipboardPayload {
  const dt = e.clipboardData
  return { files: dt ? [...dt.files] : [], text: dt?.getData('text/plain') ?? '' }
}

/** В поле ввода оставляем обработку вставки самому полю. */
export function typingTarget(el: EventTarget | null): boolean {
  const node = el as HTMLElement | null
  return !!node && (node.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(node.tagName))
}
