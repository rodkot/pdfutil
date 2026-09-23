/**
 * В хранилище доверия находятся корневые и промежуточные сертификаты, которыми могут завершаться
 * проверяемые цепочки. Открытые данные сертификатов сохраняем в localStorage на устройстве. Принимаем
 * DER, PEM с несколькими записями и наборы PKCS#7 (.p7b).
 */
import * as pkijs from 'pkijs'
import { create } from 'zustand'
import { ab, certInfo, type CertInfo } from './pkcs12'

const KEY = 'pdfutil.trust'

export interface TrustedCert {
  der: Uint8Array
  info: CertInfo
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

function load(): TrustedCert[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]
    return list.flatMap((s) => {
      try {
        const der = unb64(s)
        return [{ der, info: certInfo(der) }]
      } catch {
        return []
      }
    })
  } catch {
    return []
  }
}

function save(certs: TrustedCert[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(certs.map((c) => b64(c.der))))
  } catch {
    /* Только до перезагрузки */
  }
}

/** Сертификаты из файла DER, PEM или PKCS#7. */
export function certificatesFromFile(data: Uint8Array): Uint8Array[] {
  const text = new TextDecoder().decode(data)
  const pem = [...text.matchAll(/-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+)-----END CERTIFICATE-----/g)].map((m) => unb64(m[1].replace(/\s+/g, '')))
  if (pem.length) return pem
  const der = /^\s*[A-Za-z0-9+/=\s]+$/.test(text) && !text.startsWith('0') ? tryBase64(text) ?? data : data
  try {
    return [new Uint8Array(pkijs.Certificate.fromBER(ab(der)).toSchema().toBER())]
  } catch {
    /* Файл не является отдельным сертификатом. */
  }
  try {
    const info = pkijs.ContentInfo.fromBER(ab(der))
    const sd = new pkijs.SignedData({ schema: info.content })
    return (sd.certificates ?? []).filter((c): c is pkijs.Certificate => c instanceof pkijs.Certificate).map((c) => new Uint8Array(c.toSchema().toBER()))
  } catch {
    return []
  }
}

function tryBase64(text: string): Uint8Array | null {
  try {
    return unb64(text.replace(/\s+/g, ''))
  } catch {
    return null
  }
}

export const useTrust = create<{ certs: TrustedCert[]; add(ders: Uint8Array[]): number; remove(index: number): void }>((set, get) => ({
  certs: load(),
  add: (ders) => {
    const existing = get().certs
    const fresh: TrustedCert[] = []
    for (const der of ders) {
      if ([...existing, ...fresh].some((c) => c.der.length === der.length && c.der.every((b, i) => b === der[i]))) continue
      try {
        fresh.push({ der, info: certInfo(der) })
      } catch {
        /* Элемент не является сертификатом. */
      }
    }
    const certs = [...existing, ...fresh]
    save(certs)
    set({ certs })
    return fresh.length
  },
  remove: (index) => {
    const certs = get().certs.filter((_, i) => i !== index)
    save(certs)
    set({ certs })
  },
}))

export const trustedDers = () => useTrust.getState().certs.map((c) => c.der)
