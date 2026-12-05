// node --test scripts/ci/zap-report-check.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { consoleStatuses, MAX_UNAUTHORIZED, rateLimitedHighAlerts, zapFindings } from './zap-report-check.mjs'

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

const SQLI = { pluginid: '40018', alert: 'SQL Injection', riskcode: '3', instances: [hit('POST', '/v1/steuerjahre/2025/advisor/stream', '')] }

test('reads the status of each alert response from the console summary, only where the list is complete', () => {
  const text = [
    'PASS: SQL Injection - PostgreSQL (Time Based) [40022]',
    'WARN-NEW: SQL Injection [40018] x 1 ',
    '\thttp://localhost:3000/v1/steuerjahre/2025/advisor/stream (429 Too Many Requests)',
    'WARN-NEW: A Server Error response code was returned by the server [100000] x 3 ',
    '\thttp://localhost:3000/v1/eulen-modus/stimme (503 Service Unavailable)',
    'FAIL-NEW: 0\tFAIL-INPROG: 0\tWARN-NEW: 2',
  ].join('\n')
  assert.deepEqual([...consoleStatuses(text)], [['40018', [429]]])
})

test('a High alert that only the rate limiter answered is not tested, not a finding', () => {
  const statuses = new Map([['40018', [429]]])
  assert.deepEqual(zapFindings(report([SQLI]), statuses), [])
  assert.deepEqual(rateLimitedHighAlerts(report([SQLI]), statuses), ['SQL Injection (plugin 40018) on POST /v1/steuerjahre/2025/advisor/stream: only 429 answers, not tested'])
})

test('a High alert with any answer past the limiter, or without the console statuses, still fails the scan', () => {
  assert.match(zapFindings(report([SQLI]), new Map([['40018', [429, 200]]]))[0], /^High risk: SQL Injection/)
  assert.match(zapFindings(report([SQLI]), new Map([['40018', [400]]]))[0], /^High risk: SQL Injection/)
  assert.match(zapFindings(report([SQLI]))[0], /^High risk: SQL Injection/)
  assert.deepEqual(rateLimitedHighAlerts(report([SQLI]), new Map([['40018', [429, 200]]])), [])
})
