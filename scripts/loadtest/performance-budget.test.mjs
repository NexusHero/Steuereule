import test from 'node:test'
import assert from 'node:assert/strict'
import { violationsFor } from './performance-budget.mjs'

const run = { users: 100, identities: 100, seconds: 60, offered: 50, achieved: 45, errorRate: 0.1, p95: 499, p99: 999, minSamples: 100 }
test('requires a complete unsaturated run and both tail percentiles', () => {
  assert.deepEqual(violationsFor('design-100', run), [])
  for (const change of [{identities:99}, {users:99}, {seconds:59}, {offered:10}, {achieved:44}, {errorRate:0.11}, {p95:500}, {p99:1000}, {minSamples:0}, {p95:NaN}]) {
    assert.ok(violationsFor('design-100', {...run,...change}).length)
  }
})
test('top target needs 500 users and zero errors', () => {
  const full = {...run, users:500, identities:500, offered:250, achieved:240, p95:199, p99:499}
  assert.ok(violationsFor('peak-500', full).length)
  assert.deepEqual(violationsFor('peak-500', {...full, errorRate:0}), [])
  assert.throws(() => violationsFor('other', full))
})
