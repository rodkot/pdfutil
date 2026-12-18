import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkRange } from './commits.mjs'
import { evidenceErrors } from './evidence.mjs'
import { git } from './git.mjs'

const commitScript = fileURLToPath(new URL('./commits.mjs', import.meta.url))
const cli = fileURLToPath(new URL('../../node_modules/@fission-ai/openspec/bin/openspec.js', import.meta.url))

function workspace(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'pdfutil-spec-'))
  const previous = process.cwd()
  process.chdir(root)
  t.after(() => {
    process.chdir(previous)
    rmSync(root, { recursive: true, force: true })
  })
  return root
}

function write(file, content) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

function repository(t) {
  workspace(t)
  git(['init', '--quiet', '-b', 'main'])
  git(['config', 'user.name', 'OpenSpec Test'])
  git(['config', 'user.email', 'spec@example.invalid'])
  git(['config', 'commit.gpgSign', 'false'])
  git(['config', 'core.hooksPath', '.test-hooks'])
  git(['commit', '--quiet', '--allow-empty', '-m', 'Before adoption'])
  return git(['rev-parse', 'HEAD']).trim()
}

function commit(subject, ...refs) {
  git(['add', '--all'])
  const trailers = refs.map(ref => 'OpenSpec: ' + ref).join('\n')
  const title = refs.length ? '[' + refs[0] + '] ' + subject : subject
  git(['commit', '--quiet', '--allow-empty', '-m', title, ...(trailers ? ['-m', trailers] : [])])
  return git(['rev-parse', 'HEAD']).trim()
}

const canonical = 'openspec/specs/reading/spec.md'
const dir = 'openspec/changes/add-reading'
const delta = dir + '/specs/reading/spec.md'
const requirement = '### Requirement: Fit page\n\nThe viewer SHALL fit the page to its viewport.\n\n#### Scenario: Fit a page\n\n- **WHEN** the reader selects fit\n- **THEN** the whole page is visible.\n'

test('every requirement has one evidence row with real implementation, verification and earlier commit links', t => {
  const root = workspace(t)
  const earlier = '1'.repeat(40)
  write(canonical, '# Reading\n\n## Requirements\n\n' + requirement)
  write('app.ts', '')
  write('test.ts', '')
  const row = '| [Fit page](specs/reading/spec.md#requirement-fit-page) | [app](../app.ts) | [test](../test.ts) | [1111111](https://example.invalid/commit/' + earlier + ') |'
  const check = text => {
    write('openspec/traceability.md', text)
    return evidenceErrors(root, new Set([earlier]))
  }
  assert.deepEqual(check(row), [])
  assert.match(check(row.replace('app.ts', 'missing.ts')).join('\n'), /cannot resolve.*missing.ts/)
  assert.match(check(row.replace('[test](../test.ts)', '')).join('\n'), /verification column/)
  assert.match(check(row.replace('#requirement-fit-page', '#renamed')).join('\n'), /unknown requirement/)
  assert.match(check('').join('\n'), /Missing requirement evidence/)
  assert.match(check(row + '\n' + row).join('\n'), /repeats/)
  assert.match(check(row.replace(earlier, '2'.repeat(40))).join('\n'), /Missing historical commit/)
})

test('таблица требований поддерживает русские названия и ссылки на разделы', t => {
  const root = workspace(t)
  write(canonical, '### Requirement: Поиск по файлу\n')
  write('app.ts', '')
  write('test.ts', '')
  write('openspec/traceability.md', [
    '| Требование | Реализация | Проверка | Ранние коммиты |',
    '| --- | --- | --- | --- |',
    '| [Поиск по файлу](specs/reading/spec.md#requirement-поиск-по-файлу) | [код](../app.ts) | [тест](../test.ts) | — |',
  ].join('\n'))
  assert.deepEqual(evidenceErrors(root, new Set()), [])
})

test('the staged message check uses Git trailers and the index', t => {
  repository(t)
  write(dir + '/.openspec.yaml', 'schema: spec-driven\n')
  const message = path.join(tmpdir(), path.basename(process.cwd()) + '.msg')
  t.after(() => rmSync(message, { force: true }))
  const check = body => {
    writeFileSync(message, body)
    return spawnSync(process.execPath, [commitScript, 'message', message], { encoding: 'utf8' })
  }
  const valid = 'Describe reading mode\n\nOpenSpec: add-reading\nSigned-off-by: Reader <reader@example.invalid>\n'
  assert.match(check(valid).stderr, /Unknown change/)
  assert.equal(readFileSync(message, 'utf8'), valid)
  git(['add', 'openspec'])
  assert.equal(check(valid).status, 0)
  assert.equal(readFileSync(message, 'utf8'), '[add-reading] ' + valid)
  assert.match(check('OpenSpec: add-reading\n\nThis is the body.\n').stderr, /Add a Git trailer/)
  assert.match(check(valid.replace('add-reading', 'missing')).stderr, /Unknown change/)
  assert.match(check(valid + 'OpenSpec: spec/missing\n').stderr, /Unknown capability/)
})

test('хук добавляет первую ссылку один раз и сохраняет тело, комментарии и остальные ссылки', t => {
  repository(t)
  write(canonical, requirement)
  commit('Исходная спецификация')
  write(dir + '/.openspec.yaml', 'schema: spec-driven\n')
  git(['add', 'openspec'])
  const file = path.join(process.cwd(), '.git', 'COMMIT_EDITMSG')
  const run = () => spawnSync(process.execPath, [commitScript, 'message', file], { encoding: 'utf8' })
  const raw = '# Подсказка\r\n\r\nИзменить масштаб\r\n\r\nОписание\r\n\r\nOpenSpec: add-reading\r\nOpenSpec: spec/reading\r\n'
  writeFileSync(file, raw)
  for (let i = 0; i < 2; i++) {
    const result = run()
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(file, 'utf8'), raw.replace('Изменить', '[add-reading] Изменить'))
  }
  const wrong = raw.replace('Изменить', '[spec/reading] Изменить')
  writeFileSync(file, wrong)
  assert.match(run().stderr, /\[add-reading\]/)
  assert.equal(readFileSync(file, 'utf8'), wrong)
})

test('полная проверка отклоняет пропущенный, ошибочный и пустой заголовки после замены истории', t => {
  repository(t)
  write(canonical, requirement)
  const base = commit('Исходная спецификация')
  for (const title of ['Без префикса', '[spec/other] Не та ссылка', '[spec/reading]']) {
    git(['commit', '--quiet', '--allow-empty', '-m', title, '-m', 'OpenSpec: spec/reading'])
  }
  commit('Исправить масштаб', 'spec/reading')
  const result = checkRange('0'.repeat(40), 'HEAD', base)
  assert.equal(result.count, 4)
  assert.equal(result.errors.length, 3)
  for (const message of result.errors) assert.match(message, /\[spec\/reading\]/)
  assert.deepEqual(checkRange('HEAD^', 'HEAD', base), { count: 1, errors: [] })
})

test('a real CLI archive publishes the delta, and both commits retain the same change reference', t => {
  const base = repository(t)
  write('openspec/config.yaml', 'schema: spec-driven\n')
  write(dir + '/.openspec.yaml', 'schema: spec-driven\n')
  write(dir + '/proposal.md', '## Why\n\nReaders need to see whole pages.\n\n## What Changes\n\nAdd fit to page.\n\n## Capabilities\n\n### New Capabilities\n\n- `reading`: Reading a page.\n')
  write(dir + '/tasks.md', '- [x] 1.1 Add and check fit to page.\n')
  write(delta, '# Spec Delta\n\n## Purpose\n\nLet readers fit an entire document page into their available viewport.\n\n## ADDED Requirements\n\n' + requirement)
  commit('Propose reading', 'add-reading')
  execFileSync(process.execPath, [cli, 'archive', 'add-reading', '--yes'], {
    env: { ...process.env, OPENSPEC_TELEMETRY: '0', CI: '1' }, stdio: 'pipe',
  })
  assert.match(readFileSync(canonical, 'utf8'), /### Requirement: Fit page/)
  commit('Publish the spec', 'add-reading')
  commit('Maintain the reader', 'spec/reading')
  assert.deepEqual(checkRange('0'.repeat(40), 'HEAD', base), { count: 3, errors: [] })

  write(canonical, readFileSync(canonical, 'utf8').replace('whole page', 'top half'))
  commit('Edit a published spec with an old archive reference', 'add-reading')
  assert.match(checkRange('HEAD^', 'HEAD', base).errors.join('\n'), /Reference a change with a delta/)
})

test('later targets do not legitimize earlier commits, including commits on a merged branch', t => {
  const base = repository(t)
  git(['checkout', '--quiet', '-b', 'feature'])
  const missing = commit('An unlinked commit')
  const bad = commit('Reference a future proposal', 'add-reading')
  write(dir + '/.openspec.yaml', 'schema: spec-driven\n')
  commit('Introduce the proposal', 'add-reading')
  git(['checkout', '--quiet', 'main'])
  git(['merge', '--quiet', '--no-ff', 'feature', '-m', 'Merge feature'])
  const result = checkRange(base, 'HEAD', base)
  assert.equal(result.count, 3)
  assert.equal(result.errors.length, 2)
  assert.ok(result.errors[0].includes(missing.slice(0, 10)))
  assert.ok(result.errors[1].includes(bad.slice(0, 10)))
})

test('direct maintenance references match the files in the committed evidence index', t => {
  const base = repository(t)
  write(canonical, requirement)
  write('openspec/specs/signing/spec.md', requirement)
  write('openspec/traceability.md', '| [Fit page](specs/reading/spec.md#requirement-fit-page) | [reader](../reader.ts) | [test](../reader.test.ts) | — |')
  commit('Existing capabilities for the fixture')
  write('reader.ts', 'export const page = 1')
  commit('Cite the wrong capability', 'spec/signing')
  assert.match(checkRange('HEAD^', 'HEAD', base).errors.join('\n'), /reader.ts is mapped to spec\/reading/)
  write('reader.ts', 'export const page = 2')
  commit('Maintain the reader', 'spec/reading')
  assert.deepEqual(checkRange('HEAD^', 'HEAD', base).errors, [])
})

test('a withdrawal can cite the removed proposal, but later commits cannot reuse that ID', t => {
  const base = repository(t)
  write(dir + '/.openspec.yaml', 'schema: spec-driven\n')
  commit('Open a change', 'add-reading')
  rmSync(dir, { recursive: true })
  commit('Withdraw the change', 'add-reading')
  assert.deepEqual(checkRange(base, 'HEAD', base).errors, [])
  commit('Try to use a withdrawn change', 'add-reading')
  assert.match(checkRange('HEAD^', 'HEAD', base).errors.join('\n'), /Unknown change: add-reading/)
})
