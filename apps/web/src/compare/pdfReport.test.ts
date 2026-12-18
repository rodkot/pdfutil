import * as lib from 'mupdf'
import { pdfReport, type PdfReportOptions } from './pdfReport'
import { compareDocuments } from './run'

const options: PdfReportOptions = {
  names: { a: 'Первая.pdf', b: 'Вторая.pdf' },
  labels: {
    title: 'Отчёт о сравнении', base: 'A', revised: 'B', generated: 'Создан', total: 'Всего изменений', page: 'Стр.',
    noChanges: 'Документы совпадают', was: 'Было', now: 'Стало',
    kind: { insert: 'Добавлено', delete: 'Удалено', replace: 'Изменено', format: 'Оформление', layout: 'Вёрстка', visual: 'Графика' },
  },
  statuses: { checked: 'Проверено', pending: 'Не проверено', accepted: 'Допустимо', error: 'Ошибка' },
  reviews: { 0: { status: 'error', comment: 'Исправить отступ\n' + 'Длинный комментарий '.repeat(320) + 'Конец записи' } },
}

it('создаёт страницы рядом с цветными метками и переносит длинную рецензию в PDF', () => {
  const doc = (x: number) => {
    const pdf = new lib.PDFDocument()
    const font = pdf.addSimpleFont(new lib.Font('Helvetica'))
    pdf.insertPage(-1, pdf.addPage([0, 0, 420, 600], 0, { Font: { F1: font } },
      'BT /F1 18 Tf ' + x + ' 510 Td (Test line) Tj ET'))
    return pdf
  }
  const a = doc(52), b = doc(83)
  const result = compareDocuments(lib, a, b)
  const bytes = pdfReport(lib, a, b, result, options)
  const report = lib.Document.openDocument(bytes, 'application/pdf')
  try {
    expect(report.countPages()).toBeGreaterThan(2)
    const content = Array.from({ length: report.countPages() }, (_, i) => {
      const page = report.loadPage(i)
      const text = page.toStructuredText()
      try {
        if (i === 0) {
          const pix = page.toPixmap(lib.Matrix.identity, lib.ColorSpace.DeviceRGB, false)
          const rgb = pix.getPixels()
          for (const x of [95, 520]) {
            let highlighted = 0
            for (let j = 120; j < 180; j++) for (let k = x; k < x + 140; k++) {
              const p = (j * pix.getWidth() + k) * 3
              if (rgb[p + 1] - rgb[p] > 15) highlighted++
            }
            expect(highlighted).toBeGreaterThan(50)
          }
          pix.destroy()
        }
        return text.asText()
      } finally { text.destroy(); page.destroy() }
    }).join('\n')
    expect(content).toContain('Первая.pdf')
    expect(content).toContain('Вторая.pdf')
    expect(content).toContain('Ошибка')
    expect(content).toContain('Исправить отступ')
    expect(content).toContain('Конец записи')
    expect(a.countPages()).toBe(1)
    expect(b.countPages()).toBe(1)
  } finally { report.destroy(); a.destroy(); b.destroy() }
})
