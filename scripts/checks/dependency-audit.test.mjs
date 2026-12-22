import assert from 'node:assert/strict'
import test from 'node:test'
import { AUDIT_ARGS, evaluate } from './dependency-audit.mjs'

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
    return {
      advisories: { 1: advisory('high', isolated ? '.>eas-cli>plist' : 'apps__api>plist') },
      metadata: { vulnerabilities: { high: 1, moderate: isolated ? 1 : 0 } },
    }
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
    : { advisories: {}, metadata: { vulnerabilities: {} } }), /tools\/eas-cli/)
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
