// node --test scripts/release/canary-decision.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canaryDecision, requestCounts } from './canary-decision.mjs'

/** A Cloud Monitoring timeSeries.list answer: one series per response code class, int64 points as strings. */
const series = (counts) => ({
  timeSeries: Object.entries(counts).map(([cls, values]) => ({
    metric: { labels: { response_code_class: cls } },
    points: values.map((v) => ({ value: { int64Value: String(v) } })),
  })),
})

test('requestCounts sums every point per class, and an empty answer is zero requests', () => {
  assert.deepEqual(requestCounts(series({ '2xx': [10, 5], '5xx': [1], '4xx': [3] })), { total: 19, errors: 1, clientErrors: 3 })
  assert.deepEqual(requestCounts({}), { total: 0, errors: 0, clientErrors: 0 })
})

test('a canary within the error budget is promoted', () => {
  assert.equal(canaryDecision(series({ '2xx': [995], '5xx': [5] })).action, 'promote')
})

test('a canary above the 5xx ratio is rolled back, with the ratio in the reason', () => {
  const d = canaryDecision(series({ '2xx': [970], '5xx': [30] }))
  assert.equal(d.action, 'rollback')
  assert.match(d.reason, /3\.0 %/)
})

test('client errors (4xx) do not count against the canary', () => {
  assert.equal(canaryDecision(series({ '2xx': [100], '4xx': [900] })).action, 'promote')
})

test('below the minimum traffic a single 5xx rolls back, none promotes with a note', () => {
  assert.equal(canaryDecision(series({ '2xx': [10], '5xx': [1] })).action, 'rollback')
  const quiet = canaryDecision(series({ '2xx': [10] }))
  assert.equal(quiet.action, 'promote')
  assert.match(quiet.reason, /only 10 requests/)
})

test('the thresholds can be set', () => {
  const s = series({ '2xx': [980], '5xx': [20] })
  assert.equal(canaryDecision(s, { maxErrorRatio: 0.05 }).action, 'promote')
  assert.equal(canaryDecision(s, { maxErrorRatio: 0.01 }).action, 'rollback')
})
