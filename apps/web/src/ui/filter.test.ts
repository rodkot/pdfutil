import { toolFilter } from './filter'

describe('toolFilter', () => {
  it('ranks exact word matches above scattered letters', () => {
    expect(toolFilter('Распознать текст (OCR)', 'OCR', ['ocr'])).toBeGreaterThan(0.8)
    expect(toolFilter('Office → PDF', 'OCR', ['fromOffice'])).toBe(0)
  })
  it('prefers a match at the start', () => {
    expect(toolFilter('Сжать PDF', 'сжа')).toBe(1)
    expect(toolFilter('PDF → Word', 'word')).toBe(0.9)
  })
  it('matches word prefixes in any order', () => {
    expect(toolFilter('Повернуть по часовой', 'час пов')).toBe(0.5)
    expect(toolFilter('Повернуть по часовой', 'xyz')).toBe(0)
  })
  it('keeps everything for an empty query', () => {
    expect(toolFilter('Anything', '  ')).toBe(1)
  })
})
