import { pageRows } from './viewSettings'

describe('page rows', () => {
  it('lays out single pages, spreads and books', () => {
    expect(pageRows(3, 'single')).toEqual([[0], [1], [2]])
    expect(pageRows(5, 'spread')).toEqual([[0, 1], [2, 3], [4]])
    expect(pageRows(4, 'book')).toEqual([[0], [1, 2], [3]])
    expect(pageRows(0, 'book')).toEqual([])
  })
})
