import type { Box } from '../engine/types'
import { alignPages, compareWords, diffSequences, mergeBoxes, normalizeWord, type DiffOp, type Word } from './diff'

/** Базовое свойство алгоритма — применение последовательности правок к a даёт b. */
function applyOps(a: string[], b: string[], ops: DiffOp[]): string[] {
  const out: string[] = []
  for (const o of ops) {
    if (o.op === 'equal') {
      expect(a.slice(o.a0, o.a1)).toEqual(b.slice(o.b0, o.b1))
      out.push(...a.slice(o.a0, o.a1))
    } else if (o.op === 'insert') out.push(...b.slice(o.b0, o.b1))
  }
  return out
}

const words = (s: string) => s.split(' ').filter(Boolean)

describe('diffSequences', () => {
  const cases: [string, string][] = [
    ['', ''],
    ['a b c', 'a b c'],
    ['', 'a b'],
    ['a b', ''],
    ['a b c d', 'a x c d'],
    ['the cat sat on the mat', 'the dog sat on a mat today'],
    ['a a a b b b', 'b b b a a a'],
    ['x y z', 'p q r'],
  ]
  it.each(cases)('transforms "%s" into "%s"', (x, y) => {
    const [a, b] = [words(x), words(y)]
    expect(applyOps(a, b, diffSequences(a, b))).toEqual(b)
  })

  it('finds a minimal edit for a single replaced word', () => {
    const ops = diffSequences(words('a b c d e'), words('a b X d e'))
    expect(ops.filter((o) => o.op !== 'equal')).toEqual([
      { op: 'delete', a0: 2, a1: 3, b0: 2, b1: 2 },
      { op: 'insert', a0: 3, a1: 3, b0: 2, b1: 3 },
    ])
  })

  it('handles random edits of long sequences', () => {
    let seed = 42
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
    const vocab = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do'.split(' ')
    for (let t = 0; t < 30; t++) {
      const a = Array.from({ length: 300 }, () => vocab[Math.floor(rnd() * vocab.length)])
      const b = [...a]
      for (let e = 0; e < 25; e++) {
        const at = Math.floor(rnd() * b.length)
        if (rnd() < 0.4) b.splice(at, 1)
        else if (rnd() < 0.7) b.splice(at, 0, vocab[Math.floor(rnd() * vocab.length)])
        else b[at] = 'CHANGED'
      }
      expect(applyOps(a, b, diffSequences(a, b))).toEqual(b)
    }
  })

  it('stays correct (as one replacement) when sequences are completely different and huge', () => {
    const a = Array.from({ length: 5000 }, (_, i) => `a${i % 7}`)
    const b = Array.from({ length: 5000 }, (_, i) => `b${i % 7}`)
    expect(applyOps(a, b, diffSequences(a, b))).toEqual(b)
  })
})

describe('normalizeWord', () => {
  it('folds ligatures, quotes and dashes', () => {
    expect(normalizeWord('ﬁnal')).toBe('final')
    expect(normalizeWord('«да»')).toBe('"да"')
    expect(normalizeWord('1–2')).toBe('1-2')
    expect(normalizeWord('Да', true)).toBe('да')
  })
})

let x = 0
function w(text: string, page: number, opts: Partial<Word> = {}): Word {
  const box: Box = [x, 100, x + 20, 112]
  x += 25
  return { text, page, box, font: 'ABCDEF+Arial', size: 12, color: 0, ...opts }
}
const doc = (pages: string[], opts: Partial<Word> = {}) => pages.flatMap((p, i) => words(p).map((t) => w(t, i, opts)))

describe('compareWords', () => {
  it('classifies insertions, deletions and replacements', () => {
    const a = doc(['срок 10 дней цена 1000 рублей условия'])
    const b = doc(['срок 15 дней цена рублей условия доставка платная'])
    const { changes } = compareWords(a, b, 1, 1)
    expect(changes.map((c) => [c.kind, c.aText, c.bText])).toEqual([
      ['replace', '10', '15'],
      ['delete', '1000', ''],
      ['insert', '', 'доставка платная'],
    ])
    expect(changes[0].a[0].page).toBe(0)
  })

  it('splits a pure insertion at page breaks', () => {
    const { changes } = compareWords(doc(['a b', 'c']), doc(['a b x y', 'z w c']), 2, 2)
    expect(changes.map((c) => [c.kind, c.bText, c.b[0].page])).toEqual([
      ['insert', 'x y', 0],
      ['insert', 'z w', 1],
    ])
  })

  it('ignores text reflowing across pages', () => {
    const a = doc(['one two three', 'four five six'])
    const b = doc(['one two', 'three four five six'])
    const { changes, pairs } = compareWords(a, b, 2, 2)
    expect(changes).toEqual([])
    expect(pairs).toEqual([{ a: 0, b: 0 }, { a: 1, b: 1 }])
  })

  it('объединяет сдвинутую часть строки и не помечает округление координат', () => {
    const a = [w('Один', 0), w('два', 0), w('три', 0)]
    const b = a.map((word, i) => {
      const [x0, y0, x1, y1] = word.box
      const dx = i ? -25 : 1
      const dy = i ? 18 : -0.5
      return { ...word, box: [x0 + dx, y0 + dy, x1 + dx, y1 + dy] as Box }
    })
    const { changes } = compareWords(a, b, 1, 1, { layout: true, formatting: false })
    expect(changes).toMatchObject([{ kind: 'layout', shift: [-25, 18], bText: 'два три' }])
  })

  it('отличает перенос слова на другую страницу от вставки целой страницы', () => {
    const a = doc(['one two three', 'four five six'])
    const moved = a.map((word, i) => i === 2 ? { ...word, page: 1 } : word)
    const { changes } = compareWords(a, moved, 2, 2, { layout: true })
    expect(changes).toMatchObject([{ kind: 'layout', aText: 'three', a: [{ page: 0 }], b: [{ page: 1 }] }])
    const inserted = [w('preface', 0), ...a.map(word => ({ ...word, page: word.page + 1 }))]
    expect(compareWords(a, inserted, 2, 3, { layout: true }).changes).toMatchObject([{ kind: 'insert' }])
  })

  it('reports formatting changes of equal text, grouped', () => {
    const a = doc(['важный пункт договора'])
    const b = [w('важный', 0), w('пункт', 0, { size: 14, font: 'QWERTY+Arial-Bold' }), w('договора', 0, { size: 14, font: 'QWERTY+Arial-Bold' })]
    const { changes } = compareWords(a, b, 1, 1)
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({ kind: 'format', bText: 'пункт договора', format: { font: ['Arial', 'Arial-Bold'], size: [12, 14] } })
    expect(compareWords(a, b, 1, 1, { formatting: false }).changes).toEqual([])
  })

  it('can ignore case', () => {
    expect(compareWords(doc(['Договор']), doc(['ДОГОВОР']), 1, 1, { ignoreCase: true }).changes).toEqual([])
    expect(compareWords(doc(['Договор']), doc(['ДОГОВОР']), 1, 1).changes).toHaveLength(1)
  })
})

describe('alignPages', () => {
  const align = (a: string[], b: string[]) => {
    const aw = doc(a)
    const bw = doc(b)
    const ops = diffSequences(aw.map((q) => q.text), bw.map((q) => q.text))
    return alignPages(aw, bw, ops, a.length, b.length)
  }

  it('detects an inserted page', () => {
    expect(align(['alpha beta gamma delta', 'omega psi chi phi'], ['alpha beta gamma delta', 'new page with lots of text', 'omega psi chi phi'])).toEqual([
      { a: 0, b: 0 },
      { a: null, b: 1 },
      { a: 1, b: 2 },
    ])
  })

  it('detects a deleted page', () => {
    expect(align(['p1 words here now', 'p2 gone away forever text', 'p3 stays put here'], ['p1 words here now', 'p3 stays put here'])).toEqual([
      { a: 0, b: 0 },
      { a: 1, b: null },
      { a: 2, b: 1 },
    ])
  })

  it('pairs textless pages (scans) in order so they get a visual comparison', () => {
    expect(align(['', ''], ['', ''])).toEqual([{ a: 0, b: 0 }, { a: 1, b: 1 }])
  })
})

describe('mergeBoxes', () => {
  it('merges words on the same line and keeps lines apart', () => {
    const line1: Word[] = [
      { text: 'a', page: 0, box: [10, 10, 20, 22], font: '', size: 12, color: 0 },
      { text: 'b', page: 0, box: [24, 10, 40, 22], font: '', size: 12, color: 0 },
    ]
    const line2: Word = { text: 'c', page: 0, box: [10, 30, 20, 42], font: '', size: 12, color: 0 }
    const other: Word = { text: 'd', page: 1, box: [0, 0, 5, 5], font: '', size: 12, color: 0 }
    expect(mergeBoxes([...line1, line2, other])).toEqual([
      { page: 0, boxes: [[10, 10, 40, 22], [10, 30, 20, 42]] },
      { page: 1, boxes: [[0, 0, 5, 5]] },
    ])
  })
})
