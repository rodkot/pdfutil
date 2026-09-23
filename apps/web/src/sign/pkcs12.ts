/**
 * Читаем PKCS#12 (.p12/.pfx) в браузере. node-forge расшифровывает современные PBES2/AES и старые
 * контейнеры 3DES/RC2 из Windows и OpenSSL, которые не поддерживает WebCrypto. Полученный ключ PKCS#8
 * DER используем в WebCrypto для RSA и ECDSA. Данные остаются в браузере.
 */
import forge from 'node-forge'
import * as pkijs from 'pkijs'
import * as asn1js from 'asn1js'
import { gostName, gostPrivateKey, gostPublicFromPrivate, gostPublicKey, isGostKey, type GostAlgorithm } from './gost'

export interface SigningIdentity {
  /** Закрытый ключ PKCS#8 в DER. */
  pkcs8: Uint8Array
  keyAlgorithm: 'RSA' | 'EC' | 'GOST'
  /** Эллиптическая кривая для WebCrypto (P-256, P-384 или P-521). */
  namedCurve?: string
  /** Для ГОСТ Р 34.10 нужны алгоритм и байты закрытого ключа. Подпись выполняется в JavaScript. */
  gost?: { alg: GostAlgorithm; privateKey: Uint8Array }
  /** Сначала конечный сертификат, затем остальная цепочка из файла. */
  certificates: Uint8Array[]
}

export class WrongPassword extends Error {}

const toBinary = (u: Uint8Array) => {
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return s
}
const fromBinary = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
/** pkijs и WebCrypto нужен обычный ArrayBuffer. */
export const ab = (u: Uint8Array): ArrayBuffer => new Uint8Array(u).buffer as ArrayBuffer

const OID_EC = '1.2.840.10045.2.1'
const CURVES: Record<string, string> = { '1.2.840.10045.3.1.7': 'P-256', '1.3.132.0.34': 'P-384', '1.3.132.0.35': 'P-521' }

export function loadPkcs12(data: Uint8Array, password: string): SigningIdentity {
  let p12: forge.pkcs12.Pkcs12Pfx
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(toBinary(data)), false, password)
  } catch (e) {
    const msg = String((e as Error).message ?? e)
    if (/password|mac|decrypt|invalid/i.test(msg)) throw new WrongPassword(msg)
    throw e
  }
  const keyBags = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ]
  const keyBag = keyBags[0]
  if (!keyBag) throw new Error('No private key in the file')
  // Библиотека forge разбирает ключи RSA, для остальных сохраняет расшифрованный PrivateKeyInfo.
  const info = keyBag.key
    ? forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(keyBag.key))
    : (keyBag as unknown as { asn1: forge.asn1.Asn1 }).asn1
  if (!info) throw new Error('Unsupported private key')
  const pkcs8 = fromBinary(forge.asn1.toDer(info).getBytes())

  const parsed = pkijs.PrivateKeyInfo.fromBER(ab(pkcs8))
  const algOid = parsed.privateKeyAlgorithm.algorithmId
  let keyAlgorithm: SigningIdentity['keyAlgorithm'] = 'RSA'
  let namedCurve: string | undefined
  let gost: SigningIdentity['gost']
  if (isGostKey(algOid)) {
    keyAlgorithm = 'GOST'
    gost = gostPrivateKey(parsed)
  } else if (algOid === OID_EC) {
    keyAlgorithm = 'EC'
    const params = parsed.privateKeyAlgorithm.algorithmParams as asn1js.ObjectIdentifier
    namedCurve = CURVES[params.valueBlock.toString()]
    if (!namedCurve) throw new Error(`Unsupported EC curve ${params.valueBlock.toString()}`)
  } else if (algOid !== '1.2.840.113549.1.1.1') {
    throw new Error(`Unsupported key algorithm ${algOid}`)
  }

  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? []
  const certs = certBags
    .map((b) => (b.cert ? fromBinary(forge.asn1.toDer(forge.pki.certificateToAsn1(b.cert)).getBytes()) : b.asn1 ? certFromBagAsn1(b.asn1) : null))
    .filter((c): c is Uint8Array => !!c)
  if (!certs.length) throw new Error('No certificate in the file')

  // Первым ставим сертификат с открытым ключом, соответствующим закрытому.
  const leaf = certs.findIndex((c) => matchesKey(c, pkcs8))
  if (leaf > 0) certs.unshift(...certs.splice(leaf, 1))
  return { pkcs8, keyAlgorithm, namedCurve, gost, certificates: certs }
}

/**
 * Сертификаты, которые forge не распознаёт, например с ключами EC, остаются в исходном виде ASN.1.
 */
function certFromBagAsn1(asn1: forge.asn1.Asn1): Uint8Array {
  return fromBinary(forge.asn1.toDer(asn1).getBytes())
}

function matchesKey(certDer: Uint8Array, pkcs8: Uint8Array): boolean {
  try {
    const cert = pkijs.Certificate.fromBER(ab(certDer))
    const spki = new Uint8Array(cert.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView)
    const key = pkijs.PrivateKeyInfo.fromBER(ab(pkcs8))
    if (isGostKey(key.privateKeyAlgorithm.algorithmId)) {
      const priv = gostPrivateKey(key)
      const pub = gostPublicKey(cert.subjectPublicKeyInfo)
      const derived = gostPublicFromPrivate(priv.alg, priv.privateKey)
      return derived.length === pub.publicKey.length && derived.every((b, i) => b === pub.publicKey[i])
    }
    const parsedKey = key.parsedKey as { modulus?: asn1js.Integer; publicKey?: asn1js.BitString } | undefined
    if (parsedKey && 'modulus' in parsedKey && parsedKey.modulus) {
      const pub = pkijs.RSAPublicKey.fromBER(ab(spki))
      return pub.modulus.isEqual(parsedKey.modulus)
    }
    return true // Для EC обычно есть только один сертификат. Сохраняем порядок записей файла.
  } catch {
    return false
  }
}

/** Поля сертификата для показа пользователю. */
export interface CertInfo {
  subject: string
  commonName: string
  organization?: string
  issuer: string
  serial: string
  notBefore: Date
  notAfter: Date
  selfSigned: boolean
  keyAlgorithm: string
}

const NAMES: Record<string, string> = {
  '2.5.4.3': 'CN', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '1.2.840.113549.1.9.1': 'E', '2.5.4.4': 'SN', '2.5.4.42': 'G',
  '2.5.4.9': 'STREET', '2.5.4.12': 'T',
  // Атрибуты российских квалифицированных сертификатов по 63-ФЗ.
  '1.2.643.100.1': 'ОГРН', '1.2.643.100.5': 'ОГРНИП', '1.2.643.100.3': 'СНИЛС', '1.2.643.3.131.1.1': 'ИНН', '1.2.643.100.4': 'ИНН ЮЛ',
}

function dn(name: pkijs.RelativeDistinguishedNames): { text: string; get: (k: string) => string | undefined } {
  const parts = name.typesAndValues.map((tv) => [NAMES[tv.type] ?? tv.type, String(tv.value.valueBlock.value)] as const)
  return { text: parts.map(([k, v]) => `${k}=${v}`).join(', '), get: (k) => parts.find(([n]) => n === k)?.[1] }
}

export function certInfo(der: Uint8Array): CertInfo {
  const cert = pkijs.Certificate.fromBER(ab(der))
  const s = dn(cert.subject)
  const i = dn(cert.issuer)
  const alg = cert.subjectPublicKeyInfo.algorithm.algorithmId
  return {
    subject: s.text,
    commonName: s.get('CN') ?? s.text,
    organization: s.get('O'),
    issuer: i.get('CN') ?? i.text,
    serial: Array.from(cert.serialNumber.valueBlock.valueHexView, (b) => b.toString(16).padStart(2, '0')).join(':'),
    notBefore: cert.notBefore.value,
    notAfter: cert.notAfter.value,
    selfSigned: s.text === i.text,
    keyAlgorithm: alg === OID_EC ? 'ECDSA' : alg === '1.2.840.113549.1.1.1' ? 'RSA' : isGostKey(alg) ? gostKeyName(cert) : alg,
  }
}

function gostKeyName(cert: pkijs.Certificate): string {
  try {
    return gostName(gostPublicKey(cert.subjectPublicKeyInfo).alg)
  } catch {
    return 'GOST R 34.10'
  }
}
