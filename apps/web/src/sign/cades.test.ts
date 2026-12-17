import { afterEach, expect, it, vi } from 'vitest'
import { cryptoProApi } from './cryptoPro'
import { GOST_OID } from './gost'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

// Браузерный тест проверяет обмен с нативным приложением. Здесь проверяем синхронный интерфейс COM.
function mockPlugin() {
  const cert = { Thumbprint: 'C0FFEE', Export: () => 'AQID\n' }
  const certs = {
    Count: 2,
    Item: (i: number) => i === 1 ? cert : { Export() { throw new Error('Cannot export') } },
    Find: vi.fn().mockReturnThis(),
  }
  const store = { Open: vi.fn(), Certificates: certs, Close: vi.fn() }
  const hash = { SetHashValue: vi.fn() }
  const signer = { AuthenticatedAttributes2: { Add: vi.fn() } }
  const signed = { SignHash: vi.fn(() => 'BAUG') }
  const about = { PluginVersion: '2.0.12438', CSPVersion: () => '5.0' }
  const objects: Record<string, object> = {
    'CAdESCOM.About': about,
    'CAdESCOM.Store': store,
    'CADESCOM.CPAttribute': {},
    'CAdESCOM.CPSigner': signer,
    'CAdESCOM.HashedData': hash,
    'CAdESCOM.CadesSignedData': signed,
  }
  const cadesplugin = Object.assign(Promise.resolve(), {
    LOG_LEVEL_DEBUG: 4,
    CAPICOM_CURRENT_USER_STORE: 2,
    CAPICOM_MY_STORE: 'My',
    CAPICOM_STORE_OPEN_MAXIMUM_ALLOWED: 2,
    CAPICOM_CERTIFICATE_FIND_TIME_VALID: 9,
    CAPICOM_CERTIFICATE_FIND_EXTENDED_PROPERTY: 6,
    CAPICOM_CERTIFICATE_FIND_SHA1_HASH: 0,
    CAPICOM_CERTIFICATE_INCLUDE_WHOLE_CHAIN: 1,
    CADESCOM_AUTHENTICATED_ATTRIBUTE_SIGNING_TIME: 0,
    CADESCOM_PKCS7_TYPE: 0xffff,
    CreateObject: (name: string) => objects[name],
  })
  vi.stubGlobal('window', { cadesplugin })
  return { cert, certs, store, signer, hash, signed, about }
}

it('checks the plug-in version and exports usable certificates from the personal store', async () => {
  const { certs, store, about } = mockPlugin()
  const api = await cryptoProApi()
  expect(await api.available()).toBe(true)
  about.PluginVersion = '2.0.12437'
  expect(await api.available()).toBe(false)
  expect(await api.certificates()).toEqual([{ thumbprint: 'C0FFEE', der: Uint8Array.of(1, 2, 3) }])
  expect(store.Open).toHaveBeenCalledWith(2, 'My', 2)
  expect(certs.Find.mock.calls).toEqual([[9], [6, 2]])
  expect(store.Close).toHaveBeenCalledOnce()
})

it.each([
  [GOST_OID.digest94, 100],
  [GOST_OID.digest2012_256, 101],
  [GOST_OID.digest2012_512, 102],
] as const)('hands the existing digest to the selected certificate for %s', async (oid, algorithm) => {
  const { cert, certs, hash, signer, signed, store } = mockPlugin()
  const api = await cryptoProApi()
  expect(await api.signHash(cert.Thumbprint, Uint8Array.of(0, 15, 255), oid)).toEqual(Uint8Array.of(4, 5, 6))
  expect(certs.Find).toHaveBeenCalledWith(0, cert.Thumbprint)
  expect(store.Close).toHaveBeenCalledOnce()
  expect(signer).toMatchObject({ Certificate: cert, Options: 1 })
  expect(signer.AuthenticatedAttributes2.Add).toHaveBeenCalledWith({ Name: 0, Value: expect.any(Date) })
  expect(hash).toHaveProperty('Algorithm', algorithm)
  expect(hash.SetHashValue).toHaveBeenCalledWith('000fff')
  expect(signed.SignHash).toHaveBeenCalledWith(hash, signer, 0xffff)
})

it('refuses unsupported digests and closes the store when the chosen certificate is gone', async () => {
  const { store, signed, certs } = mockPlugin()
  const api = await cryptoProApi()
  await expect(api.signHash('missing', new Uint8Array(), 'unknown')).rejects.toThrow(/can't sign/)
  expect(store.Open).not.toHaveBeenCalled()
  certs.Count = 0
  await expect(api.signHash('missing', new Uint8Array(), GOST_OID.digest94)).rejects.toThrow(/not found/)
  expect(store.Close).toHaveBeenCalledOnce()
  expect(signed.SignHash).not.toHaveBeenCalled()
})
