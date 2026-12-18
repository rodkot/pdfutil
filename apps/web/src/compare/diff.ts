/**
 * Сравнение не зависит от PDF-движка и проверяется отдельно. Для каждого документа строим единый
 * поток слов. Перенос на другую страницу может изменить вёрстку, сохранив текст. По совпавшим
 * словам сопоставляем страницы и находим вставки и удаления.
 */
import type { Box } from '../engine/types'
import type { Alignment } from './alignment'

export interface Word {
  text: string
  page: number
  box: Box
  /** Начало первого символа на базовой линии, независимо от метрик шрифта. */
  origin?: [number, number]
  font: string
  size: number
  /** Цвет в формате 0xRRGGBB. */
  color: number
}

export type ChangeKind = 'insert' | 'delete' | 'replace' | 'format' | 'layout' | 'visual'

export interface ChangeSide {
  page: number
  boxes: Box[]
}

export interface Change {
  id: number
  kind: ChangeKind
  /**
   * Положение изменения в исходном документе A и новой редакции B. Одна из сторон может быть пустой.
   */
  a: ChangeSide[]
  b: ChangeSide[]
  aText: string
  bText: string
  /** Изменённые свойства оформления, например { size: [12, 14] }. */
  format?: { font?: [string, string]; size?: [number, number]; color?: [number, number] }
  /** Смещение в пунктах от A к B. Положительные направления — вправо и вниз. */
  shift?: [number, number]
}

/** Строка парного просмотра содержит страницу A рядом с соответствующей страницей B. */
export interface PagePair {
  alignment?: Alignment
  a: number | null
  b: number | null
}

export interface CompareOptions {
  ignoreCase?: boolean
  /** Отмечаем изменения шрифта, размера и цвета при совпадении текста. */
  formatting?: boolean
  /** Сопоставляем расположение одинакового текста на страницах. */
  layout?: boolean
  tolerance?: number
}

export interface CompareResult {
  pairs: PagePair[]
  changes: Change[]
}

// ---------------------------------------------------------------------------------------
// Сопоставляем последовательности по опорным точкам patience, а промежутки — алгоритмом Майерса.

export type DiffOp = { op: 'equal' | 'insert' | 'delete'; a0: number; a1: number; b0: number; b1: number }

/**
 * При большем расстоянии редактирования алгоритм Майерса слишком дорог. Считаем отрезок заменённым.
 */
const MAX_EDIT = 1000

export function diffSequences(a: readonly string[], b: readonly string[]): DiffOp[] {
  const ops: DiffOp[] = []
  const push = (op: DiffOp['op'], a0: number, a1: number, b0: number, b1: number) => {
    if (a1 === a0 && b1 === b0) return
    const last = ops.at(-1)
    if (last && last.op === op && last.a1 === a0 && last.b1 === b0) {
      last.a1 = a1
      last.b1 = b1
    } else {
      ops.push({ op, a0, a1, b0, b1 })
    }
  }
  segment(a, b, 0, a.length, 0, b.length, push)
  return normalizeOps(ops)
}

type Push = (op: DiffOp['op'], a0: number, a1: number, b0: number, b1: number) => void

function segment(a: readonly string[], b: readonly string[], a0: number, a1: number, b0: number, b1: number, push: Push) {
  // Общие начало и конец встречаются часто и проверяются быстро.
  let p = 0
  while (a0 + p < a1 && b0 + p < b1 && a[a0 + p] === b[b0 + p]) p++
  let s = 0
  while (a1 - s > a0 + p && b1 - s > b0 + p && a[a1 - s - 1] === b[b1 - s - 1]) s++
  push('equal', a0, a0 + p, b0, b0 + p)
  const [x0, x1, y0, y1] = [a0 + p, a1 - s, b0 + p, b1 - s]

  if (x0 === x1 || y0 === y1) {
    push('delete', x0, x1, y0, y0)
    push('insert', x1, x1, y0, y1)
  } else {
    const anchors = patienceAnchors(a, b, x0, x1, y0, y1)
    if (anchors.length) {
      let [ca, cb] = [x0, y0]
      for (const [i, j] of anchors) {
        segment(a, b, ca, i, cb, j, push)
        push('equal', i, i + 1, j, j + 1)
        ;[ca, cb] = [i + 1, j + 1]
      }
      segment(a, b, ca, x1, cb, y1, push)
    } else {
      myers(a, b, x0, x1, y0, y1, push)
    }
  }
  push('equal', a1 - s, a1, b1 - s, b1)
}

/**
 * Оставляем уникальные с обеих сторон элементы, сохраняющие взаимный порядок в подпоследовательности
 * LIS.
 */
function patienceAnchors(a: readonly string[], b: readonly string[], a0: number, a1: number, b0: number, b1: number): [number, number][] {
  const count = new Map<string, { a: number; b: number; ai: number; bi: number }>()
  for (let i = a0; i < a1; i++) {
    const c = count.get(a[i]) ?? { a: 0, b: 0, ai: -1, bi: -1 }
    c.a++
    c.ai = i
    count.set(a[i], c)
  }
  for (let j = b0; j < b1; j++) {
    const c = count.get(b[j])
    if (!c) continue
    c.b++
    c.bi = j
  }
  const pairs: [number, number][] = []
  for (const c of count.values()) if (c.a === 1 && c.b === 1) pairs.push([c.ai, c.bi])
  if (!pairs.length) return []
  pairs.sort((x, y) => x[0] - y[0])
  // Наибольшая возрастающая подпоследовательность индексов B методом терпеливой сортировки.
  const tails: number[] = []
  const prev = new Array<number>(pairs.length).fill(-1)
  for (let k = 0; k < pairs.length; k++) {
    let lo = 0
    let hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (pairs[tails[mid]][1] < pairs[k][1]) lo = mid + 1
      else hi = mid
    }
    if (lo > 0) prev[k] = tails[lo - 1]
    tails[lo] = k
  }
  const chain: [number, number][] = []
  for (let k = tails.at(-1)!; k >= 0; k = prev[k]) chain.push(pairs[k])
  return chain.reverse()
}

/** Классический алгоритм Майерса O(ND) для a[a0..a1) и b[b0..b1). */
function myers(a: readonly string[], b: readonly string[], a0: number, a1: number, b0: number, b1: number, push: Push) {
  const n = a1 - a0
  const m = b1 - b0
  const max = Math.min(n + m, MAX_EDIT)
  const offset = max + 1
  const v = new Int32Array(2 * max + 3)
  const trace: Int32Array[] = []
  let found = -1
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[a0 + x] === b[b0 + y]) {
        x++
        y++
      }
      v[offset + k] = x
      if (x >= n && y >= m) {
        found = d
        break
      }
    }
  }
  if (found < 0) {
    // Слишком много различий для точного сравнения. Показываем одну замену.
    push('delete', a0, a1, b0, b0)
    push('insert', a1, a1, b0, b1)
    return
  }
  // Обратным проходом восстанавливаем последовательность правок.
  const steps: [DiffOp['op'], number, number][] = []
  let x = n
  let y = m
  for (let d = found; d > 0; d--) {
    const vp = trace[d]
    const k = x - y
    const prevK = k === -d || (k !== d && vp[offset + k - 1] < vp[offset + k + 1]) ? k + 1 : k - 1
    const prevX = vp[offset + prevK]
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      steps.push(['equal', --x, --y])
    }
    if (x === prevX) steps.push(['insert', x, --y])
    else steps.push(['delete', --x, y])
  }
  while (x > 0 && y > 0) steps.push(['equal', --x, --y])
  for (let i = steps.length - 1; i >= 0; i--) {
    const [op, sx, sy] = steps[i]
    if (op === 'equal') push('equal', a0 + sx, a0 + sx + 1, b0 + sy, b0 + sy + 1)
    else if (op === 'delete') push('delete', a0 + sx, a0 + sx + 1, b0 + sy, b0 + sy)
    else push('insert', a0 + sx, a0 + sx, b0 + sy, b0 + sy + 1)
  }
}

/** Ставим удаления перед вставками в пределах серии, чтобы легче распознавать замены. */
function normalizeOps(ops: DiffOp[]): DiffOp[] {
  const out: DiffOp[] = []
  let i = 0
  while (i < ops.length) {
    if (ops[i].op === 'equal') {
      out.push(ops[i++])
      continue
    }
    const run: DiffOp[] = []
    while (i < ops.length && ops[i].op !== 'equal') run.push(ops[i++])
    const a0 = Math.min(...run.map((o) => o.a0))
    const a1 = Math.max(...run.map((o) => o.a1))
    const b0 = Math.min(...run.map((o) => o.b0))
    const b1 = Math.max(...run.map((o) => o.b1))
    if (a1 > a0) out.push({ op: 'delete', a0, a1, b0, b1: b0 })
    if (b1 > b0) out.push({ op: 'insert', a0: a1, a1, b0, b1 })
  }
  return out
}

// ---------------------------------------------------------------------------------------
// Преобразуем различия слов в изменения для показа пользователю.

export function normalizeWord(text: string, ignoreCase = false): string {
  // NFKC раскрывает лигатуры (ﬁ → fi) и нормализует полноширинные формы. Унифицируем варианты кавычек
  // и тире, которые зависят от вёрстки.
  let t = text.normalize('NFKC').replace(/[‘’‚′]/g, "'").replace(/[“”„«»″]/g, '"').replace(/[‐-―−]/g, '-')
  if (ignoreCase) t = t.toLocaleLowerCase()
  return t
}

/** Объединяем рамки слов в прямоугольники для непрерывных участков строк каждой страницы. */
export function mergeBoxes(words: readonly Word[]): ChangeSide[] {
  const byPage = new Map<number, Box[]>()
  for (const w of words) {
    const boxes = byPage.get(w.page) ?? []
    const last = boxes.at(-1)
    const h = w.box[3] - w.box[1]
    // На одной строке рамки близки по горизонтали и перекрываются по вертикали более чем на половину
    // высоты.
    const sameLine =
      last &&
      Math.min(last[3], w.box[3]) - Math.max(last[1], w.box[1]) > h * 0.5 &&
      w.box[0] - last[2] < h * 1.5 &&
      w.box[0] >= last[0] - 1
    if (sameLine) {
      last[0] = Math.min(last[0], w.box[0])
      last[1] = Math.min(last[1], w.box[1])
      last[2] = Math.max(last[2], w.box[2])
      last[3] = Math.max(last[3], w.box[3])
    } else {
      boxes.push([...w.box])
    }
    byPage.set(w.page, boxes)
  }
  return [...byPage].map(([page, boxes]) => ({ page, boxes }))
}

function splitByPage(words: readonly Word[]): Word[][] {
  const parts: Word[][] = []
  for (const w of words) {
    const last = parts.at(-1)
    if (last && last[0].page === w.page) last.push(w)
    else parts.push([w])
  }
  return parts
}

const join = (words: readonly Word[]) => words.map((w) => w.text).join(' ')

/** Имя шрифта без префикса подмножества («ABCDEF+Arial» → «Arial»). */
export const baseFont = (name: string) => name.replace(/^[A-Z]{6}\+/, '')

function formatDelta(x: Word, y: Word): Change['format'] | null {
  const f: NonNullable<Change['format']> = {}
  if (baseFont(x.font) !== baseFont(y.font)) f.font = [baseFont(x.font), baseFont(y.font)]
  if (Math.abs(x.size - y.size) > 0.25) f.size = [round1(x.size), round1(y.size)]
  if (colorDistance(x.color, y.color) > 40) f.color = [x.color, y.color]
  return Object.keys(f).length ? f : null
}

const round1 = (n: number) => Math.round(n * 10) / 10

function colorDistance(p: number, q: number): number {
  const d = (s: number) => Math.abs(((p >> s) & 255) - ((q >> s) & 255))
  return Math.max(d(16), d(8), d(0))
}

// Расхождения до одного пункта встречаются при округлении координат в разных PDF.
const POSITION_TOLERANCE = 1
type WordDelta =
  | { kind: 'format'; format: NonNullable<Change['format']> }
  | { kind: 'layout'; shift: [number, number] }
type WordRun = { a: Word[]; b: Word[]; delta: WordDelta }

function continuesRun(run: WordRun, delta: WordDelta, x: Word, y: Word): boolean {
  const previous = run.delta
  if (previous.kind === 'format' && delta.kind === 'format') {
    return JSON.stringify(previous.format) === JSON.stringify(delta.format)
  }
  if (previous.kind !== 'layout' || delta.kind !== 'layout') return false
  return run.a[0].page === x.page && run.b[0].page === y.page
    && Math.abs(previous.shift[0] - delta.shift[0]) <= POSITION_TOLERANCE
    && Math.abs(previous.shift[1] - delta.shift[1]) <= POSITION_TOLERANCE
}

function wordDelta(x: Word, y: Word, opts: CompareOptions, samePage: boolean): WordDelta | null {
  // Уже отмеченное изменение оформления не дублируем второй парой рамок.
  if (opts.formatting !== false) {
    const format = formatDelta(x, y)
    if (format) return { kind: 'format', format }
  }
  if (!opts.layout) return null
  const [ax, ay] = x.origin ?? x.box
  const [bx, by] = y.origin ?? y.box
  const dx = bx - ax, dy = by - ay
  if (samePage && Math.max(Math.abs(dx), Math.abs(dy)) <= (opts.tolerance ?? POSITION_TOLERANCE)) return null
  return { kind: 'layout', shift: [round1(dx), round1(dy)] }
}

export function compareWords(aWords: readonly Word[], bWords: readonly Word[], pagesA: number, pagesB: number, opts: CompareOptions = {}): CompareResult {
  const na = aWords.map((w) => normalizeWord(w.text, opts.ignoreCase))
  const nb = bWords.map((w) => normalizeWord(w.text, opts.ignoreCase))
  const ops = diffSequences(na, nb)
  const pairs = alignPages(aWords, bWords, ops, pagesA, pagesB)
  // Вставка страницы перед разделом меняет нумерацию, сохраняя расположение его слов.
  const pairedB = new Map(pairs.map(p => [p.a, p.b]))
  const changes: Change[] = []
  const add = (c: Omit<Change, 'id'>) => changes.push({ ...c, id: changes.length })

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]
    if (op.op === 'equal') {
      if (opts.formatting === false && !opts.layout) continue
      // Объединяем соседние слова с одинаковой сменой оформления или общим сдвигом.
      let run: WordRun | null = null
      const flush = () => {
        if (!run) return
        add({ ...run.delta, a: mergeBoxes(run.a), b: mergeBoxes(run.b), aText: join(run.a), bText: join(run.b) })
        run = null
      }
      for (let k = 0; k < op.a1 - op.a0; k++) {
        const x = aWords[op.a0 + k]
        const y = bWords[op.b0 + k]
        const delta = wordDelta(x, y, opts, pairedB.get(x.page) === y.page)
        if (!delta) {
          flush()
          continue
        }
        if (run && continuesRun(run, delta, x, y)) {
          run.a.push(x)
          run.b.push(y)
        } else {
          flush()
          run = { a: [x], b: [y], delta }
        }
      }
      flush()
      continue
    }
    // Серия правок состоит из удаления, вставки либо удаления с последующей вставкой.
    const del = op.op === 'delete' ? op : null
    const ins = op.op === 'insert' ? op : ops[i + 1]?.op === 'insert' ? ops[++i] : null
    const a = del ? aWords.slice(del.a0, del.a1) : []
    const b = ins ? bWords.slice(ins.b0, ins.b1) : []
    if (a.length && b.length) {
      add({ kind: 'replace', a: mergeBoxes(a), b: mergeBoxes(b), aText: join(a), bText: join(b) })
    } else {
      // Вставки и удаления на стыке страниц показываем по страницам, чтобы каждый фрагмент можно было
      // найти и проверить отдельно.
      for (const part of splitByPage(a.length ? a : b)) {
        add(a.length ? { kind: 'delete', a: mergeBoxes(part), b: [], aText: join(part), bText: '' } : { kind: 'insert', a: [], b: mergeBoxes(part), aText: '', bText: join(part) })
      }
    }
  }

  return { pairs, changes }
}

// ---------------------------------------------------------------------------------------
// Сопоставление страниц.

/** При меньшем числе слов считаем страницу сканом или изображением без текста. */
const TEXTLESS = 5

export function alignPages(aWords: readonly Word[], bWords: readonly Word[], ops: readonly DiffOp[], pagesA: number, pagesB: number): PagePair[] {
  // matches[i][j] хранит число совпавших слов на странице i документа A и странице j документа B.
  const matches = Array.from({ length: pagesA }, () => new Float64Array(pagesB))
  for (const op of ops) {
    if (op.op !== 'equal') continue
    for (let k = 0; k < op.a1 - op.a0; k++) matches[aWords[op.a0 + k].page][bWords[op.b0 + k].page]++
  }
  const wordsA = new Array<number>(pagesA).fill(0)
  const wordsB = new Array<number>(pagesB).fill(0)
  for (const w of aWords) wordsA[w.page]++
  for (const w of bWords) wordsB[w.page]++

  // Взвешенная общая подпоследовательность страниц сохраняет порядок пар и максимизирует число
  // совпавших слов.
  const score = Array.from({ length: pagesA + 1 }, () => new Float64Array(pagesB + 1))
  for (let i = pagesA - 1; i >= 0; i--) {
    for (let j = pagesB - 1; j >= 0; j--) {
      const m = matches[i][j]
      score[i][j] = Math.max(m > 0 ? m + score[i + 1][j + 1] : 0, score[i + 1][j], score[i][j + 1])
    }
  }
  const pairs: PagePair[] = []
  let i = 0
  let j = 0
  const gapA: number[] = []
  const gapB: number[] = []
  const flushGap = () => {
    // Между опорными страницами попарно сопоставляем страницы без текста для визуального сравнения
    // сканов. Остальные считаем вставками и удалениями.
    while (gapA.length && gapB.length && wordsA[gapA[0]] < TEXTLESS && wordsB[gapB[0]] < TEXTLESS) {
      pairs.push({ a: gapA.shift()!, b: gapB.shift()! })
    }
    for (const a of gapA.splice(0)) pairs.push({ a, b: null })
    for (const b of gapB.splice(0)) pairs.push({ a: null, b })
  }
  while (i < pagesA && j < pagesB) {
    const m = matches[i][j]
    if (m > 0 && score[i][j] === m + score[i + 1][j + 1]) {
      flushGap()
      pairs.push({ a: i++, b: j++ })
    } else if (score[i + 1][j] >= score[i][j + 1]) {
      gapA.push(i++)
    } else {
      gapB.push(j++)
    }
  }
  while (i < pagesA) gapA.push(i++)
  while (j < pagesB) gapB.push(j++)
  flushGap()
  return pairs
}
