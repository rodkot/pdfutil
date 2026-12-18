import type * as M from 'mupdf'
import type { Box } from '../engine/types'
import type { Word } from './diff'

const pack = (c: M.Color | undefined): number => {
  if (!c) return 0
  // Компоненты цвета текста лежат в диапазоне от 0 до 1 для серого, RGB или CMYK.
  const to255 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)))
  let rgb: [number, number, number]
  if (c.length === 1) rgb = [c[0], c[0], c[0]]
  else if (c.length === 3) rgb = [c[0], c[1], c[2]]
  else {
    const [cc, m, y, k] = c as [number, number, number, number]
    rgb = [(1 - cc) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]
  }
  return (to255(rgb[0]) << 16) | (to255(rgb[1]) << 8) | to255(rgb[2])
}

/** Слова страницы в порядке чтения с координатами и оформлением. */
export function pageWords(page: M.PDFPage, index: number): Word[] {
  const words: Word[] = []
  let cur: Word | null = null
  const end = () => {
    if (cur && cur.text) words.push(cur)
    cur = null
  }
  const st = page.toStructuredText('preserve-whitespace,preserve-ligatures')
  try {
    st.walk({
      beginLine: end,
      endLine: end,
      onChar(c, origin, font, size, quad, color) {
        if (/\s/.test(c)) return end()
        const xs = [quad[0], quad[2], quad[4], quad[6]]
        const ys = [quad[1], quad[3], quad[5], quad[7]]
        const box: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
        if (!cur) {
          cur = { text: c, page: index, box, origin: [origin[0], origin[1]], font: font.getName(), size, color: pack(color) }
        } else {
          cur.text += c
          cur.box = [Math.min(cur.box[0], box[0]), Math.min(cur.box[1], box[1]), Math.max(cur.box[2], box[2]), Math.max(cur.box[3], box[3])]
        }
      },
    })
  } finally {
    st.destroy()
  }
  end()
  return words
}
