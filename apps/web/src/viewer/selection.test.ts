import { moveOrder, nextSelection } from './selection'

const plain = { shiftKey: false, ctrlKey: false, metaKey: false }

describe('nextSelection', () => {
  it('replaces the selection on a plain click', () => {
    expect(nextSelection([1, 2], 5, plain, 1)).toEqual([5])
  })
  it('toggles with Ctrl/⌘', () => {
    expect(nextSelection([1, 2], 5, { ...plain, ctrlKey: true }, 1)).toEqual([1, 2, 5])
    expect(nextSelection([1, 2], 2, { ...plain, metaKey: true }, 1)).toEqual([1])
  })
  it('selects a range with Shift in either direction', () => {
    expect(nextSelection([], 4, { ...plain, shiftKey: true }, 1)).toEqual([1, 2, 3, 4])
    expect(nextSelection([], 1, { ...plain, shiftKey: true }, 3)).toEqual([1, 2, 3])
  })
})

describe('moveOrder', () => {
  it('moves a single page forward and backward', () => {
    expect(moveOrder(5, [0], 3)).toEqual([1, 2, 0, 3, 4])
    expect(moveOrder(5, [4], 1)).toEqual([0, 4, 1, 2, 3])
  })
  it('moves to the end', () => {
    expect(moveOrder(4, [1], 4)).toEqual([0, 2, 3, 1])
  })
  it('moves a non-contiguous selection as a block, keeping its order', () => {
    expect(moveOrder(6, [4, 1], 0)).toEqual([1, 4, 0, 2, 3, 5])
    expect(moveOrder(6, [0, 2], 5)).toEqual([1, 3, 4, 0, 2, 5])
  })
  it('is identity when dropped onto itself', () => {
    expect(moveOrder(3, [1], 1)).toEqual([0, 1, 2])
    expect(moveOrder(3, [1], 2)).toEqual([0, 1, 2])
  })
})
