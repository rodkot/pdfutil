import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { validateChain } from './chain'
import { buildCms, digestFor, verifySignature } from './cms'
import { GOST_OID } from './gost'
import { certInfo, loadPkcs12, WrongPassword } from './pkcs12'
import { embed, fillByteRange, locate, prepareSignature, readSignatures, signedBytes } from './prepare'
import { pemCms, signFileDetached, verifyCmsFile } from './sig'
import { makeGostIdentity, makePkcs12 } from './testkeys'
import { certificatesFromFile } from './trust'

const fixture = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))))
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, 'application/pdf').asPDF()!

async function signPdf(pdf: Uint8Array, p12: Uint8Array, password = 'test') {
  const identity = loadPkcs12(p12, password)
  const prepared = prepareSignature(mupdf, open(pdf), { fieldName: 'GostSig', page: 0, rect: [300, 700, 550, 760], appearance: ['ГОСТ'] })
  const p = locate(prepared)
  const range = fillByteRange(prepared, p)
  const cms = await buildCms(identity, await digestFor(identity, signedBytes(prepared, range)))
  embed(prepared, p, cms)
  return { signed: prepared, identity }
}

describe('GOST identities in PKCS#12', () => {
  it.each([
    ['2012-256 CryptoPro A', GOST_OID.key2012_256, '1.2.643.2.2.35.1', 'GOST R 34.10-2012 (256) / Streebog-256'],
    ['2012-256 TC26 A', GOST_OID.key2012_256, '1.2.643.7.1.2.1.1.1', 'GOST R 34.10-2012 (256) / Streebog-256'],
    ['2012-512 TC26 A', GOST_OID.key2012_512, '1.2.643.7.1.2.1.2.1', 'GOST R 34.10-2012 (512) / Streebog-512'],
    ['2001 CryptoPro A', GOST_OID.key2001, '1.2.643.2.2.35.1', 'GOST R 34.10-2001 / GOST R 34.11-94'],
  ])('%s: loads from .p12, signs a PDF and verifies it', async (_name, keyOid, paramSet, algorithm) => {
    const id = makeGostIdentity({ keyOid, paramSet })
    const p12 = await makePkcs12(id, 'test')
    expect(() => loadPkcs12(p12, 'wrong')).toThrow(WrongPassword)
    const loaded = loadPkcs12(p12, 'test')
    expect(loaded.keyAlgorithm).toBe('GOST')
    expect(loaded.gost!.privateKey).toEqual(id.privateKey)
    const info = certInfo(loaded.certificates[0])
    expect(info.subject).toContain('ОГРН=1027700132195')
    expect(info.keyAlgorithm).toContain('GOST R 34.10')

    const { signed } = await signPdf(fixture('sample.pdf'), p12)
    const [sig] = readSignatures(open(signed))
    const check = await verifySignature(signed, sig)
    expect(check.status).toBe('valid')
    expect(check.intact).toBe(true)
    expect(check.algorithm).toBe(algorithm)
    expect(check.signer?.commonName).toBe('Тестов Тест Тестович')
    // Самоподписанный сертификат вне хранилища доверия.
    expect(check.trust?.status).toBe('untrusted')
    expect(check.trust?.problems).toContain('selfSigned')
    // Сертификату из хранилища доверяем.
    expect((await verifySignature(signed, sig, [id.certificate])).trust?.status).toBe('trusted')

    // Любое изменение подписанных байтов нарушает подпись.
    const tampered = signed.slice()
    tampered[500] ^= 0xff
    expect((await verifySignature(tampered, readSignatures(open(tampered))[0])).status).toBe('invalid')
  })
})

describe('certificate chains', () => {
  it('follows leaf → CA and trusts the chain once the root is in the store', async () => {
    const ca = makeGostIdentity({ cn: 'Тестовый УЦ', org: 'УЦ', ca: true, keyOid: GOST_OID.key2012_512, paramSet: '1.2.643.7.1.2.1.2.1' })
    const leaf = makeGostIdentity({ issuer: ca, cn: 'Иванов Иван' })
    const untrusted = await validateChain(leaf.certificate, [ca.certificate], [])
    expect(untrusted.status).toBe('untrusted')
    expect(untrusted.path.map((c) => c.commonName)).toEqual(['Иванов Иван', 'Тестовый УЦ'])
    expect(untrusted.problems).toContain('notTrusted')
    const trusted = await validateChain(leaf.certificate, [ca.certificate], [ca.certificate])
    expect(trusted.status).toBe('trusted')
    expect(trusted.anchor?.commonName).toBe('Тестовый УЦ')
    // Без сертификата УЦ издателя найти нельзя.
    expect((await validateChain(leaf.certificate, [], [])).problems).toContain('noIssuer')
    // Другой УЦ с тем же именем не проходит проверку.
    const impostor = makeGostIdentity({ cn: 'Тестовый УЦ', org: 'УЦ', ca: true })
    expect((await validateChain(leaf.certificate, [impostor.certificate], [impostor.certificate])).status).toBe('invalid')
  })

  it('reports expired certificates', async () => {
    const old = makeGostIdentity({ notAfter: new Date(Date.now() - 1000) })
    const r = await validateChain(old.certificate, [], [old.certificate])
    expect(r.status).toBe('expired')
    expect(r.problems).toContain('expired')
  })

  it('validates RSA chains from the test fixtures too', async () => {
    const id = loadPkcs12(fixture('certs/rsa-aes.p12'), 'test')
    const r = await validateChain(id.certificates[0], id.certificates.slice(1), [id.certificates[id.certificates.length - 1]])
    expect(['trusted', 'untrusted']).toContain(r.status)
    expect(r.path.length).toBeGreaterThan(0)
  })

  it('reads certificates from PEM, DER and PKCS#7 files', async () => {
    const id = makeGostIdentity()
    const pem = `-----BEGIN CERTIFICATE-----\n${Buffer.from(id.certificate).toString('base64').replace(/(.{64})/g, '$1\n')}\n-----END CERTIFICATE-----\n`
    expect(certificatesFromFile(new TextEncoder().encode(pem))).toHaveLength(1)
    expect(certificatesFromFile(id.certificate)).toHaveLength(1)
    const p7 = await signFileDetached(loadPkcs12(await makePkcs12(id, 'x'), 'x'), new Uint8Array([1]))
    expect(certificatesFromFile(p7)).toHaveLength(1)
  })
})

describe('detached .sig files', () => {
  it('signs a file and verifies it as DER and as base64', async () => {
    const id = makeGostIdentity()
    const identity = loadPkcs12(await makePkcs12(id, 'test'), 'test')
    const data = fixture('sample.pdf')
    const sig = await signFileDetached(identity, data)
    const check = await verifyCmsFile(sig, data, [id.certificate])
    expect(check.attached).toBe(false)
    expect(check.signers).toHaveLength(1)
    expect(check.signers[0].intact).toBe(true)
    expect(check.signers[0].signingTime).toBeInstanceOf(Date)
    expect(check.signers[0].trust?.status).toBe('trusted')
    const asText = new TextEncoder().encode(pemCms(sig))
    expect((await verifyCmsFile(asText, data)).signers[0].intact).toBe(true)
    // Для подписи выбран другой файл.
    expect((await verifyCmsFile(sig, fixture('scan.pdf'))).signers[0].intact).toBe(false)
    // Файл отсутствует.
    expect((await verifyCmsFile(sig, null)).error).toContain('detached')
  })

  it('verifies RSA CMS signatures of files as well', async () => {
    const identity = loadPkcs12(fixture('certs/rsa-aes.p12'), 'test')
    const data = new TextEncoder().encode('договор')
    const sig = await signFileDetached(identity, data)
    const check = await verifyCmsFile(sig, data)
    expect(check.signers[0].intact).toBe(true)
    expect(check.signers[0].algorithm).toContain('RSA')
  })
})
