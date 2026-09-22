/**
 * Клиент API PDFUtil без сохранения состояния (services/pdfutil/api.py). Файлы уходят с запросом,
 * результат приходит в ответе. Сервер не хранит документы.
 */
import { unzipSync } from 'fflate'
import { assertNetworkAllowed } from '../store/privacy'

export interface JsonSchemaProp {
  type?: 'string' | 'boolean' | 'integer' | 'number' | 'array'
  enum?: string[]
  default?: unknown
  title?: string
  description?: string
  minimum?: number
  maximum?: number
  minLength?: number
  items?: { type?: string; enum?: string[] }
}

export interface ServerTool {
  id: string
  category: string
  minFiles: number
  maxFiles: number
  accepts: string[]
  params: { properties?: Record<string, JsonSchemaProp>; required?: string[] }
}

export interface ResultFile {
  name: string
  mediaType: string
  data: Uint8Array
}

export class ServerError extends Error {}

function isLocalOnly(): boolean {
  try {
    assertNetworkAllowed()
    return false
  } catch {
    return true
  }
}

let toolsPromise: Promise<ServerTool[]> | null = null

export function fetchTools(): Promise<ServerTool[]> {
  if (isLocalOnly()) return Promise.reject(new ServerError('localOnly'))
  toolsPromise ??= fetch('/api/tools')
    .then((r) => {
      if (!r.ok) throw new ServerError('offline')
      return r.json() as Promise<ServerTool[]>
    })
    .catch((e) => {
      toolsPromise = null // Повторим при следующем обращении, когда сервер может стать доступен.
      throw e instanceof ServerError ? e : new ServerError('offline')
    })
  return toolsPromise
}

export type Progress = { stage: 'upload'; fraction: number } | { stage: 'process' } | { stage: 'download'; fraction: number }

const MEDIA_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf', zip: 'application/zip', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain', md: 'text/markdown', html: 'text/html', png: 'image/png', jpg: 'image/jpeg',
}

function filenameFrom(disposition: string | null): string {
  if (!disposition) return 'result'
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
  if (star) return decodeURIComponent(star[1])
  return /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? 'result'
}

/** Запускает серверный инструмент для выбранных файлов. XHR позволяет отслеживать отправку. */
export function runTool(
  tool: string,
  files: { name: string; blob: Blob }[],
  params: Record<string, unknown>,
  onProgress: (p: Progress) => void,
  signal?: AbortSignal,
): Promise<ResultFile[]> {
  try {
    assertNetworkAllowed()
  } catch {
    return Promise.reject(new ServerError('localOnly'))
  }
  return new Promise((resolve, reject) => {
    const form = new FormData()
    for (const f of files) form.append('files', f.blob, f.name)
    form.append('params', JSON.stringify(params))

    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/tools/${encodeURIComponent(tool)}`)
    xhr.responseType = 'arraybuffer'
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress({ stage: 'upload', fraction: e.loaded / e.total })
    xhr.upload.onload = () => onProgress({ stage: 'process' })
    xhr.onprogress = (e) => e.lengthComputable && onProgress({ stage: 'download', fraction: e.loaded / e.total })
    xhr.onerror = () => reject(new ServerError('offline'))
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'))
    xhr.onload = () => {
      if (xhr.status === 0 || xhr.status === 502 || xhr.status === 504) return reject(new ServerError('offline'))
      const body = new Uint8Array(xhr.response as ArrayBuffer)
      if (xhr.status !== 200) {
        let message = xhr.statusText
        try {
          const detail = JSON.parse(new TextDecoder().decode(body)).detail
          message = typeof detail === 'string' ? detail : Array.isArray(detail) ? detail.map((d) => d.msg).join('; ') : message
        } catch {
          // Для страницы ошибки прокси без JSON оставляем описание статуса.
        }
        return reject(new ServerError(message))
      }
      const name = filenameFrom(xhr.getResponseHeader('Content-Disposition'))
      const mediaType = xhr.getResponseHeader('Content-Type')?.split(';')[0] ?? 'application/octet-stream'
      resolve(xhr.getResponseHeader('X-PDFUtil-Bundle') ? unbundle(body) : [{ name, mediaType, data: body }])
    }
    signal?.addEventListener('abort', () => xhr.abort())
    xhr.send(form)
  })
}

/** Если результатов несколько, распаковываем полученный ZIP в отдельные файлы. */
export function unbundle(zip: Uint8Array): ResultFile[] {
  return Object.entries(unzipSync(zip)).map(([name, data]) => ({
    name,
    data,
    mediaType: MEDIA_BY_EXT[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream',
  }))
}
