import type * as M from 'mupdf'
import type { Change, ChangeKind, CompareResult } from './diff'
import { describeShift, type ReportLabels } from './report'
import { pending, type Reviews, type Status } from './review'

export interface PdfReportOptions {
  names: { a: string; b: string }
  labels: ReportLabels
  statuses: Record<Status, string>
  reviews: Reviews
}

const colors: Record<ChangeKind, M.Color> = {
  insert: [0.06, 0.54, 0.28], delete: [0.85, 0.13, 0.2], replace: [0.85, 0.48, 0],
  layout: [0, 0.49, 0.55], format: [0.16, 0.33, 0.8], visual: [0.51, 0.23, 0.73],
}
const ink: M.Color = [0.09, 0.15, 0.25], muted: M.Color = [0.33, 0.4, 0.49], white: M.Color = [1, 1, 1]
const W = 842, H = 595

function details(ch: Change) {
  const format = ch.format
  const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')
  return [
    ch.aText && ch.bText && ch.aText !== ch.bText ? ch.aText + ' → ' + ch.bText : ch.bText || ch.aText,
    describeShift(ch.shift), format?.font?.join(' → '), format?.size?.join(' → '), format?.color?.map(hex).join(' → '),
  ].filter(Boolean).join('   ·   ')
}

/** В отчёт попадают только видимые растры, метки и текст журнала. Вложения исходных PDF не копируем. */
export function pdfReport(lib: typeof M, a: M.PDFDocument, b: M.PDFDocument, result: CompareResult, opts: PdfReportOptions) {
  const { labels, names, statuses, reviews } = opts
  const out = new lib.Buffer()
  const writer = new lib.DocumentWriter(out, 'pdf', 'compress')
  const font = new lib.Font('Helvetica')
  const pen = new lib.StrokeState({ lineWidth: 1, lineCap: 'Butt', lineJoin: 'Miter', miterLimit: 10 })
  const rgb = lib.ColorSpace.DeviceRGB
  let dev: M.Device | undefined, number = 0
  const rect = (x: number, y: number, w: number, h: number, color: M.Color, alpha = 1) => {
    const path = new lib.Path()
    try {
      path.rect(x, y, x + w, y + h)
      dev!.fillPath(path, false, lib.Matrix.identity, rgb, color, alpha)
      if (alpha < 1) dev!.strokePath(path, pen, lib.Matrix.identity, rgb, color, 1)
    } finally { path.destroy() }
  }
  const text = (str: string, x: number, y: number, size = 10, color = ink) => {
    const run = new lib.Text()
    try {
      run.showString(font, [size, 0, 0, -size, x, y], str)
      dev!.fillText(run, lib.Matrix.identity, rgb, color, 1)
    } finally { run.destroy() }
  }
  function* lines(str: string, width: number, size: number) {
    let line = '', advance = 0
    for (const ch of str.replaceAll('\r', '').replaceAll('\t', '    ')) {
      const step = size * font.advanceGlyph(font.encodeCharacter(ch.codePointAt(0)!))
      if (ch === '\n' || advance + step > width) {
        yield line
        line = ''
        advance = 0
      }
      if (ch === '\n') continue
      line += ch
      advance += step
    }
    yield line
  }
  const finish = () => {
    if (!dev) return
    dev.close()
    dev.destroy()
    dev = undefined
    writer.endPage()
  }
  const begin = (title: string) => {
    finish()
    dev = writer.beginPage([0, 0, W, H])
    rect(0, 0, W, 42, ink)
    text(title, 24, 27, 16, white)
    text(labels.total + '  ' + result.changes.length, W - 205, 26, 11, white)
    text('PDFUtil    /    ' + (++number), 24, H - 13, 9, muted)
  }
  const pageLabels = { a: new Map<number, string>(), b: new Map<number, string>() }
  const index = (side: 'a' | 'b') => {
    const map = new Map<number, Change[]>()
    for (const change of result.changes) for (const part of change[side]) {
      const list = map.get(part.page) ?? []
      list.push(change)
      map.set(part.page, list)
    }
    return map
  }
  const marks = { a: index('a'), b: index('b') }
  const draw = (side: 'a' | 'b', n: number | null) => {
    const left = side === 'a' ? 24 : 429, top = 74, w = 389, h = 490
    const caption = side.toUpperCase() + '   /   ' + names[side]
    text(lines(caption, w - 66, 11).next().value || '', left, 62, 11)
    rect(left, top, w, h, [0.94, 0.95, 0.97])
    if (n === null) { text('—', left + w / 2, top + h / 2, 16, muted); return }
    const page = (side === 'a' ? a : b).loadPage(n)
    try {
      const label = page.getLabel() || String(n + 1)
      pageLabels[side].set(n, label)
      text(labels.page + ' ' + label, left + w - 56, 62, 10, muted)
      const [x0, y0, x1, y1] = page.getBounds()
      const scale = Math.min((w - 22) / (x1 - x0), (h - 12) / (y1 - y0))
      const pw = (x1 - x0) * scale, ph = (y1 - y0) * scale
      const x = left + (w - pw) / 2, y = top + (h - ph) / 2
      const pix = page.toPixmap(lib.Matrix.scale(scale * 3, scale * 3), rgb, false, true)
      try {
        const image = new lib.Image(pix.asJPEG(90))
        try { dev!.fillImage(image, [pw, 0, 0, ph, x, y], 1) } finally { image.destroy() }
      } finally { pix.destroy() }
      for (const ch of marks[side].get(n) ?? []) {
        const color = colors[ch.kind]
        const boxes = ch[side].find((part) => part.page === n)!.boxes
        for (const [i, [l, t, r, d]] of boxes.entries()) {
          const bx = x + (l - x0) * scale, by = y + (t - y0) * scale
          rect(bx - 1, by - 1, (r - l) * scale + 2, (d - t) * scale + 2, color, 0.18)
          if (i === 0) {
            const id = String(ch.id + 1), width = id.length * 5 + 5
            rect(bx - width - 2, by - 1, width, 10, color)
            text(id, bx - width, by + 7, 8, white)
          }
        }
      }
    } finally { page.destroy() }
  }
  try {
    for (const pair of result.pairs) {
      begin(labels.title)
      draw('a', pair.a)
      draw('b', pair.b)
      const kinds = Object.keys(colors) as ChangeKind[]
      kinds.forEach((kind, i) => {
        const x = 128 + i * 115
        rect(x, H - 20, 7, 7, colors[kind])
        text(labels.kind[kind], x + 11, H - 13, 9, muted)
      })
    }
    begin(labels.title)
    let y = 72
    if (!result.changes.length) text(labels.noChanges, 24, y, 12)
    for (const ch of result.changes) {
      const review = reviews[ch.id] ?? pending
      const where = (side: 'a' | 'b') => ch[side].map((s) => pageLabels[side].get(s.page)).join(', ') || '—'
      const color = colors[ch.kind]
      const heading = '#' + (ch.id + 1) + '    ' + labels.kind[ch.kind] + '    /    ' + statuses[review.status]
      const header = () => {
        rect(24, y - 11, 4, 13, color)
        text(heading, 36, y, 12, color)
        y += 18
      }
      if (y > H - 94) { begin(labels.title); y = 72 }
      header()
      const write = (str: string, size: number, color: M.Color) => {
        if (!str) return
        for (const line of lines(str, W - 72, size)) {
          if (y > H - 38) { begin(labels.title); y = 72; header() }
          text(line, 36, y, size, color)
          y += size + 4
        }
      }
      write(labels.page + ' ' + where('a') + ' → ' + where('b'), 9, muted)
      write(details(ch), 10, muted)
      write(review.comment, 11, ink)
      y += 15
    }
    finish()
    writer.close()
    return out.asUint8Array().slice()
  } finally {
    dev?.destroy()
    pen.destroy()
    font.destroy()
    writer.destroy()
    out.destroy()
  }
}
