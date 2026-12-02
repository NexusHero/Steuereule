// node --test scripts/ci/mutation-report-check.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { missingMutants } from './mutation-report-check.mjs'

const config = { mutate: ['src/math/tarif.ts', 'src/engine/tax-estimate.ts'] }

test('every configured file with mutants passes', () => {
  const report = { files: { 'src/math/tarif.ts': { mutants: [{}] }, 'src/engine/tax-estimate.ts': { mutants: [{}, {}] } } }
  assert.deepEqual(missingMutants(config, report), [])
})

test('a renamed file (absent from the report) and a file without mutants are both reported', () => {
  assert.deepEqual(missingMutants(config, { files: { 'src/engine/tax-estimate.ts': { mutants: [] } } }), ['src/math/tarif.ts', 'src/engine/tax-estimate.ts'])
  assert.deepEqual(missingMutants(config, {}), ['src/math/tarif.ts', 'src/engine/tax-estimate.ts'])
})

test('the shipped configurations name the files the gate is about', () => {
  const read = (pkg) => JSON.parse(readFileSync(new URL(`../../packages/${pkg}/stryker.config.json`, import.meta.url), 'utf8'))
  assert.deepEqual(read('tarif').mutate, ['src/tarif.ts'])
  assert.deepEqual(read('core').mutate, ['src/engine/tax-estimate.ts'])
})
