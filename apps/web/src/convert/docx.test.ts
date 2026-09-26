import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import * as mupdf from 'mupdf'
import { describe, expect, it } from 'vitest'
import { wordModel } from '../engine/wordModel'
import { buildDocx } from './docx'

const fixture = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))))
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, 'application/pdf').asPDF()!

describe('PDF → Word', () => {
  it('builds a model with headings, body paragraphs and page geometry', () => {
    const model = wordModel(open(fixture('sample.pdf')), { images: true, headings: true })
    expect(model.pages).toHaveLength(3)
    const p0 = model.pages[0]
    expect(Math.round(p0.width)).toBe(595)
    const paras = p0.items.filter((i) => i.kind === 'paragraph')
    expect(paras[0].runs.map((r) => r.text).join('')).toBe('Глава 1. Введение')
    expect(paras[0].heading).toBe(1)
    expect(paras[1].heading).toBe(0)
    expect(paras[1].runs.map((r) => r.text).join('')).toContain('Hello world')
    expect(paras[1].runs[0].size).toBeGreaterThan(8)
    expect(p0.margins[0]).toBeGreaterThan(50)
  })

  it('writes a .docx whose document.xml carries the text, heading styles, an image and page breaks', async () => {
    const model = wordModel(open(fixture('structure.pdf')), { images: true, headings: true })
    expect(model.pages.some((p) => p.items.some((i) => i.kind === 'image'))).toBe(true)
    const bytes = await buildDocx(model, { title: 'Анкета', pageBreaks: true })
    const files = unzipSync(bytes)
    const xml = new TextDecoder().decode(files['word/document.xml'])
    expect(xml).toContain('Анкета')
    expect(xml).toContain('Заполните поля ниже')
    expect(xml).toMatch(/w:pStyle w:val="Heading1"/)
    expect(xml).toContain('<w:br w:type="page"/>')
    expect(xml).toMatch(/<w:drawing>/)
    expect(Object.keys(files).some((k) => k.startsWith('word/media/'))).toBe(true)
    // Размер страницы PDF. Для A4 это 595 × 842 пункта или 11900 × 16840 твипов.
    expect(xml).toMatch(/w:pgSz w:w="11900" w:h="16840"/)
  })
})
