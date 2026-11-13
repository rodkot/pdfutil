import { describe, expect, it } from 'vitest'
import { PDFA_PROFILES, reasonCategory } from './pdfa'

describe('PDF/A report explanations', () => {
  it('offers all eleven profiles', () => { expect(PDFA_PROFILES).toHaveLength(11) })
  it.each([
    ['PDType0Font', 'ToUnicode mapping required', 'unicode'],
    ['PDFont', 'Embedded font required', 'font'],
    ['PDDocument', 'Metadata key required', 'metadata'],
    ['PDDeviceGray', 'OutputIntent required', 'colour'],
    ['PDDocument', 'StructTreeRoot required', 'structure'],
    ['NewObject', 'A new requirement', null],
  ])('categorizes %s without replacing the original description', (object, description, expected) => {
    expect(reasonCategory({ object, description })).toBe(expected)
  })
})
