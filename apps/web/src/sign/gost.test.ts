import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'
import { CURVE_NAMES, GOST_OID, gostAlgorithm, gostDigest, gostGenerateKey, gostPrivateKey, gostPublicKey, gostSign, gostVerify } from './gost'

// Примеры сертификатов из RFC 9215 (D.1–D.3) и RFC 4491 (4.2) в DER и Base64.
const certs = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../tests/fixtures/gost-rfc-certs.json', import.meta.url)), 'utf8')) as Record<string, string>
const der = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'))
const hex = (u: Uint8Array) => Buffer.from(u).toString('hex')
const le = (h: string) => new Uint8Array(Buffer.from(h, 'hex')).reverse()

function parts(name: string) {
  const cert = pkijs.Certificate.fromBER(der(certs[name]).buffer)
  const { alg, publicKey } = gostPublicKey(cert.subjectPublicKeyInfo)
  return { cert, alg, publicKey, signature: new Uint8Array(cert.signatureValue.valueBlock.valueHexView), tbs: new Uint8Array(cert.tbsView) }
}

describe('GOST digests', () => {
  it('Streebog-256 matches the standard test vector', () => {
    expect(hex(gostDigest(GOST_OID.digest2012_256, new TextEncoder().encode('abc')))).toBe('4e2919cf137ed41ec4fb6270c61826cc4fffb660341e0af3688cd0626d23b481')
  })
  it('Streebog-512 and 34.11-94 have the right sizes', () => {
    expect(gostDigest(GOST_OID.digest2012_512, new Uint8Array(0)).length).toBe(64)
    expect(gostDigest(GOST_OID.digest94, new Uint8Array(0)).length).toBe(32)
  })
})

describe('GOST signatures against RFC example certificates', () => {
  it.each([
    ['gost2001', 'CryptoPro Test', '7A929ADE789BB9BE10ED359DD39A72C11B60961F49397EEE1D19CE9891EC3B28'],
    ['gost2012-256', 'TC26 256 A', '3A929ADE789BB9BE10ED359DD39A72C10B87C83F80BE18B85C041F4325B62EC1'],
    ['gost2012-512', 'TC26 512 Test', '0BA6048AADAE241BA40936D47756D7C93091A0E8514669700EE7508E508B102072E8123B2200A0563322DAD2827E2714A2636B7BFD18AADFC62967821FA18DD4'],
  ])('%s: self-signature verifies and the RFC private key reproduces it', (name, curve, d) => {
    const { alg, publicKey, signature, tbs } = parts(name)
    expect(CURVE_NAMES[alg.paramSet]).toBe(curve)
    expect(gostVerify(alg, publicKey, signature, tbs)).toBe(true)
    // При изменении одного бита проверка должна завершиться ошибкой.
    const bad = tbs.slice()
    bad[10] ^= 1
    expect(gostVerify(alg, publicKey, signature, bad)).toBe(false)
    // Проверяем подпись тестовым закрытым ключом из RFC по открытому ключу сертификата.
    const own = gostSign(alg, le(d), tbs)
    expect(own.length).toBe(alg.length / 4)
    expect(gostVerify(alg, publicKey, own, tbs)).toBe(true)
  })

  it('GOST R 34.10-2001 with GOST R 34.11-94 (RFC 4491)', () => {
    const { alg, publicKey, signature, tbs } = parts('rfc4491-2001')
    expect(alg.version).toBe(2001)
    expect(alg.digestOid).toBe(GOST_OID.digest94)
    expect(gostVerify(alg, publicKey, signature, tbs)).toBe(true)
  })
})

describe('GOST keys', () => {
  it('generates keys on every supported curve and round-trips signatures', () => {
    for (const [paramSet, name] of Object.entries(CURVE_NAMES)) {
      const oid = name.includes('512') ? GOST_OID.key2012_512 : GOST_OID.key2012_256
      const alg = gostAlgorithm(oid, new asn1js.Sequence({ value: [new asn1js.ObjectIdentifier({ value: paramSet })] }))
      const { privateKey, publicKey } = gostGenerateKey(alg)
      const data = new TextEncoder().encode(`тест ${name}`)
      expect(gostVerify(alg, publicKey, gostSign(alg, privateKey, data), data)).toBe(true)
    }
  })

  it('reads private keys stored as OCTET STRING (little-endian) and INTEGER (big-endian)', () => {
    const d = '3A929ADE789BB9BE10ED359DD39A72C10B87C83F80BE18B85C041F4325B62EC1'
    const params = new asn1js.Sequence({ value: [new asn1js.ObjectIdentifier({ value: '1.2.643.7.1.2.1.1.1' })] })
    const info = (privateKey: asn1js.AsnType) =>
      new pkijs.PrivateKeyInfo({
        version: 0,
        privateKeyAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: GOST_OID.key2012_256, algorithmParams: params }),
        privateKey: new asn1js.OctetString({ valueHex: privateKey.toBER() }),
      })
    const asOctets = gostPrivateKey(info(new asn1js.OctetString({ valueHex: le(d).buffer })))
    // Кодируем INTEGER в DER вручную. При повторном кодировании через number библиотека asn1js теряет
    // точность больших чисел.
    const intDer = new Uint8Array([0x02, 0x21, 0x00, ...Buffer.from(d, 'hex')])
    const asInteger = gostPrivateKey(new pkijs.PrivateKeyInfo({
      version: 0,
      privateKeyAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: GOST_OID.key2012_256, algorithmParams: params }),
      privateKey: new asn1js.OctetString({ valueHex: intDer.buffer }),
    }))
    expect(hex(asOctets.privateKey)).toBe(hex(le(d)))
    expect(hex(asInteger.privateKey)).toBe(hex(le(d)))
    const { publicKey } = parts('gost2012-256')
    const data = new Uint8Array([1, 2, 3])
    expect(gostVerify(asOctets.alg, publicKey, gostSign(asInteger.alg, asInteger.privateKey, data), data)).toBe(true)
  })
})
