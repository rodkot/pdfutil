import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { inspectPage } from '../../test/inspectPage'
import { buildCms, digestFor, verifySignature } from './cms'
import { loadPkcs12 } from './pkcs12'
import { embed, fillByteRange, locate, prepareSignature, readSignatures, signedBytes, type SignatureOptions } from './prepare'

const file = (p: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${p}`, import.meta.url))))
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, 'application/pdf').asPDF()!

/** Полная цепочка подписания в приложении, включая воркер и основной поток. */
async function sign(pdf: Uint8Array, cert: string, opts: Partial<SignatureOptions> = {}) {
  const prepared = prepareSignature(mupdf, open(pdf), { fieldName: `Signature${Math.random().toString(36).slice(2, 6)}`, ...opts })
  const p = locate(prepared)
  const range = fillByteRange(prepared, p)
  const identity = loadPkcs12(file(`certs/${cert}`), 'test')
  const cms = await buildCms(identity, await digestFor(identity, signedBytes(prepared, range)))
  embed(prepared, p, cms)
  return prepared
}
const verifyAll = async (bytes: Uint8Array) => Promise.all(readSignatures(open(bytes)).map((s) => verifySignature(bytes, s)))

describe('PDF signing', () => {
  it('reads no signatures (and does not throw) on a document without a form', () => {
    expect(readSignatures(open(file('sample.pdf')))).toEqual([])
  })

  it.each(['rsa-aes.p12', 'rsa-legacy.p12', 'ec.p12'])('signs with %s and verifies as valid', async (cert) => {
    const signed = await sign(file('sample.pdf'), cert, { reason: 'Согласовано', location: 'Новосибирск' })
    const [check] = await verifyAll(signed)
    expect(check).toMatchObject({ status: 'valid', intact: true, coversWholeFile: true, subFilter: 'ETSI.CAdES.detached', reason: 'Согласовано', location: 'Новосибирск' })
    expect(check.signer?.commonName).toBe(cert.startsWith('ec') ? 'EC Signer' : 'Иван Тестов')
    expect(check.claimedTime).toBeInstanceOf(Date)
    // Сам документ остался прежним.
    expect(open(signed).loadPage(0).toStructuredText('').asText()).toContain('Hello world')
  })

  it('is an incremental update of the original file', async () => {
    const original = file('sample.pdf')
    const signed = await sign(original, 'rsa-aes.p12')
    expect(signed.length).toBeGreaterThan(original.length)
    expect(signed.subarray(0, original.length)).toEqual(original)
  })

  it('detects any change to the signed bytes', async () => {
    const signed = await sign(file('sample.pdf'), 'rsa-aes.p12')
    const tampered = signed.slice()
    const i = new TextDecoder('latin1').decode(tampered).indexOf('/Title')
    tampered[i + 1] ^= 0x01
    const [check] = await verifyAll(tampered)
    expect(check.status).toBe('invalid')
    expect(check.intact).toBe(false)
  })

  it('keeps the first signature valid when a second one is added', async () => {
    const once = await sign(file('sample.pdf'), 'rsa-aes.p12', { fieldName: 'First' })
    const twice = await sign(once, 'ec.p12', { fieldName: 'Second' })
    const checks = await verifyAll(twice)
    expect(checks.map((c) => [c.fieldName, c.status, c.intact])).toEqual([
      ['First', 'modified', true], // Подпись верна для своей редакции, позже файл был дополнен.
      ['Second', 'valid', true],
    ])
  })

  it('draws a visible signature box', async () => {
    const signed = await sign(file('sample.pdf'), 'rsa-aes.p12', { page: 0, rect: [350, 700, 550, 760], appearance: ['Иван Тестов', 'Подписано 22.09.2026'] })
    const doc = open(signed)
    const [w] = doc.loadPage(0).getWidgets()
    expect(w.getFieldType()).toBe('signature')
    expect(w.getBounds().map(Math.round)).toEqual([350, 700, 550, 760])
    doc.bake(false, true)
    expect(doc.loadPage(0).toStructuredText('').asText()).toContain('Иван Тестов')
    expect((await verifyAll(signed))[0].page).toBe(0)
  })

  it('draws a handwritten signature next to the text', async () => {
    const handwriting = { strokes: [[[0, 1], [0.3, 0], [0.6, 1], [1, 0]]] as [number, number][][], aspect: 3 }
    const signed = await sign(file('sample.pdf'), 'rsa-aes.p12', { page: 0, rect: [300, 700, 560, 770], appearance: ['Иван Тестов'], handwriting })
    const doc = open(signed)
    doc.bake(false, true)
    let strokes = 0
    inspectPage(doc.loadPage(0), new mupdf.Device({ strokePath: () => void strokes++ }))
    expect(strokes).toBeGreaterThanOrEqual(2) // Рамка и подпись
    expect(doc.loadPage(0).toStructuredText('').asText()).toContain('Иван Тестов')
    expect((await verifyAll(signed))[0].status).toBe('valid')
  })

  it('is accepted by an independent validator (poppler pdfsig), if installed', async () => {
    let pdfsig = ''
    try {
      pdfsig = execFileSync('which', ['pdfsig']).toString().trim()
    } catch {
      return // Компонент не установлен.
    }
    const dir = mkdtempSync(join(tmpdir(), 'pdfsig-'))
    const path = join(dir, 'signed.pdf')
    writeFileSync(path, await sign(file('sample.pdf'), 'rsa-aes.p12'))
    let out = ''
    try {
      out = execFileSync(pdfsig, [path]).toString()
    } catch (e) {
      out = String((e as { stdout?: Buffer }).stdout ?? e) // Для недоверенных сертификатов ожидаем ненулевой код выхода.
    }
    expect(out).toContain('Signature Validation: Signature is Valid.')
    expect(out).toMatch(/Signer Certificate Common Name: Иван Тестов/)
  })
})
