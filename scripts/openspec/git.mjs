import { execFileSync } from 'node:child_process'

// Для этой редакции и её предков в traceability.md есть ссылки на историю.
export const preAdoptionHead = '814a75ed62905b6b882fbf0263b397f89b03ce9d'

export function git(args, input) {
  return execFileSync('git', args, { input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
}
