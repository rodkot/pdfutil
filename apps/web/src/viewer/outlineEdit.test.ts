import { describe, expect, it } from 'vitest'
import type { OutlineNode } from '../engine/types'
import { countNodes, indentAt, insertAt, moveAt, nodeAt, outdentAt, removeAt, updateAt } from './outlineEdit'

const n = (title: string, page: number | null = 0, children: OutlineNode[] = []): OutlineNode => ({ title, page, children })
const tree = (): OutlineNode[] => [n('A', 0), n('B', 1, [n('B1', 1), n('B2', 2)]), n('C', 2)]
const titles = (t: OutlineNode[]): unknown => t.map((x) => (x.children.length ? [x.title, titles(x.children)] : x.title))

describe('outline edits', () => {
  it('reads, renames and retargets without touching the input', () => {
    const t = tree()
    expect(nodeAt(t, [1, 1])?.title).toBe('B2')
    expect(nodeAt(t, [5])).toBeUndefined()
    const out = updateAt(t, [1, 0], { title: 'Срок', page: 5 })
    expect(nodeAt(out, [1, 0])).toEqual(n('Срок', 5))
    expect(nodeAt(t, [1, 0])?.title).toBe('B1')
  })

  it('removes and inserts at a path', () => {
    expect(titles(removeAt(tree(), [1]))).toEqual(['A', 'C'])
    expect(titles(removeAt(tree(), [1, 0]))).toEqual(['A', ['B', ['B2']], 'C'])
    expect(titles(insertAt(tree(), [1, 2], n('B3')))).toEqual(['A', ['B', ['B1', 'B2', 'B3']], 'C'])
    expect(titles(insertAt(tree(), [0], n('Z')))).toEqual(['Z', 'A', ['B', ['B1', 'B2']], 'C'])
  })

  it('moves among siblings and stops at the edges', () => {
    expect(titles(moveAt(tree(), [2], -1))).toEqual(['A', 'C', ['B', ['B1', 'B2']]])
    expect(titles(moveAt(tree(), [1, 0], 1))).toEqual(['A', ['B', ['B2', 'B1']], 'C'])
    expect(moveAt(tree(), [0], -1)).toEqual(tree())
    expect(moveAt(tree(), [2], 1)).toEqual(tree())
  })

  it('indents under the previous sibling and outdents after the parent', () => {
    expect(titles(indentAt(tree(), [2]))).toEqual(['A', ['B', ['B1', 'B2', 'C']]])
    expect(indentAt(tree(), [0])).toEqual(tree())
    expect(titles(outdentAt(tree(), [1, 0]))).toEqual(['A', ['B', ['B2']], 'B1', 'C'])
    expect(outdentAt(tree(), [1])).toEqual(tree())
    expect(countNodes(tree())).toBe(5)
  })
})
