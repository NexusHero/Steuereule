import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkImports, checkInventory, packages, importCycles } from './layers.mjs'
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

test('screen, routing, auth and network contracts point in one direction', () => {
  const check = (file, code) => checkImports('apps/mobile-web/src/' + file, code, inventory)
  check('screens/a/view.tsx', "import '../../routing/routes'")
  check('auth/session.ts', "import '../lib/native/store'; import '../net/apiFailure'")
  for (const [file, code] of [
    ['screens/a/view.tsx', "import type { Route } from '../../navigation/AppTabs'"],
    ['chat/Message.tsx', "import '../screens/advisor/OwlModeScreen'"],
    ['forms/Save.ts', "import('../navigation/AppTabs')"],
    ['routing/routes.ts', "export * from '../screens/funnel/View'"],
    ['lib/native/lock.ts', "import('../../auth/session')"],
    ['net/apiFailure.ts', "export { upload } from '../lib/receipts/failure'"],
  ]) assert.throws(() => check(file, code), /cannot reach/)
})

test('relative imports cannot close a cycle through a type, index, re-export or lazy import', () => {
  const imports = new Map()
  const add = (file, code) => checkImports(file, code, inventory, { imports, errors: [] })
  add('a.ts', "import type { B } from './b.js'")
  add('b.ts', "export * from './view'")
  add('view/index.tsx', "import('../a')")
  assert.deepEqual(importCycles(imports), ['a.ts → b.ts → view/index.tsx → a.ts'])
  add('view/index.tsx', "import '../data'")
  add('data.ts', "export const x = 1")
  assert.deepEqual(importCycles(imports), [])
})

test('native imports resolve the device implementation, never a mix of web and native', () => {
  const imports = new Map()
  const add = (file, code) => checkImports(file, code, inventory, { imports, errors: [] })
  add('player.ts', "import './device'")
  add('device.ts', "export const web = true")
  add('device.native.ts', "import './player'")
  assert.deepEqual(importCycles(imports), ['device.native.ts → player.ts → device.native.ts'])
  add('player.native.ts', "export const native = true")
  assert.deepEqual(importCycles(imports), [])
})

test('a type-only reference to the shared contract does not load a native adapter recursively', () => {
  const imports = new Map()
  const add = (file, code) => checkImports(file, code, inventory, { imports, errors: [] })
  add('adapter.ts', "export interface Device {}")
  add('adapter.native.ts', "import type { Device } from './adapter'")
  assert.deepEqual(importCycles(imports), [])
  add('adapter.native.ts', "import './adapter'")
  assert.deepEqual(importCycles(imports), ['adapter.native.ts → adapter.native.ts'])
})

test('cycle reports order paths by name across mixed case, independent of discovery order', () => {
  const imports = new Map()
  checkImports('View.tsx', "import './model'", inventory, { imports, errors: [] })
  checkImports('model.ts', "import './View'", inventory, { imports, errors: [] })
  const expected = ['model.ts → View.tsx → model.ts']
  assert.deepEqual(importCycles(imports), expected)
  assert.deepEqual(importCycles(new Map([...imports].toReversed())), expected)
})
