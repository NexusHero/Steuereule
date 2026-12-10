import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'gh-api-retry.sh')

/** Runs the script with a `gh` whose first `failures` calls print half an answer and fail. */
function call(failures) {
  const dir = mkdtempSync(join(tmpdir(), 'gh-api-retry-'))
  const calls = join(dir, 'calls')
  writeFileSync(calls, '')
  writeFileSync(
    join(dir, 'gh'),
    `#!/usr/bin/env bash\necho "$*" >> "${calls}"\nif [ "$(wc -l < "${calls}")" -le ${failures} ]; then echo '{"half":'; echo "invalid character 'o' in literal null" >&2; exit 1; fi\necho '{"name":"unit"}'\n`,
  )
  chmodSync(join(dir, 'gh'), 0o755)
  const run = spawnSync('bash', [SCRIPT, 'repos/o/r/commits/abc/check-runs', '--paginate'], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_API_ATTEMPTS: '3', GH_API_WAIT_SECONDS: '0' },
    encoding: 'utf8',
  })
  return { status: run.status, stdout: run.stdout, stderr: run.stderr, calls: readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean) }
}

test('passes the arguments on and prints the answer', () => {
  const run = call(0)
  assert.equal(run.status, 0)
  assert.equal(run.stdout, '{"name":"unit"}\n')
  assert.deepEqual(run.calls, ['api repos/o/r/commits/abc/check-runs --paginate'])
})

test('an answer that is no JSON is asked for again; its half output never reaches the caller', () => {
  const run = call(2)
  assert.equal(run.status, 0)
  assert.equal(run.stdout, '{"name":"unit"}\n')
  assert.equal(run.calls.length, 3)
})

test('an API that stays away fails the step after the last attempt, with nothing on stdout', () => {
  const run = call(99)
  assert.equal(run.status, 1)
  assert.equal(run.stdout, '')
  assert.equal(run.calls.length, 3)
  assert.match(run.stderr, /invalid character/)
  assert.match(run.stderr, /::error::gh api did not answer after 3 attempts/)
})
