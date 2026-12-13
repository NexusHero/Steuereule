// Named acceptance profiles supplement the existing PR smoke budget.
export function violationsFor(target, run) {
  if (!['9', '10'].includes(target)) throw new Error('Expected --target 9 or 10')
  const [users, p95, p99, errors] = target === '9' ? [100, 500, 1000, 0.1] : [500, 200, 500, 0]
  const violations = []
  for (const [field, minimum] of Object.entries({ users, seconds: 60, minSamples: 100, offered: users / 2, achieved: run.offered * 0.9 })) {
    if (!Number.isFinite(run[field]) || run[field] < minimum) violations.push(field + ' must be at least ' + minimum)
  }
  for (const [field, limit] of Object.entries({ p95, p99 })) {
    if (!Number.isFinite(run[field]) || run[field] < 0 || run[field] >= limit) violations.push(field + ' must be below ' + limit + ' ms')
  }
  if (!Number.isFinite(run.errorRate) || run.errorRate < 0 || run.errorRate > errors) violations.push('error rate must be at most ' + errors + '%')
  return violations
}
