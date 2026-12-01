// node --test scripts/ci/zap-report-check.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAX_UNAUTHORIZED, zapFindings } from './zap-report-check.mjs'

const report = (alerts) => ({ site: [{ alerts }] })
const alert = (riskcode, name, instances) => ({ pluginid: '100000', alert: name, riskcode: String(riskcode), instances })
const hit = (method, path, evidence) => ({ method, uri: `http://localhost:3000${path}`, evidence })

test('a clean signed-in scan passes', () => {
  assert.deepEqual(zapFindings(report([alert(0, 'Client Error', [hit('GET', '/v1/belege/x', '404'), hit('POST', '/v1/a', '400')])])), [])
})

test('a 500 on any route is a finding, as the earlier runs on the printout routes showed', () => {
  const r = report([alert(1, 'Server Error', [hit('GET', '/v1/steuerjahre/2025/ausdruck/pruefung', '500'), hit('POST', '/v1/steuerjahre/2025/ausdruck/checkout', '500')])])
  assert.deepEqual(zapFindings(r), ['500 on GET /v1/steuerjahre/2025/ausdruck/pruefung', '500 on POST /v1/steuerjahre/2025/ausdruck/checkout'])
})

test('the documented 503s of features the CI stack runs without are allowed, nothing near them', () => {
  const r = report([
    alert(1, 'Server Error', [
      hit('POST', '/v1/eulen-modus/stimme', '503'),
      hit('POST', '/v1/steuerjahre/2025/selbststaendig/checkout?betrieb=1&person=A', '503'),
      hit('POST', '/v1/eulen-modus/stimme', '500'),
      hit('GET', '/v1/eulen-modus/stimme', '503'),
    ]),
  ])
  assert.deepEqual(zapFindings(r), ['500 on POST /v1/eulen-modus/stimme', '503 on GET /v1/eulen-modus/stimme'])
})

test('a High alert fails the scan', () => {
  assert.match(zapFindings(report([{ pluginid: '40018', alert: 'SQL Injection', riskcode: '3', instances: [] }]))[0], /^High risk: SQL Injection/)
})

test('a lost session shows as many 401s, or a 401 on the profile', () => {
  const many = Array.from({ length: MAX_UNAUTHORIZED + 1 }, (_, i) => hit('GET', `/v1/r${i}`, '401'))
  assert.match(zapFindings(report([alert(0, 'Client Error', many)]))[0], /responses were 401/)
  assert.deepEqual(zapFindings(report([alert(0, 'Client Error', [hit('GET', '/v1/profile', '401 Unauthorized')])])), ['401 on GET /v1/profile: the scan was not signed in'])
  assert.deepEqual(zapFindings(report([alert(0, 'Client Error', [hit('POST', '/v1/step-up', '401')])])), [])
})
