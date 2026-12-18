import { globSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { git, preAdoptionHead } from './git.mjs'

const links = cell => [...cell.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)].map(([, label, target]) => ({ label, target }))

function* rows(index) {
  for (const [i, line] of index.split(/\r?\n/).entries()) {
    if (!line.startsWith('|') || /^\|\s*(?:(?:Requirement|Требование)\s*\||:?-{3})/.test(line)) continue
    yield { cells: line.trim().slice(1, -1).split('|').map(cell => cell.trim()), location: 'traceability.md:' + (i + 1) }
  }
}

export function evidenceOwners(index) {
  const owners = new Map()
  for (const { cells } of rows(index)) {
    const capability = links(cells[0])[0]?.target.match(/^specs\/(.+)\/spec\.md#/u)?.[1]
    if (!capability || cells.length !== 4) continue
    for (const { target } of [...links(cells[1]), ...links(cells[2])]) {
      const file = path.posix.join('openspec', target)
      // Обновление общей таблицы допустимо при обслуживании любой возможности.
      if (file === 'openspec/traceability.md') continue
      if (!owners.has(file)) owners.set(file, new Set())
      owners.get(file).add('spec/' + capability)
    }
  }
  return owners
}

export function evidenceErrors(root, earlierCommits) {
  const specRoot = path.join(root, 'openspec')
  const index = readFileSync(path.join(specRoot, 'traceability.md'), 'utf8')
  const expected = new Map()
  const errors = []
  for (const file of globSync('specs/**/spec.md', { cwd: specRoot })) {
    const spec = readFileSync(path.join(specRoot, file), 'utf8')
    for (const [, title] of spec.matchAll(/^### Requirement: (.+)$/gm)) {
      const slug = title.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '').replaceAll(' ', '-')
      const target = file.split(path.sep).join('/') + '#requirement-' + slug
      if (expected.has(target)) errors.push('Duplicate requirement anchor: ' + target)
      expected.set(target, title.trim())
    }
  }
  if (!expected.size) errors.push('No canonical requirements found in openspec/specs')

  const seen = new Set()
  const history = new Set()
  for (const { cells, location } of rows(index)) {
    if (cells.length !== 4) {
      errors.push(location + ' needs four columns')
      continue
    }
    const [requirement] = links(cells[0])
    if (!requirement || expected.get(requirement.target) !== requirement.label) {
      errors.push(location + ' has an unknown requirement heading: ' + cells[0])
    } else {
      if (seen.has(requirement.target)) errors.push(location + ' repeats ' + requirement.target)
      seen.add(requirement.target)
    }
    for (const column of [1, 2]) {
      const files = links(cells[column])
      if (!files.length) errors.push(location + ' needs a link in the ' + (column === 1 ? 'implementation' : 'verification') + ' column')
      for (const { target } of files) {
        const absolute = path.resolve(specRoot, target)
        if (!absolute.startsWith(root + path.sep) || !statSync(absolute, { throwIfNoEntry: false })?.isFile()) {
          errors.push(location + ' cannot resolve repository file ' + target)
        }
      }
    }
    const commits = links(cells[3])
    if (!commits.length && cells[3] !== '—') errors.push(location + ' needs commit links or an em dash')
    for (const { label, target } of commits) {
      const sha = target.match(/\/commit\/([a-f0-9]{40})$/)?.[1]
      if (!sha || !/^[a-f0-9]{7,40}$/.test(label) || !sha.startsWith(label) || (earlierCommits && !earlierCommits.has(sha))) {
        errors.push(location + ' has an invalid historical commit: ' + target)
      } else {
        history.add(sha)
      }
    }
  }
  for (const target of expected.keys()) {
    if (!seen.has(target)) errors.push('Missing requirement evidence: ' + target)
  }
  for (const sha of earlierCommits ?? []) {
    if (!history.has(sha)) errors.push('Missing historical commit: ' + sha)
  }
  return errors
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const shallow = git(['rev-parse', '--is-shallow-repository']).trim() === 'true'
  const history = shallow ? null : new Set(git(['rev-list', preAdoptionHead]).trim().split('\n'))
  const errors = evidenceErrors(process.cwd(), history)
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  } else {
    console.log('Requirement evidence verified.' + (shallow ? ' Historical Git objects require a full checkout.' : ' Historical commits verified: ' + history.size + '.'))
  }
}
