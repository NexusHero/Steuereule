import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'rerun-unacquired.sh')
const NOT_ACQUIRED = 'The job was not acquired by Runner of type hosted even after multiple attempts'

/** Runs the script against a `gh` that knows the failed jobs of the run and the annotation of each. */
function call({ attempt = '1', annotations, run = 'o/r feat/x abc123', tip = 'abc123' }) {
  const dir = mkdtempSync(join(tmpdir(), 'rerun-unacquired-'))
  const calls = join(dir, 'calls')
  writeFileSync(calls, '')
  const cases = Object.entries(annotations)
    .map(([id, text]) => `  *check-runs/${id}/annotations*) echo "${text}" ;;`)
    .join('\n')
  writeFileSync(
    join(dir, 'gh'),
    `#!/usr/bin/env bash\necho "$*" >> "${calls}"\ncase "$*" in\n  *"actions/runs/77 "*) echo "${run}" ;;\n  *"/branches/"*) ${tip === null ? 'exit 1' : `echo "${tip}"`} ;;\n  *"/attempts/${attempt}/jobs"*) printf '%s\\n' ${Object.keys(annotations).join(' ')} ;;\n${cases}\nesac\n`,
  )
  chmodSync(join(dir, 'gh'), 0o755)
  const result = spawnSync('bash', [SCRIPT, '77', attempt], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REPO: 'o/r', GH_API_WAIT_SECONDS: '0' },
    encoding: 'utf8',
  })
  const reruns = readFileSync(calls, 'utf8').split('\n').filter((line) => line.startsWith('run rerun'))
  const branchReads = readFileSync(calls, 'utf8').split('\n').filter((line) => line.includes('/branches/'))
  return { status: result.status, stdout: result.stdout, reruns, branchReads }
}

test('a job that never got a runner starts the failed jobs of the run again', () => {
  const run = call({ annotations: { 11: 'Process completed with exit code 1.', 12: NOT_ACQUIRED } })
  assert.equal(run.status, 0)
  assert.deepEqual(run.reruns, ['run rerun 77 --repo o/r --failed'])
})

test('the other wording of GitHub counts as well', () => {
  const run = call({ annotations: { 12: 'The job was not started because it repeatedly failed to be acquired (5 attempts)' } })
  assert.deepEqual(run.reruns, ['run rerun 77 --repo o/r --failed'])
})

test('jobs that ran and failed are left as they are', () => {
  const run = call({ annotations: { 11: 'Process completed with exit code 1.', 12: 'The operation was canceled.' } })
  assert.equal(run.status, 0)
  assert.deepEqual(run.reruns, [])
})

test('a run without failed jobs is left as it is', () => {
  assert.deepEqual(call({ annotations: {} }).reruns, [])
})

test('the third attempt is the last', () => {
  const run = call({ attempt: '3', annotations: { 12: NOT_ACQUIRED } })
  assert.equal(run.status, 0)
  assert.deepEqual(run.reruns, [])
  assert.match(run.stdout, /attempt 3 of 3/)
})

test('a run whose commit is no longer the newest of its branch is left as it is', () => {
  // Starting it again would take the ref's concurrency group and cancel the run of the newer commit.
  const run = call({ annotations: { 12: NOT_ACQUIRED }, run: 'o/r feat/x abc123', tip: 'def456' })
  assert.equal(run.status, 0)
  assert.deepEqual(run.reruns, [])
  assert.match(run.stdout, /abc123, but feat\/x is at def456/)
  assert.match(run.branchReads[0], /repos\/o\/r\/branches\/feat\/x/)
})

test('a run whose branch is gone is left as it is', () => {
  const run = call({ annotations: { 12: NOT_ACQUIRED }, tip: null })
  assert.equal(run.status, 0)
  assert.deepEqual(run.reruns, [])
  assert.match(run.stdout, /is at no commit/)
})

test('a run from a fork is left as it is: its branch cannot be read here', () => {
  const run = call({ annotations: { 12: NOT_ACQUIRED }, run: 'someone/r feat/x abc123' })
  assert.equal(run.status, 0)
  assert.deepEqual(run.reruns, [])
  assert.deepEqual(run.branchReads, [])
})
