// Cross-origin browser smoke gate (M2 CI-hardening).
//
// The class of bug this automates: the two CORS defects (#106 — the hijacked
// better-auth mount silently dropping headers on the *real*, non-OPTIONS response;
// #108 — `enableCors`'s default `methods` list silently excluding PUT) were both
// invisible to every unit/integration test and to `curl`/Node's own `fetch()` (neither
// enforces CORS — they'll happily read a response body the browser would have blocked).
// They were only caught by a manual cross-origin Playwright pass. This script is that
// pass, automated: a real headless Chromium page loaded from the WEB origin drives
// credentialed `fetch()` calls at the (different-port, therefore cross-origin) API
// origin, so the actual browser CORS/preflight/credentialed-cookie machinery is what's
// under test — not an approximation of it.
//
// Assumes the caller (CI job / local script) has already booted:
//   - the compiled API (`dist/main.js`) on API_ORIGIN, with CORS_ALLOWED_ORIGINS set to
//     WEB_ORIGIN, and polled it ready;
//   - the exported web bundle (`expo export --platform web`, built with
//     EXPO_PUBLIC_API_BASE_URL=API_ORIGIN) statically served on WEB_ORIGIN, and polled
//     ready (see static-server.mjs).
//
// Exits non-zero (and prints a clear reason) on the first failed assertion — no
// sleeps, no soft-fail: this is a merge gate, not a report.
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright-core'
import { makeSql } from '../harness/stack.mjs'
import { verifyEmailSql } from '../harness/email-hash.mjs'
import { totpCode } from '../harness/second-factor.mjs'

const WEB_ORIGIN = requireEnv('WEB_ORIGIN')
const API_ORIGIN = requireEnv('API_ORIGIN')

function requireEnv(name) {
  const value = process.env[name]
  if (!value) {
    console.error(`::error::${name} is required (set by the CI step/script that boots the two origins).`)
    process.exit(1)
  }
  return value
}

function fail(message) {
  console.error(`::error::${message}`)
  process.exitCode = 1
  throw new Error(message)
}

/**
 * Runs an in-page credentialed fetch against `API_ORIGIN`, and independently captures
 * the *real* network response's headers via Playwright's CDP-level network events (not
 * the in-page `Response` object — `Access-Control-Allow-Origin` is not one of the
 * CORS-safelisted response headers exposed to page JS, so reading it that way would
 * silently pass even if the header were missing). This is the two-part proof the
 * cross-origin regressions need: (a) the in-page fetch must actually resolve — a real
 * browser rejects the promise if the response fails CORS, which is exactly how #106
 * would fail loudly again; (b) the wire-level header must be the real allow-listed
 * WEB_ORIGIN, not merely "something" — belt and suspenders against a regression that
 * happens to still let the fetch through some other way.
 */
async function credentialedFetch(page, { method, path, body }) {
  const url = `${API_ORIGIN}${path}`

  // Registered *before* triggering the fetch below, so it can observe the real
  // response's headers if the browser gets far enough to receive one. Deliberately a
  // short, bounded wait (event-driven, not a sleep) rather than the default 30s: when
  // CORS is genuinely broken, Chromium aborts the request outright (net::ERR_FAILED)
  // and never fires a 'response' event for it at all — this must resolve to `null`
  // quickly in that case, not hang the whole gate.
  const waitForReal = page
    .waitForResponse((response) => response.url() === url && response.request().method() === method, {
      timeout: 5_000,
    })
    .catch(() => null)

  const evalPromise = page.evaluate(
    // Renamed from the outer `url`/`method`/`body` (no-shadow, ADR-0019 finding): this
    // callback is serialised into the browser and captures nothing from the Node scope
    // above — the names below are purely the in-page copies delivered via the second
    // `page.evaluate` argument, unrelated to (and not shadowing) the Node-side variables.
    async ({ url: requestUrl, method: requestMethod, body: requestBody }) => {
      try {
        const response = await fetch(requestUrl, {
          method: requestMethod,
          credentials: 'include',
          mode: 'cors',
          headers: requestBody ? { 'content-type': 'application/json' } : undefined,
          body: requestBody ? JSON.stringify(requestBody) : undefined,
        })
        const text = await response.text()
        return { ok: response.ok, status: response.status, body: text }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    },
    { url, method, body },
  )

  const [realResponse, evalResult] = await Promise.all([waitForReal, evalPromise])

  // Check the in-page result FIRST: when CORS is broken, the browser fails the fetch
  // itself (this is the loud, real-user-facing symptom) — that message is more
  // actionable than "no network response event observed", so report it first even
  // though both signals point at the same regression.
  if (evalResult.error) {
    fail(
      `Browser fetch ${method} ${path} threw — a real browser fails exactly this way when the response ` +
        `isn't CORS-readable (missing/incorrect Access-Control-Allow-Origin or -Credentials on the real ` +
        `response, or a failed preflight): ${evalResult.error}`,
    )
  }
  if (!evalResult.ok) {
    fail(`Browser fetch ${method} ${path} did not succeed: status=${evalResult.status} body=${evalResult.body}`)
  }

  if (!realResponse) {
    fail(
      `${method} ${path}: the in-page fetch reported success, but no real network response was observed to ` +
        `verify its headers against — treat this as a failure, not a pass.`,
    )
  }

  const allowOrigin = realResponse.headers()['access-control-allow-origin']
  if (allowOrigin !== WEB_ORIGIN) {
    fail(
      `${method} ${path}: expected Access-Control-Allow-Origin: ${WEB_ORIGIN} on the real, non-OPTIONS response — ` +
        `got ${JSON.stringify(allowOrigin)}. This is the exact class of regression #106/#108 reintroduce.`,
    )
  }

  return { evalResult, realResponse }
}

/**
 * F3 (Musti's T1 review on PR #153, REQ-011): the two existing CORS-exposure regression
 * tests (`apps/api/test/cors.acceptance.test.ts` and
 * `apps/api/test/acceptance/req-011-export.test.ts`) both assert the
 * `access-control-expose-headers` *string* via Node's `fetch()` — and Node/`curl` never
 * enforce CORS at all, so that only proves the server opts in. It cannot prove a browser
 * can actually read the header. The real bug (steuereule#152) was exactly that gap:
 * `Content-Disposition` is not one of the CORS-safelisted response headers a browser
 * exposes to page JS by default, so `exportDownload.ts`'s
 * `response.headers.get('content-disposition')` silently returned `null` and the download
 * fell back to a generic filename — invisible to every test that doesn't run inside a real
 * browser. This function is that proof: a real, credentialed, cross-origin in-page fetch,
 * reading the header exactly the way `exportDownload.ts` does.
 */
async function assertExportFilenameReadableInPage(page) {
  const url = `${API_ORIGIN}/v1/account/export?format=json`
  // Renamed from the outer `url` (no-shadow, ADR-0019 finding) — same reasoning as
  // credentialedFetch above: this is the in-page copy delivered via the second
  // `page.evaluate` argument, not a reference to the Node-side `url`.
  const result = await page.evaluate(async (requestUrl) => {
    try {
      const response = await fetch(requestUrl, { credentials: 'include', mode: 'cors' })
      return { ok: response.ok, status: response.status, contentDisposition: response.headers.get('content-disposition') }
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  }, url)

  if (result.error) {
    fail(`Browser fetch GET /v1/account/export?format=json threw: ${result.error}`)
  }
  if (!result.ok) {
    fail(`GET /v1/account/export?format=json did not succeed: status=${result.status}`)
  }
  if (result.contentDisposition === null || result.contentDisposition === undefined) {
    fail(
      "In-page response.headers.get('content-disposition') was null — the browser did not expose the " +
        'header to page JS even though the server presumably sent it. This is the exact class of the ' +
        'REQ-011 export-filename bug (steuereule#152, PR #153 finding F3): main.ts\'s enableCors ' +
        "options must list 'Content-Disposition' in exposedHeaders (or the shared CORS-options builder, " +
        'once #155 lands) for a real browser — not curl/Node fetch — to ever see it.',
    )
  }
  const filenameMatch = /filename="steuereule-export-\d{4}-\d{2}-\d{2}\.json"/.exec(result.contentDisposition)
  if (!filenameMatch) {
    fail(
      `In-page Content-Disposition was readable but did not carry the expected dated filename pattern: ` +
        `${JSON.stringify(result.contentDisposition)}`,
    )
  }
  return result.contentDisposition
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()

    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(error.message))

    // 1) Prove the web bundle actually BOOTS (Salih's "prove it boots, first, always" —
    // a bundler/runtime break here would fail this before any CORS assertion runs).
    await page.goto(WEB_ORIGIN, { waitUntil: 'networkidle' })
    const bodyText = await page.evaluate(() => document.body.innerText)
    if (pageErrors.length > 0) {
      fail(`Web bundle threw at boot: ${pageErrors.join('; ')}`)
    }
    if (!bodyText.includes('SteuerEule')) {
      fail(`Web bundle did not render the expected boot content. Got: ${bodyText.slice(0, 200)}`)
    }
    console.log('[cross-origin-smoke] web bundle booted cleanly at', WEB_ORIGIN)

    // 2) Drive the real credentialed cross-origin auth+profile journey, from a page
    // whose origin is genuinely different from the API's (different port = different
    // origin, browser same-origin policy keys on scheme+host+port).
    const email = `cross-origin-smoke-${Date.now()}-${randomBytes(3).toString('hex')}@example.com`
    const password = 'CrossOrigin-Smoke-1!'

    await credentialedFetch(page, {
      method: 'POST',
      path: '/api/auth/sign-up/email',
      body: { email, password, name: 'Cross Origin Smoke' },
    })
    console.log('[cross-origin-smoke] signup: cross-origin readable (no session yet, ADR-0109)')

    // Sign-up returns no session: the address is verified out of band, as the mail's link would, then the
    // account signs in and the cookie is set.
    makeSql(requireEnv('DATABASE_URL'))(verifyEmailSql(email))
    await credentialedFetch(page, {
      method: 'POST',
      path: '/api/auth/sign-in/email',
      body: { email, password },
    })
    console.log('[cross-origin-smoke] first login: cross-origin readable, cookie set')

    // Every account has a second factor (ADR-0117); the profile call at the end is refused without it. Set it up
    // through the same credentialed path, then answer the challenge at the next sign-in.
    const enabled = await credentialedFetch(page, {
      method: 'POST',
      path: '/api/auth/two-factor/enable',
      body: { password },
    })
    const secret = new URL(JSON.parse(enabled.evalResult.body).totpURI).searchParams.get('secret')
    await credentialedFetch(page, {
      method: 'POST',
      path: '/api/auth/two-factor/verify-totp',
      body: { code: totpCode(secret) },
    })
    console.log('[cross-origin-smoke] second factor set up: cross-origin readable')

    await credentialedFetch(page, { method: 'GET', path: '/api/auth/get-session' })
    console.log('[cross-origin-smoke] get-session (post-login): cross-origin readable')

    await credentialedFetch(page, { method: 'POST', path: '/api/auth/sign-out' })
    console.log('[cross-origin-smoke] sign-out: cross-origin readable')

    const secondLogin = await credentialedFetch(page, {
      method: 'POST',
      path: '/api/auth/sign-in/email',
      body: { email, password },
    })
    if (JSON.parse(secondLogin.evalResult.body).twoFactorRedirect !== true) {
      fail('the second sign-in did not ask for the second factor the account has')
    }
    await credentialedFetch(page, {
      method: 'POST',
      path: '/api/auth/two-factor/verify-totp',
      body: { code: totpCode(secret) },
    })
    console.log('[cross-origin-smoke] login: cross-origin readable, second factor answered, cookie set')

    await credentialedFetch(page, { method: 'GET', path: '/api/auth/get-session' })
    console.log('[cross-origin-smoke] get-session (post-login): cross-origin readable')

    // PUT + a JSON content-type is a non-"simple" request — the browser issues a real
    // OPTIONS preflight first. If #108 regresses (methods list loses PUT again), that
    // preflight fails closed and the browser never even sends the real PUT — the
    // in-page fetch() promise rejects, which credentialedFetch()'s `evalResult.error`
    // check surfaces with a message naming the bug class.
    await credentialedFetch(page, {
      method: 'PUT',
      path: '/v1/profile',
      body: { firstName: 'Anna', lastName: 'Beispiel', steuerId: '02476291358' },
    })
    console.log('[cross-origin-smoke] PUT /v1/profile: cross-origin readable (preflight + real PUT both succeeded)')

    // F3 (Musti's T1 review on PR #153, REQ-011) — see assertExportFilenameReadableInPage's
    // header comment: the existing CORS-exposure regression tests can't prove a browser can
    // read Content-Disposition; this does, against the real running stack.
    const contentDisposition = await assertExportFilenameReadableInPage(page)
    console.log(
      `[cross-origin-smoke] GET /v1/account/export?format=json: Content-Disposition readable in-page — ${contentDisposition}`,
    )

    console.log('[cross-origin-smoke] PASS — all credentialed cross-origin flows completed and were readable.')
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error('[cross-origin-smoke] FAIL —', error?.message ?? error)
  process.exit(1)
})
