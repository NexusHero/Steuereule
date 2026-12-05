import test from 'node:test'
import assert from 'node:assert/strict'
import { linksIn } from './mailpit.mjs'

test('linksIn finds the links of a mail body in order and stops at whitespace', () => {
  const text = 'Hallo,\n\nPrüfen: http://localhost:8080/app/steuerjahr/2025/bescheid\n\nAbmelden: https://example.test/x?token=a.b\nEnde'
  assert.deepEqual(linksIn(text), ['http://localhost:8080/app/steuerjahr/2025/bescheid', 'https://example.test/x?token=a.b'])
})

test('linksIn of an empty or missing body is empty', () => {
  assert.deepEqual(linksIn(''), [])
  assert.deepEqual(linksIn(undefined), [])
})
