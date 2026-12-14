import { test } from 'node:test'
import assert from 'node:assert/strict'
import { controls, assess, dashboard, actions } from './security-operations.mjs'

const today = '2026-12-13'
const record = { date: today, reference: 'OPS-42', owner: 'operator', reviewer: 'reviewer', result: 'pass' }

test('all measures remain visible with no evidence, failed reviews or expired records', () => {
  assert.equal(controls.length, 22)
  assert.equal(assess({}, today).length, 22)
  assert.ok(assess({}, today).every(row => row.status === 'missing'))
  assert.match(dashboard(assess({ access: record }, today)), /2027-03-13/)
  assert.equal(assess({ access: record }, '2027-03-13').find(r => r.id === 'access').status, 'expired')
  assert.match(dashboard(assess({ access: { ...record, result: 'fail' } }, today)), /failed/)
})

test('rejects unknown, future, impossible, self-reviewed or incomplete records', () => {
  assert.throws(() => assess({ unknown: record }, today))
  for (const change of [{ date: '2026-02-29' }, { date: '2027-01-01' }, { reviewer: 'Operator' }, { reference: '' }, { result: 'ok' }]) {
    assert.throws(() => assess({ access: { ...record, ...change } }, today))
  }
})

test('recovery requires measured objectives and successful component checks', () => {
  assert.throws(() => assess({ recovery: record }, today))
  const recovery = { ...record, rtoMinutes: 45, elapsedMinutes: 42, rpoMinutes: 15, lossMinutes: 0,
    checks: { freshProject: true, pointInTime: true, keys: true, fields: true, receipts: true, deletion: true, application: true, cleanup: true } }
  const status = evidence => assess({ recovery: evidence }, today).find(r => r.id === 'recovery').status
  assert.equal(status(recovery), 'current')
  assert.equal(status({ ...recovery, elapsedMinutes: 46 }), 'failed')
  assert.equal(status({ ...recovery, lossMinutes: 16 }), 'failed')
  assert.equal(status({ ...recovery, checks: {} }), 'failed')
  assert.throws(() => status({ ...recovery, lossMinutes: -1 }))
})

test('the weekly report surfaces missing priority reviews and upcoming renewals', () => {
  const report = dashboard(assess({ access: record, restore: record }, '2027-01-11'))
  assert.match(report, /P0 outstanding: 7/)
  assert.match(report, /Due within 7 days: restore/)
  assert.doesNotMatch(report, /Due within 7 days: .*access/)
})

test('handoff excludes reports and reviewer details and retains only work due', () => {
  const rows = assess({ access: record, incident: { ...record, result: 'fail' } }, today)
  const pending = actions(rows)
  assert.equal(pending.length, 21)
  assert.equal(pending.some(item => item.id === 'access'), false)
  assert.deepEqual(pending.find(item => item.id === 'incident'), {
    id: 'incident', priority: 'P0', role: 'SRE', due: 'now', status: 'failed',
  })
})

test('evidence rejects unstructured data and shared CI output contains no personal identifiers', () => {
  assert.throws(() => assess({ access: { ...record, notes: 'private' } }, today))
  const report = dashboard(assess({ access: record }, today))
  assert.doesNotMatch(report, /operator|reviewer|OPS-42/)
  assert.match(report, /IAM/)
})

test('every operational review names the available automation and the independent decision still required', () => {
  const rows = assess({}, today)
  for (const row of rows) {
    assert.ok(['partial', 'manual'].includes(row.automation))
    assert.ok(row.review.length > 10)
  }
  assert.equal(rows.find(row => row.id === 'restore').automation, 'partial')
  assert.equal(rows.find(row => row.id === 'external').automation, 'manual')
  assert.match(dashboard(rows), /Independent verification/)
})
