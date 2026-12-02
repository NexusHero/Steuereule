// The sources import their siblings without an extension (`./tarif`), which the repository's bundler (Metro),
// Vitest and tsx resolve. Plain Node ESM needs the extension, so the build adds it to the emitted files:
// `from './tarif'` becomes `from './tarif.js'` in dist/*.js and dist/*.d.ts. Run after `tsc`.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const RELATIVE_SPECIFIER = /(\bfrom\s+['"])(\.{1,2}\/[^'".]+)(['"])/g

let rewritten = 0
// Recursive: the wage tax lives in dist/wage-tax/ and dist/wage-tax/generated/.
for (const name of readdirSync(DIST, { recursive: true, encoding: 'utf8' })) {
  if (!/\.(js|d\.ts)$/.test(name)) continue
  const file = path.join(DIST, name)
  const before = readFileSync(file, 'utf8')
  const after = before.replace(RELATIVE_SPECIFIER, (_, open, specifier, close) => `${open}${specifier}.js${close}`)
  if (after !== before) {
    writeFileSync(file, after)
    rewritten += 1
  }
}
console.log(`add-js-extensions: ${rewritten} file(s) rewritten in dist/`)
