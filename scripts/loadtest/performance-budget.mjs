// Named acceptance profiles supplement the existing PR smoke budget.
export function violationsFor(target, run) {
  if (!['design-100', 'peak-500'].includes(target)) throw new Error('Expected --target design-100 or peak-500')
  const [users, p95, p99, errors] = target === 'design-100' ? [100, 500, 1000, 0.1] : [500, 200, 500, 0]
  const violations = []
  if (!Number.isInteger(run.users) || !Number.isInteger(run.identities) || run.identities < run.users) {
    violations.push('each simulated user needs a distinct session')
  }
  for (const [field, minimum] of Object.entries({ users, seconds: 60, minSamples: 100, offered: users / 2, achieved: run.offered * 0.9 })) {
    if (!Number.isFinite(run[field]) || run[field] < minimum) violations.push(field + ' must be at least ' + minimum)
  }
  for (const [field, limit] of Object.entries({ p95, p99 })) {
    if (!Number.isFinite(run[field]) || run[field] < 0 || run[field] >= limit) violations.push(field + ' must be below ' + limit + ' ms')
  }
  if (!Number.isFinite(run.errorRate) || run.errorRate < 0 || run.errorRate > errors) violations.push('error rate must be at most ' + errors + '%')
  return violations
}
