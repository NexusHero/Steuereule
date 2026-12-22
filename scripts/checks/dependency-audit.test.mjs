import assert from 'node:assert/strict'
import test from 'node:test'
import { AUDIT_ARGS, evaluate } from './dependency-audit.mjs'

const counts = { info: 0, low: 0, moderate: 0, high: 0, critical: 0 }
const audit = (advisories = {}, totals = {}) => ({ advisories, metadata: { vulnerabilities: { ...counts, ...totals } } })
const advisory = (severity, ...paths) => ({
  github_advisory_id: 'GHSA-test',
  module_name: 'pkg',
  severity,
  patched_versions: '>=2',
  findings: [{ paths }],
})
const rule = (expires) => [{ name: 'tooling', pattern: /^apps__mobile-web>expo>@expo\//, reason: 'x', expires }]

test('a high advisory in the API blocks', () => {
  const { blocking } = evaluate({ advisories: { 1: advisory('high', 'apps__api>nodemailer') } }, '2026-11-24', rule('2027-01-01'))
  assert.equal(blocking.length, 1)
})

test('moderate advisories do not block', () => {
  const { blocking } = evaluate({ advisories: { 1: advisory('moderate', 'apps__api>nodemailer') } }, '2026-11-24', rule('2027-01-01'))
  assert.equal(blocking.length, 0)
})

test('an advisory found only on allowlisted paths is accepted', () => {
  const { blocking, accepted } = evaluate({ advisories: { 1: advisory('critical', 'apps__mobile-web>expo>@expo/cli>x') } }, '2026-11-24', rule('2027-01-01'))
  assert.equal(blocking.length, 0)
  assert.equal(accepted.get('tooling'), 1)
})

test('one non-allowlisted path is enough to block', () => {
  const report = { advisories: { 1: advisory('high', 'apps__mobile-web>expo>@expo/cli>x', 'apps__api>x') } }
  assert.equal(evaluate(report, '2026-11-24', rule('2027-01-01')).blocking.length, 1)
})

test('an expired rule blocks again and is reported', () => {
  const report = { advisories: { 1: advisory('high', 'apps__mobile-web>expo>@expo/cli>x') } }
  const result = evaluate(report, '2027-03-01', rule('2027-01-01'))
  assert.equal(result.blocking.length, 1)
  assert.equal(result.expired.length, 1)
})

test('development dependencies are audited too', () => {
  assert.ok(!AUDIT_ARGS.includes('--prod') && !AUDIT_ARGS.includes('-P'))
})

test('the isolated release lockfile is audited even when the workspace has the same advisory ID', async () => {
  const { auditLockfiles, resultRecord } = await import('./dependency-audit.mjs')
  const calls = []
  const report = auditLockfiles(args => {
    calls.push(args)
    const isolated = args.includes('--ignore-workspace')
    const items = { 1: advisory('high', isolated ? '.>eas-cli>plist' : 'apps__api>plist') }
    if (isolated) items[2] = advisory('moderate', '.>eas-cli>semver')
    return audit(items, { high: 1, moderate: isolated ? 1 : 0 })
  })
  assert.deepEqual(calls, [AUDIT_ARGS, ['--dir', 'tools/eas-cli', '--ignore-workspace', ...AUDIT_ARGS]])
  const result = resultRecord(evaluate(report), report)
  assert.deepEqual(result.blocking.map(item => item.path), ['apps__api>plist', 'tools/eas-cli>eas-cli>plist'])
  assert.equal(result.counts.high, 2)
  assert.equal(result.counts.moderate, 1)
})

test('a registry error on the second lockfile cannot produce a clean audit', async () => {
  const { auditLockfiles } = await import('./dependency-audit.mjs')
  assert.throws(() => auditLockfiles(args => args.includes('--ignore-workspace')
    ? { error: { code: 'ERR_NETWORK' } }
    : audit()), /tools\/eas-cli/)
})

test('the result record names what blocked, what was accepted until when and why, and counts every advisory', async () => {
  const { resultRecord } = await import('./dependency-audit.mjs')
  const allowlist = rule('2027-01-01')
  const report = {
    advisories: { 1: advisory('critical', 'apps__mobile-web>expo>@expo/cli>x', 'apps__mobile-web>expo>@expo/cli>y') },
    metadata: { vulnerabilities: { info: 0, low: 2, moderate: 1, high: 0, critical: 1 } },
  }
  const record = resultRecord(evaluate(report, '2026-11-24', allowlist), report, allowlist)
  assert.deepEqual(record, {
    blocking: [],
    accepted: [{ name: 'tooling', paths: 2, expires: '2027-01-01', reason: 'x' }],
    expired: [],
    counts: { critical: 1, high: 0, moderate: 1, low: 2, info: 0 },
  })
  // An expired rule is reported with its date, not as an accepted one.
  const later = resultRecord(evaluate({ advisories: {} }, '2027-02-01', allowlist), { advisories: {} }, allowlist)
  assert.deepEqual(later.expired, [{ name: 'tooling', expires: '2027-01-01' }])
  assert.equal(later.counts, null)
})

test('a count without complete findings and paths cannot pass either audit', async () => {
  const { auditLockfiles } = await import('./dependency-audit.mjs')
  const high = advisory('high', '.>eas-cli>plist')
  assert.throws(() => evaluate(audit({ 1: advisory('high') }, { high: 1 })), /Incomplete dependency paths/)
  for (const bad of [
    audit({}, { high: 1 }), audit({}, { low: -1 }), audit({}, { high: '0' }),
    audit({ 1: high }, { high: 2 }), audit({ 1: high }), audit({ 1: advisory('critical') }, { critical: 1 }),
    audit({ 1: advisory('critical', ' ') }, { critical: 1 }), audit({ 1: { ...high, findings: [] } }, { high: 1 }),
    audit({ 1: advisory('unknown', 'x') }), { advisories: {}, metadata: { vulnerabilities: {} } },
  ]) {
    assert.throws(() => auditLockfiles(() => bad), /Invalid dependency audit for \./)
    assert.throws(() => auditLockfiles(args => args.includes('--ignore-workspace') ? bad : audit()), /tools\/eas-cli/)
  }
})

test('pnpm counts affected versions, not advisory IDs or individual dependency paths', async () => {
  const { auditLockfiles } = await import('./dependency-audit.mjs')
  const item = advisory('moderate', '.>a>semver', '.>b>semver')
  item.findings.push({ paths: ['.>c>semver'] })
  const report = auditLockfiles(args => args.includes('--ignore-workspace') ? audit({ 1: item }, { moderate: 2 }) : audit())
  assert.equal(report.metadata.vulnerabilities.moderate, 2)
  assert.equal(evaluate(report).blocking.length, 0)
})

test('only normal pnpm exits consistent with the parsed result are usable', async () => {
  const { parseAudit } = await import('./dependency-audit.mjs')
  const clean = { status: 0, stdout: JSON.stringify(audit()) }
  const flagged = audit({ 1: advisory('high', 'pkg') }, { high: 1 })
  assert.deepEqual(parseAudit(clean), audit())
  assert.deepEqual(parseAudit({ status: 1, stdout: JSON.stringify(flagged) }), flagged)
  for (const failure of [
    { status: 1 }, { status: 2 }, { status: null, signal: 'SIGTERM' }, { error: new Error('maxBuffer') },
    { stdout: 'malformed' }, { stdout: JSON.stringify(flagged) }, { stdout: '{"error":"network"}' },
  ]) assert.throws(() => parseAudit({ ...clean, ...failure }))
})

test('invalid severity types cannot bypass the blocking set', async () => {
  const { auditLockfiles } = await import('./dependency-audit.mjs')
  const bad = audit({ 1: advisory(['high'], 'pkg') }, { high: 1 })
  assert.throws(() => auditLockfiles(() => bad), /Invalid dependency audit/)
})

test('pnpm can count info without returning advisory details at its default low threshold', async () => {
  const { auditLockfiles } = await import('./dependency-audit.mjs')
  const report = auditLockfiles(args => args.includes('--ignore-workspace') ? audit({}, { info: 1 }) : audit())
  assert.equal(report.metadata.vulnerabilities.info, 1)
  assert.deepEqual(evaluate(report).blocking, [])
  for (const info of [-1, 0.1, '1', null]) assert.throws(() => auditLockfiles(() => audit({}, { info })))
})

test('a process failure identifies the affected lockfile', async () => {
  const { auditLockfiles } = await import('./dependency-audit.mjs')
  assert.throws(() => auditLockfiles(args => {
    if (args.includes('--ignore-workspace')) throw new Error('incomplete response')
    return audit()
  }), /tools\/eas-cli/)
})
