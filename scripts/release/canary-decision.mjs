// The decision of a canary rollout (scripts/deploy/canary-api.sh): given the request counts Cloud Monitoring holds for
// the new API revision while it served its share of the traffic, promote it to all traffic or roll it back.
// A 5xx ratio above maxErrorRatio rolls back. Below minRequests the ratio says little, so then any 5xx rolls back
// and a clean, quiet canary is promoted with a note (the smoke test against the revision passed before).
// Client errors (4xx) are the callers' and do not count.
//
// CLI: node scripts/release/canary-decision.mjs < timeSeries.json  → prints the reason, exit 0 promote, 1 roll back.
// The answer comes on stdin, so the script opens no path it is given.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const DEFAULTS = Object.freeze({ maxErrorRatio: 0.01, minRequests: 50 })

/** Sums the points of a Cloud Monitoring timeSeries.list answer of run.googleapis.com/request_count by class. */
export function requestCounts(answer) {
  const counts = { total: 0, errors: 0, clientErrors: 0 }
  for (const s of answer.timeSeries ?? []) {
    const cls = s.metric?.labels?.response_code_class ?? ''
    const sum = (s.points ?? []).reduce((acc, p) => acc + Number(p.value?.int64Value ?? p.value?.doubleValue ?? 0), 0)
    counts.total += sum
    if (cls === '5xx') counts.errors += sum
    if (cls === '4xx') counts.clientErrors += sum
  }
  return counts
}

export function canaryDecision(answer, options = {}) {
  const { maxErrorRatio, minRequests } = { ...DEFAULTS, ...options }
  const { total, errors } = requestCounts(answer)
  const percent = (ratio) => `${(ratio * 100).toFixed(1)} %`
  if (total < minRequests) {
    if (errors > 0) return { action: 'rollback', reason: `${errors} of only ${total} requests ended in 5xx` }
    return { action: 'promote', reason: `no 5xx, but only ${total} requests (fewer than ${minRequests}); the decision rests on the smoke test` }
  }
  const ratio = errors / total
  if (ratio > maxErrorRatio) return { action: 'rollback', reason: `5xx ratio ${percent(ratio)} of ${total} requests is above ${percent(maxErrorRatio)}` }
  return { action: 'promote', reason: `5xx ratio ${percent(ratio)} of ${total} requests is within ${percent(maxErrorRatio)}` }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const answer = JSON.parse(readFileSync(0, 'utf8'))
  const decision = canaryDecision(answer)
  console.log(`canary: ${decision.action} — ${decision.reason}`)
  process.exit(decision.action === 'promote' ? 0 : 1)
}
