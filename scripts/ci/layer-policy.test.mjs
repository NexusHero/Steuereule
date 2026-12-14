import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkImports, checkEntries, packages } from './layers.mjs'
import { fileURLToPath } from 'node:url'

const inventory = packages(fileURLToPath(new URL('../../', import.meta.url)))
test('core depends only on the tariff package and apps cannot import another app', () => {
  checkImports('packages/core/src/a.ts', "import '@steuereule/tarif'", inventory)
  assert.throws(() => checkImports('packages/core/src/a.ts', "import '@steuereule/ui'", inventory))
  assert.throws(() => checkImports('apps/api/src/a.ts', "import '@steuereule/mobile-web'", inventory))
  assert.throws(() => checkImports('apps/website/src/a.ts', "import '../../api/src/app'", inventory))
})

test('retired or missing symbols and a growing permission list fail', () => {
  const allow = new Map([['a/view', ['Card']]])
  const symbols = new Map([['a/view', new Set(['Card'])]])
  assert.deepEqual(checkEntries(allow, symbols, symbols, { paths: 1, names: 1 }), [])
  assert.match(checkEntries(allow, new Map(), symbols, { paths: 1, names: 1 })[0], /unused/)
  assert.match(checkEntries(allow, symbols, new Map(), { paths: 1, names: 1 })[0], /missing/)
  assert.match(checkEntries(new Map(Array.from({ length: 43 }, (_, i) => [i, []])), symbols, symbols)[0], /public/)
})

test('reducing either screen count requires lowering its baseline in the same change', () => {
  const allow = new Map([['a/view', ['Card']]])
  const symbols = new Map([['a/view', new Set(['Card'])]])
  const check = (paths, names) => checkEntries(allow, symbols, symbols, { paths, names })
  assert.deepEqual(check(1, 1), [])
  assert.match(check(2, 1)[0], /lower/i)
  assert.match(check(1, 2)[0], /lower/i)
  assert.match(check(1, 0)[0], /public/)
})
