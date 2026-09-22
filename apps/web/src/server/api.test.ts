import { zipSync } from 'fflate'
import { unbundle } from './api'

describe('unbundle', () => {
  it('splits a result bundle into files with media types', () => {
    const zip = zipSync({ 'a.pdf': new Uint8Array([37, 80]), 'Отчёт.docx': new Uint8Array([1]) })
    const files = unbundle(zip)
    expect(files.map((f) => [f.name, f.mediaType])).toEqual([
      ['a.pdf', 'application/pdf'],
      ['Отчёт.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ])
    expect([...files[0].data]).toEqual([37, 80])
  })
})
