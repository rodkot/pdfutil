/**
 * Подписание ключами КриптоПро CSP из токенов и контейнеров реестра через КриптоПро ЭЦП Browser
 * plug-in. Вычисляем хеш «Стрибог» для диапазона байтов PDF или файла. Плагин подписывает хеш и
 * возвращает отсоединённую подпись CAdES-BES. Ключ остаётся в CSP. Обёртка `crypto-pro` и API плагина
 * загружаются по запросу. В тестах подставляем в `window.__pdfutilCryptoPro` заглушку с теми же тремя
 * методами.
 */
import { GOST_OID, gostPublicKey } from './gost'
import { ab, certInfo, type CertInfo } from './pkcs12'
import * as pkijs from 'pkijs'

export interface PluginCertificate {
  thumbprint: string
  der: Uint8Array
  info: CertInfo
  /** Алгоритм хеширования ключа — Стрибог 256/512 или ГОСТ Р 34.11-94 для ключей 2001 года. */
  digestOid: string
}

export interface CryptoProApi {
  available(): Promise<boolean>
  certificates(): Promise<{ thumbprint: string; der: Uint8Array }[]>
  /** Отсоединённая подпись CAdES-BES по хешу. Возвращаем CMS в DER. */
  signHash(thumbprint: string, hash: Uint8Array, digestOid: string): Promise<Uint8Array>
}

declare global {
  interface Window {
    __pdfutilCryptoPro?: CryptoProApi
  }
}

const HASH_ALG: Record<string, number> = {
  [GOST_OID.digest94]: 100, // Константа CADESCOM_HASH_ALGORITHM_CP_GOST_3411
  [GOST_OID.digest2012_256]: 101,
  [GOST_OID.digest2012_512]: 102,
}

const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/\s+/g, '')), (c) => c.charCodeAt(0))
const hex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('')

async function realApi(): Promise<CryptoProApi> {
  const cp = await import('crypto-pro')
  return {
    async available() {
      try {
        await cp.isValidSystemSetup()
        return true
      } catch {
        return false
      }
    },
    async certificates() {
      const list = await cp.getUserCertificates()
      const out: { thumbprint: string; der: Uint8Array }[] = []
      for (const c of list) {
        try {
          out.push({ thumbprint: c.thumbprint, der: unb64(await c.exportBase64()) })
        } catch {
          /* Пропускаем сертификаты, которые плагин не может экспортировать. */
        }
      }
      return out
    },
    async signHash(thumbprint, hash, digestOid) {
      const alg = HASH_ALG[digestOid]
      if (!alg) throw new Error(`The plug-in can't sign with ${digestOid}`)
      return unb64(await cp.createDetachedSignature(thumbprint, hex(hash), { hashedAlgorithm: alg }))
    },
  }
}

export const cryptoProApi = (): Promise<CryptoProApi> => (window.__pdfutilCryptoPro ? Promise.resolve(window.__pdfutilCryptoPro) : realApi())

/** Доступные в расширении сертификаты и необходимые сведения о них. */
export async function pluginCertificates(): Promise<PluginCertificate[]> {
  const api = await cryptoProApi()
  const list = await api.certificates()
  const out: PluginCertificate[] = []
  for (const { thumbprint, der } of list) {
    try {
      const cert = pkijs.Certificate.fromBER(ab(der))
      const { alg } = gostPublicKey(cert.subjectPublicKeyInfo)
      out.push({ thumbprint, der, info: certInfo(der), digestOid: alg.digestOid })
    } catch {
      /* Путь через расширение предназначен для сертификатов с ключами ГОСТ. */
    }
  }
  return out
}

export async function pluginSignHash(cert: PluginCertificate, hash: Uint8Array): Promise<Uint8Array> {
  return (await cryptoProApi()).signHash(cert.thumbprint, hash, cert.digestOid)
}
