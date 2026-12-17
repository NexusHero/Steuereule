// node --test scripts/lib/download.test.mjs
import { createHash } from 'node:crypto'
import { writePinnedPdf } from './write-file-atomic.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fetchAllowed, readBounded, userCacheDir, writeFileAtomic } from './download.mjs'

const response = (url, body = 'ok', status = 200) => {
  const res = new Response(body, { status })
  Object.defineProperty(res, 'url', { value: url })
  return res
}

test('limits both announced and streamed bytes, cancels and refuses empty content', async () => {
  const announced = new Response('hello', { headers: { 'content-length': '300' } })
  await assert.rejects(readBounded(announced, 10), /too large/)
  assert.equal(announced.bodyUsed, true)
  let cancelled = false
  const streamed = new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(4)) },
    cancel() { cancelled = true },
  }))
  await assert.rejects(readBounded(streamed, 5), /too large/)
  assert.equal(cancelled, true)
  await assert.rejects(readBounded(new Response(null)), /Empty download/)
  await assert.rejects(readBounded(new Response('')), /Empty download/)
  await assert.rejects(readBounded(new Response('abc'), Infinity), /Bad download limit/)
  assert.equal((await readBounded(new Response('ä'), 2)).toString(), 'ä')
})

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

test('cross-origin redirects keep the public client identity, never credentials or custom keys', async () => {
  const hosts = ['www.bzst.de', 'bzst.de']
  const headers = { 'user-agent': 'TaxClient', accept: 'application/pdf', authorization: 'demo', cookie: 'demo',
    'proxy-authorization': 'demo', 'x-api-key': 'demo' }
  const seen = []
  await fetchAllowed('https://www.bzst.de/a', { hosts, init: { headers }, fetchImpl: async (url, init) => {
    seen.push(Object.fromEntries(init.headers))
    return seen.length === 1 ? Response.redirect('https://bzst.de/b') : response(url)
  } })
  assert.deepEqual(seen, [headers, { 'user-agent': 'TaxClient', accept: 'application/pdf' }])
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

test('writeFileAtomic replaces the file in one step and leaves no temp file behind', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atomic-'))
  try {
    const file = join(dir, 'out.json')
    writeFileSync(file, 'old')
    writeFileAtomic(file, 'new')
    assert.equal(readFileSync(file, 'utf8'), 'new')
    assert.deepEqual(readdirSync(dir), ['out.json'])
    const nested = join(dir, 'nested', 'deeper', 'x.pdf')
    const bytes = Buffer.from('%PDF-1.6\n1 0 obj\nendobj\n%%EOF\n')
    const hash = createHash('sha256').update(bytes).digest('hex')
    const combined = Buffer.concat([Buffer.from('prefix'), bytes, Buffer.from('suffix')])
    const view = combined.subarray(6, -6)
    const published = writePinnedPdf(nested, view, hash)
    view.fill(0)
    await published
    assert.deepEqual(readFileSync(nested), bytes)
    assert.equal(statSync(nested).mode & 0o777, 0o644 & ~process.umask())
    await assert.rejects(writePinnedPdf(nested, bytes, '0'.repeat(64)), /SHA-256/)
    await assert.rejects(writePinnedPdf(nested, bytes.subarray(0, 10), hash), /Invalid PDF/)
    await assert.rejects(writePinnedPdf(nested, Buffer.from('not a PDF'), hash), /Invalid PDF/)
    const extra = Buffer.concat([bytes, Buffer.from('<script>')])
    await assert.rejects(writePinnedPdf(nested, extra, createHash('sha256').update(extra).digest('hex')), /Invalid PDF/)
    assert.deepEqual(readFileSync(nested), bytes)
    for (const invalid of [bytes, 'bad\0text', '\ud800']) assert.throws(() => writeFileAtomic(file, invalid), /well-formed/)
    assert.equal(readFileSync(file, 'utf8'), 'new')
    writeFileAtomic(file, 'Gebühren für Zürich · €')
    assert.equal(readFileSync(file, 'utf8'), 'Gebühren für Zürich · €')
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
