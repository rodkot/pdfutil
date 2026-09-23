/**
 * Проверяем цепочку без сети. Для каждого сертификата проверяем подпись издателя и срок действия.
 * Цепочка должна завершаться доверенным сертификатом пользователя. Для RSA и ECDSA используем
 * WebCrypto через pkijs, для ГОСТ Р 34.10 — gost.ts. Хранилище доверия локальное, запросы CRL и OCSP
 * не отправляем.
 */
import * as pkijs from 'pkijs'
import { gostPublicKey, gostVerify, isGostKey, isGostSignature } from './gost'
import { ab, certInfo, type CertInfo } from './pkcs12'

export type ChainStatus = 'trusted' | 'untrusted' | 'invalid' | 'expired'

export type ChainProblem = 'expired' | 'notYetValid' | 'badSignature' | 'noIssuer' | 'notTrusted' | 'selfSigned'

export interface ChainResult {
  status: ChainStatus
  /** Путь от конечного сертификата до найденного доверенного узла или места остановки. */
  path: CertInfo[]
  problems: ChainProblem[]
  /** Доверенный сертификат в конце цепочки. */
  anchor: CertInfo | null
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

/** Проверяем совпадение имён и действительность подписи cert, сделанной издателем issuer. */
export async function issuedBy(cert: pkijs.Certificate, issuer: pkijs.Certificate): Promise<boolean> {
  if (!cert.issuer.isEqual(issuer.subject)) return false
  const sigAlg = cert.signatureAlgorithm.algorithmId
  const keyAlg = issuer.subjectPublicKeyInfo.algorithm.algorithmId
  if (isGostSignature(sigAlg) || isGostKey(sigAlg) || isGostKey(keyAlg)) {
    try {
      const { alg, publicKey } = gostPublicKey(issuer.subjectPublicKeyInfo)
      return gostVerify(alg, publicKey, new Uint8Array(cert.signatureValue.valueBlock.valueHexView), new Uint8Array(cert.tbsView))
    } catch {
      return false
    }
  }
  try {
    return await cert.verify(issuer)
  } catch {
    return false
  }
}

/**
 * Строим и проверяем цепочку leaf на момент at по сертификатам extra из подписи и хранилищу trusted.
 */
export async function validateChain(leaf: Uint8Array, extra: Uint8Array[], trusted: Uint8Array[], at: Date = new Date()): Promise<ChainResult> {
  const parse = (der: Uint8Array) => {
    try {
      return { der, cert: pkijs.Certificate.fromBER(ab(der)) }
    } catch {
      return null
    }
  }
  const anchors = trusted.map(parse).filter((x): x is NonNullable<typeof x> => !!x)
  const pool = [...extra.map(parse).filter((x): x is NonNullable<typeof x> => !!x), ...anchors]
  const leafParsed = parse(leaf)
  if (!leafParsed) return { status: 'invalid', path: [], problems: ['badSignature'], anchor: null }

  const path: CertInfo[] = []
  const problems: ChainProblem[] = []
  let current = leafParsed
  let anchor: CertInfo | null = null
  const seen = new Set<string>()

  for (let depth = 0; depth < 10; depth++) {
    const info = certInfo(current.der)
    path.push(info)
    if (info.notAfter < at) problems.push('expired')
    if (info.notBefore > at) problems.push('notYetValid')
    if (anchors.some((a) => sameBytes(a.der, current.der))) {
      anchor = info
      break
    }
    const key = info.serial + info.subject
    if (seen.has(key)) break
    seen.add(key)
    // Самоподписанный сертификат отсутствует в хранилище. Цепочка завершается без подтверждения
    // доверия.
    if (current.cert.issuer.isEqual(current.cert.subject)) {
      if (!(await issuedBy(current.cert, current.cert))) problems.push('badSignature')
      problems.push(depth === 0 ? 'selfSigned' : 'notTrusted')
      break
    }
    let issuer: typeof current | null = null
    let sawName = false
    for (const candidate of pool) {
      if (!current.cert.issuer.isEqual(candidate.cert.subject)) continue
      sawName = true
      if (await issuedBy(current.cert, candidate.cert)) {
        issuer = candidate
        break
      }
    }
    if (!issuer) {
      problems.push(sawName ? 'badSignature' : 'noIssuer')
      break
    }
    current = issuer
  }
  if (!anchor && !problems.includes('selfSigned') && !problems.includes('noIssuer') && !problems.includes('badSignature')) problems.push('notTrusted')

  const status: ChainStatus = problems.includes('badSignature') ? 'invalid' : problems.includes('expired') || problems.includes('notYetValid') ? 'expired' : anchor ? 'trusted' : 'untrusted'
  return { status, path, problems, anchor }
}
