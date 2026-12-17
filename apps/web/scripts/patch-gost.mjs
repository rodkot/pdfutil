import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const manifest = require.resolve('gost-crypto/package.json')
if (require(manifest).version !== '1.1.4') {
  throw new Error('Review the gost-crypto fixes before upgrading the dependency')
}

// Во время отложенной инициализации библиотека переназначает эти импорты.
const imports = {
  gostDigest: ['GostCipher'],
  gostEngine: ['GostCipher', 'GostDigest', 'GostSign'],
  gostSign: ['GostDigest'],
}

for (const [name, bindings] of Object.entries(imports)) {
  const path = join(dirname(manifest), 'lib', name + '.js')
  const source = readFileSync(path, 'utf8')
  const changes = bindings.map(binding => [`const ${binding} = require(`, `let ${binding} = require(`])
  // Функция вычитания в gostSign.js называется sub().
  if (name === 'gostSign') changes.push(['return subtract(d, m);', 'return sub(d, m);'])
  let fixed = source
  for (const [before, after] of changes) {
    if (fixed.includes(after)) continue
    if (!fixed.includes(before)) throw new Error(`Unexpected gost-crypto source in ${path}`)
    fixed = fixed.replace(before, after)
  }
  if (fixed !== source) writeFileSync(path, fixed)
}
