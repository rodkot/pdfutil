/**
 * Подписываем ключами КриптоПро CSP на токенах или в контейнерах реестра. Расширение КриптоПро CAdES
 * подписывает вычисленный хеш диапазона PDF или файла и возвращает отсоединённую подпись CAdES-BES.
 * Ключ остаётся в CSP. Загружаем CAdES только после выбора расширения.
 */
import { gostPublicKey } from './gost'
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

export async function cryptoProApi(): Promise<CryptoProApi> {
  return (await import('./cades')).cadesApi
}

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
