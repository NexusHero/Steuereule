// node --test scripts/checks/base-image-digest-check.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { findDockerfiles, unpinnedBaseImages } from './base-image-digest-check.mjs'

const DIGEST = 'sha256:' + 'a'.repeat(64)

test('a base image pinned by digest passes, with or without a tag', () => {
  assert.deepEqual(unpinnedBaseImages(`FROM node:26-slim@${DIGEST} AS base\nFROM node@${DIGEST}\n`), [])
})

test('a base image pinned by tag only is reported with its line', () => {
  assert.deepEqual(unpinnedBaseImages('# x\nFROM node:26-bookworm-slim AS build\n'), [{ line: 2, image: 'node:26-bookworm-slim' }])
})

test('a stage of the same file counts as pinned, whatever its case', () => {
  assert.deepEqual(unpinnedBaseImages(`FROM node@${DIGEST} AS Base\nFROM base AS build\nFROM build\n`), [])
})

test('a stage name defined later does not pin an earlier FROM', () => {
  assert.deepEqual(unpinnedBaseImages(`FROM build\nFROM node@${DIGEST} AS build\n`), [{ line: 1, image: 'build' }])
})

test('--platform flags and lower-case from are read', () => {
  assert.deepEqual(unpinnedBaseImages('from --platform=$BUILDPLATFORM alpine:3 as x\n'), [{ line: 1, image: 'alpine:3' }])
})

test('a short or malformed digest does not count', () => {
  assert.deepEqual(unpinnedBaseImages('FROM node@sha256:abc\n'), [{ line: 1, image: 'node@sha256:abc' }])
})

test('scratch needs no digest', () => {
  assert.deepEqual(unpinnedBaseImages('FROM scratch\n'), [])
})

test('findDockerfiles finds Dockerfile, Dockerfile.x and x.Dockerfile, and skips node_modules and .git', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'dockerfiles-'))
  for (const dir of ['apps/api', 'apps/web', 'node_modules/pkg', '.git']) mkdirSync(path.join(root, dir), { recursive: true })
  for (const file of ['apps/api/Dockerfile', 'apps/web/Dockerfile.dev', 'apps/web/tools.Dockerfile', 'apps/web/Dockerfile.md.txt', 'node_modules/pkg/Dockerfile', '.git/Dockerfile', 'apps/api/README.md']) {
    writeFileSync(path.join(root, file), 'FROM scratch\n')
  }
  assert.deepEqual(findDockerfiles(root).sort(), ['apps/api/Dockerfile', 'apps/web/Dockerfile.dev', 'apps/web/tools.Dockerfile'])
})

test('a very long line with many spaces is read in linear time (no backtracking pattern)', () => {
  const adversarial = 'FROM' + ' '.repeat(200_000) + 'x' + '\t'.repeat(200_000)
  const started = performance.now()
  assert.deepEqual(unpinnedBaseImages(adversarial), [{ line: 1, image: 'x' }])
  assert.deepEqual(unpinnedBaseImages(' '.repeat(400_000) + 'FROMx'), [])
  assert.ok(performance.now() - started < 1_000, 'took longer than a second')
})

test('FROM without an image is not a base image', () => {
  assert.deepEqual(unpinnedBaseImages('FROM\nFROM   \n'), [])
})
