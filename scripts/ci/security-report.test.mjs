// The security report (CRA Annex I): which requirement is covered by passing checks, which only by documents,
// which is open, and what the scans found. Run: node --test scripts/ci/security-report.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  auditSummary,
  buildReport,
  checkStatus,
  evaluateRequirement,
  renderMarkdown,
  sbomSummary,
  trivySummary,
  zapSummary,
} from './security-report.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const catalogue = JSON.parse(readFileSync(path.join(root, 'scripts/ci/cra-catalogue.json'), 'utf8'))
const exists = () => true

const run = (name, conclusion, completedAt = '2026-12-01T10:00:00Z') => ({ name, status: 'completed', conclusion, completed_at: completedAt })

test('a check is passed, failed, cancelled, skipped, pending or not run, and a rerun decides', () => {
  assert.equal(checkStatus([run('a', 'success')], 'a'), 'passed')
  assert.equal(checkStatus([run('a', 'failure')], 'a'), 'failed')
  assert.equal(checkStatus([run('a', 'timed_out')], 'a'), 'failed')
  assert.equal(checkStatus([run('a', 'cancelled')], 'a'), 'cancelled')
  assert.equal(checkStatus([run('a', 'skipped')], 'a'), 'skipped')
  assert.equal(checkStatus([{ name: 'a', status: 'in_progress', conclusion: null }], 'a'), 'pending')
  assert.equal(checkStatus([], 'a'), 'not run')
  // The attempt that finished last counts: a failure fixed by a rerun is passed, a pass followed by a failure is not.
  assert.equal(checkStatus([run('a', 'failure', '2026-12-01T10:00:00Z'), run('a', 'success', '2026-12-01T11:00:00Z')], 'a'), 'passed')
  assert.equal(checkStatus([run('a', 'success', '2026-12-01T11:00:00Z'), run('a', 'failure', '2026-12-01T12:00:00Z')], 'a'), 'failed')
})

test('a requirement is covered only when every mapped check passed and nothing is listed open', () => {
  const req = { id: 'x', text: 't', evidence: [{ check: 'a', what: 'w' }, { check: 'b', what: 'w' }], open: [] }
  assert.equal(evaluateRequirement(req, [run('a', 'success'), run('b', 'success')], exists).status, 'covered')
  assert.equal(evaluateRequirement({ ...req, open: ['gap'] }, [run('a', 'success'), run('b', 'success')], exists).status, 'partly covered')
  assert.equal(evaluateRequirement(req, [run('a', 'success')], exists).status, 'partly covered')
  assert.equal(evaluateRequirement(req, [run('a', 'success'), run('b', 'failure')], exists).status, 'failing')
  assert.equal(evaluateRequirement(req, [run('a', 'cancelled')], exists).status, 'not verified')
})

test('a requirement without checks is documented only, partly documented when a gap is listed, open without evidence', () => {
  const doc = { id: 'x', text: 't', evidence: [{ document: 'SECURITY.md', what: 'w' }], open: [] }
  assert.equal(evaluateRequirement(doc, [], exists).status, 'documented only')
  assert.equal(evaluateRequirement({ ...doc, open: ['gap'] }, [], exists).status, 'partly documented')
  assert.equal(evaluateRequirement({ id: 'x', text: 't', evidence: [], open: ['Not assessed.'] }, [], exists).status, 'open')
  // A document that is not there is no evidence.
  const missing = evaluateRequirement(doc, [], () => false)
  assert.equal(missing.status, 'open')
  assert.equal(missing.evidence[0].status, 'missing')
})

test('Trivy results count findings by severity, apart from those without a fix', () => {
  const report = {
    Results: [
      { Target: 'img', Vulnerabilities: [
        { VulnerabilityID: 'CVE-1', Severity: 'CRITICAL', FixedVersion: '1.2' },
        { VulnerabilityID: 'CVE-2', Severity: 'HIGH', FixedVersion: '' },
        { VulnerabilityID: 'CVE-3', Severity: 'LOW' },
      ] },
      { Target: 'other' },
    ],
  }
  assert.deepEqual(trivySummary(report), {
    total: 3,
    bySeverity: { CRITICAL: { fixable: 1, unfixed: 0 }, HIGH: { fixable: 0, unfixed: 1 }, MEDIUM: { fixable: 0, unfixed: 0 }, LOW: { fixable: 0, unfixed: 1 }, UNKNOWN: { fixable: 0, unfixed: 0 } },
  })
})

test('ZAP results count alerts by risk; the SBOM counts its components; the audit lists what it accepted', () => {
  const zap = { site: [{ alerts: [{ riskcode: '3', name: 'SQLi' }, { riskcode: '1', name: 'Cookie' }, { riskcode: '1', name: 'Header' }, { riskcode: '0', name: 'Info' }] }] }
  assert.deepEqual(zapSummary(zap), { high: 1, medium: 0, low: 2, informational: 1, highAlerts: ['SQLi'] })
  assert.deepEqual(sbomSummary({ bomFormat: 'CycloneDX', specVersion: '1.6', components: [{}, {}, {}] }), { format: 'CycloneDX 1.6', components: 3 })
  const audit = {
    blocking: [],
    accepted: [{ name: 'rule', paths: 2, expires: '2027-01-31', reason: 'dev only' }],
    expired: [],
    counts: { critical: 0, high: 1, moderate: 3, low: 0, info: 0 },
  }
  assert.deepEqual(auditSummary(audit), {
    blocking: 0,
    accepted: [{ name: 'rule', paths: 2, expires: '2027-01-31', reason: 'dev only' }],
    expired: 0,
    counts: { critical: 0, high: 1, moderate: 3, low: 0, info: 0 },
  })
})

test('the report states what is covered, what is only documented, what is open, and that it is no conformity statement', () => {
  const checks = catalogue.requirements.flatMap((req) => req.evidence.filter((item) => item.check).map((item) => item.check))
  const runs = [...new Set(checks)].map((name) => run(name, 'success'))
  const report = buildReport({ catalogue, runs, exists, scans: {}, sha: 'abc1234def', repo: 'o/r' })
  const statuses = new Set(report.requirements.map((req) => req.status))
  assert.ok(statuses.has('covered'))
  assert.ok(statuses.has('partly covered'))
  assert.ok(statuses.has('partly documented'))
  assert.ok(statuses.has('open'))
  assert.equal(report.counts.total, catalogue.requirements.length)

  const md = renderMarkdown(report)
  assert.match(md, /not a conformity assessment/i)
  assert.match(md, /2027-12-11/)
  assert.match(md, /2026-09-11/)
  for (const req of catalogue.requirements) assert.ok(md.includes(`| ${req.id} |`), req.id)
  for (const gap of catalogue.requirements.flatMap((req) => req.open)) assert.ok(md.includes(gap), gap)
  for (const item of catalogue.outsidePipeline) assert.ok(md.includes(item.id), item.id)
  // A scan whose results were not delivered says so; it is never shown as clean.
  assert.match(md, /Trivy image scan: no results delivered/)
})

test('text from the scan artifacts cannot inject Markdown, links or mentions into the comment', () => {
  const scans = {
    zap: { 'zap-api.json': { high: 1, medium: 0, low: 0, informational: 0, highAlerts: ['[x](https://evil.test) @someone `y`'] } },
    audit: { blocking: 0, accepted: [{ name: '@team', paths: 1, expires: '2027-01-01', reason: '<img src=x>' }], expired: 0, counts: null },
  }
  const md = renderMarkdown(buildReport({ catalogue, runs: [], exists, scans, sha: 'abc', repo: 'o/r' }))
  assert.ok(md.includes("`[x](https://evil.test) @someone 'y'`"))
  assert.ok(md.includes('`@team`'))
  assert.ok(md.includes('`<img src=x>`'))
  // Every occurrence of the injected text is the one inside the code span.
  assert.equal(md.split('@someone').length - 1, 1)
})

test('a failed check turns its requirements red, and the headline counts them', () => {
  const runs = [run('security: dependency audit (all deps)', 'failure')]
  const report = buildReport({ catalogue, runs, exists, scans: {}, sha: 'abc', repo: 'o/r' })
  const failing = report.requirements.filter((req) => req.status === 'failing').map((req) => req.id)
  assert.deepEqual(failing.sort(), ['I.2a', 'II.2'])
  assert.equal(report.counts.failing, 2)
  assert.match(renderMarkdown(report), /❌ failing \| 2/)
})

// --- The catalogue itself ---------------------------------------------------------------------------------

test('the catalogue lists every point of Annex I, Part I (1, 2(a)–(m)) and Part II (1)–(8), each once', () => {
  const expected = ['I.1', ...'abcdefghijklm'.split('').map((letter) => `I.2${letter}`), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `II.${n}`)]
  assert.deepEqual(catalogue.requirements.map((req) => req.id), expected)
})

test('every check the catalogue names is a job of a workflow, so a renamed job cannot leave a requirement unproven', () => {
  const workflows = readdirSync(path.join(root, '.github/workflows')).filter((file) => file.endsWith('.yml'))
  const jobNames = new Set(
    workflows.flatMap((file) =>
      [...readFileSync(path.join(root, '.github/workflows', file), 'utf8').matchAll(/^ {4}name: '?(.+?)'?$/gm)].map((m) => m[1]),
    ),
  )
  const named = catalogue.requirements.flatMap((req) => req.evidence.filter((item) => item.check).map((item) => item.check))
  assert.deepEqual(named.filter((name) => !jobNames.has(name)), [])
})

test('every document and test the catalogue cites exists', () => {
  const paths = catalogue.requirements.flatMap((req) => req.evidence.flatMap((item) => [item.document, ...(item.tests ?? [])]).filter(Boolean))
  assert.deepEqual(paths.filter((p) => !existsSync(path.join(root, p))), [])
})
