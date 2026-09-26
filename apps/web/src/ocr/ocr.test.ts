import { describe, expect, it } from 'vitest'
import { meanConfidence, wordsOf, type TessPage } from './ocr'

const page: TessPage = {
  blocks: [
    {
      paragraphs: [
        {
          lines: [
            {
              bbox: { x0: 100, y0: 200, x1: 700, y1: 260 },
              baseline: { x0: 100, y0: 250, x1: 700, y1: 256 }, // Строка с небольшим наклоном
              words: [
                { text: 'Акт', confidence: 95, bbox: { x0: 100, y0: 200, x1: 220, y1: 260 } },
                { text: ' ', confidence: 90, bbox: { x0: 230, y0: 200, x1: 240, y1: 260 } },
                { text: 'приёмки', confidence: 88, bbox: { x0: 260, y0: 205, x1: 700, y1: 262 } },
                { text: '~', confidence: 12, bbox: { x0: 710, y0: 205, x1: 720, y1: 262 } },
              ],
            },
          ],
        },
      ],
    },
  ],
}

describe('wordsOf', () => {
  it('maps raster pixels to display points, keeps confident words, interpolates the baseline', () => {
    // При 200 точках на дюйм на пункт приходится 200/72 пикселей. Верхний левый угол страницы на
    // экране имеет координаты (0, 0).
    const scale = 200 / 72
    const words = wordsOf(page, scale, [0, 0])
    expect(words.map((w) => w.text)).toEqual(['Акт', 'приёмки'])
    const [akt, pr] = words
    expect(akt.bbox.map((v) => Math.round(v))).toEqual([36, 72, 79, 94])
    // Базовая линия в центре слова «Акт» при x = 160 проходит на высоте 250 + 6 × (60 / 600) = 250,6 пикселя, или 90,2 пункта.
    expect(akt.baseline).toBeCloseTo(250.6 / scale, 1)
    expect(pr.baseline).toBeGreaterThan(akt.baseline)
    expect(meanConfidence(words)).toBe(92)
  })

  it('offsets by the page origin and survives a page without blocks', () => {
    const [w] = wordsOf(page, 1, [10, 20])
    expect(w.bbox).toEqual([110, 220, 230, 280])
    expect(wordsOf({ blocks: null }, 1, [0, 0])).toEqual([])
    expect(meanConfidence([])).toBe(0)
  })
})
