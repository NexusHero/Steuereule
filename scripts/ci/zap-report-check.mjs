// The verdict on the signed-in ZAP scan (scripts/ci/zap-dast-authenticated.sh). zap-api-scan.py runs with -I, so its
// own exit code ignores warnings; this script reads ZAP's JSON report and fails the job when
//   - any alert is High risk (riskcode 3),
//   - any response was a 5xx that is not in ALLOWED_5XX with its reason,
//   - the report shows the scan was not signed in: more than MAX_UNAUTHORIZED responses were 401, or a 401 came from
//     GET /v1/profile, which every signed-in request may read.
// Usage: node scripts/ci/zap-report-check.mjs < zap-api-authenticated.json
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

/** The findings of a ZAP JSON report, as readable lines; empty when the scan passes. */
export function zapFindings(report) {
  const findings = []
  let unauthorized = 0
  for (const site of report.site ?? []) {
    for (const alert of site.alerts ?? []) {
      if (String(alert.riskcode) === '3') findings.push(`High risk: ${alert.alert} (plugin ${alert.pluginid}, ${alert.count ?? alert.instances?.length ?? '?'} instances)`)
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
  const findings = zapFindings(JSON.parse(readFileSync(0, 'utf8')))
  if (findings.length > 0) {
    for (const finding of findings) console.log(`::error::ZAP signed-in scan: ${finding}`)
    process.exit(1)
  }
  console.log('ZAP signed-in scan: no High alert, no unexplained 5xx, the session held')
}
