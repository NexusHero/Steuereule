import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { requiredBoms, inventory, missingBoms, policyErrors } from './asvs-evidence.mjs'
import { RETENTION } from '../../packages/core/src/common/product-limits.ts'

const policy = readFileSync(new URL('../../SECURITY.md', import.meta.url), 'utf8')
const bom = { bomFormat: 'CycloneDX', specVersion: '1.6', components: [{ name: 'example', type: 'library', version: '1' }] }

test('every build inventory must be present, populated and identify components', () => {
  const valid = Object.fromEntries(requiredBoms.map(file => [file, inventory(bom)]))
  assert.deepEqual(missingBoms(valid), [])
  for (const file of requiredBoms) {
    for (const invalid of [null, {}, { ...bom, components: [] }, { ...bom, components: [{}] }, { ...bom, bomFormat: 'other' }]) {
      assert.deepEqual(missingBoms({ ...valid, [file]: inventory(invalid) }), [file])
    }
  }
  assert.deepEqual(missingBoms(), requiredBoms)
})

test('the published plan matches each product retention period and the dependency review policy', () => {
  assert.deepEqual(policyErrors(policy, RETENTION), [])
  for (const key of Object.keys(RETENTION)) {
    assert.ok(policyErrors(policy, { ...RETENTION, [key]: RETENTION[key] + 1 }).includes(key))
  }
  assert.ok(policyErrors(policy.replace(/within \d+ days of the assessment/, 'when possible'), RETENTION).length)
})
