declare module 'gost-crypto/lib/gostDigest.js' {
  const GostDigest: new (algorithm: object) => { digest(data: ArrayBuffer): ArrayBuffer }
  export default GostDigest
}
declare module 'gost-crypto/lib/gostSign.js' {
  const GostSign: new (algorithm: object) => {
    sign(privateKey: ArrayBuffer, data: ArrayBuffer): ArrayBuffer
    verify(publicKey: ArrayBuffer, signature: ArrayBuffer, data: ArrayBuffer): boolean
    generateKey(): { privateKey: ArrayBuffer; publicKey: ArrayBuffer }
  }
  export default GostSign
}
