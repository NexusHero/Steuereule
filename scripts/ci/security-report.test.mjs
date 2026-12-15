// The security report (CRA Annex I): which requirement is covered by passing checks, which only by documents,
// which is open, and what the scans found. Run: node --test scripts/ci/security-report.test.mjs
import { inventory } from './asvs-evidence.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  acceptedFindings,
  alertSummary,
  auditSummary,
  buildReport,
  checkStatus,
  evaluateRequirement,
  renderMarkdown,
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
    serious: [
      { id: 'CVE-1', severity: 'CRITICAL', fixable: true },
      { id: 'CVE-2', severity: 'HIGH', fixable: false },
    ],
  })
})

test('.trivyignore names the accepted findings; every group of ids has its reason above it', () => {
  assert.deepEqual([...acceptedFindings('# why\nCVE-1\nCVE-2\n\n# other reason\nAVD-KSV-0014\n')].sort(), ['AVD-KSV-0014', 'CVE-1', 'CVE-2'])
  const lines = readFileSync(path.join(root, '.trivyignore'), 'utf8').split('\n')
  const unexplained = lines.filter((line, i) => /^\S/.test(line) && !line.startsWith('#') && !/^(#|\S)/.test(lines[i - 1] ?? ''))
  assert.deepEqual(unexplained, [])
})

test('I.2a is covered only when every HIGH or CRITICAL image finding is fixed or accepted with a reason', () => {
  const checks = catalogue.requirements.flatMap((req) => req.evidence.filter((item) => item.check).map((item) => item.check))
  const runs = [...new Set(checks)].map((name) => run(name, 'success'))
  const image = (serious) => ({ trivy: { 'trivy-api.json': { total: serious.length, bySeverity: {}, serious } } })
  const i2a = (scans, accepted = new Set()) => buildReport({ catalogue, runs, exists, scans, accepted, sha: 'abc', repo: 'o/r' }).requirements.find((req) => req.id === 'I.2a')

  assert.equal(i2a(image([])).status, 'covered')
  assert.equal(i2a(image([{ id: 'CVE-9', severity: 'HIGH', fixable: false }]), new Set(['CVE-9'])).status, 'covered')
  const open = i2a(image([{ id: 'CVE-9', severity: 'HIGH', fixable: false }]))
  assert.equal(open.status, 'partly covered')
  assert.match(open.open.join(' '), /CVE-9/)
  // Without delivered results nothing is known about the images, so I.2a cannot be covered.
  assert.equal(i2a({}).status, 'partly covered')
  assert.match(i2a({}).open.join(' '), /not delivered/)
})

test('ZAP results count alerts by risk; the SBOM counts its components; the audit lists what it accepted', () => {
  const zap = { site: [{ alerts: [{ riskcode: '3', name: 'SQLi' }, { riskcode: '1', name: 'Cookie' }, { riskcode: '1', name: 'Header' }, { riskcode: '0', name: 'Info' }] }] }
  assert.deepEqual(zapSummary(zap), { high: 1, medium: 0, low: 2, informational: 1, highAlerts: ['SQLi'] })
  assert.deepEqual(inventory({ bomFormat: 'CycloneDX', specVersion: '1.6', components: ['a', 'b', 'c'].map(name => ({ name, type: 'library' })) }), { format: 'CycloneDX 1.6', components: 3 })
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
  // A requirement with no evidence at all is shown as open; the catalogue itself need not keep such a gap.
  const withOpen = { ...catalogue, requirements: [...catalogue.requirements, { id: 'X.1', part: 'Annex I, Part II', text: 'A requirement without evidence.', evidence: [], open: ['Nothing backs it yet.'] }] }
  const report = buildReport({ catalogue: withOpen, runs, exists, scans: {}, sha: 'abc1234def', repo: 'o/r' })
  const statuses = new Set(report.requirements.map((req) => req.status))
  assert.ok(statuses.has('covered'))
  assert.ok(statuses.has('partly covered'))
  assert.ok(statuses.has('partly documented'))
  assert.ok(statuses.has('open'))
  assert.equal(report.counts.total, withOpen.requirements.length)

  const md = renderMarkdown(report)
  assert.match(md, /not a conformity assessment/i)
  assert.match(md, /2027-12-11/)
  assert.match(md, /2026-09-11/)
  for (const req of withOpen.requirements) assert.ok(md.includes(`| ${req.id} |`), req.id)
  for (const gap of withOpen.requirements.flatMap((req) => req.open)) assert.ok(md.includes(gap), gap)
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

test('only the read-only collector can read Dependabot alerts', () => {
  const workflow = readFileSync(path.join(root, '.github/workflows/security-report.yml'), 'utf8')
  const [report, comment] = workflow.split('\n  comment:\n')
  const permissions = report.split('\n  report:\n')[1].split('\n    permissions:\n')[1].split('\n    env:\n')[0]
  assert.match(permissions, /^      vulnerability-alerts: read$/m)
  assert.doesNotMatch(report, /^ +[\w-]+: write$/m)
  assert.doesNotMatch(comment, /vulnerability-alerts/)
  assert.equal(workflow.match(/vulnerability-alerts:/g)?.length, 1)
})

test('Dependabot alerts give the days from advisory to fix, and every open HIGH or CRITICAL one with its age', () => {
  const now = new Date('2026-12-01T00:00:00Z')
  const alert = (state, severity, created, fixed, ghsa = 'GHSA-x', pkg = 'p') => ({
    state,
    created_at: created,
    fixed_at: fixed,
    security_advisory: { severity, ghsa_id: ghsa },
    dependency: { package: { name: pkg } },
  })
  const summary = alertSummary(
    [
      alert('fixed', 'critical', '2026-11-20T00:00:00Z', '2026-11-21T00:00:00Z'),
      alert('fixed', 'high', '2026-11-01T00:00:00Z', '2026-11-11T00:00:00Z'),
      alert('fixed', 'medium', '2026-11-01T00:00:00Z', '2026-11-03T00:00:00Z'),
      // Fixed before the 90-day window: not counted.
      alert('fixed', 'high', '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z'),
      alert('open', 'critical', '2026-11-28T00:00:00Z', null, 'GHSA-open', 'cross-spawn'),
      alert('open', 'low', '2026-11-01T00:00:00Z', null),
      alert('dismissed', 'high', '2026-11-01T00:00:00Z', null),
    ],
    now,
  )
  assert.deepEqual(summary, {
    windowDays: 90,
    fixed: { serious: { count: 2, medianDays: 5.5, maxDays: 10 }, other: { count: 1, medianDays: 2, maxDays: 2 } },
    // Which advisory and which package stay out: the report is public in a public repository, the alerts are not.
    openSerious: [{ severity: 'critical', ageDays: 3 }],
    openOther: 1,
    dismissed: 1,
  })

  const checks = catalogue.requirements.flatMap((req) => req.evidence.filter((item) => item.check).map((item) => item.check))
  const runs = [...new Set(checks)].map((name) => run(name, 'success'))
  const ii2 = (scans) => buildReport({ catalogue, runs, exists, scans, sha: 'abc', repo: 'o/r' }).requirements.find((req) => req.id === 'II.2')
  const gap = ii2({ alerts: summary }).open.join(' ')
  assert.match(gap, /1 HIGH or CRITICAL advisory is open, the oldest for 3 days/)
  assert.doesNotMatch(JSON.stringify(buildReport({ catalogue, runs, exists, scans: { alerts: summary }, sha: 'abc', repo: 'o/r' })), /GHSA-open|cross-spawn/)
  assert.equal(ii2({ alerts: { ...summary, openSerious: [] } }).status, 'covered')
  assert.match(ii2({}).open.join(' '), /not delivered/)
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
  const groups = JSON.parse(readFileSync(path.join(root, 'e2e/gates.json'), 'utf8')).groups
  const template = 'e2e: gates — ${{ matrix.group }}'
  if (jobNames.has(template)) {
    for (const [group, config] of Object.entries(groups)) {
      if (config.fakeKi && config.stack) jobNames.add('e2e: gates — ' + group)
    }
  }
  const named = catalogue.requirements.flatMap((req) => req.evidence.filter((item) => item.check).map((item) => item.check))
  assert.deepEqual(named.filter((name) => !jobNames.has(name)), [])
})

test('every document and test the catalogue cites exists', () => {
  const paths = catalogue.requirements.flatMap((req) => req.evidence.flatMap((item) => [item.document, ...(item.tests ?? [])]).filter(Boolean))
  assert.deepEqual(paths.filter((p) => !existsSync(path.join(root, p))), [])
})

test('ASVS evidence retains the CRA reference, source test and actual workflow outcome', () => {
  const name = 'security: ASVS policy evidence'
  for (const [runs, expected] of [[[], 'not run'], [[run(name, 'failure')], 'failed'], [[run(name, 'success')], 'passed']]) {
    const report = buildReport({ catalogue, runs, exists, scans: {}, sha: 'abc', repo: 'o/r' })
    const record = report.asvs.find(row => row.id === 'v5.0.0-15.1.1')
    assert.equal(record.cra, 'II.2')
    assert.equal(record.status, expected)
    assert.ok(record.tests.includes('scripts/ci/asvs-evidence.test.mjs'))
    assert.match(renderMarkdown(report), /v5\.0\.0-15\.1\.1/)
    for (const row of report.asvs) {
      assert.match(row.id, /^v5\.0\.0-\d+\.\d+\.\d+$/)
      assert.ok(row.check && row.tests.length)
    }
  }
})

test('a green build without delivered inventories never attests ASVS inventory evidence', () => {
  const name = catalogue.requirements.find(req => req.id === 'II.1').evidence[0].check
  const report = buildReport({ catalogue, runs: [run(name, 'success')], exists, scans: {}, sha: 'abc', repo: 'o/r' })
  assert.equal(report.asvs.find(row => row.id === 'v5.0.0-15.1.2').status, 'missing')
  assert.match(report.requirements.find(req => req.id === 'II.1').open.join(' '), /sbom-web.cdx.json/)
})

test('the CLI emits a partial Markdown and JSON report even when an artifact is unreadable', async t => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { execFileSync } = await import('node:child_process')
  const dir = mkdtempSync(path.join(tmpdir(), 'evidence-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const checks = path.join(dir, 'runs.json')
  writeFileSync(checks, JSON.stringify([
    { name: 'other', status: 'queued' },
    { ...run('security: ASVS policy evidence', 'success'), id: 123 },
  ]))
  writeFileSync(path.join(dir, 'dependency-audit.json'), '{}')
  writeFileSync(path.join(dir, 'sbom-web.cdx.json'), '{')
  execFileSync(process.execPath, [path.join(root, 'scripts/ci/security-report.mjs'), '--runs', checks,
    '--out', dir, '--scans', dir, '--sha', 'abc', '--repo', 'o/r', '--collection', 'incomplete'])
  const md = readFileSync(path.join(dir, 'security-report.md'), 'utf8')
  const report = JSON.parse(readFileSync(path.join(dir, 'security-report.json'), 'utf8'))
  assert.match(md, /1 pending/)
  assert.match(md, /incomplete/)
  assert.match(md, /github.com\/o\/r\/runs\/123/)
  assert.match(md, /Dependency audit: no results delivered/)
  assert.equal(report.snapshot.pending, 1)
  assert.equal(report.counts.total, 22)
  assert.equal(report.asvs.length, 15)
})

test('login evidence ties recovery to the browser job and keeps independent review separate', () => {
  const name = 'e2e: gates — owl-fake-ki'
  for (const [runs, expected] of [[[], 'not run'], [[run(name, 'failure')], 'failed'], [[run(name, 'success')], 'passed']]) {
    const report = buildReport({ catalogue, runs, exists, scans: {}, sha: 'abc', repo: 'o/r' })
    const record = report.asvs.find(row => row.id === 'v5.0.0-6.4.4')
    assert.equal(record.cra, 'I.2d')
    assert.equal(record.status, expected)
    assert.ok(record.tests.includes('e2e/account/passkey-first.mjs'))
    assert.match(renderMarkdown(report), /independent authentication review/i)
  }
})
