// node --test scripts/lib/download.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fetchAllowed, userCacheDir, writeFileAtomic } from './download.mjs'

const response = (url, body = 'ok', status = 200) => {
  const res = new Response(body, { status })
  Object.defineProperty(res, 'url', { value: url })
  return res
}

test('fetchAllowed asks only an allow-listed host over https', async () => {
  const asked = []
  const fetchImpl = async (url) => {
    asked.push(String(url))
    return response(String(url))
  }
  const hosts = ['www.bzst.de']
  assert.equal(await (await fetchAllowed('https://www.bzst.de/a.zip', { hosts, fetchImpl })).text(), 'ok')
  for (const url of ['http://www.bzst.de/a.zip', 'https://evil.example/a.zip', 'https://www.bzst.de.evil.example/a', 'file:///etc/passwd', 'https://user@www.bzst.de@evil.example/']) {
    await assert.rejects(fetchAllowed(url, { hosts, fetchImpl }), /not an allowed source/, url)
  }
  assert.deepEqual(asked, ['https://www.bzst.de/a.zip'])
})

test('fetchAllowed refuses a redirect to another host and a failed answer', async () => {
  const hosts = ['www.bzst.de']
  await assert.rejects(fetchAllowed('https://www.bzst.de/a', { hosts, fetchImpl: async () => response('https://evil.example/a') }), /redirected to https:\/\/evil\.example\/a/)
  await assert.rejects(fetchAllowed('https://www.bzst.de/a', { hosts, fetchImpl: async () => response('https://www.bzst.de/a', 'gone', 404) }), /HTTP 404/)
})

test('fetchAllowed checks every hop before following it and never forwards cookies across origins', async () => {
  const asked = []
  const hosts = ['www.bzst.de', 'bzst.de']
  const fetchImpl = async (url, init) => {
    assert.equal(init.redirect, 'manual')
    asked.push([url, init.headers.get('cookie')])
    return Response.redirect(['https://www.bzst.de/b', 'https://bzst.de/c', 'https://example.invalid/'][asked.length - 1])
  }
  await assert.rejects(fetchAllowed('https://www.bzst.de/a', { hosts, init: { headers: { cookie: 'demo' } }, fetchImpl }), /not an allowed source/)
  assert.deepEqual(asked, [['https://www.bzst.de/a', 'demo'], ['https://www.bzst.de/b', 'demo'], ['https://bzst.de/c', null]])
})

test('redirects have a limit and cannot replay a POST', async () => {
  const url = 'https://www.bzst.de/a'
  let requests = 0
  const options = { hosts: ['www.bzst.de'], fetchImpl: async () => { requests++; return Response.redirect(url, 307) } }
  await assert.rejects(fetchAllowed(url, { ...options, init: { method: 'POST' } }), /HTTP 307/)
  assert.equal(requests, 1)
  await assert.rejects(fetchAllowed(url, options), /too many redirects/)
  assert.equal(requests, 7)
})

test('an existing symbolic link is replaced without changing its target', () => {
  const dir = mkdtempSync(join(tmpdir(), 'atomic-'))
  try {
    const target = join(dir, 'old')
    const file = join(dir, 'out')
    writeFileSync(target, 'untouched')
    symlinkSync(target, file)
    writeFileAtomic(file, 'new')
    assert.equal(readFileSync(target, 'utf8'), 'untouched')
    assert.equal(readFileSync(file, 'utf8'), 'new')
    assert.throws(() => writeFileAtomic(dir, 'bad'))
    assert.deepEqual(readdirSync(dir).sort(), ['old', 'out'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('writeFileAtomic replaces the file in one step and leaves no temp file behind', () => {
  const dir = mkdtempSync(join(tmpdir(), 'atomic-'))
  try {
    const file = join(dir, 'out.json')
    writeFileSync(file, 'old')
    writeFileAtomic(file, 'new')
    assert.equal(readFileSync(file, 'utf8'), 'new')
    assert.deepEqual(readdirSync(dir), ['out.json'])
    writeFileAtomic(join(dir, 'nested', 'deeper', 'x.bin'), Buffer.from([1, 2, 3]))
    assert.deepEqual([...readFileSync(join(dir, 'nested', 'deeper', 'x.bin'))], [1, 2, 3])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the download cache is a directory of this user, not a fixed name in the shared temp directory (CodeQL #135, #136)', () => {
  const home = mkdtempSync(join(tmpdir(), 'home-'))
  try {
    const dir = userCacheDir('formulare', { XDG_CACHE_HOME: join(home, 'cache') })
    assert.equal(dir, join(home, 'cache', 'steuereule', 'formulare'))
    assert.equal(statSync(dir).mode & 0o777, 0o700)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
