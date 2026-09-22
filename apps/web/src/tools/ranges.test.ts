import { byBookmarks, everyN, parsePageRanges, parseRangeGroups } from './ranges'

describe('page ranges', () => {
  it('parses lists, ranges and open ends', () => {
    expect(parsePageRanges('1-3, 5, 8-', 10)).toEqual([0, 1, 2, 4, 7, 8, 9])
    expect(parsePageRanges('-2', 5)).toEqual([0, 1])
    expect(parsePageRanges('', 3)).toEqual([0, 1, 2])
    expect(parsePageRanges('3-1', 5)).toEqual([2, 1, 0]) // Обратный порядок задан намеренно.
    expect(parsePageRanges('2,2,1-2', 5)).toEqual([1, 0])
    expect(parsePageRanges('1 – 2', 5)).toEqual([0, 1]) // Типографское тире
  })
  it('rejects out-of-range and garbage', () => {
    expect(() => parsePageRanges('0', 5)).toThrow(RangeError)
    expect(() => parsePageRanges('6', 5)).toThrow(RangeError)
    expect(() => parsePageRanges('a-b', 5)).toThrow(RangeError)
  })
  it('groups for splitting', () => {
    expect(parseRangeGroups('1-2, 3, 4-', 5)).toEqual([[0, 1], [2], [3, 4]])
    expect(everyN(5, 2)).toEqual([[0, 1], [2, 3], [4]])
    expect(byBookmarks(10, [0, 3, 7, 7])).toEqual([[0, 1, 2], [3, 4, 5, 6], [7, 8, 9]])
  })
})
