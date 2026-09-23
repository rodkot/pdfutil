/**
 * Подписи PDF в формате CMS (PKCS#7) с профилем PAdES B-B и дополнительной меткой RFC 3161 для B-T.
 * Для RSA и ECDSA применяем WebCrypto через pkijs, для ГОСТ Р 34.10 — JavaScript из gost.ts с
 * порядком байтов по RFC 4490 и 9215.
 */
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'
import { validateChain, type ChainResult } from './chain'
import { gostDigest, gostPublicKey, gostSign, gostVerify, isGostDigest, isGostKey, isGostSignature, GOST_OID } from './gost'
import { ab, certInfo, type CertInfo, type SigningIdentity } from './pkcs12'

export const OID = {
  data: '1.2.840.113549.1.7.1',
  signedData: '1.2.840.113549.1.7.2',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingTime: '1.2.840.113549.1.9.5',
  signingCertificateV2: '1.2.840.113549.1.9.16.2.47',
  timeStampToken: '1.2.840.113549.1.9.16.2.14',
  sha256: '2.16.840.1.101.3.4.2.1',
  tstInfo: '1.2.840.113549.1.9.16.1.4',
}

export const sha256 = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', ab(data)))

/** Алгоритм хеширования подписанта — SHA-256 или вариант Стрибога для ключа ГОСТ. */
export const digestOidOf = (id: SigningIdentity): string => id.gost?.alg.digestOid ?? OID.sha256

/** Хеш данных data по алгоритму подписанта. */
export async function digestFor(id: SigningIdentity, data: Uint8Array): Promise<Uint8Array> {
  return id.gost ? gostDigest(id.gost.alg.digestOid, data) : sha256(data)
}

export async function digestWith(oid: string, data: Uint8Array): Promise<Uint8Array> {
  if (oid === OID.sha256) return sha256(data)
  if (isGostDigest(oid)) return gostDigest(oid, data)
  const name = { '1.3.14.3.2.26': 'SHA-1', '2.16.840.1.101.3.4.2.2': 'SHA-384', '2.16.840.1.101.3.4.2.3': 'SHA-512' }[oid]
  if (!name) throw new Error(`Unsupported digest ${oid}`)
  return new Uint8Array(await crypto.subtle.digest(name, ab(data)))
}

async function importKey(id: SigningIdentity): Promise<CryptoKey> {
  const alg = id.keyAlgorithm === 'EC' ? { name: 'ECDSA', namedCurve: id.namedCurve! } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
  return crypto.subtle.importKey('pkcs8', ab(id.pkcs8), alg, false, ['sign'])
}

/**
 * Получает метку RFC 3161 для запроса request (TimeStampReq в DER), например через серверный
 * посредник TSA.
 */
export type TimestampFetcher = (request: Uint8Array) => Promise<Uint8Array>

export interface CmsOptions {
  /** Для CAdES добавляем атрибут signing-time. В PAdES время записывается в PDF. */
  signingTime?: Date
}

/** Подписываемые атрибуты кодируем в DER с тегом SET. Тег [0] используется при передаче. */
function signedAttrsDer(attrs: pkijs.SignedAndUnsignedAttributes): Uint8Array {
  const der = new Uint8Array(attrs.toSchema().toBER())
  der[0] = 0x31
  return der
}

/**
 * Создаёт отсоединённый контейнер CMS SignedData для данных с хешем digest по алгоритму
 * digestOidOf(id).
 */
export async function buildCms(id: SigningIdentity, digest: Uint8Array, timestamp?: TimestampFetcher, options: CmsOptions = {}): Promise<Uint8Array> {
  const certs = id.certificates.map((c) => pkijs.Certificate.fromBER(ab(c)))
  const leaf = certs[0]
  const digestOid = digestOidOf(id)

  // В PAdES атрибут signing-certificate-v2 связывает подпись с сертификатом по ESS, RFC 5035. Алгоритм
  // хеша указываем явно, кроме стандартного SHA-256.
  const certHash = await digestWith(digestOid, id.certificates[0])
  const essCertId = new asn1js.Sequence({
    value: [
      ...(digestOid === OID.sha256 ? [] : [new pkijs.AlgorithmIdentifier({ algorithmId: digestOid }).toSchema()]),
      new asn1js.OctetString({ valueHex: ab(certHash) }),
    ],
  })
  const signingCertificateV2 = new asn1js.Sequence({ value: [new asn1js.Sequence({ value: [essCertId] })] })

  const attributes = [
    new pkijs.Attribute({ type: OID.contentType, values: [new asn1js.ObjectIdentifier({ value: OID.data })] }),
    ...(options.signingTime ? [new pkijs.Attribute({ type: OID.signingTime, values: [new asn1js.UTCTime({ valueDate: options.signingTime })] })] : []),
    new pkijs.Attribute({ type: OID.messageDigest, values: [new asn1js.OctetString({ valueHex: ab(digest) })] }),
    new pkijs.Attribute({ type: OID.signingCertificateV2, values: [signingCertificateV2] }),
  ]
  const signer = new pkijs.SignerInfo({
    version: 1,
    sid: new pkijs.IssuerAndSerialNumber({ issuer: leaf.issuer, serialNumber: leaf.serialNumber }),
    signedAttrs: new pkijs.SignedAndUnsignedAttributes({ type: 0, attributes }),
  })
  const signed = new pkijs.SignedData({
    version: 1,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: OID.data }),
    signerInfos: [signer],
    certificates: certs,
  })

  if (id.gost) {
    // По RFC 4490 поле signatureAlgorithm задаёт алгоритм ключа. Подписываем набор атрибутов SET в
    // DER.
    signer.digestAlgorithm = new pkijs.AlgorithmIdentifier({ algorithmId: digestOid })
    signer.signatureAlgorithm = new pkijs.AlgorithmIdentifier({ algorithmId: id.gost.alg.publicKeyOid })
    signer.signature = new asn1js.OctetString({ valueHex: ab(gostSign(id.gost.alg, id.gost.privateKey, signedAttrsDer(signer.signedAttrs!))) })
    signed.digestAlgorithms = [new pkijs.AlgorithmIdentifier({ algorithmId: digestOid })]
  } else {
    await signed.sign(await importKey(id), 0, 'SHA-256')
  }

  if (timestamp) {
    const signatureValue = new Uint8Array(signer.signature.valueBlock.valueHexView)
    const token = await requestTimestamp(signatureValue, timestamp)
    signer.unsignedAttrs = new pkijs.SignedAndUnsignedAttributes({
      type: 1,
      attributes: [new pkijs.Attribute({ type: OID.timeStampToken, values: [asn1js.fromBER(ab(token)).result] })],
    })
  }

  const info = new pkijs.ContentInfo({ contentType: OID.signedData, content: signed.toSchema(true) })
  return new Uint8Array(info.toSchema().toBER())
}

/** Метка времени относится к значению подписи (атрибут signature-time-stamp, RFC 3161). */
async function requestTimestamp(signatureValue: Uint8Array, fetchToken: TimestampFetcher): Promise<Uint8Array> {
  const nonce = crypto.getRandomValues(new Uint8Array(8))
  nonce[0] &= 0x7f // Положительное значение INTEGER
  const req = new pkijs.TimeStampReq({
    version: 1,
    messageImprint: new pkijs.MessageImprint({
      hashAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: OID.sha256 }),
      hashedMessage: new asn1js.OctetString({ valueHex: ab(await sha256(signatureValue)) }),
    }),
    nonce: new asn1js.Integer({ valueHex: ab(nonce) }),
    certReq: true,
  })
  const respDer = await fetchToken(new Uint8Array(req.toSchema().toBER()))
  const resp = pkijs.TimeStampResp.fromBER(ab(respDer))
  const status = resp.status.status
  if ((status !== 0 && status !== 1) || !resp.timeStampToken) {
    throw new Error(`Timestamp authority refused the request (status ${status})`)
  }
  return new Uint8Array(resp.timeStampToken.toSchema().toBER())
}

// ---------------------------------------------------------------------------------------
// Проверка подписи.

export interface RawSignature {
  fieldName: string
  page: number | null
  byteRange: number[]
  contents: Uint8Array
  subFilter: string
  signedAt: string | null
  name?: string
  reason?: string
  location?: string
}

export type SignatureStatus = 'valid' | 'modified' | 'invalid' | 'unsupported'

/** Сведения одной записи SignerInfo об охваченных данных. */
export interface SignerCheck {
  /** Хеш и подпись соответствуют подписанным байтам. */
  intact: boolean
  signer: CertInfo | null
  /** Сертификаты из контейнера подписи. */
  chain: CertInfo[]
  trust: ChainResult | null
  /** Название алгоритма подписи для отображения. */
  algorithm: string
  /** Атрибут signing-time из CAdES при наличии. */
  signingTime: Date | null
  timestamp: Date | null
  error?: string
}

export interface SignatureCheck extends SignerCheck {
  fieldName: string
  page: number | null
  status: SignatureStatus
  /** Подпись охватывает весь файл, после подписания ничего не добавлено. */
  coversWholeFile: boolean
  claimedTime: Date | null
  subFilter: string
  reason?: string
  location?: string
}

/** Преобразование даты PDF в формате D:YYYYMMDDHHmmSS+HH'mm' в Date. */
export function parsePdfDate(s: string | null): Date | null {
  const m = s && /D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Zz+-])?(\d{2})?'?(\d{2})?/.exec(s)
  if (!m) return null
  const [, y, mo = '01', d = '01', h = '00', mi = '00', se = '00', sign, oh = '00', om = '00'] = m
  const iso = `${y}-${mo}-${d}T${h}:${mi}:${se}${!sign || sign === 'Z' || sign === 'z' ? 'Z' : `${sign}${oh}:${om}`}`
  const date = new Date(iso)
  return isNaN(date.getTime()) ? null : date
}

function timestampTime(signer: pkijs.SignerInfo): Date | null {
  const attr = signer.unsignedAttrs?.attributes.find((a) => a.type === OID.timeStampToken)
  if (!attr) return null
  try {
    const token = new pkijs.ContentInfo({ schema: attr.values[0] })
    const sd = new pkijs.SignedData({ schema: token.content })
    const eContent = sd.encapContentInfo.eContent
    if (!eContent) return null
    const tst = pkijs.TSTInfo.fromBER(eContent.getValue())
    return tst.genTime
  } catch {
    return null
  }
}

function signingTimeOf(signer: pkijs.SignerInfo): Date | null {
  const attr = signer.signedAttrs?.attributes.find((a) => a.type === OID.signingTime)
  const v = attr?.values[0]
  if (v instanceof asn1js.UTCTime || v instanceof asn1js.GeneralizedTime) return v.toDate()
  return null
}

const ALGO_NAMES: Record<string, string> = {
  '1.2.840.113549.1.1.11': 'RSA / SHA-256', '1.2.840.113549.1.1.1': 'RSA', '1.2.840.113549.1.1.12': 'RSA / SHA-384', '1.2.840.113549.1.1.13': 'RSA / SHA-512',
  '1.2.840.10045.4.3.2': 'ECDSA / SHA-256', '1.2.840.10045.4.3.3': 'ECDSA / SHA-384', '1.2.840.10045.4.3.4': 'ECDSA / SHA-512', '1.2.840.10045.2.1': 'ECDSA',
  [GOST_OID.sign2001]: 'GOST R 34.10-2001', [GOST_OID.key2001]: 'GOST R 34.10-2001',
  [GOST_OID.sign2012_256]: 'GOST R 34.10-2012 (256)', [GOST_OID.key2012_256]: 'GOST R 34.10-2012 (256)',
  [GOST_OID.sign2012_512]: 'GOST R 34.10-2012 (512)', [GOST_OID.key2012_512]: 'GOST R 34.10-2012 (512)',
}
const DIGEST_NAMES: Record<string, string> = {
  [OID.sha256]: 'SHA-256', '1.3.14.3.2.26': 'SHA-1', '2.16.840.1.101.3.4.2.2': 'SHA-384', '2.16.840.1.101.3.4.2.3': 'SHA-512',
  [GOST_OID.digest94]: 'GOST R 34.11-94', [GOST_OID.digest2012_256]: 'Streebog-256', [GOST_OID.digest2012_512]: 'Streebog-512',
}

/**
 * Проверяем одного подписанта SignedData по внешним данным covered или вложенному содержимому. ГОСТ
 * проверяем здесь, остальные алгоритмы передаём pkijs и WebCrypto.
 */
export async function verifySigner(sd: pkijs.SignedData, index: number, covered: Uint8Array | null, trusted: Uint8Array[] = []): Promise<SignerCheck> {
  const signer = sd.signerInfos[index]
  const certs = (sd.certificates ?? []).filter((c): c is pkijs.Certificate => c instanceof pkijs.Certificate)
  const certDers = certs.map((c) => new Uint8Array(c.toSchema().toBER()))
  const sid = signer.sid as pkijs.IssuerAndSerialNumber
  const leafIndex = certs.findIndex((c) => sid.serialNumber && c.serialNumber.isEqual(sid.serialNumber) && c.issuer.isEqual(sid.issuer))
  const leaf = leafIndex >= 0 ? certs[leafIndex] : certs[0]
  const sigAlg = signer.signatureAlgorithm.algorithmId
  const digestOid = signer.digestAlgorithm.algorithmId
  const algorithm = `${ALGO_NAMES[sigAlg] ?? sigAlg} / ${DIGEST_NAMES[digestOid] ?? digestOid}`.replace(/ \/ SHA-256 \/ SHA-256$/, ' / SHA-256')
  const base: SignerCheck = {
    intact: false, signer: leaf ? certInfo(certDers[Math.max(leafIndex, 0)]) : null, chain: certDers.map(certInfo), trust: null, algorithm,
    signingTime: signingTimeOf(signer), timestamp: timestampTime(signer),
  }
  if (!leaf) return { ...base, error: 'no signer certificate' }
  try {
    const data = covered ?? (sd.encapContentInfo.eContent ? new Uint8Array(sd.encapContentInfo.eContent.getValue()) : null)
    if (!data) return { ...base, error: 'nothing to verify' }
    if (isGostSignature(sigAlg) || isGostKey(sigAlg) || isGostDigest(digestOid)) {
      const { alg, publicKey } = gostPublicKey(leaf.subjectPublicKeyInfo)
      const signature = new Uint8Array(signer.signature.valueBlock.valueHexView)
      if (signer.signedAttrs) {
        const md = signer.signedAttrs.attributes.find((a) => a.type === OID.messageDigest)?.values[0]
        const expected = md instanceof asn1js.OctetString ? new Uint8Array(md.valueBlock.valueHexView) : null
        const actual = gostDigest(digestOid, data)
        const same = !!expected && expected.length === actual.length && expected.every((b, i) => b === actual[i])
        base.intact = same && gostVerify(alg, publicKey, signature, signedAttrsDer(signer.signedAttrs))
      } else {
        base.intact = gostVerify(alg, publicKey, signature, data)
      }
    } else {
      const result = await sd.verify({ signer: index, data: ab(data), checkChain: false, extendedMode: true })
      base.intact = !!result.signatureVerified
    }
  } catch (e) {
    return { ...base, error: (e as Error).message ?? String(e) }
  }
  try {
    base.trust = await validateChain(certDers[Math.max(leafIndex, 0)], certDers, trusted, base.timestamp ?? base.signingTime ?? new Date())
  } catch (e) {
    base.trust = { status: 'invalid', path: [], problems: ['badSignature'], anchor: null }
    base.error = (e as Error).message
  }
  return base
}

/** Проверяет одну подпись PDF по байтам файла, из которого она прочитана. */
export async function verifySignature(file: Uint8Array, sig: RawSignature, trusted: Uint8Array[] = []): Promise<SignatureCheck> {
  const base: SignatureCheck = {
    fieldName: sig.fieldName, page: sig.page, status: 'invalid', intact: false, coversWholeFile: false,
    signer: null, chain: [], trust: null, algorithm: '', signingTime: null, claimedTime: parsePdfDate(sig.signedAt), timestamp: null, subFilter: sig.subFilter,
    reason: sig.reason, location: sig.location,
  }
  const br = sig.byteRange
  if (br.length !== 4 || br[0] !== 0 || br[1] < 0 || br[2] <= br[1] || br[2] + br[3] > file.length) {
    return { ...base, error: 'bad ByteRange' }
  }
  if (!['ETSI.CAdES.detached', 'adbe.pkcs7.detached'].includes(sig.subFilter)) {
    return { ...base, status: 'unsupported', error: `SubFilter ${sig.subFilter}` }
  }
  base.coversWholeFile = br[2] + br[3] === file.length
  let check: SignerCheck
  try {
    const info = pkijs.ContentInfo.fromBER(ab(sig.contents))
    const sd = new pkijs.SignedData({ schema: info.content })
    const covered = new Uint8Array(br[1] + br[3])
    covered.set(file.subarray(0, br[1]), 0)
    covered.set(file.subarray(br[2], br[2] + br[3]), br[1])
    check = await verifySigner(sd, 0, covered, trusted)
  } catch (e) {
    return { ...base, error: (e as Error).message ?? String(e) }
  }
  const merged = { ...base, ...check }
  return { ...merged, status: !merged.intact ? 'invalid' : merged.coversWholeFile ? 'valid' : 'modified' }
}
