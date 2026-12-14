import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkImports, checkInventory, packages } from './layers.mjs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const inventory = packages(fileURLToPath(new URL('../../', import.meta.url)))
const doc = readFileSync(new URL('../../architecture.md', import.meta.url), 'utf8')

test('forbid app dependencies including type-only, relative and dynamic imports', () => {
  for (const code of ["import type { Foo } from '@steuereule/api'", "export * from '../../../apps/mobile-web/src/App'", "import('@steuereule/mobile-web/private')"]) {
    for (const pkg of ['core','ui']) assert.throws(() => checkImports('packages/' + pkg + '/src/a.ts', code, inventory), /cannot reach/)
  }
})
test('screen sections use explicit entry points', () => {
  const check = code => checkImports('apps/mobile-web/src/screens/a/view.tsx', code, inventory)
  check("import '../shared/x'; import '../b/public/View'; import './local'")
  assert.throws(() => check("import '../b/public/../private'"), /cannot reach/)
  assert.throws(() => check("export { hidden } from '../b/data/store'"), /cannot reach/)
})
test('missing packages, removed packages and missing rules fail the build', () => {
  checkInventory(doc, inventory)
  assert.throws(() => checkInventory(doc, inventory.slice(1)))
  assert.throws(() => checkInventory(doc, [...inventory, { name: 'new', path: 'apps/new' }]))
  assert.throws(() => checkInventory(doc.replace('!apps/api',''), inventory))
})
