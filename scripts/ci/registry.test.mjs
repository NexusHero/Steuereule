import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const workflow = file => readFileSync(new URL('../../.github/workflows/' + file + '.yml', import.meta.url), 'utf8')

// These service containers are pulled by Actions before any checkout or setup step.
test('the PR jobs can boot PostgreSQL and Redis without a Docker Hub login', () => {
  const sources = ['ci', 'load', 'quality'].map(workflow).join('\n')
  const images = [...sources.matchAll(/^ +image: (\S+)$/gm)].map(match => match[1])
  for (const tag of ['postgres:16', 'redis:7-alpine']) {
    assert.ok(images.some(image => image.endsWith(tag)))
    for (const image of images.filter(image => image.endsWith(tag))) {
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
