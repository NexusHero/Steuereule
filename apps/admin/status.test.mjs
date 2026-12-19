import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarize, html } from './status.mjs'

test('latest state, last success, fallback and malformed records are independent of log order', () => {
  const events = [
    'ignored user@example.com', '[Nest] \x1b[32madvisor-model-v1 2026-12-01T10:01:00.000Z anthropic claude-test billing\x1b[39m',
    'advisor-model-v1 2026-12-01T10:00:00.000Z anthropic claude-test ok',
    'advisor-model-v1 2026-12-01T10:02:00.000Z google-genai gemini-test ok',
    'advisor-model-v1 2026-12-01T10:02:00.000Z anthropic <script> ok',
    'advisor-model-v1 2026-12-01T10:04:00.000Z anthropic claude-test ok private',
  ]
  const rows = summarize(events)
  assert.equal(rows.length, 2)
  assert.equal(rows.find(r => r.model === 'claude-test').state, 'billing')
  assert.match(html(rows), /10:00:00/)
  assert.doesNotMatch(html(rows), /private|@example|script>/)
  assert.match(html([]), /Keine Modellantworten/)
})
