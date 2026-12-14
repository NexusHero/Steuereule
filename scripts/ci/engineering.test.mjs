import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialScripts } from './web-budget.mjs'
import { reductions, regressions } from './engineering.mjs'

test('existing debt can shrink but cannot hide new or larger functions', () => {
  const limits = { page: [48, 34] }
  assert.deepEqual(regressions(limits, { page: [47, 31] }), [])
  for (const current of [{ page: [49] }, { page: [45, 37] }, { page: [45, 33, 31] }, { other: [31] }]) {
    assert.equal(regressions(limits, current).length, 1)
  }
})
test('measure all initial scripts and reject missing entries', () => {
  assert.deepEqual(initialScripts('<script src="/a.js"></script><script defer src="/b.js"></script>'), ['a.js', 'b.js'])
  assert.throws(() => initialScripts('<body></body>'))
})

test('reports improvements that require a tighter baseline, including removed files', () => {
  const limits = { page: [48, 34], removed: [33] }
  assert.deepEqual(reductions(limits, limits), [])
  assert.deepEqual(reductions(limits, { page: [47, 34] }), ['page', 'removed'])
  assert.deepEqual(reductions(limits, { page: [48] }), ['page', 'removed'])
})

function measure(...args) {
  const script = fileURLToPath(new URL('./engineering.mjs', import.meta.url))
  const result = execFileSync(process.execPath, [script, 'measure', ...args], {
    cwd: tmpdir(), env: { ...process.env, PATH: '' }, encoding: 'utf8',
  })
  return JSON.parse(result)
}

test('measure works outside the repository and orders paths consistently without a shell', (t) => {
  const fixture = mkdtempSync(join(tmpdir(), 'engineering fixture '))
  t.after(() => rmSync(fixture, { recursive: true, force: true }))
  const branches = Array.from({ length: 31 }, (_, i) => `  if (value === ${i}) return ${i}`).join('\n')
  for (const name of ['zebra', 'Apple']) {
    writeFileSync(join(fixture, name + '.ts'), `export function classify(value: number) {\n${branches}\n  return -1\n}\n`)
  }
  assert.deepEqual(Object.entries(measure(fixture)), [
    ['Apple.ts eslint(complexity)', [32]],
    ['zebra.ts eslint(complexity)', [32]],
  ])
})

test('production TypeScript has no complexity or length exceptions', () => {
  assert.deepEqual(measure(), {})
})
