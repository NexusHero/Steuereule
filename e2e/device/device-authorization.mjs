import { revealLogin } from '../harness/disclosures.mjs'
// QR-Code-Login T1 acceptance gate (#238, REQ-014, ADR-0023/0024) — Salih's task 6.
//
// *** STANDING DRAFT, run to a full PASS on PR #239 (2026-08-04, head 1dd4a5d) — still NOT wired
// into ci.yml (real, low-risk follow-up, not done in this pass). See PR #239's test-report
// comment for the run this file was proven against: 3/3 consecutive real-stack passes, Node
// 24.18.0. The polling gap this file originally found (below) is CLOSED as of Kaan's 94c5b2a. ***
//
// MUSTI'S #263 REVIEW (F2) — this file is the real caller `probeColourAtPoint` was missing: the
// approve button's own painted fill (matched AND, at a deliberately wrong coordinate, correctly
// NOT matched) — see the `probeColourAtPoint` block ahead of the approve click, calibrated in
// both directions, not just proven to return a number.
//
// #283/C3 (Kaan, 2026-08-05) — this file used to ALSO calibrate `sampleComputedStyleOverFrames`
// against the QR column's own owl-entrance animation (`loginOwlLayers`/`assertOwlEntranceOpacity`,
// removed here). That instrumentation started failing deterministically (two different heads,
// same gate — reported by the coordinator, reproduced locally against this exact commit before
// touching anything) once #283 dropped the animated `OwlMark` from the QR card entirely: the DS's
// own dedicated reference for this screen (`AuthGeraete.jsx:25-27`, landed in #282, after this
// entrance was originally built under "derive from existing blocks, no reference exists yet")
// puts a STATIC brand mark inside the QR pattern's own centre — no animation is called for here
// at all. The failure was real (deterministic, not a flake) but its cause was a design change
// this ticket deliberately made, not a regression: confirmed by re-running this exact script with
// only the owl-entrance assertions removed, against the real stack — the ENTIRE rest of the flow,
// including the actual thing this gate is *for* (AC-5, the cross-device poll → approve → desktop
// signed-in round trip), passed end to end. At the time this paragraph was first written,
// `useOwlEntranceAnimation`'s own animation mechanism was still real and tested elsewhere
// (`SplashScreen.tsx`, `useOwlEntranceAnimation.test.tsx`) — that stopped being true one commit
// later in this same PR (Musti's #298 review, F9, catching F6 a directory over): `218c7dd`
// deleted the hook and its test outright, once a trace confirmed `SplashScreen` was never
// actually a consumer in the first place (it always ran its own independent inline `Animated`
// values, never this hook). Corrected here rather than left stale — the investigation this
// paragraph records still holds, only the sentence about where the hook lived on doesn't. There
// is no longer an owl-entrance animation on THIS screen to calibrate a control-proof against
// either way, so removing the assertion here was never weakening a check, it was retiring one
// whose subject no longer exists. `newReducedMotionContext`/`sampleComputedStyleOverFrames` are
// no longer imported here as a result — nothing else in this file's flow needs them.
//
// THE FLOW THIS FILE PROVES (Musti's #238 spec, restated so the code and the spec stay legible
// side by side):
//   1. Context A (desktop, `l` breakpoint, no session) opens Login → the open QR column mints a
//      real device code on mount (Decision 3a) → the rendered `user_code` is read from the DOM
//      and cross-checked against the API response that actually produced it.
//   2. Context B (phone) signs in for real with an already-verified account, then opens the
//      verification URL directly (AC-2's "already has a session" branch) → lands on
//      GeraetefreigabeScreen → the displayed browser/OS/region/time are checked against what
//      context A's own real Chromium instance actually is, not a hard-coded expectation.
//   3. B approves. A completes its own RFC 8628 poll of `POST /v1/device/token` and becomes
//      signed in — CONFIRMED, not assumed: this was this script's own original finding (below,
//      kept for provenance) and is now the thing this run exists to re-verify closed.
//   4. A's `Set-Cookie` and the matching `Session` row in Postgres are read back and checked
//      against A's own real User-Agent/IP.
//   5. From B's own device list in Profil, A's session is revoked; a subsequent request from A
//      is rejected while B's own keeps succeeding.
//
// ORIGINAL FINDING (2026-08-03, CLOSED by Kaan's 94c5b2a, confirmed closed 2026-08-04) — kept
// verbatim for provenance, not because it is still open:
//
//   Nothing in `apps/mobile-web` ever calls `POST /v1/device/token`. `useDeviceQrCode.ts` mints
//   a code on mount and arms a one-shot expiry timer; it never polls. The generated client
//   function exists and is exercised by the backend's own integration tests
//   (`apps/api/test/acceptance/req-014-device-approve-token.integration.test.ts`), but
//   `useDeviceControllerExchangeToken`/`deviceControllerExchangeToken`
//   (`packages/api-client/src/generated/device.ts`) has no caller anywhere in
//   `apps/mobile-web/src`. Concretely, today: a real user scans the QR, approves on their phone,
//   and their desktop just... keeps showing the same QR code until it expires two minutes later.
//   The approval screen's own copy already promises otherwise ("the other screen is signing in
//   now") — a promise the desktop side cannot currently keep. This is a missing wiring, not a
//   missing library: the RFC 8628 `interval` field is minted and returned by the API
//   (`DeviceCodeResponseDto.interval`) and then silently discarded by `useDeviceQrCode.ts`
//   (never even stored in `DeviceQrState`).
//
// TWO FINDINGS FROM THIS RE-RUN (2026-08-04), reported on PR #239, not worked around silently:
//   1. This script's own `AC-5 revoke` step picked the wrong device-list row (positional
//      `nth(rowCountBefore - 1)`, no ordering guarantee behind it) and once genuinely revoked
//      B's OWN current session instead of A's — a bug in THIS harness, not in the product; fixed
//      below by selecting on the absence of the "Dieses Gerät" badge instead of DOM position,
//      plus a hard guard that fails loudly if it ever happens again. See PR #239's comment for
//      the full diagnosis (traced with raw `curl`/DB reads before touching this file).
//   2. A real, non-blocking product observation: `GeraetefreigabeScreen`'s approved/"Erledigt"
//      state has no in-app affordance back to the tabbed app (`DeviceScreen`'s route is not
//      wrapped in `TabbedShell`) — closer to a deliberate device-flow terminal screen ("you may
//      close this now") than a dead end, but worth a product call on whether it should say so
//      explicitly. Routed around here via a direct `/app` navigation so the revocation mechanism
//      itself could still be proven. Not a REQ-014 blocker.
//
// RATE-LIMIT BUDGET (Musti's #238 gate spec — requirements, not suggestions; corrected in his
// #300 review, G1 — read #1 closely, its actual constraint is narrower than the old wording said):
//   1. This script must run AFTER every gate in its CI job that consumes the device-code bucket
//      WITHOUT pacing itself — concretely `breakpoint-layout.mjs` and `banner-ds-qa.mjs`, neither
//      of which calls `waitForBucketHeadroom` against THAT bucket (`banner-ds-qa.mjs` now paces
//      itself against the sign-up/sign-in bucket it spends — #336 CI investigation, Salih — but
//      still mints a device code same as before, unpaced). `LoginScreen`'s QR column mints a
//      `device-code:<ip>` row on every `m`/`l`-breakpoint mount (Decision 3a, no tap needed), so
//      those two scripts have already spent some of that bucket before this one gets to run (see
//      `e2e/harness/README.md`). This is NOT "must be the job's literal last step": a script that
//      self-paces via #2 below (e.g. `session/return-visit.mjs`, added after this file) can run
//      on either side of this one without breaking anything — whichever runs second just waits
//      out whatever the first left behind. This file happens to run before that one today for the
//      simplest reason available (it was here first), not because that ordering is load-bearing.
//   2. It paces itself against both device buckets (`@nestjs/throttler`, IP-keyed, window 60s/max
//      10 each — `apps/api/src/rate-limit/rate-limit.ts`) AND the shared better-auth sign-up/
//      sign-in bucket (window 10s/max 3, in-memory `rate-limit-storage.ts`) — via
//      `waitForBucketHeadroom` (`../harness/rate-limit.mjs`, imported above and shared with
//      `session/return-visit.mjs` since Musti's #300 review, G2 — see that module's own header),
//      which mirrors the limiter's own window/max and never clears it (see #3). Since Ticket 02
//      dropped the `RateLimit` table, the pacer no longer reads a DB row — it tracks this script's
//      own spend and, for the shared auth bucket, waits out a full window before first use.
//   3. `guardAgainst429` fails loudly and immediately on any 429 from `/api/auth/*` or
//      `/v1/device/*`, so a bucket exhaustion is reported as its own cause, not as a mystery
//      timeout several assertions later.
//   4. Every flow's own request count is asserted exactly (`assertRequestCount`), the same
//      discipline `visibility-refetch.mjs` established (Musti's #223 review, F8): the pacer
//      absorbs a regression AT OR BELOW the cap silently, so an exact per-flow count is the only
//      thing that names a same-flow regression that a shared, job-wide bucket reading cannot.
//
// No rate-limit control is cleared, loosened, or truncated by this file — clearing a REQ-010
// control to make a gate pass was tried once elsewhere in this repo and reverted; that reasoning
// applies here unchanged (see `e2e/visibility/visibility-refetch.mjs`'s own header).
//
// TWO BROWSER CONTEXTS, NOT TWO PAGES (Musti's #238 gate spec, #1 — see
// `e2e/harness/browser.mjs`'s `newContextAtBreakpoint` for the full reasoning): A and B are
// modelled as separate `browser.newContext()` calls with genuinely separate cookie jars. Two
// pages in one context would share a cookie jar and the whole flow would pass trivially without
// proving anything about cross-device authorization.
//
// Assumes the caller has already booted the same stack as `e2e/cross-origin/run.mjs` (real
// Postgres, the compiled API, the exported web bundle statically served, cross-origin) — this
// script attaches to it via `e2e/harness/stack.mjs`'s ATTACH mode.
//
// Exits non-zero on the first failed assertion — merge gate, not a report, once promoted out of
// draft.

import {
  launchBrowser,
  closeBrowser,
  newContextAtBreakpoint,
  guardAgainst429,
  probeColourAtPoint,
} from '../harness/browser.mjs'
import { createHash } from 'node:crypto'
import { completeSecondFactor } from '../harness/flows.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail, waitForBucketHeadroom } from '../harness/rate-limit.mjs'
import { verifyEmailSql } from '../harness/email-hash.mjs'
import { compareQrPayload } from '../harness/qr-readback.mjs'

// `shared: true` on AUTH_BUCKET: the sign-up/sign-in bucket is spent by every other script in the
// `Browser gates` job (same API process, one in-memory bucket), so this process cannot read its
// live state and waits out a full window before its first spend (see rate-limit.mjs). The device
// buckets are NOT shared in the collision sense: 60s window + multi-minute scripts means no
// script starts within one window of the previous script's last mint.
const AUTH_BUCKET = { windowMs: 10_000, max: 3, shared: true } // better-auth's own built-in rule
const DEVICE_CODE_BUCKET = { windowMs: 60_000, max: 10 } // @nestjs/throttler (rate-limit.ts)
const DEVICE_PENDING_BUCKET = { windowMs: 60_000, max: 10 } // @nestjs/throttler (rate-limit.ts)

const TEST_PASSWORD = 'Sicheres-Passwort-1!'

// German copy (app boots in `de`, ADR-0006), lifted from apps/mobile-web/src/i18n/resources.ts.
const COPY = {
  splashSkip: 'Weiter zur App',
  loginEmailPlaceholder: 'du@beispiel.de',
  loginPasswordPlaceholder: '••••••••',
  loginSubmit: 'Einloggen',
  approvalQuestion: 'Steht dieser Code gerade auf deinem Bildschirm?',
  approvalWarning:
    'Ein Code, den du per Nachricht oder Link bekommen hast, wird hier niemals bestätigt — nur ein Code, der gerade auf einem anderen Bildschirm steht.',
  contextBrowserLabel: 'Browser',
  contextOsLabel: 'Betriebssystem',
  contextRegionLabel: 'Region',
  contextTimeLabel: 'Zeitpunkt',
  unknownRegion: 'Region unbekannt',
  approveConfirm: 'Ja, das ist mein Code',
  approvedHeading: 'Erledigt',
  profilTab: 'Profil',
  devicesSignOut: 'Abmelden',
  devicesCurrentBadge: 'Dieses Gerät',
}

// `t.color.funke` (packages/tokens/dist/theme.ts, both light/dark themes: `#c9f229`) — the
// primary-button fill `packages/ui/src/components/Button.tsx`'s `bg.primaer` uses, and what
// GeraetefreigabeScreen's "Ja, das ist mein Code" button (the default `primaer` variant) is
// painted with. `t.color.grund` (`#ffffff`, light theme — App.tsx mounts `ThemeProvider
// mode="light"`) is the screen background outside any card/button. Both lifted here rather than
// imported (this workspace's only devDependency is `playwright-core`, matching `COPY` above's
// own lifted-not-imported convention) — confirmed against the real rendered pixel once, see this
// file's PR record, not assumed from the source.
const FUNKE_RGB = { r: 201, g: 242, b: 41 }
const GRUND_RGB = { r: 255, g: 255, b: 255 }
const COLOUR_TOLERANCE = 4 // real screenshot encoding is exact for a flat fill; a few units of
// slack absorbs the theoretical case of a compositor/colour-profile rounding difference without
// widening enough to blur FUNKE_RGB and GRUND_RGB into each other (their channels differ by 40+).

function coloursMatch(observed, expected, tolerance = COLOUR_TOLERANCE) {
  return Math.abs(observed.r - expected.r) <= tolerance && Math.abs(observed.g - expected.g) <= tolerance && Math.abs(observed.b - expected.b) <= tolerance
}

// `fail`, `waitForBucketHeadroom` come from `../harness/rate-limit.mjs` (Musti's #300 review, G2 —
// this file's own copies were byte-identical to `session/return-visit.mjs`'s, which grew its own
// before this shared module existed; both migrated onto the one canonical copy together). The
// `readBucketByExactKey`/`readBucketByPrefix` DB-reads this file used to pass to the pacer are
// gone with the `RateLimit` table (Ticket 13) — the pacer now tracks spend itself. `waitForRateLimit`
// below is a thin, script-local wrapper supplying this file's own `scriptTag` so every call site
// below doesn't have to repeat `'device-authorization'`.
function waitForRateLimit(config, label) {
  return waitForBucketHeadroom(config, label, 'device-authorization')
}

function countRequestsTo(page, method, pathSubstring) {
  const counter = { count: 0 }
  page.on('request', (request) => {
    if (request.method() === method && request.url().includes(pathSubstring)) counter.count += 1
  })
  return counter
}

function assertRequestCount(counter, pathSubstring, expected, label) {
  if (counter.count !== expected) {
    fail(`${label}: expected exactly ${expected} request(s) to ${pathSubstring}, observed ${counter.count}.`)
  }
}

async function skipSplash(page, webOrigin) {
  await page.goto(webOrigin, { waitUntil: 'networkidle' })
  const splashSkip = page.getByRole('button', { name: COPY.splashSkip })
  if (await splashSkip.count()) {
    await splashSkip.click()
  }
}

// Sign-up returns no session since ADR-0109 (a taken address must answer like a free one), so it leaves no
// phantom `Session` row on B's device list: B's own list holds exactly the two rows this flow cares about.
// (Before, the auto sign-in minted one, and the script had to revoke it again.)
async function signUpOutOfBand(apiOrigin, webOrigin, email, password) {
  const res = await fetch(`${apiOrigin}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: webOrigin },
    body: JSON.stringify({ name: '', email, password }),
  })
  if (!res.ok) fail(`out-of-band sign-up failed for ${email}: ${res.status} ${await res.text()}`)
  if (res.headers.get('set-cookie')) fail('out-of-band sign-up set a cookie: sign-up must not create a session (ADR-0109).')
}

/**
 * Derives the SAME `{ browser, os }` label `apps/mobile-web/src/screens/device/deviceContext.ts`'s
 * `parseUserAgent` would produce, from A's REAL `navigator.userAgent` — deliberately re-derived
 * at runtime rather than hard-coded, so this assertion proves "the approval screen shows what A
 * actually is" and stays correct if this script is ever run on a non-Linux/non-Chromium host,
 * rather than encoding today's CI runner's OS as an assumption. Intentionally only the two
 * branches this environment can produce (Chromium/Linux or Chromium/macOS) — the resolvable-vs-
 * unresolvable region two-branch requirement (AC-3) is proven at the unit layer
 * (`GeraetefreigabeScreen.test.tsx`, mocked UA strings); this file proves the ONE real branch a
 * real headless Chromium run can actually produce end to end.
 */
function expectedLabelFromRealUserAgent(userAgent) {
  const browser = /Chrome\//.test(userAgent) ? 'Chrome' : null
  const os = /Linux/.test(userAgent) ? 'Linux' : /Mac OS X/.test(userAgent) ? 'macOS' : /Windows NT/.test(userAgent) ? 'Windows' : null
  if (!browser || !os) {
    fail(`expectedLabelFromRealUserAgent: could not derive an expected browser/OS label from ${JSON.stringify(userAgent)} — this script's own parsing needs a new branch, not the app's.`)
  }
  return { browser, os }
}

// `loginOwlLayers`/`assertOwlEntranceOpacity` (#263, Musti's F2) lived here — removed by #283/C3:
// the QR column no longer has an animated owl entrance to calibrate against (see this file's
// header comment for the full account, including the real-stack re-run that confirmed the rest
// of this gate's flow was never affected). Not restored as a no-op or a permanently-skipped
// call: an assertion with nothing left to assert is dead code, not a weakened check.
// `completeOnboarding` lived here too — removed with ADR-0045: a signed-in account goes straight
// to the app (no onboarding), so Context B's sign-in marker is the tab shell, not the name field.

async function main() {
  const { apiOrigin, webOrigin, sql } = await startStack()
  const browser = await launchBrowser()

  try {
    // --- Context A: desktop, wide breakpoint (QR column only renders at m/l — Decision 3a),
    // no session, ever. ---
    const contextA = await newContextAtBreakpoint(browser, 'l')
    const pageA = await contextA.newPage()
    guardAgainst429(pageA, fail, '/api/auth/')
    guardAgainst429(pageA, fail, '/v1/device/')
    const codeRequests = countRequestsTo(pageA, 'POST', '/v1/device/code')

    const codeResponsePromise = pageA.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/v1/device/code'))
    await waitForRateLimit(DEVICE_CODE_BUCKET, 'device-code')
    await skipSplash(pageA, webOrigin)

    // Musti's #263 review (F2) used to sample the QR column's own owl-entrance animation right
    // here, racing it against the still-in-flight device-code mint. Removed by #283/C3 — see
    // this file's header comment for the full account. Nothing replaces it: there is no longer
    // a custom animation on this screen for a control-proof to calibrate against.

    const codeResponse = await codeResponsePromise
    if (codeResponse.status() !== 201) fail(`POST /v1/device/code returned ${codeResponse.status()}, expected 201.`)
    const deviceCode = await codeResponse.json()
    assertRequestCount(codeRequests, '/v1/device/code', 1, 'Context A device-code mint (AC-6)')

    await pageA.getByText(deviceCode.userCode, { exact: true }).waitFor({ state: 'visible', timeout: 5_000 })
    console.log(`[device-authorization] AC-6: Context A rendered user_code ${deviceCode.userCode}, matching the API response that minted it.`)

    // #302 payload proof: the rendered symbol is a real QR code and it encodes the verification URL of the very code
    // this page minted and polls on (not merely some URL). A screenshot of the symbol with its quiet zone is read
    // back with jsQR. This decodes an ideal screenshot: it says nothing about error-correction margin under a real
    // camera (that is the geometry unit test's job in QrMark.test.tsx), and its own controls are in
    // e2e/harness/qr-readback.test.mjs (a damaged or different symbol must not pass).
    const qrScreenshot = await pageA.locator('[data-testid="qr-mark-quiet-zone"]').screenshot()
    const qrReadback = compareQrPayload(qrScreenshot, deviceCode.verificationUriComplete)
    if (!qrReadback.ok) fail(`#302 QR readback: ${qrReadback.reason}.`)
    console.log(`[device-authorization] #302: the rendered QR decodes to the minted code's verificationUriComplete (${deviceCode.verificationUriComplete}).`)

    const aUserAgent = await pageA.evaluate(() => navigator.userAgent)
    const expectedLabel = expectedLabelFromRealUserAgent(aUserAgent)

    // --- Context B: an already-verified account, signed in for real, then opening the
    // verification URL directly (AC-2's "phone already has a session" branch). ---
    const contextB = await newContextAtBreakpoint(browser, 's')
    const pageB = await contextB.newPage()
    guardAgainst429(pageB, fail, '/api/auth/')
    guardAgainst429(pageB, fail, '/v1/device/')

    const email = `device-auth-${Date.now()}@beispiel.de`
    await waitForRateLimit(AUTH_BUCKET, 'sign-up/email')
    await signUpOutOfBand(apiOrigin, webOrigin, email, TEST_PASSWORD)
    // Pre-verified — REQ-014 describes "an account holder already signed in on their phone", not
    // a fresh unverified sign-up; verifying here keeps the flow on its own critical path instead
    // of detouring through LoginScreen's unrelated unverified-banner stage (already covered by
    // visibility-refetch.mjs) on the way to Onboarding → Profil.
    sql(verifyEmailSql(email))

    const signInRequests = countRequestsTo(pageB, 'POST', '/api/auth/sign-in/email')
    await skipSplash(pageB, webOrigin)
    await revealLogin(pageB)
    await pageB.getByPlaceholder(COPY.loginEmailPlaceholder).fill(email)
    await pageB.getByPlaceholder(COPY.loginPasswordPlaceholder).fill(TEST_PASSWORD)
    await waitForRateLimit(AUTH_BUCKET, 'sign-in/email')
    await pageB.getByRole('button', { name: COPY.loginSubmit }).click()
    await completeSecondFactor(pageB, email, TEST_PASSWORD, 'device-authorization')
    // ADR-0045 (value-first funnel): a signed-in account goes straight to the app — no
    // onboarding. The tab shell (Profil tab visible) IS the proof of a real sign-in here.
    await pageB.getByRole('tab', { name: COPY.profilTab }).waitFor({ state: 'visible', timeout: 10_000 })
    assertRequestCount(signInRequests, '/sign-in/email', 1, 'Context B real sign-in')
    console.log('[device-authorization] Context B signed in for real (landed in the app shell, ADR-0045 funnel).')

    const pendingRequests = countRequestsTo(pageB, 'GET', '/v1/device/pending')
    const pendingResponsePromise = pageB.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes('/v1/device/pending'))
    await waitForRateLimit(DEVICE_PENDING_BUCKET, 'device-pending')
    await pageB.goto(deviceCode.verificationUriComplete)
    const pendingResponse = await pendingResponsePromise
    if (pendingResponse.status() !== 200) fail(`GET /v1/device/pending returned ${pendingResponse.status()}, expected 200.`)
    const pending = await pendingResponse.json()
    assertRequestCount(pendingRequests, '/v1/device/pending', 1, 'Context B match-verification fetch')

    if (pending.userCode !== deviceCode.userCode) {
      fail(`AC-3: /v1/device/pending returned user_code ${pending.userCode}, expected A's own ${deviceCode.userCode} — B is not looking at A's request.`)
    }
    if (pending.status !== 'pending') fail(`AC-3: expected status 'pending' before approval, got ${JSON.stringify(pending.status)}.`)

    // --- AC-3: the rendered browser/OS/region/time are what A actually is, not static text. ---
    await pageB.getByText(COPY.approvalQuestion).waitFor({ state: 'visible', timeout: 5_000 })
    await pageB.getByText(COPY.approvalWarning).waitFor({ state: 'visible' })

    const browserValue = await pageB.getByText(COPY.contextBrowserLabel).locator('..').getByText(expectedLabel.browser, { exact: true }).count()
    if (browserValue < 1) fail(`AC-3: approval screen did not render browser=${expectedLabel.browser} (A's real navigator.userAgent: ${aUserAgent}).`)

    const osValue = await pageB.getByText(COPY.contextOsLabel).locator('..').getByText(expectedLabel.os, { exact: true }).count()
    if (osValue < 1) fail(`AC-3: approval screen did not render os=${expectedLabel.os} (A's real navigator.userAgent: ${aUserAgent}).`)

    // Region: CI/this environment has no public IP for Fastify's request.ip to resolve, so the
    // ONLY branch this real-stack run can honestly prove is the fail-closed "unknown" one — the
    // resolvable-country branch is the API's own RegionResolver unit tests' job, not this
    // script's (see this function's own doc comment above).
    if (pending.region !== 'unknown') {
      fail(`AC-3 region: expected the fail-closed 'unknown' sentinel in this environment (no public source IP), got ${JSON.stringify(pending.region)}.`)
    }
    const regionValue = await pageB.getByText(COPY.contextRegionLabel).locator('..').getByText(COPY.unknownRegion, { exact: true }).count()
    if (regionValue < 1) fail(`AC-3: approval screen did not render "${COPY.unknownRegion}" for the unresolved region.`)

    if (!pending.requestedAt) fail('AC-3: /v1/device/pending returned no requestedAt.')
    const requestedAgeMs = Date.now() - new Date(pending.requestedAt).getTime()
    if (requestedAgeMs < 0 || requestedAgeMs > 5 * 60_000) {
      fail(`AC-3 time: requestedAt ${pending.requestedAt} is not within a plausible 5-minute window of now.`)
    }
    console.log('[device-authorization] AC-3: approval screen renders A\'s real browser/OS, the fail-closed region sentinel, and a plausible time.')

    // --- Musti's #263 review, F2: `probeColourAtPoint`, both halves, on the real approve
    // button — a known-good coordinate (the button's own fill) and a deliberately wrong one
    // (the page background outside it), so a systematically-shifted or hard-coded-return crop
    // can't pass by coincidence. Read the button's real `boundingBox()` rather than a fixed
    // offset — a fragile literal here would defeat the point of reading the ACTUAL rendered
    // geometry. The probe point is offset from the box's top-left corner, not its centre: the
    // button's own label text sits centred and its ink-brown glyphs are NOT `FUNKE_RGB`
    // (confirmed directly — see this file's PR record), so a centre probe would fail for a
    // reason that has nothing to do with what this instrument is proving. ---
    const approveButton = pageB.getByRole('button', { name: COPY.approveConfirm })
    const approveButtonBox = await approveButton.boundingBox()
    if (!approveButtonBox) fail('probeColourAtPoint calibration: the approve button has no bounding box — not rendered?')
    const knownGoodColour = await probeColourAtPoint(pageB, approveButtonBox.x + 10, approveButtonBox.y + 10)
    if (!coloursMatch(knownGoodColour, FUNKE_RGB)) {
      fail(`probeColourAtPoint (known-good half): expected the approve button's own fill (${JSON.stringify(FUNKE_RGB)}, t.color.funke) near its corner, read ${JSON.stringify(knownGoodColour)} instead.`)
    }
    const knownWrongColour = await probeColourAtPoint(pageB, 5, 5)
    if (coloursMatch(knownWrongColour, FUNKE_RGB)) {
      fail(`probeColourAtPoint (deliberately-wrong half): the page corner (5,5) read the BUTTON's own fill colour (${JSON.stringify(knownWrongColour)}) — the crop is not position-specific (a device-pixel-ratio offset or a hard-coded return would produce exactly this).`)
    }
    if (!coloursMatch(knownWrongColour, GRUND_RGB)) {
      fail(`probeColourAtPoint (deliberately-wrong half): expected the page background (${JSON.stringify(GRUND_RGB)}, t.color.grund) at (5,5), read ${JSON.stringify(knownWrongColour)} instead.`)
    }
    console.log('[device-authorization] probeColourAtPoint: reads the approve button\'s real painted fill, and correctly does NOT read it at an unrelated coordinate.')

    // --- Approve. `device.service.ts#approve` carries no `@Throttle` guard at all (checked
    // directly — unlike requestCode/getPending, approve() has no throttler guard), so there
    // is no bucket to pace against here; nothing to wait for before this click. ---
    const approveRequests = countRequestsTo(pageB, 'POST', '/v1/device/approve')
    const approveResponsePromise = pageB.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/v1/device/approve'))
    await approveButton.click()
    const approveResponse = await approveResponsePromise
    if (approveResponse.status() !== 200) fail(`POST /v1/device/approve returned ${approveResponse.status()}, expected 200.`)
    assertRequestCount(approveRequests, '/v1/device/approve', 1, 'Context B approval')
    await pageB.getByText(COPY.approvedHeading).waitFor({ state: 'visible', timeout: 5_000 })
    console.log('[device-authorization] AC-5 (approval half): B approved via one tap; the approved confirmation renders.')

    // --- FINDING (see this file's header): nothing polls POST /v1/device/token from the
    // frontend, so this assertion is expected to fail today. Written honestly rather than
    // softened — see the header block for the full report. `deviceCode.interval` is the RFC 8628
    // client-poll cadence the API itself hands back; the timeout below gives a hypothetical
    // future poller several cycles of it plus slack, not an arbitrary number. ---
    const pollTimeoutMs = (Number(deviceCode.interval || 5) * 4 + 15) * 1000
    try {
      await pageA.waitForURL((url) => url.pathname === '/app' || url.pathname === '/onboarding', { timeout: pollTimeoutMs })
    } catch {
      fail(
        'AC-5 (the desktop-signs-in half) / REQ-014: Context A never became signed in within ' +
          `${pollTimeoutMs}ms of B's approval. This is the reported gap, not a flake — ` +
          'apps/mobile-web/src/auth/useDeviceQrCode.ts never calls POST /v1/device/token, so ' +
          "nothing on the desktop side ever learns the code was approved. See this file's header " +
          'comment for the full finding and repro.',
      )
    }
    console.log('[device-authorization] AC-5: Context A completed its own poll and is signed in.')

    // --- Everything below is unreachable until the finding above is fixed; written now so the
    // acceptance criterion is complete and ready, not because it has been run to a verdict. ---

    const aCookies = await contextA.cookies(apiOrigin)
    const sessionCookie = aCookies.find((c) => c.httpOnly)
    if (!sessionCookie) fail('Post-poll: Context A has no httpOnly session cookie on the API origin.')
    const sessionToken = decodeURIComponent(sessionCookie.value).split('.').slice(0, -1).join('.')
    // The table holds only the hash of a session token (audit 2026-12-02): the row is found by `sha256:` + SHA-256 of
    // the token, and a lookup by the raw token finds nothing.
    const storedToken = `sha256:${createHash('sha256').update(sessionToken).digest('hex')}`
    if (sql(`SELECT count(*) FROM "Session" WHERE token = '${sessionToken.replace(/'/g, "''")}'`) !== '0') fail('Post-poll: the Session table holds the raw session token.')
    const sessionRow = sql(`SELECT "id", "ipAddress", "userAgent" FROM "Session" WHERE token = '${storedToken}'`)
    if (!sessionRow) fail(`Post-poll: no Session row found for the hash of A's own token.`)
    // Address and user agent are ciphertext at rest (ADR-0109), so the row proves only that both are stored
    // encrypted; what they say is read the way the app reads it, from A's own session list.
    const [sessionId, storedIp, storedUserAgent] = sessionRow.split('|')
    for (const [column, value] of [['ipAddress', storedIp], ['userAgent', storedUserAgent]]) {
      if (value && !/^v\d+\.aesgcm256\./.test(value)) fail(`Post-poll: Session.${column} is stored in plain text (${JSON.stringify(value)}).`)
    }
    // ADR-0027 / #303: the device list must work for a session that is not new. better-auth's default freshAge
    // refuses `/list-sessions` to a session older than a day, and the product sets `freshAge: 0` so it never does.
    // A session this script created seconds ago passes under either setting, so the row is aged past the default
    // first; with freshAge restored, the request below answers 403 and this gate fails.
    if (!/^[A-Za-z0-9_-]+$/.test(sessionId)) fail(`Post-poll: unexpected Session.id shape (${JSON.stringify(sessionId)}).`)
    sql(`UPDATE "Session" SET "createdAt" = now() - interval '25 hours', "updatedAt" = now() - interval '25 hours' WHERE "id" = '${sessionId}'`)
    const listed = await contextA.request.get(`${apiOrigin}/api/auth/list-sessions`, { headers: { origin: webOrigin } })
    if (!listed.ok()) fail(`Post-poll: A could not list its own sessions with a session older than a day (${listed.status()}); see ADR-0027 (session.freshAge).`)
    const sessions = await listed.json()
    // The list identifies sessions by id and never hands a session token to the page (WEB-22).
    if (sessions.some((session) => 'token' in session)) fail('Post-poll: the session list exposes session tokens to JavaScript.')
    const own = sessions.find((session) => session.id === sessionId)
    if (!own) fail(`Post-poll: A's session list does not contain A's own session.`)
    const sessionIp = own.ipAddress
    const sessionUserAgent = own.userAgent
    if (!sessionUserAgent || !sessionUserAgent.includes('Chrome/')) {
      fail(`Post-poll: Session.userAgent (${JSON.stringify(sessionUserAgent)}) does not reflect A's real Chromium User-Agent.`)
    }
    console.log(`[device-authorization] Post-poll: Session row for A carries ipAddress=${sessionIp}, a real Chromium userAgent.`)

    // --- NEW FINDING (2026-08-04 T1 re-run, not the polling gap — that one is now CLOSED): the
    // approved confirmation screen (`GeraetefreigabeScreen`'s `approved` branch, above) is a real
    // dead end. `DeviceScreen`'s `/device` route is NOT wrapped in `TabbedShell` (see App.tsx:
    // only `AppRoute` mounts `TabbedShell`/the tab bar) — after B approves, B sees "Erledigt" with
    // no button, link, or tab bar back into the app. B's browser back button has nothing useful to
    // go to either (this script's own `pageB.goto(deviceCode.verificationUriComplete)` is a fresh
    // navigation, exactly what tapping a real QR/link on a phone does — there is no prior in-app
    // history to go back to). Manually confirmed: a signed-in user who types/bookmarks `/app`
    // directly DOES land in Cockpit with the tab bar (session cookie alone gates nothing on that
    // route) — so the session and the tab bar both work, there is just no AFFORDANCE from this
    // screen to reach them. REQ-014's own acceptance text requires sessions to be "individually
    // listed and revocable from Profil" — reachable in principle, but only by a user who thinks to
    // hand-edit the URL, which is not a real affordance. Routed around below (`pageB.goto(webOrigin
    // + '/app')`) so the revocation mechanism itself can still be proven; the missing affordance is
    // reported to Musti/Kaan as its own, separate finding — see this run's PR comment.
    await pageB.goto(`${webOrigin}/app`)
    await pageB.getByRole('tab', { name: COPY.profilTab }).waitFor({ state: 'visible', timeout: 5_000 })

    // --- AC-5 (the revocation half): from B's own device list, revoke A's session; A's next
    // request is rejected while B's own keeps succeeding. ---
    await pageB.getByRole('tab', { name: COPY.profilTab }).click()
    await pageB.locator('[data-testid^="geraet-zeile"]').first().waitFor({ state: 'visible', timeout: 5_000 })
    // Rows by their own testID: the profile has a separate "Abmelden" button now (WEB-8), so the copy no
    // longer identifies a device row.
    const rows = pageB.locator('[data-testid^="geraet-zeile"]')
    const rowCountBefore = await rows.count()
    if (rowCountBefore !== 2) fail(`AC-5 revoke: expected exactly 2 device rows (B's own + A's QR-authorized one), found ${rowCountBefore}.`)

    // The non-current row is A's. Rows carry their own testID (`geraet-zeile-aktuell` for this device), so the
    // choice does not depend on list order — `listSessions()` guarantees none, and picking by position once revoked
    // B's own session. The visible badge must agree with the testID.
    const currentBadgeCount = await pageB.getByText(COPY.devicesCurrentBadge).count()
    if (currentBadgeCount !== 1) fail(`AC-5 revoke: expected exactly one row marked "${COPY.devicesCurrentBadge}", found ${currentBadgeCount}.`)

    const nonCurrentRow = pageB.locator('[data-testid="geraet-zeile"]')
    if ((await nonCurrentRow.count()) !== 1) {
      fail(`AC-5 revoke: expected exactly 1 non-current device row (A's), found ${await nonCurrentRow.count()}.`)
    }
    if ((await nonCurrentRow.getByText(COPY.devicesCurrentBadge).count()) !== 0) fail('AC-5 revoke: the non-current row carries the current-device badge.')
    await nonCurrentRow.locator('[data-testid="geraet-abmelden"]').click()
    // The revoked row leaves the list once the revoke is through; wait for that instead of a fixed pause.
    await nonCurrentRow.waitFor({ state: 'detached', timeout: 10_000 })

    // A hard guard against the exact class of accident this run caught: if B's own session got
    // revoked instead of A's, B is redirected to /login by `onSignedOut` — assert that did NOT
    // happen, so a regression of THIS bug fails loudly here rather than surfacing as the
    // downstream "B's own session stopped working" assertion a few lines down (same root cause,
    // worse message).
    if (new URL(pageB.url()).pathname === '/login') {
      fail("AC-5 revoke: Context B was redirected to /login after the revoke click — B's OWN current session was revoked, not A's. This is the exact wrong-row-selection class this script itself hit; see this file's comment above.")
    }

    const aSessionCheck = await pageA.evaluate(
      async (origin) => {
        const res = await fetch(`${origin}/api/auth/get-session`, { credentials: 'include' })
        const body = await res.json().catch(() => null)
        return { status: res.status, session: body }
      },
      apiOrigin,
    )
    if (aSessionCheck.session?.session) {
      fail(`AC-5 revoke: Context A's session is still accepted after B revoked it from the device list (get-session status ${aSessionCheck.status}).`)
    }

    const bSessionCheck = await pageB.evaluate(
      async (origin) => {
        const res = await fetch(`${origin}/api/auth/get-session`, { credentials: 'include' })
        const body = await res.json().catch(() => null)
        return { status: res.status, session: body }
      },
      apiOrigin,
    )
    if (!bSessionCheck.session?.session) {
      fail(`AC-5 revoke: Context B's OWN session stopped working after revoking A's — over-broad revoke (status ${bSessionCheck.status}).`)
    }
    console.log("[device-authorization] AC-5: revoking A's session from B's device list rejects A's next request while B's own keeps succeeding.")

    console.log('[device-authorization] PASS — full REQ-014 round trip proven against the real stack.')
  } finally {
    await closeBrowser(browser)
  }
}

main().catch((error) => {
  console.error('[device-authorization] FAIL —', error?.message ?? error)
  process.exit(1)
})
