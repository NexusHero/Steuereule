import { study } from './usability.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

test('study scores reversed questions, incomplete data and critical failures', () => {
  const best = { tasks: [true,true,true,true,true,true], critical: false, sus: [5,1,5,1,5,1,5,1,5,1] }
  assert.equal(study([best]).eligible, false)
  const group = Array.from({ length: 10 }, () => structuredClone(best))
  assert.equal(study(group).sus, 100)
  assert.equal(study(group).eligible, true)
  const missed = { ...best, tasks: [false, true, true, true, true, true] }
  assert.equal(study([missed, ...group.slice(1)]).eligible, true)
  assert.equal(study([missed, missed, ...group.slice(2)]).eligible, false)
  assert.equal(study([...group, {...best, critical:true}]).eligible, false)
  assert.throws(() => study([{...best, sus:[6]}]))
})
