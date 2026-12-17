/** Сценарий поставщика помещает в window объект Promise для отслеживания готовности API CAdES. */
import '@bsp-team/cadesplugin_api.js'
import type { CryptoProApi } from './cryptoPro'
import { GOST_OID } from './gost'

type Result<T> = T | Promise<T>
interface Certificate {
  Thumbprint: Result<string>
  Export(encoding: number): Result<string>
}
interface Certificates {
  Count: Result<number>
  Item(index: number): Result<Certificate>
  Find(kind: number, value?: string | number): Result<Certificates>
}

interface Objects {
  'CAdESCOM.About': {
    PluginVersion: Result<string>
    Version: Result<string>
    CSPVersion(): Result<string>
  }
  'CAdESCOM.Store': {
    Open(location: number, name: string, mode: number): Result<void>
    Certificates: Result<Certificates>
    Close(): Result<void>
  }
  'CADESCOM.CPAttribute': object
  'CAdESCOM.CPSigner': { AuthenticatedAttributes2: Result<{ Add(attribute: object): Result<void> }> }
  'CAdESCOM.HashedData': { SetHashValue(hex: string): Result<void> }
  'CAdESCOM.CadesSignedData': { SignHash(hash: object, signer: object, format: number): Result<string> }
}

interface CadesPlugin extends Promise<void> {
  CreateObjectAsync?<K extends keyof Objects>(name: K): Promise<Objects[K]>
  CreateObject<K extends keyof Objects>(name: K): Objects[K]
  CAPICOM_CURRENT_USER_STORE: number
  CAPICOM_MY_STORE: string
  CAPICOM_STORE_OPEN_MAXIMUM_ALLOWED: number
  CAPICOM_CERTIFICATE_FIND_TIME_VALID: number
  CAPICOM_CERTIFICATE_FIND_EXTENDED_PROPERTY: number
  CAPICOM_CERTIFICATE_FIND_SHA1_HASH: number
  CAPICOM_CERTIFICATE_INCLUDE_WHOLE_CHAIN: number
  CADESCOM_AUTHENTICATED_ATTRIBUTE_SIGNING_TIME: number
  CADESCOM_PKCS7_TYPE: number
}

declare global {
  interface Window {
    cadesplugin: CadesPlugin
  }
}

const cp = window.cadesplugin
const CAPICOM_PROPID_KEY_PROV_INFO = 2
const HASH_ALG: Record<string, number> = {
  [GOST_OID.digest94]: 100,
  [GOST_OID.digest2012_256]: 101,
  [GOST_OID.digest2012_512]: 102,
}
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/\s+/g, '')), (c) => c.charCodeAt(0))
const hex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('')

// Обмен с нативным приложением использует асинхронные методы. Старые расширения предоставляют свойства
// для записи.
function create<K extends keyof Objects>(name: K): Result<Objects[K]> {
  return cp.CreateObjectAsync ? cp.CreateObjectAsync(name) : cp.CreateObject(name)
}

async function set(target: object, name: string, value: unknown) {
  if (cp.CreateObjectAsync) await Reflect.get(target, 'propset_' + name).call(target, value)
  else Object.assign(target, { [name]: value })
}

async function withStore<T>(read: (certificates: Certificates) => Promise<T>): Promise<T> {
  await cp
  const store = await create('CAdESCOM.Store')
  await store.Open(cp.CAPICOM_CURRENT_USER_STORE, cp.CAPICOM_MY_STORE, cp.CAPICOM_STORE_OPEN_MAXIMUM_ALLOWED)
  try {
    return await read(await store.Certificates)
  } finally {
    await store.Close()
  }
}

export const cadesApi: CryptoProApi = {
  async available() {
    try {
      await cp
      const about = await create('CAdESCOM.About')
      const plugin = await about.PluginVersion || await about.Version
      const version = /(\d+)\.\d+\.(\d+)/.exec(await plugin.toString())
      const csp = await about.CSPVersion()
      return !!version && (+version[1] > 2 || (+version[1] === 2 && +version[2] >= 12438)) && parseFloat(await csp.toString()) >= 4
    } catch {
      return false
    }
  },

  certificates() {
    return withStore(async (certs) => {
      const valid = await certs.Find(cp.CAPICOM_CERTIFICATE_FIND_TIME_VALID)
      const usable = await valid.Find(cp.CAPICOM_CERTIFICATE_FIND_EXTENDED_PROPERTY, CAPICOM_PROPID_KEY_PROV_INFO)
      const out: { thumbprint: string; der: Uint8Array }[] = []
      for (let i = await usable.Count; i >= 1; i--) {
        const cert = await usable.Item(i)
        try {
          out.push({ thumbprint: await cert.Thumbprint, der: unb64(await cert.Export(0)) })
        } catch {
          // Пропускаем сертификаты, которые расширение не может экспортировать.
        }
      }
      return out
    })
  },

  async signHash(thumbprint, hash, digestOid) {
    const algorithm = HASH_ALG[digestOid]
    if (!algorithm) throw new Error(`The plug-in can't sign with ${digestOid}`)
    const cert = await withStore(async (certs) => {
      const found = await certs.Find(cp.CAPICOM_CERTIFICATE_FIND_SHA1_HASH, thumbprint)
      if (!(await found.Count)) throw new Error('Certificate not found')
      return found.Item(1)
    })

    const time = await create('CADESCOM.CPAttribute')
    await set(time, 'Name', cp.CADESCOM_AUTHENTICATED_ATTRIBUTE_SIGNING_TIME)
    await set(time, 'Value', new Date())
    const signer = await create('CAdESCOM.CPSigner')
    await set(signer, 'Certificate', cert)
    await (await signer.AuthenticatedAttributes2).Add(time)
    await set(signer, 'Options', cp.CAPICOM_CERTIFICATE_INCLUDE_WHOLE_CHAIN)

    const data = await create('CAdESCOM.HashedData')
    await set(data, 'Algorithm', algorithm)
    await data.SetHashValue(hex(hash))
    const signed = await create('CAdESCOM.CadesSignedData')
    return unb64(await signed.SignHash(data, signer, cp.CADESCOM_PKCS7_TYPE))
  },
}
