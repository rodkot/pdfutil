/**
 * Создаём тестовые самоподписанные сертификаты ГОСТ и файлы PKCS#12 на лету, поскольку в местной
 * сборке OpenSSL нет движка ГОСТ. Эти данные используются только в модульных и сквозных тестах.
 */
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'
import { GOST_OID, gostAlgorithm, gostGenerateKey, gostSign, type GostAlgorithm } from './gost'

export interface GostTestIdentity {
  alg: GostAlgorithm
  privateKey: Uint8Array
  publicKey: Uint8Array
  certificate: Uint8Array
  pkcs8: Uint8Array
}

function name(cn: string, org: string) {
  return new pkijs.RelativeDistinguishedNames({
    typesAndValues: [
      new pkijs.AttributeTypeAndValue({ type: '2.5.4.3', value: new asn1js.Utf8String({ value: cn }) }),
      new pkijs.AttributeTypeAndValue({ type: '2.5.4.10', value: new asn1js.Utf8String({ value: org }) }),
      new pkijs.AttributeTypeAndValue({ type: '2.5.4.6', value: new asn1js.PrintableString({ value: 'RU' }) }),
      new pkijs.AttributeTypeAndValue({ type: '1.2.643.100.1', value: new asn1js.NumericString({ value: '1027700132195' }) }),
    ],
  })
}

/** Пара ключей ГОСТ, самоподписанный или выданный issuer сертификат и ключ PKCS#8. */
export function makeGostIdentity(opts: { keyOid?: string; paramSet?: string; cn?: string; org?: string; issuer?: GostTestIdentity & { cn: string; org: string }; ca?: boolean; notAfter?: Date } = {}): GostTestIdentity & { cn: string; org: string } {
  const keyOid = opts.keyOid ?? GOST_OID.key2012_256
  const paramSet = opts.paramSet ?? '1.2.643.2.2.35.1'
  const digestOid = keyOid === GOST_OID.key2012_512 ? GOST_OID.digest2012_512 : keyOid === GOST_OID.key2001 ? GOST_OID.digest94 : GOST_OID.digest2012_256
  const params = new asn1js.Sequence({ value: [new asn1js.ObjectIdentifier({ value: paramSet }), new asn1js.ObjectIdentifier({ value: digestOid })] })
  const alg = gostAlgorithm(keyOid, params)
  const { privateKey, publicKey } = gostGenerateKey(alg)
  const cn = opts.cn ?? 'Тестов Тест Тестович'
  const org = opts.org ?? 'ООО «Тест»'

  const cert = new pkijs.Certificate()
  cert.version = 2
  cert.serialNumber = new asn1js.Integer({ value: Math.floor(Math.random() * 1e9) + 1 })
  cert.issuer = opts.issuer ? name(opts.issuer.cn, opts.issuer.org) : name(cn, org)
  cert.subject = name(cn, org)
  cert.notBefore.value = new Date(Date.now() - 86400_000)
  cert.notAfter.value = opts.notAfter ?? new Date(Date.now() + 365 * 86400_000)
  cert.subjectPublicKeyInfo.algorithm = new pkijs.AlgorithmIdentifier({ algorithmId: keyOid, algorithmParams: params })
  cert.subjectPublicKeyInfo.subjectPublicKey = new asn1js.BitString({ valueHex: new asn1js.OctetString({ valueHex: publicKey.slice().buffer }).toBER() })
  if (opts.ca) {
    cert.extensions = [
      new pkijs.Extension({ extnID: '2.5.29.19', critical: true, extnValue: new pkijs.BasicConstraints({ cA: true }).toSchema().toBER(), parsedValue: new pkijs.BasicConstraints({ cA: true }) }),
    ]
  }
  const signerAlg = opts.issuer ? opts.issuer.alg : alg
  const signerKey = opts.issuer ? opts.issuer.privateKey : privateKey
  cert.signature = new pkijs.AlgorithmIdentifier({ algorithmId: signerAlg.signatureOid })
  cert.signatureAlgorithm = new pkijs.AlgorithmIdentifier({ algorithmId: signerAlg.signatureOid })
  cert.tbsView = new Uint8Array(cert.encodeTBS().toBER())
  cert.signatureValue = new asn1js.BitString({ valueHex: gostSign(signerAlg, signerKey, cert.tbsView).slice().buffer })
  const certificate = new Uint8Array(cert.toSchema(true).toBER())

  const pkcs8 = new Uint8Array(
    new pkijs.PrivateKeyInfo({
      version: 0,
      privateKeyAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: keyOid, algorithmParams: params }),
      privateKey: new asn1js.OctetString({ valueHex: new asn1js.OctetString({ valueHex: privateKey.slice().buffer }).toBER() }),
    }).toSchema().toBER(),
  )
  return { alg, privateKey, publicKey, certificate, pkcs8, cn, org }
}

/** Файл PKCS#12 (PBKDF2/AES-256, HMAC-SHA-256) с ключом, сертификатом и заданной цепочкой. */
export async function makePkcs12(id: GostTestIdentity, password: string, chain: Uint8Array[] = []): Promise<Uint8Array> {
  const keyInfo = pkijs.PrivateKeyInfo.fromBER(id.pkcs8.slice().buffer)
  const certs = [id.certificate, ...chain].map((der) => pkijs.Certificate.fromBER(der.slice().buffer))
  const pfx = new pkijs.PFX({
    parsedValue: {
      integrityMode: 0,
      authenticatedSafe: new pkijs.AuthenticatedSafe({
        parsedValue: {
          safeContents: [
            {
              privacyMode: 0,
              value: new pkijs.SafeContents({
                safeBags: [new pkijs.SafeBag({ bagId: '1.2.840.113549.1.12.10.1.1', bagValue: keyInfo })],
              }),
            },
            {
              privacyMode: 1,
              value: new pkijs.SafeContents({
                safeBags: certs.map((c) => new pkijs.SafeBag({ bagId: '1.2.840.113549.1.12.10.1.3', bagValue: new pkijs.CertBag({ parsedValue: c }) })),
              }),
            },
          ],
        },
      }),
    },
  })
  await pfx.parsedValue!.authenticatedSafe!.makeInternalValues({
    safeContents: [{}, { password: new TextEncoder().encode(password).buffer, contentEncryptionAlgorithm: { name: 'AES-CBC', length: 256 }, hmacHashAlgorithm: 'SHA-256', iterationCount: 2048 }],
  })
  await pfx.makeInternalValues({ password: new TextEncoder().encode(password).buffer, iterations: 2048, pbkdf2HashAlgorithm: 'SHA-256', hmacHashAlgorithm: 'SHA-256' })
  return new Uint8Array(pfx.toSchema().toBER())
}
