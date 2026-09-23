import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { decodeBase64Text, sniff } from './clipboard'

const pdf = new Uint8Array(readFileSync(fileURLToPath(new URL('../../../../tests/fixtures/sample.pdf', import.meta.url))))
const b64 = Buffer.from(pdf).toString('base64')

describe('clipboard decoding', () => {
  it('recognises PDFs and images by magic numbers', () => {
    expect(sniff(pdf)).toBe('pdf')
    expect(sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]))).toBe('image/png')
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(sniff(new TextEncoder().encode('hello'))).toBeNull()
  })

  it('decodes plain base64, wrapped lines, data URLs and PEM armour', () => {
    expect(decodeBase64Text(b64)!.bytes).toEqual(pdf)
    expect(decodeBase64Text(b64.replace(/(.{76})/g, '$1\n'))!.bytes).toEqual(pdf)
    const asUrl = decodeBase64Text(`data:application/pdf;base64,${b64}`)!
    expect(asUrl.bytes).toEqual(pdf)
    expect(asUrl.name).toBe('clipboard.pdf')
    expect(decodeBase64Text(`-----BEGIN PDF-----\n${b64}\n-----END PDF-----`)!.bytes).toEqual(pdf)
    // Алфавит Base64 для URL без завершающего заполнения.
    const urlSafe = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    expect(decodeBase64Text(urlSafe)!.bytes).toEqual(pdf)
  })

  it('leaves ordinary text alone', () => {
    expect(decodeBase64Text('Привет, это просто текст')).toBeNull()
    expect(decodeBase64Text('short')).toBeNull()
    expect(decodeBase64Text('')).toBeNull()
  })
})
