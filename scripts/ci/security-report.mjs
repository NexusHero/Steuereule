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

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN']

/** The status of one check on the commit. The attempt that finished last decides, so a rerun counts. */
export function checkStatus(runs, name) {
  const attempts = runs.filter((candidate) => candidate.name === name)
  if (attempts.length === 0) return 'not run'
  if (attempts.some((attempt) => attempt.status !== 'completed')) return 'pending'
  const last = [...attempts].sort((a, b) => Date.parse(a.completed_at ?? 0) - Date.parse(b.completed_at ?? 0)).at(-1)
  if (last.conclusion === 'success') return 'passed'
  if (last.conclusion === 'cancelled') return 'cancelled'
  if (last.conclusion === 'skipped' || last.conclusion === 'neutral') return 'skipped'
  return 'failed'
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
    item.check ? { ...item, status: checkStatus(runs, item.check) } : { ...item, status: exists(item.document) ? 'present' : 'missing' },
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
  let total = 0
  for (const result of report.Results ?? []) {
    for (const finding of result.Vulnerabilities ?? []) {
      const bucket = bySeverity[finding.Severity] ?? bySeverity.UNKNOWN
      if (finding.FixedVersion) bucket.fixable += 1
      else bucket.unfixed += 1
      total += 1
    }
  }
  return { total, bySeverity }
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

/** CycloneDX SBOM: format and number of components. */
export function sbomSummary(bom) {
  return { format: `${bom.bomFormat} ${bom.specVersion}`, components: (bom.components ?? []).length }
}

/** The result file of scripts/checks/dependency-audit.mjs. */
export function auditSummary(result) {
  return { blocking: result.blocking.length, accepted: result.accepted, expired: result.expired.length, counts: result.counts }
}

const STATUSES = ['covered', 'partly covered', 'failing', 'not verified', 'documented only', 'partly documented', 'open']

export function buildReport({ catalogue, runs, exists, scans, sha, repo, generatedAt = new Date().toISOString() }) {
  const requirements = catalogue.requirements.map((requirement) => evaluateRequirement(requirement, runs, exists))
  const counts = Object.fromEntries(STATUSES.map((status) => [status, requirements.filter((req) => req.status === status).length]))
  return { source: catalogue.source, sha, repo, generatedAt, requirements, outsidePipeline: catalogue.outsidePipeline, scans, counts: { ...counts, total: requirements.length } }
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
  const collect = (pattern, summarise) => Object.fromEntries(filesMatching(dir, pattern).map(({ name, json }) => [name, summarise(json)]))
  const audit = filesMatching(dir, /^dependency-audit\.json$/)[0]
  return {
    trivy: collect(/^trivy-.*\.json$/, trivySummary),
    zap: collect(/^zap-.*\.json$/, zapSummary),
    sbom: collect(/^sbom-.*\.cdx\.json$/, sbomSummary),
    ...(audit ? { audit: auditSummary(audit.json) } : {}),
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
  const out = argument('out') ?? '.'
  const report = buildReport({
    catalogue,
    runs,
    exists: (file) => existsSync(path.join(root, file)),
    scans: readScans(argument('scans')),
    sha: argument('sha') ?? 'unknown',
    repo: argument('repo') ?? '',
  })
  mkdirSync(out, { recursive: true })
  writeFileSync(path.join(out, 'security-report.json'), `${JSON.stringify(report, null, 2)}\n`)
  writeFileSync(path.join(out, 'security-report.md'), renderMarkdown(report))
  const { counts } = report
  console.log(`security report: ${STATUSES.map((status) => `${counts[status]} ${status}`).join(', ')} (of ${counts.total}).`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
