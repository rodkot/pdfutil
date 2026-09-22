import { diffStructure, uniqueKey, type StructSnapshot } from './structure'

const empty = (): StructSnapshot => ({ properties: {}, fonts: {}, fields: {}, annotations: {}, bookmarks: {}, attachments: {}, layers: {}, pages: {} })

describe('structure diff', () => {
  it('classifies added, removed and changed entries', () => {
    const a = empty()
    const b = empty()
    a.properties = { Title: 'Отчёт', Author: 'Анна' }
    b.properties = { Title: 'Отчёт v2', Author: 'Анна', Subject: 'Q3' }
    a.fonts = { Helvetica: 'Type1', 'DejaVu Sans': 'TrueType, embedded' }
    b.fonts = { Helvetica: 'Type1' }
    const d = diffStructure(a, b)
    const props = d.sections.find((s) => s.section === 'properties')!
    expect(props.items.map((i) => [i.key, i.status])).toEqual([['Author', 'same'], ['Subject', 'added'], ['Title', 'changed']])
    expect(d.sections.find((s) => s.section === 'fonts')!.items.find((i) => i.key === 'DejaVu Sans')!.status).toBe('removed')
    expect(d.changed).toBe(3)
  })

  it('makes repeated keys unique', () => {
    const m: Record<string, string> = { a: '1' }
    m[uniqueKey(m, 'a')] = '2'
    m[uniqueKey(m, 'a')] = '3'
    expect(Object.keys(m)).toEqual(['a', 'a (2)', 'a (3)'])
  })
})

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { structSnapshot } from './snapshot'

describe('structure snapshot', () => {
  const open = (name: string) =>
    mupdf.Document.openDocument(readFileSync(fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url))), 'application/pdf').asPDF()!

  it('finds differences between two real documents', () => {
    const a = open('compare_a.pdf')
    const b = open('compare_b.pdf')
    b.setMetaData('info:Title', 'Новая редакция')
    const d = diffStructure(structSnapshot(a, []), structSnapshot(b, [{ title: 'Глава', page: 0, children: [] }]))
    const section = (n: string) => d.sections.find((s) => s.section === n)!
    expect(section('properties').items.find((i) => i.key === 'Title')!.b).toBe('Новая редакция')
    expect(section('bookmarks').items).toEqual([{ key: 'Глава', a: null, b: 'p. 1', status: 'added' }])
    expect(Object.keys(structSnapshot(open('structure.pdf'), []).fonts).length).toBeGreaterThan(1)
    expect(Object.keys(structSnapshot(open('structure.pdf'), []).fields).length).toBeGreaterThan(3)
  })
})
