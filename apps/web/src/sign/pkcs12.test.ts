import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { certInfo, loadPkcs12, WrongPassword } from './pkcs12'

const cert = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/certs/${name}`, import.meta.url))))

describe('loadPkcs12', () => {
  it.each(['rsa-aes.p12', 'rsa-legacy.p12'])('opens %s (RSA) and gives a WebCrypto-usable key', async (name) => {
    const id = loadPkcs12(cert(name), 'test')
    expect(id.keyAlgorithm).toBe('RSA')
    expect(id.certificates).toHaveLength(1)
    const key = await crypto.subtle.importKey('pkcs8', id.pkcs8.slice().buffer, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
    expect(key.type).toBe('private')
    const info = certInfo(id.certificates[0])
    expect(info.commonName).toBe('Иван Тестов')
    expect(info.organization).toBe('PDFUtil Test')
    expect(info.selfSigned).toBe(true)
  })

  it('opens an ECDSA container', async () => {
    const id = loadPkcs12(cert('ec.p12'), 'test')
    expect(id).toMatchObject({ keyAlgorithm: 'EC', namedCurve: 'P-256' })
    const key = await crypto.subtle.importKey('pkcs8', id.pkcs8.slice().buffer, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
    expect(key.type).toBe('private')
    expect(certInfo(id.certificates[0])).toMatchObject({ commonName: 'EC Signer', keyAlgorithm: 'ECDSA' })
  })

  it('reports a wrong password clearly', () => {
    expect(() => loadPkcs12(cert('rsa-aes.p12'), 'nope')).toThrow(WrongPassword)
    expect(() => loadPkcs12(cert('rsa-legacy.p12'), 'nope')).toThrow(WrongPassword)
  })
})
