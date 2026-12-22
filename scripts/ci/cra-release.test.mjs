import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { buildReport, renderMarkdown } from './security-report.mjs'
import { generateKeyPairSync, sign, createHash } from 'node:crypto'
import { controls } from './security-operations.mjs'
import { verifyRelease, template, userNotice } from './cra-gate.mjs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const catalogue = JSON.parse(readFileSync(new URL('./cra-catalogue.json', import.meta.url)))
const sha = 'a'.repeat(40)
const repo = 'example/product'
const generatedAt = '2027-01-03T08:00:00.000Z'
const snapshot = (runs = [], scans = {}) => buildReport({ catalogue, runs, scans, exists: () => true, repo, sha, generatedAt })

test('every report identifies missing automated and manual evidence without granting release', () => {
  const report = snapshot()
  assert.equal(report.release.decision, 'blocked')
  assert.ok(report.release.blockers.includes('I.2d'))
  assert.ok(report.release.blockers.includes('dependabot'))
  assert.ok(report.release.required.includes('support'))
  assert.ok(report.release.required.includes('external'))
  assert.match(renderMarkdown(report), /Production release.*blocked/)
})


const tag = 'v1.2.3'
const identity = { repo, sha, tag }
const publisher = generateKeyPairSync('ed25519')
const reviewer = generateKeyPairSync('ed25519')
const pem = key => key.publicKey.export({ type: 'spki', format: 'pem' })
const keys = [pem(publisher), pem(reviewer)]
const now = new Date(generatedAt)
const operations = Object.fromEntries(controls.map(([id]) => [id, {
  owner: 'team', reviewer: 'audit', result: 'pass', date: '2027-01-02', reference: 'audit-' + id,
}]))
Object.assign(operations.recovery, {
  rtoMinutes: 45, elapsedMinutes: 42, rpoMinutes: 30, lossMinutes: 5,
  checks: { freshProject: true, pointInTime: true, keys: true, fields: true, receipts: true, deletion: true, application: true, cleanup: true },
})

function completeReport(history = []) {
  const runs = [...new Set(catalogue.requirements.flatMap(r => r.evidence.map(e => e.check).filter(Boolean)))]
    .map((name, id) => ({ id: id + 1, name, status: 'completed', conclusion: 'success', completed_at: generatedAt }))
  return snapshot([...history, ...runs], {
    alerts: { openSerious: [] }, audit: { blocking: 0, expired: 0 },
    sbom: { 'sbom-api.cdx.json': {}, 'sbom-repo.cdx.json': {}, 'sbom-web.cdx.json': {} },
    trivy: { 'trivy-api.json': { serious: [] }, 'trivy-web.json': { serious: [] } },
    zap: { 'zap-api.json': { high: 0 }, 'zap-baseline.json': { high: 0 }, 'zap-api-authenticated.json': { high: 0 } },
  })
}
function signed(data) {
  const bytes = Buffer.from(JSON.stringify(data))
  return { bytes, signatures: [publisher, reviewer].map(key => sign(null, bytes, key.privateKey)) }
}
function approved() {
  const data = template(identity, operations)
  Object.assign(data, {
    scope: 'inside', classification: 'standard', procedure: 'Module A', declaration: 'https://example.test/declaration',
    manufacturer: 'Example GmbH', address: 'Example Street 1', contact: 'help@example.test',
    coordinator: 'EX-CSIRT', website: 'https://example.test', issued: '2027-01-02', expires: '2027-01-05', supportUntil: '2033-01-01', retainUntil: '2038-01-01' })
  const times = { aware: '2026-12-02T00:00:00Z', early: '2026-12-03T00:00:00Z', notification: '2026-12-05T00:00:00Z' }
  data.drills.incident = { ...times, final: '2026-12-31T00:00:00Z' }
  data.drills.vulnerability = { ...times, mitigation: '2026-12-05T00:00:00Z', final: '2026-12-19T00:00:00Z' }
  for (const id of Object.keys(data.records)) data.records[id] = {
    owner: 'product', reviewer: 'independent', reference: 'review-' + id, approved: true,
    digest: createHash('sha256').update('review-' + id).digest('hex'),
    date: '2027-01-01', expires: '2027-02-01',
  }
  return data
}
const verify = (data, overrides = {}) => verifyRelease({ identity, operations, report: completeReport(), now, keys, notice: userNotice(data), ...signed(data), ...overrides })

test('only two distinct trusted signatures on the release dossier authorize the matching version', () => {
  const data = approved()
  assert.equal(verify(data).decision, 'approved')
  for (const changes of [{ tag: 'v1.2.4' }, { repo: 'other/product' }, { sha: 'b'.repeat(40) }]) {
    assert.equal(verify(data, { identity: { ...identity, ...changes } }).decision, 'blocked')
  }
  assert.equal(verify(data, { keys: [keys[0], keys[0]] }).decision, 'blocked')
  assert.equal(verify(data, { bytes: Buffer.from('{}') }).decision, 'blocked')
  assert.equal(verify(data, { signatures: [] }).decision, 'blocked')
})

test('incomplete or stale signed decisions, expired controls and failed recovery cannot be approved', () => {
  for (const change of [
    d => delete d.records['I.2d'],
    d => { d.records.scope.approved = false },
    d => { d.records.risk.reviewer = 'PRODUCT' },
    d => { d.records.instructions.digest = '' },
    d => { d.records.reporting.expires = '2027-01-03' },
    d => { d.records.conformity.date = '2027-02-31' },
    d => { d.issued = '2027-01-04' },
    d => { d.expires = '2027-01-03' },
    d => { d.supportUntil = '2027-01-10' },
    d => { d.retainUntil = '2030-01-01' },
  ]) {
    const data = approved()
    change(data)
    assert.equal(verify(data).decision, 'blocked', String(change))
  }
  assert.equal(verify(approved(), { operations: {} }).decision, 'blocked')
  for (const edit of [o => { o.external.date = '2025-01-01' }, o => { o.recovery.elapsedMinutes = 60 }]) {
    const changed = structuredClone(operations)
    edit(changed)
    const data = approved()
    data.operationsDigest = template(identity, changed).operationsDigest
    assert.equal(verify(data, { operations: changed }).decision, 'blocked')
  }
})

test('signed evidence cannot override missing or failed technical checks and scans', () => {
  for (const edit of [
    r => { r.sha = 'b'.repeat(40) },
    r => { r.requirements.pop() },
    r => { r.requirements[0].evidence[0].status = 'missing' },
    r => { r.requirements.find(row => row.evidence.some(e => e.check)).evidence.find(e => e.check).status = 'pending' },
    r => { delete r.scans.alerts },
    r => { r.scans.audit.expired = 1 },
    r => { r.scans.trivy['trivy-api.json'].serious.push({ id: 'unresolved' }) },
    r => { r.scans.zap['zap-api-authenticated.json'].high = 1 },
    r => { delete r.scans.sbom['sbom-repo.cdx.json'] },
  ]) {
    const report = completeReport()
    edit(report)
    assert.equal(verify(approved(), { report }).decision, 'blocked', String(edit))
  }
})


test('the public release command returns failure and both reports even after evidence collection failed', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cra-report-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const run = spawnSync(process.execPath, ['scripts/ci/cra-release.mjs'], {
    env: { RUNNER_TEMP: dir, GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, GITHUB_REF_NAME: tag }, encoding: 'utf8',
  })
  assert.equal(run.status, 1)
  const report = JSON.parse(readFileSync(join(dir, 'cra/report/cra-release.json')))
  assert.equal(report.decision, 'blocked')
  assert.ok(report.blockers.includes('collection'))
  assert.match(readFileSync(join(dir, 'cra/report/cra-release.md'), 'utf8'), /blocked/)
})

test('release evidence must come from recent main push jobs with recorded IDs', () => {
  for (const change of [{ checkId: null }, { completedAt: '2026-10-10T00:00:00Z' }, { completedAt: 'invalid' }, { completedAt: '2028-01-01T00:00:00Z' }]) {
    const report = completeReport()
    const item = report.requirements.flatMap(row => row.evidence).find(row => row.check)
    Object.assign(item, change)
    assert.equal(verify(approved(), { report }).decision, 'blocked')
  }
})

test('production, signed app builds and OTA require a successful CRA report before deployment', () => {
  const workflow = name => readFileSync(new URL('../../.github/workflows/' + name + '.yml', import.meta.url), 'utf8')
  const job = (name, id) => workflow(name).split('\n  ' + id + ':\n')[1].split(/\n  [a-z-]+:\n/)[0]
  const guard = job('release', 'guard')
  assert.match(guard, /scripts\/ci\/cra-collect.sh/)
  assert.match(guard, /node scripts\/ci\/cra-release.mjs/)
  assert.doesNotMatch(guard, /continue-on-error|allow_older|contents: write|id-token: write/)
  for (const id of ['apps', 'deploy']) assert.match(job('release', id), /needs: guard/)
  for (const [file, id, first] of [
    ['deploy', 'images', 'google-github-actions/auth'], ['deploy', 'deploy', 'google-github-actions/auth'],
    ['release', 'apps', 'secrets.EXPO_TOKEN'], ['release', 'apps-update', 'eas update --channel'],
  ]) {
    const source = job(file, id)
    const check = source.indexOf('uses: ./.github/actions/cra-recheck')
    assert.ok(check >= 0 && check < source.indexOf(first), id)
  }
})

test('the production reader has only read permissions and the lint compatibility rule is exact', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8')
  const permissions = workflow.split('\n  guard:\n')[1].split('    permissions:\n')[1].split('    steps:')[0]
  assert.deepEqual(permissions.trim().split(/\s*\n\s*/), ['contents: read', 'actions: read', 'vulnerability-alerts: read'])
  assert.equal(workflow.match(/vulnerability-alerts:/g)?.length, 1)
  const lint = readFileSync(new URL('../../.github/actionlint.yaml', import.meta.url), 'utf8')
  assert.ok(lint.includes('.github/workflows/release.yml:\n    ignore:\n      - \'^unknown permission scope "vulnerability-alerts"\\.\''))
})

test('the published security notice must match the signed version, manufacturer and support period', () => {
  const data = approved()
  const notice = userNotice(data)
  assert.match(notice, /v1\.2\.3/)
  assert.match(notice, /2033-01-01/)
  assert.match(notice, /Example GmbH/)
  assert.equal(verify(data, { notice: notice.replace('2033', '2032') }).decision, 'blocked')
  assert.equal(verify({ ...data, manufacturer: '' }).decision, 'blocked')
  assert.equal(verify({ ...data, coordinator: '' }).decision, 'blocked')
})

test('both Article 14 exercises must meet the notification and final deadlines', () => {
  const data = approved()
  data.drills.incident.early = '2026-12-03T00:00:01Z'
  assert.ok(verify(data).blockers.includes('incident-deadlines'))
  const late = approved()
  late.drills.vulnerability.final = '2026-12-19T00:00:01Z'
  assert.ok(verify(late).blockers.includes('vulnerability-deadlines'))
  const incomplete = approved()
  delete incomplete.drills.incident.notification
  assert.equal(verify(incomplete).decision, 'blocked')
})


test('empty scanner envelopes cannot count as zero findings in a generated report', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cra-empty-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'runs.json'), '[]')
  writeFileSync(join(dir, 'trivy-api.json'), '{"Results":[]}')
  writeFileSync(join(dir, 'zap-api.json'), '{"site":[]}')
  const run = spawnSync(process.execPath, ['scripts/ci/security-report.mjs', '--runs', join(dir, 'runs.json'), '--scans', dir, '--out', dir])
  assert.equal(run.status, 0)
  const report = JSON.parse(readFileSync(join(dir, 'security-report.json')))
  assert.ok(report.release.blockers.includes('trivy-api.json'))
  assert.ok(report.release.blockers.includes('zap-api.json'))
})


test('a complete isolated release passes, a replay from a different run or workflow fails', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cra-signed-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const sub of ['cra', 'cra/report', 'cra/scans', 'ci', 'release']) mkdirSync(join(dir, sub))
  for (const file of ['cra-release.mjs', 'cra-incident.mjs', 'cra-gate.mjs', 'cra-policy.mjs', 'security-operations.mjs',
    'security-report.mjs', 'asvs-evidence.mjs', 'cra-catalogue.json', 'cra-user-information.md', '../release/guard.mjs']) {
    copyFileSync(new URL(file, import.meta.url), join(dir, 'ci', file))
  }
  const time = new Date()
  const day = offset => new Date(time.getTime() + offset * 86400000).toISOString().slice(0, 10)
  const records = structuredClone(operations)
  for (const row of Object.values(records)) row.date = day(-1)
  const data = approved()
  Object.assign(data, { issued: day(0), expires: day(3), supportUntil: day(2200), retainUntil: day(4000),
    operationsDigest: template(identity, records).operationsDigest })
  for (const row of Object.values(data.records)) Object.assign(row, { date: day(-1), expires: day(2) })
  for (const drill of Object.values(data.drills)) {
    Object.assign(drill, { aware: day(-5) + 'T00:00:00Z', early: day(-5) + 'T01:00:00Z',
      notification: day(-4) + 'T00:00:00Z', final: day(-1) + 'T00:00:00Z' })
    if (drill.mitigation) drill.mitigation = day(-3) + 'T00:00:00Z'
  }
  const put = (file, value) => writeFileSync(join(dir, file), JSON.stringify(value))
  put('ci/security-evidence.json', records)
  const { bytes, signatures } = signed(data)
  writeFileSync(join(dir, 'cra/report/cra-approval.json'), bytes)
  writeFileSync(join(dir, 'cra/report/cra-user-information.md'), userNotice(data))
  writeFileSync(join(dir, 'cra/report/cra-release.sig'), signatures[0])
  writeFileSync(join(dir, 'cra/report/cra-independent.sig'), signatures[1])
  for (const name of ['repo', 'api', 'web']) put('cra/scans/sbom-' + name + '.cdx.json', {
    bomFormat: 'CycloneDX', specVersion: '1.6', components: [{ type: 'library', name: 'sample' }],
  })
  for (const name of ['api', 'web']) put('cra/scans/trivy-' + name + '.json', { Results: [{ Target: name }] })
  for (const name of ['baseline', 'api', 'api-authenticated']) put('cra/scans/zap-' + name + '.json', { site: [{ alerts: [] }] })
  put('cra/scans/dependabot-alerts.json', [])
  put('cra/scans/dependency-audit.json', { blocking: [], accepted: [], expired: [] })
  const jobs = [...new Set(catalogue.requirements.flatMap(r => r.evidence.map(e => e.check).filter(Boolean)))]
    .map((name, id) => ({ id: id + 1, name, status: 'completed', conclusion: 'success', completed_at: time.toISOString() }))
  put('cra/inputs.json', { complete: true, sha, repo, jobs })
  const launch = (args, env) => spawnSync(process.execPath, [join(dir, 'ci/cra-release.mjs'), ...args], {
    encoding: 'utf8', env: { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, GITHUB_REF_NAME: tag, GITHUB_RUN_ID: '19', RUNNER_TEMP: dir,
      GITHUB_WORKFLOW_REF: repo + '/.github/workflows/release.yml@refs/tags/' + tag,
      CRA_RELEASE_PUBLIC_KEY: keys[0], CRA_INDEPENDENT_PUBLIC_KEY: keys[1], ...env },
  })
  const result = launch([])
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(launch(['--recheck']).status, 0)
  assert.equal(launch(['--recheck'], { GITHUB_RUN_ID: '20' }).status, 1)
  assert.equal(launch(['--recheck'], { GITHUB_WORKFLOW_REF: 'another-workflow' }).status, 1)
})

test('in-scope products require a declaration, a classification and the assessment route', () => {
  const data = approved()
  for (const key of ['scope', 'classification', 'procedure', 'declaration']) {
    assert.equal(verify({ ...data, [key]: '' }).decision, 'blocked', key)
  }
  assert.ok(userNotice(data).includes(data.declaration))
  const outside = { ...data, scope: 'outside', classification: '', procedure: '', declaration: '' }
  assert.equal(verify(outside).decision, 'blocked')
  outside.scopeReason = 'Independent scope analysis and documented distribution decision.'
  assert.equal(verify(outside).decision, 'approved')
  delete outside.records.conformity
  assert.equal(verify(outside).decision, 'blocked')
})

test('the public release keeps a versioned decision independently of expiring CI artifacts', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8')
  const archive = workflow.split('\n  sbom:\n')[1].split('\n  apps:\n')[0]
  assert.match(archive, /cra-release-\$\{\{ github.run_attempt \}\}/)
  assert.match(archive, /gh release upload "\$TAG" "\$receipt"/)
  assert.doesNotMatch(archive, /"\$receipt".*--clobber/)
})

test('the release command accepts data on stdin and refuses input or output paths', () => {
  const script = 'scripts/ci/cra-release.mjs'
  const result = spawnSync(process.execPath, [script, '--notice'], { input: JSON.stringify(approved()), encoding: 'utf8' })
  assert.equal(result.status, 0)
  assert.equal(result.stdout, userNotice(approved()))
  assert.equal(spawnSync(process.execPath, [script, '--notice', 'untrusted.json']).status, 1)
  assert.equal(spawnSync(process.execPath, [script, 'arbitrary-path']).status, 1)
  assert.equal(spawnSync('bash', ['scripts/ci/cra-collect.sh', 'untrusted'], { env: { PATH: process.env.PATH }, encoding: 'utf8' }).status, 2)
})

test('a later green scan retains the failed attempt and requires its own signed investigation', () => {
  const name = 'e2e: OWASP ZAP DAST signed in (real Docker build)'
  const report = completeReport([{ id: 501, name, status: 'completed', conclusion: 'failure', completed_at: '2027-01-03T07:00:00Z' }])
  const item = report.requirements.flatMap(row => row.evidence).find(e => e.check === name)
  assert.deepEqual(item.previousFailures, [501])
  assert.match(renderMarkdown({ ...report, scans: {} }), /501/)
  const data = approved()
  assert.ok(verify(data, { report }).blockers.includes('retest-501'))
  data.retests['501'] = { ...data.records.risk, passedJob: item.checkId, date: '2027-01-03' }
  data.issued = '2027-01-03'
  assert.equal(verify(data, { report }).decision, 'approved')
  data.retests['501'].passedJob = 0
  assert.equal(verify(data, { report }).decision, 'blocked')
})

test('a pending rerun keeps the preceding failure visible in the report', () => {
  const name = 'e2e: OWASP ZAP DAST signed in (real Docker build)'
  const report = snapshot([{ id: 501, name, status: 'completed', conclusion: 'failure' }, { id: 502, name, status: 'in_progress' }])
  assert.match(renderMarkdown(report), /Prior failed jobs requiring signed investigation.*501/)
})

test('the collector selects the newest main push with or without a workflow ref suffix', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cra-runs-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // Only the GitHub CLI is simulated. The collector performs its real selection and writes the release inputs.
  writeFileSync(join(dir, 'gh'), `#!/usr/bin/env bash
case "$*" in
  *"/actions/runs?"*) cat "$RUNNER_TEMP/runs" ;;
  *"/jobs?"*) id=$(basename "$(dirname "$2")")
    printf '{"id":1,"run_id":%s,"head_sha":"%s"}\\n' "$id" "$GITHUB_SHA" ;;
  *"/dependabot/alerts?"*) echo '[]' ;;
  "run download "*) exit 0 ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 })
  const runs = ['ci', 'quality', 'security', 'codeql', 'load'].map((name, i) => ({
    id: i + 1, repo, path: '.github/workflows/' + name + '.yml', head_branch: 'main', head_sha: sha,
    event: 'push', status: 'completed', conclusion: 'success',
  }))
  const collect = latest => {
    writeFileSync(join(dir, 'runs'), [...runs, latest].map(row => JSON.stringify(row)).join('\n'))
    return spawnSync('bash', ['scripts/ci/cra-collect.sh'], {
      env: { PATH: dir + ':' + process.env.PATH, RUNNER_TEMP: dir, GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, GH_API_ATTEMPTS: '1' },
      encoding: 'utf8',
    })
  }
  const latest = { ...runs[0], id: 9, path: runs[0].path + '@main' }
  const result = collect(latest)
  assert.equal(result.status, 0, result.stderr)
  const inputs = JSON.parse(readFileSync(join(dir, 'cra/inputs.json')))
  assert.deepEqual(inputs.runs.map(run => run.id).sort((a, b) => a - b), [2, 3, 4, 5, 9])
  for (const change of [{ path: runs[0].path + '@feature' }, { conclusion: 'failure' }, { head_sha: 'b'.repeat(40) }, { head_branch: 'test' }, { event: 'pull_request' }, { repo: 'other/product' }]) {
    assert.notEqual(collect({ ...latest, ...change }).status, 0)
  }
})
