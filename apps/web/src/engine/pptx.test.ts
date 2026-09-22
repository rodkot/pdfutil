import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import * as mupdf from 'mupdf'
import { pageImage } from './convert'
import { buildPptx } from './pptx'

const doc = () =>
  mupdf.Document.openDocument(readFileSync(fileURLToPath(new URL('../../../../tests/fixtures/structure.pdf', import.meta.url))), 'application/pdf').asPDF()!

function slides() {
  const d = doc()
  return Array.from({ length: d.countPages() }, (_, i) => {
    const [x0, y0, x1, y1] = d.loadPage(i).getBounds()
    return {
      data: pageImage(mupdf, d, i, { dpi: 40, format: 'png', quality: 80 }),
      format: 'png' as const,
      width: x1 - x0,
      height: y1 - y0,
      text: d.loadPage(i).toStructuredText('').asText() + '\u0001<&>',
    }
  })
}

describe('pptx', () => {
  it('builds a package with one slide per page', () => {
    const files = unzipSync(buildPptx(slides(), 'Тест'))
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['ppt/presentation.xml', 'ppt/slides/slide1.xml', 'ppt/slides/slide2.xml', 'ppt/media/image2.png']))
    const slide = new TextDecoder().decode(files['ppt/slides/slide1.xml'])
    expect(slide).toContain('&lt;&amp;&gt;')
    expect(slide).not.toContain('\u0001')
  })

  it('opens in LibreOffice, if installed', () => {
    let soffice = ''
    try {
      soffice = execFileSync('which', ['soffice']).toString().trim()
    } catch {
      return
    }
    // Impress поставляется отдельно. Без него LibreOffice не открывает презентации.
    if (!existsSync(join(dirname(realpathSync(soffice)), 'libsdlo.so'))) return
    const dir = mkdtempSync(join(tmpdir(), 'pptx-'))
    writeFileSync(join(dir, 'deck.pptx'), buildPptx(slides()))
    execFileSync(soffice, [`-env:UserInstallation=file://${dir}/profile`, '--headless', '--convert-to', 'pdf', '--outdir', dir, join(dir, 'deck.pptx')], { timeout: 120_000 })
    const back = mupdf.Document.openDocument(readFileSync(join(dir, 'deck.pdf')), 'application/pdf')
    expect(back.countPages()).toBe(2)
  }, 150_000)
})
