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

test('the wide run leaves the single estimate to its own gate and mutates files that exist', () => {
  const wide = JSON.parse(readFileSync(new URL('../../packages/core/stryker.wide.config.json', import.meta.url), 'utf8'))
  assert.ok(wide.mutate.includes('src/domains/childcare.ts'))
  assert.ok(!wide.mutate.includes('src/engine/tax-estimate.ts'))
  for (const file of wide.mutate) readFileSync(new URL(`../../packages/core/${file}`, import.meta.url))
  // Its report must not overwrite the report of the single estimate's run.
  assert.equal(wide.jsonReporter.fileName, 'reports/mutation-wide/mutation.json')
})

test('the wage tax run leaves the tariff to its own gate and writes its own report (#651)', () => {
  const wageTax = JSON.parse(readFileSync(new URL('../../packages/tarif/stryker.wage-tax.config.json', import.meta.url), 'utf8'))
  assert.deepEqual(wageTax.mutate, ['src/wage-tax/wage-tax.ts', 'src/wage-tax/big-decimal.ts'])
  for (const file of wageTax.mutate) readFileSync(new URL(`../../packages/tarif/${file}`, import.meta.url))
  assert.equal(wageTax.jsonReporter.fileName, 'reports/mutation-wage-tax/mutation.json')
})
