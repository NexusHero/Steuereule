// The verdict on the signed-in ZAP scan (scripts/ci/zap-dast-authenticated.sh). zap-api-scan.py runs with -I, so its
// own exit code ignores warnings; this script reads ZAP's JSON report and fails the job when
//   - any alert is High risk (riskcode 3),
//   - any response was a 5xx that is not in ALLOWED_5XX with its reason,
//   - the report shows the scan was not signed in: more than MAX_UNAUTHORIZED responses were 401, or a 401 came from
//     GET /v1/profile, which every signed-in request may read.
// A High alert whose every recorded response was 429 is not a finding but a route the scan could not test: the rate
// limiter (a guard) answers before validation and the handler, so the request never reached any code an injection
// could reach. A differential rule (SQL injection 40018 compares a true and a false condition) then only saw the
// limiter's budget run out between its requests. The job logs such a route as a warning, "not tested". The JSON report
// has no status codes; ZAP's console summary (zap-api-scan.py's output) lists each alert's responses with theirs, so it
// comes in beside the report. Without it every High alert fails the scan, as before.
// Usage: node scripts/ci/zap-report-check.mjs < zap-api-authenticated.json
//    or: jq -n --slurpfile r zap-api-authenticated.json --rawfile c zap-console.txt '{report: $r[0], console: $c}' \
//          | node scripts/ci/zap-report-check.mjs
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** 5xx answers the CI production stack gives on purpose, with the reason. Everything else is a finding. */
export const ALLOWED_5XX = Object.freeze([
  { method: 'POST', path: /^\/v1\/eulen-modus\/stimme$/, status: 503, reason: 'no speech provider on the CI stack (ADR-0115): the documented "not configured" answer' },
  { method: 'POST', path: /^\/v1\/steuerjahre\/\d{4}\/selbststaendig\/checkout$/, status: 503, reason: 'no Stripe on the CI stack: the documented "payment not configured" answer' },
])

/** A signed-in scan still meets a few 401s (a step-up that wants the password again); a lost session meets hundreds. */
export const MAX_UNAUTHORIZED = 20

const statusOf = (instance) => {
  const match = /^(\d{3})\b/.exec(String(instance.evidence ?? ''))
  return match ? Number(match[1]) : null
}
const pathOf = (uri) => {
  try {
    return new URL(uri).pathname
  } catch {
    return String(uri)
  }
}

/**
 * The status codes of each alert's responses, from zap-api-scan.py's console summary, by plugin id:
 *   WARN-NEW: SQL Injection [40018] x 1
 *   \thttp://localhost:3000/v1/... (429 Too Many Requests)
 * An alert counts only when every one of its `x N` responses is listed (the summary may cut a long list short).
 */
export function consoleStatuses(text) {
  const alerts = new Map()
  let current = null
  for (const line of String(text ?? '').split('\n')) {
    const head = /^(?:FAIL|WARN|INFO|IGNORE)-(?:NEW|INPROG): .* \[(\d+)\] x (\d+) *$/.exec(line)
    if (head) {
      current = { count: Number(head[2]), codes: [] }
      alerts.set(head[1], current)
      continue
    }
    const listed = /^\s+\S+ \((\d{3})[^)]*\) *$/.exec(line)
    if (listed && current) current.codes.push(Number(listed[1]))
    else if (!/^\s/.test(line)) current = null
  }
  return new Map([...alerts].filter(([, alert]) => alert.codes.length === alert.count).map(([id, alert]) => [id, alert.codes]))
}

/** Every recorded response of the alert was the rate limiter's: the scan did not reach the route at all. */
const onlyRateLimited = (alert, statuses) => {
  const codes = statuses.get(String(alert.pluginid))
  return codes !== undefined && codes.length > 0 && codes.every((code) => code === 429)
}

/** The routes of High alerts that only the rate limiter answered: not tested, for the log. */
export function rateLimitedHighAlerts(report, statuses = new Map()) {
  const untested = []
  for (const site of report.site ?? []) {
    for (const alert of site.alerts ?? []) {
      if (String(alert.riskcode) !== '3' || !onlyRateLimited(alert, statuses)) continue
      for (const instance of alert.instances ?? []) {
        untested.push(`${alert.alert} (plugin ${alert.pluginid}) on ${String(instance.method ?? '').toUpperCase()} ${pathOf(instance.uri)}: only 429 answers, not tested`)
      }
    }
  }
  return untested
}

/** The findings of a ZAP JSON report, as readable lines; empty when the scan passes. */
export function zapFindings(report, statuses = new Map()) {
  const findings = []
  let unauthorized = 0
  for (const site of report.site ?? []) {
    for (const alert of site.alerts ?? []) {
      if (String(alert.riskcode) === '3' && !onlyRateLimited(alert, statuses)) findings.push(`High risk: ${alert.alert} (plugin ${alert.pluginid}, ${alert.count ?? alert.instances?.length ?? '?'} instances)`)
      for (const instance of alert.instances ?? []) {
        const status = statusOf(instance)
        const method = String(instance.method ?? '').toUpperCase()
        const path = pathOf(instance.uri)
        if (status !== null && status >= 500) {
          const allowed = ALLOWED_5XX.some((a) => a.method === method && a.path.test(path) && a.status === status)
          if (!allowed) findings.push(`${status} on ${method} ${path}`)
        }
        if (status === 401) {
          unauthorized += 1
          if (method === 'GET' && path === '/v1/profile') findings.push('401 on GET /v1/profile: the scan was not signed in')
        }
      }
    }
  }
  if (unauthorized > MAX_UNAUTHORIZED) findings.push(`${unauthorized} responses were 401 (at most ${MAX_UNAUTHORIZED} for a signed-in scan): the session did not hold`)
  return [...new Set(findings)]
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // stdin: the ZAP JSON report, or `{ report, console }` with zap-api-scan.py's console output beside it.
  const input = JSON.parse(readFileSync(0, 'utf8'))
  const report = typeof input.console === 'string' ? input.report : input
  const statuses = typeof input.console === 'string' ? consoleStatuses(input.console) : new Map()
  const untested = rateLimitedHighAlerts(report, statuses)
  for (const route of untested) console.log(`::warning::ZAP signed-in scan: ${route}`)
  const findings = zapFindings(report, statuses)
  if (findings.length > 0) {
    for (const finding of findings) console.log(`::error::ZAP signed-in scan: ${finding}`)
    process.exit(1)
  }
  console.log(`ZAP signed-in scan: no High alert, no unexplained 5xx, the session held${untested.length > 0 ? `; ${untested.length} rate-limited route(s) not tested (warnings above)` : ''}`)
}
