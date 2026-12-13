import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { originOf, securityHeaders, startStaticServer } from './static-server.mjs'

async function serve(options) {
  const root = await mkdtemp(join(tmpdir(), 'static-server-'))
  await writeFile(join(root, 'index.html'), '<!doctype html><title>x</title>')
  const server = await startStaticServer(root, 0, '127.0.0.1', options)
  return { server, url: `http://127.0.0.1:${server.address().port}` }
}

test('originOf keeps the origin only and rejects non-URLs', () => {
  assert.equal(originOf('https://api.example.org/v1/x'), 'https://api.example.org')
  assert.equal(originOf('not a url'), null)
  assert.equal(originOf(''), null)
})

test('every response carries the fixed headers, also 304 and the SPA fallback', async () => {
  const { server, url } = await serve({ apiOrigin: 'https://api.example.org' })
  try {
    const page = await fetch(`${url}/some/deep/link`)
    assert.equal(page.status, 200)
    assert.match(page.headers.get('strict-transport-security'), /max-age=\d+/)
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(page.headers.get('x-frame-options'), 'DENY')
    assert.equal(page.headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
    assert.match(page.headers.get('permissions-policy'), /geolocation=\(\)/)

    const cached = await fetch(`${url}/`, { headers: { 'if-none-match': page.headers.get('etag') } })
    assert.equal(cached.status, 304)
    assert.equal(cached.headers.get('x-content-type-options'), 'nosniff')
  } finally {
    server.close()
  }
})

test('the CSP names the API origin in connect-src and forbids framing, objects and inline scripts', async () => {
  const { server, url } = await serve({ apiOrigin: 'https://api.example.org/ignored/path' })
  try {
    const csp = (await fetch(url)).headers.get('content-security-policy')
    assert.match(csp, /connect-src 'self' https:\/\/api\.example\.org /)
    assert.doesNotMatch(csp, /api\.example\.org\/ignored/)
    assert.match(csp, /frame-ancestors 'none'/)
    assert.match(csp, /object-src 'none'/)
    assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'(;|$)/)
    assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/)
    assert.doesNotMatch(csp, /connect-src[^;]*\s\*(\s|;|$)/)
  } finally {
    server.close()
  }
})

test('without an API origin there is no CSP (local E2E servers) but the other headers stay', async () => {
  assert.equal(securityHeaders(null)['content-security-policy'], undefined)
  assert.equal(securityHeaders(null)['x-frame-options'], 'DENY')
})

test('WEB-34: the CSP lets the receipt preview frame its own blob: URL', async () => {
  const csp = securityHeaders('https://api.example.org')['content-security-policy']
  assert.match(csp, /frame-src 'self' blob:(;|$)/)
  assert.match(csp, /child-src 'self' blob:(;|$)/)
})

test('WEB-21: a malformed percent-encoding is a 400 without internals, not a 500 with the error text', async () => {
  const { server, url } = await serve({ apiOrigin: 'https://api.example.org' })
  try {
    const response = await fetch(`${url}/%E0%A4%A`)
    assert.equal(response.status, 400)
    const body = await response.text()
    assert.doesNotMatch(body, /URIError|malformed/i)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.match(response.headers.get('content-security-policy'), /default-src 'self'/)
  } finally {
    server.close()
  }
})

test('WEB-21: under NODE_ENV=production the server refuses to start without an API origin (no CSP)', () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./static-server.mjs', import.meta.url)), '--root', tmpdir(), '--port', '0'], {
    env: { ...process.env, NODE_ENV: 'production', API_ORIGIN: '' },
    encoding: 'utf8',
    timeout: 10_000,
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /API origin.*required.*production/i)
})

const FINGERPRINT = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase()).join(':')

test('the app association files name the app that may open the sign-in callback (ADR-0122)', async () => {
  const { server, url } = await serve({ apiOrigin: 'https://api.example.org', appLinks: { appId: 'de.steuereule.app', appleTeamId: 'ABCDE12345', androidFingerprints: ` ${FINGERPRINT.toLowerCase()} , not-a-fingerprint` } })
  try {
    const apple = await fetch(`${url}/.well-known/apple-app-site-association`)
    assert.equal(apple.status, 200)
    assert.equal(apple.headers.get('content-type'), 'application/json')
    assert.deepEqual(await apple.json(), { applinks: { details: [{ appIDs: ['ABCDE12345.de.steuereule.app'], components: [{ '/': '/app/auth-callback', comment: 'the sign-in of the app' }] }] } })

    const android = await fetch(`${url}/.well-known/assetlinks.json`)
    assert.equal(android.status, 200)
    const links = await android.json()
    assert.equal(links[0].target.package_name, 'de.steuereule.app')
    assert.deepEqual(links[0].target.sha256_cert_fingerprints, [FINGERPRINT])
    assert.deepEqual(links[0].relation, ['delegate_permission/common.handle_all_urls'])
  } finally {
    server.close()
  }
})

test('without the app settings there is no association, and never the SPA page in its place', async () => {
  const { server, url } = await serve({ apiOrigin: 'https://api.example.org', appLinks: { appId: 'de.steuereule.app', appleTeamId: 'too-short', androidFingerprints: '' } })
  try {
    for (const path of ['/.well-known/apple-app-site-association', '/.well-known/assetlinks.json', '/.well-known/other']) {
      const response = await fetch(`${url}${path}`)
      assert.equal(response.status, 404, path)
      assert.doesNotMatch(await response.text(), /<!doctype/i)
    }
  } finally {
    server.close()
  }
})

test('the sign-in callback opened in a browser says to open the app, sends no referrer and is not cached', async () => {
  const { server, url } = await serve({ apiOrigin: 'https://api.example.org' })
  try {
    const page = await fetch(`${url}/app/auth-callback?code=abc`)
    assert.equal(page.status, 200)
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(page.headers.get('cache-control'), 'no-store')
    const body = await page.text()
    assert.match(body, /Öffne die App/)
    assert.doesNotMatch(body, /<script/i)
  } finally {
    server.close()
  }
})

test('security.txt publishes the reporting channels from SECURITY.md and supports HEAD', async () => {
  const policy = await readFile(new URL('../../SECURITY.md', import.meta.url), 'utf8')
  const { server, url } = await serve({})
  try {
    const path = url + '/.well-known/security.txt'
    const response = await fetch(path)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /text\/plain; charset=utf-8/)
    const body = await response.text()
    assert.ok(body.includes('Contact: https://github.com/NexusHero/Steuereule/security/advisories/new'))
    const email = body.match(/^Contact: mailto:(\S+@\S+)$/m)?.[1]
    assert.ok(email && policy.includes(email), 'The public mailbox must match SECURITY.md')
    assert.ok(Date.parse(body.match(/^Expires: (.+)$/m)?.[1]) > Date.now(), 'Renew security.txt before expiry')
    const head = await fetch(path, { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(head.headers.get('content-type'), response.headers.get('content-type'))
    assert.equal(await head.text(), '')
  } finally {
    server.close()
  }
})
