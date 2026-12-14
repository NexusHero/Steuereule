import { complexity } from './engineering.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

test('measurement refuses paths outside the checkout and temporary workspace', () => {
  const cli = fileURLToPath(new URL('./engineering.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [cli, 'measure', '/'], { encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /does not accept a directory/)
  assert.throws(() => complexity('/'), /Expected a directory/)
})
