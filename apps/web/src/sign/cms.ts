/**
 * Подписи PDF в формате CMS (PKCS#7). Поддерживаем PAdES B-B и при необходимости B-T с меткой времени
 * по RFC 3161. Подписываем и проверяем через pkijs и WebCrypto.
 */
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'
import { ab, certInfo, type CertInfo, type SigningIdentity } from './pkcs12'

const OID = {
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

async function importKey(id: SigningIdentity): Promise<CryptoKey> {
  const alg = id.keyAlgorithm === 'EC' ? { name: 'ECDSA', namedCurve: id.namedCurve! } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
  return crypto.subtle.importKey('pkcs8', ab(id.pkcs8), alg, false, ['sign'])
}

/**
 * Получает метку RFC 3161 для запроса request (TimeStampReq в DER), например через серверный
 * посредник TSA.
 */
export type TimestampFetcher = (request: Uint8Array) => Promise<Uint8Array>

/** Создаёт отсоединённую подпись CMS SignedData для данных с хешем SHA-256 из `digest`. */
export async function buildCms(id: SigningIdentity, digest: Uint8Array, timestamp?: TimestampFetcher): Promise<Uint8Array> {
  const certs = id.certificates.map((c) => pkijs.Certificate.fromBER(ab(c)))
  const leaf = certs[0]

  // В PAdES атрибут signing-certificate-v2 связывает подпись с сертификатом подписанта (ESS, RFC
  // 5035). Заявленное время записываем в поле /M словаря подписи, атрибут signing-time не добавляем.
  const certHash = await sha256(id.certificates[0])
  const signingCertificateV2 = new asn1js.Sequence({
    value: [new asn1js.Sequence({ value: [new asn1js.Sequence({ value: [new asn1js.OctetString({ valueHex: ab(certHash) })] })] })],
  })

  const signer = new pkijs.SignerInfo({
    version: 1,
    sid: new pkijs.IssuerAndSerialNumber({ issuer: leaf.issuer, serialNumber: leaf.serialNumber }),
    signedAttrs: new pkijs.SignedAndUnsignedAttributes({
      type: 0,
      attributes: [
        new pkijs.Attribute({ type: OID.contentType, values: [new asn1js.ObjectIdentifier({ value: OID.data })] }),
        new pkijs.Attribute({ type: OID.messageDigest, values: [new asn1js.OctetString({ valueHex: ab(digest) })] }),
        new pkijs.Attribute({ type: OID.signingCertificateV2, values: [signingCertificateV2] }),
      ],
    }),
  })
  const signed = new pkijs.SignedData({
    version: 1,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: OID.data }),
    signerInfos: [signer],
    certificates: certs,
  })
  await signed.sign(await importKey(id), 0, 'SHA-256')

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

export interface SignatureCheck {
  fieldName: string
  page: number | null
  status: SignatureStatus
  /** Хеш и подпись соответствуют подписанным байтам. */
  intact: boolean
  /** Подпись охватывает весь файл, после подписания ничего не добавлено. */
  coversWholeFile: boolean
  signer: CertInfo | null
  chain: CertInfo[]
  claimedTime: Date | null
  timestamp: Date | null
  subFilter: string
  reason?: string
  location?: string
  error?: string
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

/** Проверяет одну подпись по байтам файла, из которого она прочитана. */
export async function verifySignature(file: Uint8Array, sig: RawSignature): Promise<SignatureCheck> {
  const base: SignatureCheck = {
    fieldName: sig.fieldName, page: sig.page, status: 'invalid', intact: false, coversWholeFile: false,
    signer: null, chain: [], claimedTime: parsePdfDate(sig.signedAt), timestamp: null, subFilter: sig.subFilter,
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
  try {
    const info = pkijs.ContentInfo.fromBER(ab(sig.contents))
    const sd = new pkijs.SignedData({ schema: info.content })
    const certs = (sd.certificates ?? []).filter((c): c is pkijs.Certificate => c instanceof pkijs.Certificate)
    base.chain = certs.map((c) => certInfo(new Uint8Array(c.toSchema().toBER())))
    const signer = sd.signerInfos[0]
    const sid = signer.sid as pkijs.IssuerAndSerialNumber
    const leaf = certs.find((c) => sid.serialNumber && c.serialNumber.isEqual(sid.serialNumber)) ?? certs[0]
    base.signer = leaf ? certInfo(new Uint8Array(leaf.toSchema().toBER())) : null
    base.timestamp = timestampTime(signer)

    const covered = new Uint8Array(br[1] + br[3])
    covered.set(file.subarray(0, br[1]), 0)
    covered.set(file.subarray(br[2], br[2] + br[3]), br[1])
    const result = await sd.verify({ signer: 0, data: ab(covered), checkChain: false, extendedMode: true })
    base.intact = !!result.signatureVerified
  } catch (e) {
    return { ...base, error: (e as Error).message ?? String(e) }
  }
  return { ...base, status: !base.intact ? 'invalid' : base.coversWholeFile ? 'valid' : 'modified' }
}
