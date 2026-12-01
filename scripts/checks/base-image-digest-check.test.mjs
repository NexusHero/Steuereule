// node --test scripts/checks/base-image-digest-check.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { unpinnedBaseImages } from './base-image-digest-check.mjs'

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
