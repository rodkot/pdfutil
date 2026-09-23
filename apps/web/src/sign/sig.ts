/**
 * Подписи CMS произвольных файлов .sig. Проверяем присоединённые и отсоединённые подписи RSA, ECDSA и
 * ГОСТ. С загруженным ключом создаём отсоединённые подписи CAdES-BES.
 */
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'
import { buildCms, digestFor, verifySigner, type SignerCheck, type TimestampFetcher } from './cms'
import { ab, type SigningIdentity } from './pkcs12'

export interface FileSignatureCheck {
  /** Контейнер CMS включает содержимое файла, то есть подпись присоединённая. */
  attached: boolean
  /** Данные, извлечённые из присоединённой подписи. */
  content: Uint8Array | null
  signers: SignerCheck[]
  error?: string
}

const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

/** Принимаем исходный DER и Base64 с обрамлением PEM или без него. */
export function cmsBytes(input: Uint8Array): Uint8Array {
  if (input[0] === 0x30) return input
  const text = new TextDecoder().decode(input)
  const body = text.replace(/-----(BEGIN|END)[^-]*-----/g, '').replace(/\s+/g, '')
  if (/^[A-Za-z0-9+/=]+$/.test(body)) {
    try {
      const der = unb64(body)
      if (der[0] === 0x30) return der
    } catch {
      /* Продолжаем разбор следующим способом. */
    }
  }
  throw new Error('Not a CMS signature (expected DER or base64)')
}

/**
 * Проверяем каждого подписанта CMS по данным data при отсоединённой подписи или по вложенному
 * содержимому при присоединённой.
 */
export async function verifyCmsFile(sig: Uint8Array, data: Uint8Array | null, trusted: Uint8Array[] = []): Promise<FileSignatureCheck> {
  let sd: pkijs.SignedData
  try {
    const info = pkijs.ContentInfo.fromBER(ab(cmsBytes(sig)))
    sd = new pkijs.SignedData({ schema: info.content })
  } catch (e) {
    return { attached: false, content: null, signers: [], error: (e as Error).message }
  }
  const attached = !!sd.encapContentInfo.eContent
  const content = attached ? new Uint8Array(sd.encapContentInfo.eContent!.getValue()) : null
  const covered = attached ? null : data
  if (!attached && !data) return { attached, content, signers: [], error: 'detached signature: the signed file is needed' }
  const signers: SignerCheck[] = []
  for (let i = 0; i < sd.signerInfos.length; i++) signers.push(await verifySigner(sd, i, covered, trusted))
  return { attached, content, signers }
}

/** Отсоединённая подпись CAdES-BES в DER для данных data с указанием времени. */
export async function signFileDetached(id: SigningIdentity, data: Uint8Array, timestamp?: TimestampFetcher): Promise<Uint8Array> {
  return buildCms(id, await digestFor(id, data), timestamp, { signingTime: new Date() })
}

/** Оформление в стиле PEM для передачи .sig в текстовом виде. */
export function pemCms(der: Uint8Array): string {
  const b64 = btoa(String.fromCharCode(...der))
  return `-----BEGIN CMS-----\n${b64.replace(/(.{64})/g, '$1\n').trim()}\n-----END CMS-----\n`
}

export { asn1js }
