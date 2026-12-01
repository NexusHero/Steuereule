// node --test scripts/loadtest/session-cookies.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertLocalTarget, readSessionCookies } from './session-cookies.mjs'

test('reads one session cookie per line, as loadtest-seed.ts writes them', () => {
  assert.deepEqual(readSessionCookies('better-auth.session_token=abc.def%3D\n__Secure-better-auth.session_token=x\n\n'), [
    'better-auth.session_token=abc.def%3D',
    '__Secure-better-auth.session_token=x',
  ])
})

// CodeQL #125: what the file holds goes into a Cookie header; a line that is no single cookie must not.
test('refuses a line that is not one cookie', () => {
  for (const text of ['a=b; c=d', 'a=b\r\nX-Injected: 1', 'no-equals-sign', 'a=b c', '=value', 'a="quoted"']) {
    assert.throws(() => readSessionCookies(text), /line 1/, JSON.stringify(text))
  }
})

test('sends the sessions only to an API on this machine', () => {
  for (const url of ['http://localhost:3302', 'http://127.0.0.1:3000', 'http://[::1]:3000']) assert.doesNotThrow(() => assertLocalTarget(url), url)
  for (const url of ['https://steuereule.example', 'http://localhost.evil.example:3000', 'http://10.0.0.5:3000', 'file:///x']) {
    assert.throws(() => assertLocalTarget(url), /this machine/, url)
  }
})
