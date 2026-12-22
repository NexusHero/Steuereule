// The security report of a commit, held against Annex I of the Cyber Resilience Act (scripts/ci/cra-catalogue.json):
//   node scripts/ci/security-report.mjs --runs runs.json [--scans dir] --sha <sha> --repo <owner/name> --out dir
// `runs.json` is the list of check runs of the commit ({ name, status, conclusion, completed_at }). `--scans` is a
// folder with the machine-readable scan results the pipeline uploads (any of them may be missing; the report then
// says so). Writes security-report.md and security-report.json. The functions are pure; only main() reads and writes.
//
// What the report can and cannot say: it shows, per requirement, whether every automated check mapped to it passed
// on this commit, what is only documented, and what is listed as open. It is evidence for a review, not a conformity
// assessment, and it does not decide whether the CRA applies.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { preview } from './cra-policy.mjs'
import { inventory, missingBoms } from './asvs-evidence.mjs'

const CONCLUSIONS = { success: 'passed', cancelled: 'cancelled', skipped: 'skipped', neutral: 'skipped' }
const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN']

/** The status of one check on the commit. The attempt that finished last decides, so a rerun counts. */
export function checkStatus(runs, name) {
  return checkEvidence(runs, name).status
}

function checkEvidence(runs, name) {
  const attempts = runs.filter((candidate) => candidate.name === name)
  if (attempts.length === 0) return { status: 'not run' }
  const pending = attempts.some(attempt => attempt.status !== 'completed')
  const last = pending ? undefined : [...attempts].sort((a, b) =>
    Date.parse(a.completed_at ?? 0) - Date.parse(b.completed_at ?? 0) || a.id - b.id).at(-1)
  const previousFailures = attempts.filter(attempt => attempt.conclusion === 'failure' && attempt !== last)
    .map(attempt => attempt.id).filter(Number.isSafeInteger)
  const history = previousFailures.length ? { previousFailures } : {}
  if (!last) return { status: 'pending', ...history }
  const status = CONCLUSIONS[last.conclusion] ?? 'failed'
  return { status, checkId: last.id, completedAt: last.completed_at, ...history }
}

/**
 * One requirement: the status of each piece of evidence, and of the requirement as a whole.
 *   covered          every mapped check passed, and nothing is listed open
 *   partly covered   at least one mapped check passed, but another did not run or a gap is listed
 *   failing          a mapped check failed
 *   not verified     checks are mapped, but none of them passed or failed on this commit
 *   documented only  no check is mapped; the documents exist and no gap is listed
 *   partly documented  no check is mapped; the documents exist, but a gap is listed
 *   open             no check and no document is mapped, or a cited document is missing
 */
export function evaluateRequirement(requirement, runs, exists) {
  const evidence = requirement.evidence.map((item) =>
    item.check ? { ...item, ...checkEvidence(runs, item.check) } : { ...item, status: exists(item.document) ? 'present' : 'missing' },
  )
  const checks = evidence.filter((item) => item.check)
  const documents = evidence.filter((item) => item.document)
  let status
  if (checks.some((item) => item.status === 'failed')) status = 'failing'
  else if (checks.length > 0) {
    const passed = checks.filter((item) => item.status === 'passed').length
    if (passed === 0) status = 'not verified'
    else if (passed === checks.length && requirement.open.length === 0 && documents.every((item) => item.status === 'present')) status = 'covered'
    else status = 'partly covered'
  } else if (documents.length > 0 && documents.every((item) => item.status === 'present')) status = requirement.open.length === 0 ? 'documented only' : 'partly documented'
  else status = 'open'
  return { ...requirement, evidence, status }
}

/** Trivy JSON: findings by severity, split into those with a fixed version and those without. */
export function trivySummary(report) {
  const bySeverity = Object.fromEntries(SEVERITIES.map((severity) => [severity, { fixable: 0, unfixed: 0 }]))
  const serious = new Map()
  let total = 0
  for (const result of report.Results ?? []) {
    for (const finding of result.Vulnerabilities ?? []) {
      const bucket = bySeverity[finding.Severity] ?? bySeverity.UNKNOWN
      if (finding.FixedVersion) bucket.fixable += 1
      else bucket.unfixed += 1
      total += 1
      if ((finding.Severity === 'CRITICAL' || finding.Severity === 'HIGH') && !serious.has(finding.VulnerabilityID)) {
        serious.set(finding.VulnerabilityID, { id: finding.VulnerabilityID, severity: finding.Severity, fixable: Boolean(finding.FixedVersion) })
      }
    }
  }
  return { total, bySeverity, serious: [...serious.values()] }
}

/** The ids `.trivyignore` accepts. Each group carries its reason as the comment above it (see the test). */
export function acceptedFindings(text) {
  return new Set(text.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#')))
}

/**
 * The gaps of I.2a, from what the images carry: a HIGH or CRITICAL finding that is neither fixed nor accepted with a
 * reason in `.trivyignore` is a known vulnerability nobody has judged yet. Without delivered results nothing is known.
 */
export function imageFindingGaps(scans, accepted) {
  const images = Object.values(scans.trivy ?? {})
  if (images.length === 0) return ['The image scan results were not delivered, so whether the images carry known vulnerabilities is not shown.']
  const open = [...new Map(images.flatMap((image) => image.serious ?? []).filter((finding) => !accepted.has(finding.id)).map((finding) => [finding.id, finding])).values()]
  if (open.length === 0) return []
  // The ids come out of a scan of the pull request's images: only the characters an advisory id has.
  const list = open.map((finding) => `${String(finding.id).replace(/[^A-Za-z0-9._:-]/g, '')} (${finding.severity === 'CRITICAL' ? 'CRITICAL' : 'HIGH'}, ${finding.fixable ? 'fix available' : 'no fix yet'})`).join(', ')
  return [`${open.length} HIGH or CRITICAL findings in the images are neither fixed nor accepted with a reason in .trivyignore: ${list}.`]
}

/** ZAP JSON report: alerts by risk (3 high, 2 medium, 1 low, 0 informational), and the names of the high ones. */
export function zapSummary(report) {
  const alerts = (report.site ?? []).flatMap((site) => site.alerts ?? [])
  const count = (code) => alerts.filter((alert) => String(alert.riskcode) === code).length
  return {
    high: count('3'),
    medium: count('2'),
    low: count('1'),
    informational: count('0'),
    highAlerts: alerts.filter((alert) => String(alert.riskcode) === '3').map((alert) => alert.name),
  }
}

const DAY_MS = 86_400_000
const ALERT_WINDOW_DAYS = 90
const median = (values) => {
  if (values.length === 0) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
const days = (from, to) => Math.round(((Date.parse(to) - Date.parse(from)) / DAY_MS) * 10) / 10

/**
 * Dependabot alerts: how many days an advisory stayed open until it was fixed (alerts fixed within the last 90 days,
 * HIGH and CRITICAL apart from the rest), and the age of every HIGH or CRITICAL alert still open. Which advisory and
 * which package are left out on purpose: in a public repository the report (comment, job summary, artifact) is
 * public, while the alerts are visible to maintainers only, and an open one names a weakness that is not fixed yet.
 */
export function alertSummary(alerts, now = new Date()) {
  const serious = (alert) => ['critical', 'high'].includes(alert.security_advisory?.severity)
  const since = now.getTime() - ALERT_WINDOW_DAYS * DAY_MS
  const fixed = alerts.filter((alert) => alert.state === 'fixed' && alert.fixed_at && Date.parse(alert.fixed_at) >= since)
  const stats = (group) => {
    const values = group.map((alert) => days(alert.created_at, alert.fixed_at))
    return { count: values.length, medianDays: median(values), maxDays: values.length ? Math.max(...values) : undefined }
  }
  const open = alerts.filter((alert) => alert.state === 'open')
  return {
    windowDays: ALERT_WINDOW_DAYS,
    fixed: { serious: stats(fixed.filter(serious)), other: stats(fixed.filter((alert) => !serious(alert))) },
    openSerious: open.filter(serious).map((alert) => ({
      severity: alert.security_advisory.severity,
      ageDays: Math.floor(days(alert.created_at, now.toISOString())),
    })),
    openOther: open.filter((alert) => !serious(alert)).length,
    dismissed: alerts.filter((alert) => alert.state === 'dismissed' || alert.state === 'auto_dismissed').length,
  }
}

/**
 * The gaps of II.2: an advisory of HIGH or CRITICAL severity that is still open, as a count and the oldest age only
 * (see alertSummary). Without the alerts nothing is known.
 */
export function advisoryAgeGaps(scans) {
  if (!scans.alerts) return ['The Dependabot alerts were not delivered, so how long advisories stay open is not shown.']
  const open = scans.alerts.openSerious
  if (open.length === 0) return []
  const oldest = Math.max(...open.map((alert) => Number(alert.ageDays)))
  const what = open.length === 1 ? '1 HIGH or CRITICAL advisory is open' : `${open.length} HIGH or CRITICAL advisories are open`
  return [`${what}, the oldest for ${oldest} days; which ones is visible to maintainers under Security → Dependabot.`]
}

/** The result file of scripts/checks/dependency-audit.mjs. */
export function auditSummary(result) {
  return { blocking: result.blocking.length, accepted: result.accepted, expired: result.expired.length, counts: result.counts }
}

const STATUSES = ['covered', 'partly covered', 'failing', 'not verified', 'documented only', 'partly documented', 'open']

export function buildReport({ catalogue, runs, exists, scans, accepted = new Set(), sha, repo, generatedAt = new Date().toISOString() }) {
  const missing = missingBoms(scans.sbom)
  const fromScans = {
    'image-findings': imageFindingGaps(scans, accepted),
    'advisory-age': advisoryAgeGaps(scans),
    inventories: missing.length ? ['Missing or invalid inventories: ' + missing.join(', ')] : [],
  }
  const requirements = catalogue.requirements.map((requirement) =>
    evaluateRequirement(requirement.openFromScans ? { ...requirement, open: [...requirement.open, ...fromScans[requirement.openFromScans]] } : requirement, runs, exists),
  )
  const asvs = []
  for (const requirement of requirements) {
    for (const item of requirement.evidence) {
      for (const id of item.asvs ?? []) {
        const incomplete = requirement.openFromScans === 'inventories' && missing.length > 0
        asvs.push({
          id: 'v5.0.0-' + id, cra: requirement.id, check: item.check, tests: item.tests, scope: item.what,
          checkId: item.checkId, completedAt: item.completedAt,
          status: incomplete && item.status === 'passed' ? 'missing' : item.status,
        })
      }
    }
  }
  const counts = Object.fromEntries(STATUSES.map((status) => [status, requirements.filter((req) => req.status === status).length]))
  return { release: preview(requirements, scans), source: catalogue.source, asvs, sha, repo, generatedAt, requirements, outsidePipeline: catalogue.outsidePipeline, scans, counts: { ...counts, total: requirements.length } }
}

const ICON = { covered: '✅', 'partly covered': '🟡', failing: '❌', 'not verified': '⏸️', 'documented only': '📄', 'partly documented': '📝', open: '⬜' }
const EVIDENCE_ICON = { passed: '✅', failed: '❌', cancelled: '⏹️', skipped: '⏭️', pending: '⏳', 'not run': '⏸️', present: '📄', missing: '❗' }
const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ')
/** Text from a scan artifact (built from the pull request's code) as inline code: no Markdown, links or mentions. */
const code = (text) => `\`${String(text ?? '').replaceAll('`', "'").replaceAll('\n', ' ')}\``

function evidenceLine(item) {
  const what = item.check ? `${item.check} — ${item.what}` : `${item.document} — ${item.what}`
  const tests = item.tests?.length ? ` (tests: ${item.tests.map((test) => `\`${test}\``).join(', ')})` : ''
  return `- ${EVIDENCE_ICON[item.status]} ${item.status}: ${what}${tests}`
}

function scanLines(scans) {
  const lines = []
  for (const [label, key] of [['Trivy image scan', 'trivy']]) {
    const images = scans[key]
    if (!images || Object.keys(images).length === 0) {
      lines.push(`- ${label}: no results delivered`)
      continue
    }
    for (const [image, summary] of Object.entries(images)) {
      const parts = SEVERITIES.filter((severity) => summary.bySeverity[severity].fixable + summary.bySeverity[severity].unfixed > 0).map(
        (severity) => `${severity} ${summary.bySeverity[severity].fixable} with fix / ${summary.bySeverity[severity].unfixed} without`,
      )
      lines.push(`- ${label} ${code(image)}: ${summary.total} findings${parts.length ? ` — ${parts.join(', ')}` : ''}`)
    }
  }
  if (!scans.audit) lines.push('- Dependency audit: no results delivered')
  else {
    const { counts, blocking, accepted, expired } = scans.audit
    const severity = counts ? Object.entries(counts).map(([name, n]) => `${name} ${n}`).join(', ') : 'counts not delivered'
    lines.push(`- Dependency audit: ${blocking} blocking, ${accepted.length} accepted, ${expired} expired rules (all advisories: ${severity})`)
    for (const rule of accepted) lines.push(`  - accepted until ${code(rule.expires)}: ${code(rule.name)} (${Number(rule.paths)} paths) — ${code(rule.reason)}`)
  }
  if (!scans.zap || Object.keys(scans.zap).length === 0) lines.push('- OWASP ZAP: no results delivered')
  else
    for (const [scan, summary] of Object.entries(scans.zap)) {
      const high = summary.highAlerts.length ? ` (high: ${summary.highAlerts.map(code).join(', ')})` : ''
      lines.push(`- OWASP ZAP ${code(scan)}: high ${summary.high}, medium ${summary.medium}, low ${summary.low}, informational ${summary.informational}${high}`)
    }
  if (!scans.alerts) lines.push('- Dependabot alerts: no results delivered')
  else {
    const { fixed, openSerious, openOther, dismissed, windowDays } = scans.alerts
    const span = (group) => (group.count ? `${group.count} fixed, median ${group.medianDays} days, longest ${group.maxDays} days` : 'none fixed')
    lines.push(`- Dependabot alerts, last ${windowDays} days: HIGH/CRITICAL ${span(fixed.serious)}; others ${span(fixed.other)}. Open: ${openSerious.length} HIGH/CRITICAL, ${openOther} others; ${dismissed} dismissed.`)
  }
  if (!scans.sbom || Object.keys(scans.sbom).length === 0) lines.push('- SBOM: no results delivered')
  else for (const [file, summary] of Object.entries(scans.sbom)) lines.push(`- SBOM ${code(file)}: ${code(summary.format)}, ${Number(summary.components)} components`)
  return lines
}

export function renderMarkdown(report) {
  const { source, counts } = report
  const out = []
  out.push('<!-- security-report -->')
  out.push('## Security report — Cyber Resilience Act, Annex I')
  out.push('')
  out.push(`Commit \`${report.sha.slice(0, 9)}\` · ${report.generatedAt} · [${source.act}](${source.url})`)
  out.push('')
  out.push(
    `> **This is not a conformity assessment.** It shows which Annex I requirements the automated checks of this commit back, which are only documented, and which are open. ${source.scope} The Regulation applies from ${source.applies}; the reporting obligations of Art. 14 apply from ${source.reportingApplies}.`,
  )
  out.push('')
  if (report.snapshot) {
    const { pending, checks, catalogueCommit, collection, run } = report.snapshot
    out.push('**Evidence snapshot** · ' + checks + ' checks received · ' + pending + ' pending · collection ' + code(collection))
    if (catalogueCommit) out.push('Catalogue and documents from ' + code(catalogueCommit) + ' · [report run](https://github.com/' + report.repo + '/actions/runs/' + run + ')')
    out.push('')
  }
  if (report.release) {
    const { blockers, required } = report.release
    const failed = new Set(report.requirements.flatMap(row => row.evidence.flatMap(item => item.previousFailures ?? [])))
    if (failed.size) out.push('**Prior failed jobs requiring signed investigation** — ' + [...failed].join(', '), '')
    out.push('**Production release — blocked pending release verification**', '',
      'Technical blockers in this snapshot — ' + (blockers.join(', ') || 'none'),
      'Required release evidence — ' + required.join(', '),
      'Only the release workflow verifies the signed dossier and main push runs.', '')
  }
  out.push('| Status | Requirements |')
  out.push('| --- | --- |')
  for (const status of STATUSES) out.push(`| ${ICON[status]} ${status} | ${counts[status]} |`)
  out.push('')
  out.push('_covered_: every check mapped to it passed on this commit and no gap is listed. _partly covered_: checks passed, but a gap is listed or a check did not run. _failing_: a mapped check failed. _not verified_: checks are mapped but did not run. _documented only_: no automated check, the cited documents exist. _partly documented_: as before, with a gap listed. _open_: no evidence at all.')
  out.push('')
  out.push('| | Requirement | Status | Automated checks | Open |')
  out.push('| --- | --- | --- | --- | --- |')
  for (const req of report.requirements) {
    const checks = req.evidence.filter((item) => item.check)
    const passed = checks.filter((item) => item.status === 'passed').length
    out.push(`| ${req.id} | ${cell(req.text)} | ${ICON[req.status]} ${req.status} | ${checks.length ? `${passed}/${checks.length} passed` : '—'} | ${req.open.length ? cell(req.open.join(' ')) : '—'} |`)
  }
  out.push('')
  out.push('### [OWASP ASVS 5.0.0](https://github.com/OWASP/ASVS/tree/v5.0.0/5.0/en) — selected evidence', '')
  out.push('Results describe the mapped CI jobs and delivered artifacts only. No ASVS level is asserted. Unlisted controls remain unassessed.', '')
  out.push('| ASVS | CRA Annex I | Evidence | Job result |', '| --- | --- | --- | --- |')
  for (const row of report.asvs) {
    const label = EVIDENCE_ICON[row.status] + ' ' + row.status
    const result = Number.isSafeInteger(row.checkId) ? '[' + label + '](https://github.com/' + report.repo + '/runs/' + row.checkId + ')' : label
    out.push('| ' + [row.id, row.cra, cell(row.scope), result].join(' | ') + ' |')
  }
  out.push('')
  out.push('### Outside the pipeline')
  out.push('')
  out.push('Obligations no check can prove; their state is recorded by hand in `scripts/ci/cra-catalogue.json`.')
  out.push('')
  out.push('| | Obligation | State | Note |')
  out.push('| --- | --- | --- | --- |')
  for (const item of report.outsidePipeline) out.push(`| ${item.id} | ${cell(item.text)} | ${item.status} | ${cell(item.note)} |`)
  out.push('')
  out.push('### Scan results')
  out.push('')
  out.push(...scanLines(report.scans))
  out.push('')
  out.push('### Evidence per requirement')
  out.push('')
  for (const req of report.requirements) {
    out.push(`<details><summary>${req.id} — ${ICON[req.status]} ${req.status}</summary>`)
    out.push('')
    out.push(`${req.part}: ${req.text}`)
    out.push('')
    if (req.evidence.length === 0) out.push('- no evidence mapped')
    for (const item of req.evidence) out.push(evidenceLine(item))
    for (const gap of req.open) out.push(`- ⬜ open: ${gap}`)
    out.push('')
    out.push('</details>')
  }
  out.push('')
  return out.join('\n')
}

// --- Reading the delivered scan results --------------------------------------------------------------------

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

/** Every JSON file below `dir` whose name matches, keyed by its name. */
function filesMatching(dir, pattern) {
  if (!dir || !existsSync(dir)) return []
  return readdirSync(dir, { recursive: true })
    .map(String)
    .filter((file) => pattern.test(path.basename(file)))
    .map((file) => ({ name: path.basename(file), json: readJson(path.join(dir, file)) }))
    .filter((entry) => entry.json !== undefined)
}

export function readScans(dir) {
  // Keep each input independent. A malformed artifact cannot suppress the other evidence.
  const collect = (pattern, summarise) => {
    const results = {}
    for (const { name, json } of filesMatching(dir, pattern)) {
      try {
        const summary = summarise(json)
        if (summary) results[name] = summary
      } catch (error) {
        if (!(error instanceof TypeError)) throw error
        console.warn('Invalid evidence for ' + pattern.source)
      }
    }
    return results
  }
  const audit = collect(/^dependency-audit\.json$/, result =>
    [result?.blocking, result?.accepted, result?.expired].every(Array.isArray) && result.accepted.every(rule => rule?.name)
      ? auditSummary(result) : null)
  const alerts = collect(/^dependabot-alerts\.json$/, result => Array.isArray(result) ? alertSummary(result) : null)
  return {
    alerts: alerts['dependabot-alerts.json'],
    trivy: collect(/^trivy-.*\.json$/, result => Array.isArray(result?.Results) && result.Results.length &&
      result.Results.every(row => row?.Target && (row.Vulnerabilities === undefined ||
        (Array.isArray(row.Vulnerabilities) && row.Vulnerabilities.every(v => v?.VulnerabilityID && SEVERITIES.includes(v.Severity)))))
      ? trivySummary(result) : null),
    zap: collect(/^zap-.*\.json$/, result => Array.isArray(result?.site) && result.site.length &&
      result.site.every(site => Array.isArray(site?.alerts) && site.alerts.every(alert => /^[0-3]$/.test(String(alert?.riskcode))))
      ? zapSummary(result) : null),
    sbom: collect(/^sbom-.*\.cdx\.json$/, inventory),
    audit: audit['dependency-audit.json'],
  }
}

function argument(name) {
  const index = process.argv.indexOf(`--${name}`)
  return index > 0 ? process.argv[index + 1] : undefined
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
  const catalogue = JSON.parse(readFileSync(path.join(root, 'scripts/ci/cra-catalogue.json'), 'utf8'))
  const runs = JSON.parse(readFileSync(argument('runs'), 'utf8'))
  const checks = runs.filter(run => !run.name.startsWith('overview:'))
  const pending = checks.filter(run => run.status !== 'completed').length
  const out = argument('out') ?? '.'
  const report = buildReport({
    catalogue,
    runs,
    exists: (file) => existsSync(path.join(root, file)),
    scans: readScans(argument('scans')),
    accepted: acceptedFindings(readFileSync(path.join(root, '.trivyignore'), 'utf8')),
    sha: argument('sha') ?? 'unknown',
    repo: argument('repo') ?? '',
  })
  report.snapshot = {
    pending, checks: checks.length, catalogueCommit: process.env.GITHUB_SHA ?? null,
    collection: argument('collection') ?? 'local',
    run: process.env.GITHUB_RUN_ID ?? null,
  }
  mkdirSync(out, { recursive: true })
  writeFileSync(path.join(out, 'security-report.json'), `${JSON.stringify(report, null, 2)}\n`)
  writeFileSync(path.join(out, 'security-report.md'), renderMarkdown(report))
  const { counts } = report
  console.log(`security report: ${STATUSES.map((status) => `${counts[status]} ${status}`).join(', ')} (of ${counts.total}).`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
