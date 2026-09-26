import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { describe, expect, it } from 'vitest'
import { writeOutline } from './pageops'
import type { OutlineNode } from './types'

const fixture = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))))
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, 'application/pdf').asPDF()!
const shape = (items: ReturnType<mupdf.Document['loadOutline']>): unknown => (items ?? []).map((o) => [o.title, o.page ?? o.uri, ...(o.down?.length ? [shape(o.down)] : [])])

describe('writeOutline', () => {
  it('replaces the bookmarks with a nested tree that survives a save', () => {
    const doc = open(fixture('sample.pdf'))
    const outline: OutlineNode[] = [
      { title: 'Введение', page: 0, children: [] },
      { title: 'Условия', page: 1, children: [{ title: 'Срок', page: 1, children: [{ title: 'Подробно', page: 2, children: [] }] }, { title: 'Цена', page: 1, children: [] }] },
      { title: 'Сайт', page: null, uri: 'https://pdfutil.example', children: [] },
    ]
    writeOutline(doc, outline)
    const saved = open(doc.saveToBuffer('').asUint8Array())
    expect(shape(saved.loadOutline())).toEqual([
      ['Введение', 0],
      ['Условия', 1, [['Срок', 1, [['Подробно', 2]]], ['Цена', 1]]],
      ['Сайт', 'https://pdfutil.example'],
    ])
    // Пустое дерево означает отсутствие закладок.
    writeOutline(saved, [])
    expect(saved.loadOutline() ?? []).toEqual([])
  })
})
