import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'pull-image.sh')

/** Runs the script with a `docker` that fails its first `failures` pulls and counts every call. */
function pull(failures, images = ['registry.test/image:1'], attempts = '4') {
  const dir = mkdtempSync(join(tmpdir(), 'pull-image-'))
  const calls = join(dir, 'calls')
  writeFileSync(calls, '')
  writeFileSync(
    join(dir, 'docker'),
    `#!/usr/bin/env bash\necho "$*" >> "${calls}"\n[ "$(wc -l < "${calls}")" -gt ${failures} ] || { echo "503 Service Unavailable" >&2; exit 1; }\n`,
  )
  chmodSync(join(dir, 'docker'), 0o755)
  const run = spawnSync('bash', [SCRIPT, ...images], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, PULL_ATTEMPTS: attempts, PULL_WAIT_SECONDS: '0' },
    encoding: 'utf8',
  })
  return { status: run.status, out: run.stdout + run.stderr, calls: readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean) }
}

test('an image the registry delivers is pulled once', () => {
  const run = pull(0)
  assert.equal(run.status, 0)
  assert.deepEqual(run.calls, ['pull --quiet registry.test/image:1'])
})

test('a registry that fails twice is asked a third time, and the job goes on', () => {
  const run = pull(2)
  assert.equal(run.status, 0)
  assert.equal(run.calls.length, 3)
  assert.match(run.out, /attempt 2 of 4/)
})

test('a registry that stays away fails the job after the last attempt, with its own message', () => {
  const run = pull(99)
  assert.equal(run.status, 1)
  assert.equal(run.calls.length, 4)
  assert.match(run.out, /503 Service Unavailable/)
  assert.match(run.out, /::error::Could not pull registry\.test\/image:1 after 4 attempts/)
})

test('every image named is pulled', () => {
  const run = pull(0, ['a:1', 'b:2'])
  assert.deepEqual(run.calls, ['pull --quiet a:1', 'pull --quiet b:2'])
})

test('without an image it says how it is called', () => {
  assert.equal(pull(0, []).status, 2)
})
