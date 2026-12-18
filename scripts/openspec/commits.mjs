import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { git, preAdoptionHead } from './git.mjs'
import { evidenceOwners } from './evidence.mjs'

function changeFile(file) {
  // Дата входит в имя каталога архива. Постоянный идентификатор изменения не содержит дату.
  const match = /^openspec\/changes\/(?:archive\/\d{4}-\d{2}-\d{2}-|(?!archive\/))([a-z][a-z0-9-]*)\/(.+)$/.exec(file)
  if (match) return { id: match[1], relative: match[2], root: file.slice(0, -match[2].length) }
}

function checkMessage(message, files, changed, tree, addPrefix) {
  const trailers = git(['interpret-trailers', '--parse'], message)
  const refs = new Set([...trailers.matchAll(/^OpenSpec:[ \t]*(.*)$/gim)].map(match => match[1].trim()))
  if (!refs.size) return ['Add a Git trailer: OpenSpec: <change-id> or OpenSpec: spec/<capability>.']

  const errors = []
  const roots = new Set()
  const changes = new Map()
  const withdrawn = new Set()
  for (const file of changed) {
    const change = changeFile(file)
    if (change && !files.has(file) && !change.root.startsWith('openspec/changes/archive/') &&
        (change.relative === '.openspec.yaml' || change.relative === 'proposal.md')) withdrawn.add(change.id)
  }
  for (const file of files) {
    const change = changeFile(file)
    if (change && (change.relative === '.openspec.yaml' || change.relative === 'proposal.md')) {
      const dirs = changes.get(change.id) ?? new Set()
      dirs.add(change.root)
      changes.set(change.id, dirs)
    }
  }
  for (const ref of refs) {
    if (ref.startsWith('spec/')) {
      if (!files.has('openspec/specs/' + ref.slice(5) + '/spec.md')) errors.push('Unknown capability: ' + ref)
    } else if (changes.get(ref)?.size === 1) {
      roots.add([...changes.get(ref)][0])
    } else if (changes.has(ref) || !withdrawn.has(ref)) {
      errors.push((changes.has(ref) ? 'Ambiguous' : 'Unknown') + ' change: ' + ref)
    }
  }
  for (const file of changed) {
    const change = changeFile(file)
    if (change && !refs.has(change.id)) errors.push('Missing OpenSpec: ' + change.id + ' for ' + file)
    const spec = /^openspec\/specs\/(.+\/spec\.md)$/.exec(file)
    if (spec && ![...roots].some(root => {
      const delta = root + 'specs/' + spec[1]
      return files.has(delta) && (!root.startsWith('openspec/changes/archive/') || changed.has(delta))
    })) errors.push('Reference a change with a delta for ' + file)
  }
  if ([...refs].every(ref => ref.startsWith('spec/')) && files.has('openspec/traceability.md')) {
    const index = git(['show', tree + ':openspec/traceability.md'])
    for (const [file, owners] of evidenceOwners(index)) {
      if (changed.has(file) && ![...owners].some(owner => refs.has(owner))) {
        errors.push(file + ' is mapped to ' + [...owners].join(', ') + '. Cite its capability or a named change.')
      }
    }
  }
  if (errors.length) return errors

  const subject = message.split('\n', 1)[0]
  const prefix = '[' + refs.values().next().value + '] '
  if (subject.startsWith(prefix) && subject.slice(prefix.length).trim()) return []
  if (addPrefix && subject.trim() && !subject.trimStart().startsWith('[')) {
    addPrefix(subject, prefix)
    return []
  }
  return ['Заголовок должен начинаться с «' + prefix.trim() + '», пробела и описания.']
}

function pathSet(args) {
  return new Set(git(args).split('\0').filter(Boolean))
}

function checkStaged(messageFile) {
  const original = readFileSync(messageFile, 'utf8')
  const message = git(['stripspace', '--strip-comments'], original)
  const files = pathSet(['ls-files', '--cached', '-z', '--', 'openspec'])
  const changed = pathSet(['diff', '--cached', '--name-only', '--no-renames', '-z'])
  return checkMessage(message, files, changed, '', (subject, prefix) => {
    // Меняем только заголовок, сохраняя комментарии редактора и переводы строк.
    const lines = original.split('\n')
    const index = lines.findIndex(line => line.trimEnd() === subject)
    if (index < 0) throw new Error('Не удалось найти заголовок сообщения Git.')
    lines[index] = prefix + lines[index].trimStart()
    writeFileSync(messageFile, lines.join('\n'))
  })
}

function resolveCommit(ref) {
  return git(['rev-parse', '--verify', '--end-of-options', ref + '^{commit}']).trim()
}

// Исключаем зафиксированную исходную редакцию и при первой отправке с нулевым предыдущим SHA.
export function checkRange(base, head, baseline = preAdoptionHead) {
  const excluded = [resolveCommit(baseline)]
  if (!/^0+$/.test(base)) excluded.push(resolveCommit(base))
  const commits = git(['rev-list', '--reverse', '--no-merges', resolveCommit(head), '--not', ...excluded]).split('\n').filter(Boolean)
  const errors = []
  for (const sha of commits) {
    const message = git(['show', '-s', '--format=%B', sha])
    const files = pathSet(['ls-tree', '-r', '-z', '--name-only', sha, '--', 'openspec'])
    const changed = pathSet(['diff-tree', '--root', '--no-commit-id', '--name-only', '--no-renames', '-r', '-z', sha])
    for (const error of checkMessage(message, files, changed, sha)) errors.push(sha.slice(0, 10) + ': ' + error)
  }
  return { count: commits.length, errors }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, first, second] = process.argv.slice(2)
  let errors
  if (command === 'message' && first && !second) {
    errors = checkStaged(first)
  } else if (command === 'range' && first && second) {
    const result = checkRange(first, second)
    errors = result.errors
    if (!errors.length) console.log('OpenSpec references verified in ' + result.count + ' non-merge commit(s).')
  } else {
    errors = ['Usage: commits.mjs message <file> | range <base> <head>']
  }
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  }
}
