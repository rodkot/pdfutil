/**
 * Подписи ГОСТ Р 34.10-2012 и 34.10-2001 и хеши ГОСТ Р 34.11 (Стрибог и 34.11-94) реализованы через
 * gost-crypto на JavaScript, поскольку WebCrypto их не поддерживает. По соглашениям CMS и X.509 из
 * RFC 4490 и 9215 координаты открытого ключа X‖Y и закрытое значение d записываются младшими байтами
 * вперёд. Порядок байтов подписи соответствует КриптоПро (procreator: CP). Проверено на сертификатах
 * из RFC 4491 и 9215.
 */
import * as asn1js from 'asn1js'
import type * as pkijs from 'pkijs'
// Используем классы алгоритмов напрямую. Обёртка gost-crypto требует отсутствующий файл воркера, а
// модуль движка не собирается в пакет. Все вызовы синхронные.
import GostDigest from 'gost-crypto/lib/gostDigest.js'
import GostSign from 'gost-crypto/lib/gostSign.js'

type Engine = { execute(algorithm: object, method: string, args: unknown[]): unknown }
const engine: Engine = {
  execute(algorithm, method, args) {
    const instance = method === 'digest' ? new GostDigest(algorithm) : new GostSign(algorithm)
    return (instance as unknown as Record<string, (...a: unknown[]) => unknown>)[method](...args)
  },
}

export const GOST_OID = {
  // Алгоритмы открытого ключа.
  key2001: '1.2.643.2.2.19',
  key2012_256: '1.2.643.7.1.1.1.1',
  key2012_512: '1.2.643.7.1.1.1.2',
  // Алгоритмы подписи с указанием хеша.
  sign2001: '1.2.643.2.2.3',
  sign2012_256: '1.2.643.7.1.1.3.2',
  sign2012_512: '1.2.643.7.1.1.3.3',
  // Алгоритмы хеширования.
  digest94: '1.2.643.2.2.9',
  digest2012_256: '1.2.643.7.1.1.2.2',
  digest2012_512: '1.2.643.7.1.1.2.3',
} as const

// В gost-crypto параметры скрученных кривых Эдвардса ошибочно ссылаются на кривые КриптоПро. Явно
// задаём каноническую форму Вейерштрасса из RFC 7836, приложение A.2.
const EDWARDS_256_A = {
  p: '0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFD97',
  a: '0xC2173F1513981673AF4892C23035A27CE25E2013BF95AA33B22C656F277E7335',
  b: '0x295F9BAE7428ED9CCC20E7C359A9D41A22FCCD9108E17BF7BA9337A6F8AE9513',
  q: '0x400000000000000000000000000000000FD8CDDFC87B6635C115AF556C360C67',
  x: '0x91E38443A5E82C0D880923425712B2BB658B9196932E02C78B2582FE742DAA28',
  y: '0x32879423AB1A0375895786C4BB46E9565FDE0B5344766740AF268ADB32322E5C',
}
const EDWARDS_512_C = {
  p: '0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFDC7',
  a: '0xDC9203E514A721875485A529D2C722FB187BC8980EB866644DE41C68E143064546E861C0E2C9EDD92ADE71F46FCF50FF2AD97F951FDA9F2A2EB6546F39689BD3',
  b: '0xB4C4EE28CEBC6C2C8AC12952CF37F16AC7EFB6A9F69F4B57FFDA2E4F0DE5ADE038CBC2FFF719D2C18DE0284B8BFEF3B52B8CC7A5F5BF0A3C8D2319A5312557E1',
  q: '0x3FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFC98CDBA46506AB004C33A9FF5147502CC8EDA9E7A769A12694623CEF47F023ED',
  x: '0xE2E31EDFC23DE7BDEBE241CE593EF5DE2295B7A9CBAEF021D385F7074CEA043AA27272A7AE602BF2A7B9033DB9ED3610C6FB85487EAE97AAC5BC7928C1950148',
  y: '0xF5CE40D95B5EB899ABBCCFF5911CB8577939804D6527378B8C108C3D2090FF9BE18E2D33E3021ED2EF32D85822423B6304F726AA854BAE07D0396E9A9ADDC40F',
}

type CurveRef = { namedCurve: string } | { curve: object }

/**
 * Наборы параметров открытого ключа сопоставляем известным gost-crypto кривым или явно заданным
 * параметрам.
 */
const CURVES: Record<string, CurveRef> = {
  '1.2.643.2.2.35.0': { namedCurve: 'S-256-TEST' },
  '1.2.643.2.2.35.1': { namedCurve: 'S-256-A' },
  '1.2.643.2.2.35.2': { namedCurve: 'S-256-B' },
  '1.2.643.2.2.35.3': { namedCurve: 'S-256-C' },
  '1.2.643.2.2.36.0': { namedCurve: 'X-256-A' },
  '1.2.643.2.2.36.1': { namedCurve: 'X-256-B' },
  '1.2.643.7.1.2.1.1.0': { namedCurve: 'T-256-TEST' },
  '1.2.643.7.1.2.1.1.1': { curve: EDWARDS_256_A },
  // Кривые ТК 26 256 B/C/D соответствуют КриптоПро A/B/C с новыми названиями.
  '1.2.643.7.1.2.1.1.2': { namedCurve: 'S-256-A' },
  '1.2.643.7.1.2.1.1.3': { namedCurve: 'S-256-B' },
  '1.2.643.7.1.2.1.1.4': { namedCurve: 'S-256-C' },
  '1.2.643.7.1.2.1.2.0': { namedCurve: 'T-512-TEST' },
  '1.2.643.7.1.2.1.2.1': { namedCurve: 'T-512-A' },
  '1.2.643.7.1.2.1.2.2': { namedCurve: 'T-512-B' },
  '1.2.643.7.1.2.1.2.3': { curve: EDWARDS_512_C },
}

export const CURVE_NAMES: Record<string, string> = {
  '1.2.643.2.2.35.0': 'CryptoPro Test', '1.2.643.2.2.35.1': 'CryptoPro A', '1.2.643.2.2.35.2': 'CryptoPro B', '1.2.643.2.2.35.3': 'CryptoPro C',
  '1.2.643.2.2.36.0': 'CryptoPro XchA', '1.2.643.2.2.36.1': 'CryptoPro XchB',
  '1.2.643.7.1.2.1.1.0': 'TC26 256 Test', '1.2.643.7.1.2.1.1.1': 'TC26 256 A', '1.2.643.7.1.2.1.1.2': 'TC26 256 B', '1.2.643.7.1.2.1.1.3': 'TC26 256 C', '1.2.643.7.1.2.1.1.4': 'TC26 256 D',
  '1.2.643.7.1.2.1.2.0': 'TC26 512 Test', '1.2.643.7.1.2.1.2.1': 'TC26 512 A', '1.2.643.7.1.2.1.2.2': 'TC26 512 B', '1.2.643.7.1.2.1.2.3': 'TC26 512 C',
}

export interface GostAlgorithm {
  version: 2001 | 2012
  /** Длина ключа в битах. */
  length: 256 | 512
  /** Идентификатор OID набора параметров открытого ключа (кривой). */
  paramSet: string
  /** Для ключей 2001 года используем ГОСТ Р 34.11-94, для 2012 года — Стрибог 256 или 512. */
  digestOid: string
  signatureOid: string
  publicKeyOid: string
}

export const isGostKey = (oid: string): boolean => oid === GOST_OID.key2001 || oid === GOST_OID.key2012_256 || oid === GOST_OID.key2012_512
export const isGostSignature = (oid: string): boolean => oid === GOST_OID.sign2001 || oid === GOST_OID.sign2012_256 || oid === GOST_OID.sign2012_512
export const isGostDigest = (oid: string): boolean => oid === GOST_OID.digest94 || oid === GOST_OID.digest2012_256 || oid === GOST_OID.digest2012_512

/** Определяем алгоритм по идентификатору в SubjectPublicKeyInfo или PrivateKeyInfo. */
export function gostAlgorithm(publicKeyOid: string, params: asn1js.AsnType | undefined): GostAlgorithm {
  const oids = params instanceof asn1js.Sequence ? params.valueBlock.value.map((v) => (v instanceof asn1js.ObjectIdentifier ? v.valueBlock.toString() : '')) : []
  const paramSet = oids[0]
  if (!paramSet || !CURVES[paramSet]) throw new Error(`Unsupported GOST parameter set ${paramSet ?? '(none)'}`)
  if (publicKeyOid === GOST_OID.key2001) {
    return { version: 2001, length: 256, paramSet, digestOid: GOST_OID.digest94, signatureOid: GOST_OID.sign2001, publicKeyOid }
  }
  if (publicKeyOid === GOST_OID.key2012_256) {
    return { version: 2012, length: 256, paramSet, digestOid: GOST_OID.digest2012_256, signatureOid: GOST_OID.sign2012_256, publicKeyOid }
  }
  if (publicKeyOid === GOST_OID.key2012_512) {
    return { version: 2012, length: 512, paramSet, digestOid: GOST_OID.digest2012_512, signatureOid: GOST_OID.sign2012_512, publicKeyOid }
  }
  throw new Error(`Not a GOST key algorithm: ${publicKeyOid}`)
}

function engineAlgorithm(a: GostAlgorithm) {
  return {
    name: 'GOST R 34.10',
    version: a.version,
    length: a.length,
    procreator: 'CP',
    ...CURVES[a.paramSet],
    hash: a.version === 2001 ? { name: 'GOST R 34.11', version: 1994 } : { name: 'GOST R 34.11', version: 2012, length: a.length },
  }
}

function digestAlgorithm(oid: string) {
  if (oid === GOST_OID.digest94) return { name: 'GOST R 34.11', version: 1994 }
  if (oid === GOST_OID.digest2012_256) return { name: 'GOST R 34.11', version: 2012, length: 256 }
  if (oid === GOST_OID.digest2012_512) return { name: 'GOST R 34.11', version: 2012, length: 512 }
  throw new Error(`Not a GOST digest: ${oid}`)
}

const buf = (u: Uint8Array): ArrayBuffer => new Uint8Array(u).buffer as ArrayBuffer

export function gostDigest(oid: string, data: Uint8Array): Uint8Array {
  return new Uint8Array(engine.execute(digestAlgorithm(oid), 'digest', [buf(data)]) as ArrayBuffer)
}

/**
 * Проверяет подпись данных data в порядке байтов X.509/CMS по открытому ключу X‖Y младшими байтами
 * вперёд.
 */
export function gostVerify(alg: GostAlgorithm, publicKey: Uint8Array, signature: Uint8Array, data: Uint8Array): boolean {
  if (signature.length !== alg.length / 4) return false
  try {
    return engine.execute(engineAlgorithm(alg), 'verify', [buf(publicKey), buf(signature), buf(data)]) as boolean
  } catch {
    return false
  }
}

export function gostSign(alg: GostAlgorithm, privateKey: Uint8Array, data: Uint8Array): Uint8Array {
  return new Uint8Array(engine.execute(engineAlgorithm(alg), 'sign', [buf(privateKey), buf(data)]) as ArrayBuffer)
}

/** Новая пара ключей — закрытое значение d и открытые координаты X‖Y младшими байтами вперёд. */
export function gostGenerateKey(alg: GostAlgorithm): { privateKey: Uint8Array; publicKey: Uint8Array } {
  const k = engine.execute(engineAlgorithm(alg), 'generateKey', [true, ['sign', 'verify']]) as { privateKey: ArrayBuffer; publicKey: ArrayBuffer }
  return { privateKey: new Uint8Array(k.privateKey), publicKey: new Uint8Array(k.publicKey) }
}

/** Открытый ключ X‖Y младшими байтами вперёд для закрытого ключа d. */
export function gostPublicFromPrivate(alg: GostAlgorithm, privateKey: Uint8Array): Uint8Array {
  const k = engine.execute({ ...engineAlgorithm(alg), ukm: buf(privateKey) }, 'generateKey', [true, ['sign', 'verify']]) as { publicKey: ArrayBuffer }
  return new Uint8Array(k.publicKey)
}

/** Открытый ключ из SubjectPublicKeyInfo сертификата. Внутри BIT STRING находится OCTET STRING. */
export function gostPublicKey(spki: pkijs.PublicKeyInfo): { alg: GostAlgorithm; publicKey: Uint8Array } {
  const alg = gostAlgorithm(spki.algorithm.algorithmId, spki.algorithm.algorithmParams as asn1js.AsnType | undefined)
  const bits = new Uint8Array(spki.subjectPublicKey.valueBlock.valueHexView)
  const inner = asn1js.fromBER(bits)
  const publicKey = inner.offset >= 0 && inner.result instanceof asn1js.OctetString ? new Uint8Array(inner.result.valueBlock.valueHexView) : bits
  if (publicKey.length !== alg.length / 4) throw new Error(`GOST public key of ${publicKey.length} bytes, expected ${alg.length / 4}`)
  return { alg, publicKey }
}

/**
 * Закрытый ключ из PrivateKeyInfo может храниться как OCTET STRING со значением d младшими байтами
 * вперёд (ТК 26), как INTEGER старшими байтами вперёд (RFC 9215, OpenSSL) или как массив байтов.
 * Ключи КриптоПро с маской keyValueMask и keyValueInfo не поддерживаются.
 */
export function gostPrivateKey(info: pkijs.PrivateKeyInfo): { alg: GostAlgorithm; privateKey: Uint8Array } {
  const alg = gostAlgorithm(info.privateKeyAlgorithm.algorithmId, info.privateKeyAlgorithm.algorithmParams as asn1js.AsnType | undefined)
  const raw = new Uint8Array(info.privateKey.valueBlock.valueHexView)
  const size = alg.length / 8
  const parsed = asn1js.fromBER(raw)
  let d: Uint8Array
  if (parsed.offset >= 0 && parsed.result instanceof asn1js.OctetString && parsed.result.valueBlock.valueHexView.length === size) {
    d = new Uint8Array(parsed.result.valueBlock.valueHexView)
  } else if (parsed.offset >= 0 && parsed.result instanceof asn1js.Integer) {
    const be = new Uint8Array(parsed.result.valueBlock.valueHexView)
    // Убираем начальный байт знака, выравниваем вправо и разворачиваем младшим байтом вперёд.
    const trimmed = be.length > size ? be.subarray(be.length - size) : be
    d = new Uint8Array(size)
    d.set(trimmed.slice().reverse(), 0)
  } else if (parsed.offset >= 0 && parsed.result instanceof asn1js.Sequence) {
    throw new Error('Masked CryptoPro private key: export the key unmasked or sign with the CryptoPro plug-in')
  } else if (raw.length === size) {
    d = raw
  } else {
    throw new Error('Unrecognised GOST private key encoding')
  }
  return { alg, privateKey: d }
}

/** Понятное пользователю название алгоритма ГОСТ, например «ГОСТ Р 34.10-2012 256, ТК 26 256 A». */
export function gostName(alg: GostAlgorithm): string {
  return `GOST R 34.10-${alg.version} ${alg.length}${CURVE_NAMES[alg.paramSet] ? `, ${CURVE_NAMES[alg.paramSet]}` : ''}`
}
