/**
 * Чистые функции правки дерева закладок. Путь состоит из индексов дочерних узлов от корня. Каждая
 * функция возвращает новое дерево и сохраняет исходное.
 */
import type { OutlineNode } from '../engine/types'

export type Path = number[]

const clone = (nodes: OutlineNode[]): OutlineNode[] => nodes.map((n) => ({ ...n, children: clone(n.children) }))

/** Список соседних узлов, содержащий последний элемент path в копии дерева. */
function siblingsOf(tree: OutlineNode[], path: Path): { tree: OutlineNode[]; list: OutlineNode[] } {
  const out = clone(tree)
  let list = out
  for (const i of path.slice(0, -1)) list = list[i].children
  return { tree: out, list }
}

export function nodeAt(tree: OutlineNode[], path: Path): OutlineNode | undefined {
  let list = tree
  let node: OutlineNode | undefined
  for (const i of path) {
    node = list[i]
    if (!node) return undefined
    list = node.children
  }
  return node
}

export function updateAt(tree: OutlineNode[], path: Path, patch: Partial<Pick<OutlineNode, 'title' | 'page'>>): OutlineNode[] {
  const { tree: out, list } = siblingsOf(tree, path)
  const i = path.at(-1)!
  list[i] = { ...list[i], ...patch }
  return out
}

export function removeAt(tree: OutlineNode[], path: Path): OutlineNode[] {
  const { tree: out, list } = siblingsOf(tree, path)
  list.splice(path.at(-1)!, 1)
  return out
}

/** Вставляет node по пути path. */
export function insertAt(tree: OutlineNode[], path: Path, node: OutlineNode): OutlineNode[] {
  const { tree: out, list } = siblingsOf(tree, path)
  list.splice(path.at(-1)!, 0, { ...node, children: clone(node.children) })
  return out
}

/** Меняет узел местами с предыдущим (−1) или следующим (+1) соседом, если он есть. */
export function moveAt(tree: OutlineNode[], path: Path, delta: -1 | 1): OutlineNode[] {
  const { tree: out, list } = siblingsOf(tree, path)
  const i = path.at(-1)!
  const j = i + delta
  if (j < 0 || j >= list.length) return tree
  ;[list[i], list[j]] = [list[j], list[i]]
  return out
}

/** Делает узел последним дочерним элементом предыдущего соседа. Для первого узла ничего не меняет. */
export function indentAt(tree: OutlineNode[], path: Path): OutlineNode[] {
  const i = path.at(-1)!
  if (i === 0) return tree
  const { tree: out, list } = siblingsOf(tree, path)
  const [node] = list.splice(i, 1)
  list[i - 1].children.push(node)
  return out
}

/** Выносит узел на уровень выше сразу за родителем. На верхнем уровне ничего не меняет. */
export function outdentAt(tree: OutlineNode[], path: Path): OutlineNode[] {
  if (path.length < 2) return tree
  const { tree: out, list } = siblingsOf(tree, path)
  const [node] = list.splice(path.at(-1)!, 1)
  const parentPath = path.slice(0, -1)
  let grand = out
  for (const k of parentPath.slice(0, -1)) grand = grand[k].children
  grand.splice(parentPath.at(-1)! + 1, 0, node)
  return out
}

export const countNodes = (tree: OutlineNode[]): number => tree.reduce((n, node) => n + 1 + countNodes(node.children), 0)
