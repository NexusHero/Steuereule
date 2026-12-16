import { execFileSync, spawnSync } from 'node:child_process'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const workflow = file => readFileSync(new URL('../../.github/workflows/' + file + '.yml', import.meta.url), 'utf8')

// These service containers are pulled by Actions before any checkout or setup step.
test('the PR jobs can boot PostgreSQL and Redis without a Docker Hub login', () => {
  const sources = ['ci', 'load', 'quality'].map(workflow).join('\n')
  const images = [...sources.matchAll(/^ +image: (\S+)$/gm)].map(match => match[1])
  for (const tag of ['postgres:16', 'redis:7-alpine']) {
    assert.ok(images.some(image => image.endsWith(tag)))
    for (const image of images.filter(candidate => candidate.endsWith(tag))) {
      assert.equal(image, 'mirror.gcr.io/library/' + tag)
    }
  }
  assert.match(workflow('quality'), /PG_IMAGE: mirror\.gcr\.io\/library\/postgres:16/)
})

test('security jobs run exactly the pinned image that they pulled', () => {
  const security = workflow('security')
  for (const repo of ['rhysd/actionlint', 'semgrep/semgrep']) {
    const refs = security.split(/\s+/).filter(word => word.includes(repo + ':'))
    assert.equal(refs.length, 2)
    assert.equal(refs[0], refs[1])
    assert.ok(refs[0].startsWith('mirror.gcr.io/' + repo + ':'))
    assert.match(refs[0], /@sha256:[0-9a-f]{64}$/)
  }
})

test('Compose uses explicit cache names and preserves the exact image digest', () => {
  const digest = 'sha256:' + 'a'.repeat(64)
  const services = { clamav: { image: 'clamav/clamav:1@' + digest, environment: { LOCAL: 'omit' } },
    db: { image: 'postgres:16' }, external: { image: 'ghcr.io/example/other:1' }, api: { build: '.' } }
  const input = JSON.stringify({ services })
  const output = execFileSync('jq', ['-f', 'scripts/ci/compose-images.jq'], { input, encoding: 'utf8' })
  assert.deepEqual(JSON.parse(output), { services: {
    clamav: { image: 'mirror.gcr.io/clamav/clamav:1@' + digest },
    db: { image: 'mirror.gcr.io/library/postgres:16' },
  } })
})

function startGcs(failures, image = 'mirror.gcr.io/fsouza/fake-gcs-server:1@sha256:' + 'b'.repeat(64)) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-gcs-'))
  try {
    writeFileSync(join(dir, 'registry-images.json'), JSON.stringify({ services: { 'fake-gcs': { image } } }))
    writeFileSync(join(dir, 'calls'), '')
    writeFileSync(join(dir, 'docker'), `#!/usr/bin/env bash
echo "$*" >> "$RUNNER_TEMP/calls"
[[ $1 != pull || $(wc -l < "$RUNNER_TEMP/calls") -gt ${failures} ]]
`, { mode: 0o755 })
    const run = spawnSync('bash', ['scripts/ci/start-gcs.sh'], {
      env: { ...process.env, RUNNER_TEMP: dir, PATH: dir + ':' + process.env.PATH, PULL_WAIT_SECONDS: '0' },
      cwd: new URL('../../', import.meta.url),
    })
    return { status: run.status, calls: readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').filter(Boolean) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('the contract job uses the cached image and waits for a healthy GCS emulator', () => {
  const { status, calls } = startGcs(0)
  assert.equal(status, 0)
  assert.equal(calls.length, 2)
  assert.match(calls[0], /^pull --quiet mirror\.gcr\.io\//)
  assert.match(calls[1], /registry-images\.json .*up .*--pull never .*--wait fake-gcs/)
})

test('on a mirror quota error only the registry changes, and Compose uses the pulled original', () => {
  const { status, calls } = startGcs(1)
  assert.equal(status, 0)
  assert.equal(calls.length, 3)
  assert.equal(calls[1], calls[0].replace('mirror.gcr.io/', ''))
  assert.equal(calls[2], 'compose -f docker-compose.yml --profile contract up -d --pull never --wait fake-gcs')
})

test('never starts the contract service without a successful pull and a pinned digest', () => {
  const failed = startGcs(50)
  assert.notEqual(failed.status, 0)
  assert.ok(failed.calls.length >= 2 && failed.calls.every(cmd => cmd.startsWith('pull ')))
  const unpinned = startGcs(0, 'mirror.gcr.io/fsouza/fake-gcs-server:latest')
  assert.notEqual(unpinned.status, 0)
  assert.deepEqual(unpinned.calls, [])
})
