import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TrafficLog, withoutQuery } from './page-traffic.mjs'

test('a click that started nothing is reported as nothing', () => {
  assert.equal(new TrafficLog().report(0), 'requests still running: none\nrequests that failed or were refused: none\nconsole errors: none')
})

test('a request without an answer is still running, with how long', () => {
  const log = new TrafficLog()
  log.started('a', 'POST', 'http://localhost:3301/v1/steuerjahre/2025/interview/antwort', 1_000)
  assert.match(log.report(13_500), /requests still running: \n {2}POST http:\/\/localhost:3301\/v1\/steuerjahre\/2025\/interview\/antwort \(running for 12\.5 s\)/)
})

test('an answered request leaves the running list; only a refusal or a failure is kept', () => {
  const log = new TrafficLog()
  log.started('ok', 'GET', 'http://x/a', 0)
  log.started('refused', 'POST', 'http://x/b', 0)
  log.started('lost', 'GET', 'http://x/c', 0)
  log.ended('ok', 200)
  log.ended('refused', 429)
  log.ended('lost', undefined, 'net::ERR_ABORTED')
  const report = log.report(0)
  assert.match(report, /requests still running: none/)
  assert.match(report, /POST http:\/\/x\/b -> 429/)
  assert.match(report, /GET http:\/\/x\/c -> net::ERR_ABORTED/)
  assert.doesNotMatch(report, /http:\/\/x\/a/)
})

test('the query of an address is left out: it may carry a token', () => {
  assert.equal(withoutQuery('http://localhost:3301/api/auth/verify-email?token=abc'), 'http://localhost:3301/api/auth/verify-email')
  const log = new TrafficLog()
  log.started('a', 'GET', 'http://x/verify?token=secret', 0)
  assert.doesNotMatch(log.report(0), /secret/)
})

test('keeps the last 30 failures and console errors, not all of them', () => {
  const log = new TrafficLog()
  for (let i = 0; i < 40; i++) log.consoleError(`error ${i}`)
  const report = log.report(0)
  assert.doesNotMatch(report, /error 9\n/)
  assert.match(report, /error 10\n/)
  assert.match(report, /error 39/)
})
