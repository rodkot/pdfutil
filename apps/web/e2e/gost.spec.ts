import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { buildCms } from '../src/sign/cms'
import { GOST_OID } from '../src/sign/gost'
import { loadPkcs12 } from '../src/sign/pkcs12'
import { signFileDetached } from '../src/sign/sig'
import { makeGostIdentity, makePkcs12 } from '../src/sign/testkeys'
import { fixture, openFixture } from './helpers'

test.use({ viewport: { width: 1280, height: 1000 } })

const pem = (der: Uint8Array) => `-----BEGIN CERTIFICATE-----\n${Buffer.from(der).toString('base64')}\n-----END CERTIFICATE-----\n`

async function openSignMode(page: Page) {
  await openFixture(page)
  await page.getByRole('tab', { name: 'Подпись' }).click()
  await expect(page.getByText('Документ не подписан.')).toBeVisible()
}

async function addTrusted(page: Page, name: string, der: Uint8Array) {
  const store = page.getByTestId('trust-store')
  if ((await store.getByRole('button', { name: 'Добавить сертификаты' }).count()) === 0) await store.getByRole('button', { name: /Доверенные удостоверяющие центры/ }).click()
  const chooser = page.waitForEvent('filechooser')
  await store.getByRole('button', { name: 'Добавить сертификаты' }).click()
  await (await chooser).setFiles({ name, mimeType: 'application/x-x509-ca-cert', buffer: Buffer.from(pem(der)) })
  await expect(store.getByRole('status')).toContainText('Добавлено: 1')
}

test('signs a PDF with a GOST key file and checks the chain against the trust store', async ({ page }) => {
  const id = makeGostIdentity({ keyOid: GOST_OID.key2012_256, paramSet: '1.2.643.7.1.2.1.1.1', cn: 'Петрова Анна' })
  const p12 = await makePkcs12(id, 'test')
  await openSignMode(page)

  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Выбрать сертификат/ }).click()
  await (await chooser).setFiles({ name: 'gost.pfx', mimeType: 'application/x-pkcs12', buffer: Buffer.from(p12) })
  await page.getByLabel('Пароль к сертификату').fill('test')
  await page.getByRole('button', { name: 'Открыть', exact: true }).last().click()
  const cert = page.getByTestId('certificate')
  await expect(cert).toContainText('Петрова Анна')
  await expect(cert).toContainText('GOST R 34.10-2012 256, TC26 256 A')
  // Для ГОСТ метка времени RFC 3161 недоступна.
  await expect(page.getByLabel(/Добавить метку времени/)).toBeDisabled()

  await page.getByLabel('Невидимая подпись').check()
  await page.getByRole('button', { name: 'Подписать', exact: true }).click()
  await expect(page.getByRole('button', { name: 'sample-signed.pdf' })).toBeVisible()
  const item = page.locator('[data-signature]').first()
  await expect(item).toHaveAttribute('data-status', 'valid')
  await item.click()
  await expect(item).toContainText('GOST R 34.10-2012 (256) / Streebog-256')
  await expect(item.locator('[data-trust]')).toHaveAttribute('data-trust', 'untrusted')
  await expect(item).toContainText('самоподписанный')

  // После добавления сертификата в доверенные цепочка становится зелёной. Хранилище сохраняется при
  // перезагрузке.
  await addTrusted(page, 'petrova.cer', id.certificate)
  await expect(item.locator('[data-trust]')).toHaveAttribute('data-trust', 'trusted')
  await page.reload()
  await page.getByRole('button', { name: 'sample-signed.pdf' }).click()
  await page.getByRole('tab', { name: 'Подпись' }).click()
  await page.locator('[data-signature]').first().click()
  await expect(page.locator('[data-signature] [data-trust]').first()).toHaveAttribute('data-trust', 'trusted')
})

test('signs through the CryptoPro plug-in (fake plug-in: the CMS is built in Node from our hash)', async ({ page }) => {
  const id = makeGostIdentity({ keyOid: GOST_OID.key2012_512, paramSet: '1.2.643.7.1.2.1.2.1', cn: 'Сидоров Пётр' })
  const identity = loadPkcs12(await makePkcs12(id, 'x'), 'x')
  await page.exposeFunction('__signHashInNode', async (hashHex: string) => Buffer.from(await buildCms(identity, Buffer.from(hashHex, 'hex'))).toString('base64'))
  await page.addInitScript((certB64: string) => {
    // Подменяем только расширение, чтобы проверить настоящие загрузчик и адаптер подписи.
    const certificate = { Thumbprint: 'ABCDEF', Export: () => certB64 }
    const certificates = { Count: 1, Find() { return this }, Item: () => certificate }
    const objects: Record<string, object> = {
      'CAdESCOM.Store': { Open() {}, Close() {}, Certificates: certificates },
      'CADESCOM.CPAttribute': { propset_Name() {}, propset_Value() {} },
      'CAdESCOM.CPSigner': { propset_Certificate() {}, propset_Options() {}, AuthenticatedAttributes2: { Add() {} } },
      'CAdESCOM.HashedData': {
        algorithm: 0,
        hash: '',
        propset_Algorithm(this: { algorithm: number }, value: number) { this.algorithm = value },
        SetHashValue(this: { hash: string }, value: string) { this.hash = value },
      },
      'CAdESCOM.CadesSignedData': {
        SignHash(data: { algorithm: number; hash: string }, _signer: object, format: number) {
          if (data.algorithm !== 102 || format !== 0xffff) throw new Error('Unexpected signature parameters')
          return (window as unknown as { __signHashInNode: (h: string) => Promise<string> }).__signHashInNode(data.hash)
        },
      },
    }
    Object.assign(window, {
      cadesplugin: Object.assign(Promise.resolve(), {
        LOG_LEVEL_DEBUG: 4,
        CADESCOM_PKCS7_TYPE: 0xffff,
        CreateObjectAsync: async (name: string) => objects[name],
      }),
    })
  }, Buffer.from(id.certificate).toString('base64'))
  await openSignMode(page)
  await page.getByRole('tab', { name: 'КриптоПро CSP' }).click()
  await page.getByRole('button', { name: 'Найти сертификаты' }).click()
  await page.getByRole('list', { name: 'Сертификаты КриптоПро' }).getByRole('button', { name: /Сидоров Пётр/ }).click()
  await expect(page.getByTestId('certificate')).toHaveAttribute('data-signer', 'plugin')
  await page.getByLabel('Невидимая подпись').check()
  await page.getByRole('button', { name: 'Подписать', exact: true }).click()
  const item = page.locator('[data-signature]').first()
  await expect(item).toHaveAttribute('data-status', 'valid')
  await item.click()
  await expect(item).toContainText('GOST R 34.10-2012 (512) / Streebog-512')
})

test('verifies a detached .sig of a file and creates one', async ({ page }) => {
  const id = makeGostIdentity({ cn: 'Кузнецова Мария' })
  const identity = loadPkcs12(await makePkcs12(id, 'x'), 'x')
  const data = readFileSync(fixture('sample.pdf'))
  const sig = await signFileDetached(identity, new Uint8Array(data))
  await openSignMode(page)
  const section = page.getByTestId('file-signatures')
  await section.getByRole('button', { name: /Подписи файлов/ }).click()

  // Сначала проверяем отдельный .sig. Для отсоединённой подписи приложение запросит исходный файл.
  const sigChooser = page.waitForEvent('filechooser')
  await section.getByRole('button', { name: 'Проверить .sig' }).click()
  await (await sigChooser).setFiles({ name: 'sample.pdf.sig', mimeType: 'application/pkcs7-signature', buffer: Buffer.from(sig) })
  await expect(section.getByRole('status')).toContainText('подпись отсоединённая')
  const dataChooser = page.waitForEvent('filechooser')
  await section.getByRole('button', { name: 'Выбрать подписанный файл' }).click()
  await (await dataChooser).setFiles(fixture('sample.pdf'))
  const result = page.getByTestId('file-signature-result')
  await expect(result).toContainText('отсоединённая')
  await expect(result.locator('[data-intact]')).toHaveAttribute('data-intact', 'true')
  await expect(result).toContainText('Кузнецова Мария')
  await expect(result.locator('[data-trust]')).toHaveAttribute('data-trust', 'untrusted')

  // Для создания подписи загружаем ключ и подписываем произвольный файл.
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Выбрать сертификат/ }).click()
  await (await chooser).setFiles({ name: 'k.pfx', mimeType: 'application/x-pkcs12', buffer: Buffer.from(await makePkcs12(id, 'x')) })
  await page.getByLabel('Пароль к сертификату').fill('x')
  await page.getByRole('button', { name: 'Открыть', exact: true }).last().click()
  await expect(page.getByTestId('certificate')).toContainText('Кузнецова Мария')
  const toSign = page.waitForEvent('filechooser')
  const download = page.waitForEvent('download')
  await section.getByRole('button', { name: 'Подписать файл' }).click()
  await (await toSign).setFiles({ name: 'contract.txt', mimeType: 'text/plain', buffer: Buffer.from('договор') })
  const d = await download
  expect(d.suggestedFilename()).toBe('contract.txt.sig')
  const bytes = Buffer.concat(await (await d.createReadStream()).toArray())
  expect(bytes[0]).toBe(0x30)
})
