// REQ-014's "individually listed" clause, regression guard. Stakeholder report (real,
// cross-origin compose-stack repro): `GET /v1/profile` and `GET /api/auth/get-session` both
// succeed on a returning user's session — the header renders name + Steuer-ID — while the SAME
// screen's device list ("Angemeldete Geräte") shows a generic "check your connection" error.
//
// Root cause, found by reproducing over real cross-origin HTTP (never suspected from `.inject()`
// or from reading code alone): better-auth's own `listSessions()` endpoint carries
// `freshSessionMiddleware` (`better-auth/dist/api/routes/session.mjs:375-401`), which 403s with
// `SESSION_NOT_FRESH` once `Date.now() - session.createdAt >= session.freshAge` — default 86400s
// (24h), unrelated to the session's own 7-day `expiresIn`. Neither `/v1/profile` nor
// `/api/auth/get-session` runs that middleware, so exactly one call fails while the rest of the
// screen looks fully authenticated — the isolated-failure shape the report described.
// `better-auth.ts` now sets `session.freshAge: 0` — full reasoning, the exhaustive two-endpoint
// consumer list, and the accepted `/unlink-account` trade-off are recorded in **ADR-0027**, not
// restated here.
//
// Real Postgres, real HTTP (never `.inject()`, same reasoning as req-009-session-model.test.ts) —
// boots via the actual `buildApp()`, never a re-assembled copy.
//
// Musti's #299 review, in one line: two of the four `it`s below (the fresh-session sanity check
// and the revoke-session asymmetry check) pass identically before AND after the fix — they are
// CONTROLS that isolate the defect to exactly one endpoint, not regression guards on the change
// itself. Said explicitly on each, not left for a reader to notice by re-running them against
// main. Only the second `it` (the aged list-sessions call) and the fourth (the accepted
// `/unlink-account` loss, ADR-0027) are regression guards on this PR's own change.
import { beforeAll, describe, expect, it } from 'vitest'
import { baseUrl, prisma, signInAgain, useAcceptanceServer, verifyAndSignIn } from '../support/acceptance-server.js'

const ALLOWED_ORIGIN = 'https://allowed.example.com'

const TRUSTED_ORIGIN_HEADERS = { origin: ALLOWED_ORIGIN }

// A day past better-auth's own default `session.freshAge` (86400s) — the exact boundary the
// stakeholder's report crossed simply by leaving a local stack running/reopening the app the next
// day. Chosen relative to the library's own documented default, not to this app's (now-neutralised)
// setting, so this test still means the same thing if `session.freshAge`'s value is ever revisited.
const PAST_DEFAULT_FRESH_AGE_MS = 25 * 60 * 60 * 1000

describe('REQ-014 — device list session freshness (list-sessions must not require a fresh sign-in)', () => {
  beforeAll(() => {
    process.env.BETTER_AUTH_URL = 'http://127.0.0.1:39998'
  })

  useAcceptanceServer({
    env: {
      GUEST_SESSION_SECRET: 'req-014-freshness-secret',
      BETTER_AUTH_SECRET: 'req-014-freshness-better-auth-secret-0123456789',
      // Placeholder only — unlike `baseUrl` (the real ephemeral URL `app.listen(0, ...)` binds
      // to), `BETTER_AUTH_URL`/`resolveBetterAuthUrl()` is read once at `createBetterAuth()` construction
      // time, before the real port is known, and nothing in this file ever exercises a path that reads
      // `baseURL` back (no redirect/callback assertions here — see req-005-email-signup.test.ts for
      // those). The fixed port can't collide with `app.listen(0, ...)`'s own dynamically-assigned
      // one because this tier runs `fileParallelism: false` (vitest.integration.config.ts) — one file at
      // a time, never a second file racing this same literal (Musti's #299 review, F4).
      BETTER_AUTH_URL: 'http://127.0.0.1:0',
      CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    },
    cleanup: async () => {
      await prisma.session.deleteMany()
      await prisma.account.deleteMany()
      await prisma.user.deleteMany()
      await prisma.profile.deleteMany()
    },
  })

  it('[control, not a regression guard — passes identically before and after this PR] a session younger than the library default freshAge can list its own sessions', async () => {
    const signUp = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ email: 'req014-fresh@example.com', password: 'a-fine-strong-password-1', name: 'Req 014 Fresh' }),
    })
    expect(signUp.status).toBe(200)
    const signIn = await verifyAndSignIn('req014-fresh@example.com', 'a-fine-strong-password-1')
    const cookie = signIn.headers.get('set-cookie')!.split(';')[0]!

    const listSessions = await fetch(`${baseUrl}/api/auth/list-sessions`, { headers: { cookie, ...TRUSTED_ORIGIN_HEADERS } })
    expect(listSessions.status).toBe(200)
  })

  it('[regression guard] a genuinely returning user (session older than the library default freshAge, still inside its own expiresIn) can STILL list their own sessions — the exact regression the stakeholder hit', async () => {
    const signUp = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ email: 'req014-stale@example.com', password: 'a-fine-strong-password-1', name: 'Req 014 Stale' }),
    })
    expect(signUp.status).toBe(200)
    const signIn = await verifyAndSignIn('req014-stale@example.com', 'a-fine-strong-password-1')
    const cookie = signIn.headers.get('set-cookie')!.split(';')[0]!

    // Age the real session row directly — the real-world equivalent of "signed in
    // yesterday, opened the app again today", never a fabricated cookie.
    await prisma.session.updateMany({
      where: { user: { email: 'req014-stale@example.com' } },
      data: { createdAt: new Date(Date.now() - PAST_DEFAULT_FRESH_AGE_MS) },
    })

    // The two calls the stakeholder's report proved still succeed on this same aged session —
    // asserted here too, so a future change can't "fix" list-sessions by accidentally breaking
    // these instead.
    const profile = await fetch(`${baseUrl}/v1/profile`, { headers: { cookie } })
    expect(profile.status).toBe(200)
    const getSession = await fetch(`${baseUrl}/api/auth/get-session`, { headers: { cookie } })
    expect(getSession.status).toBe(200)
    expect(await getSession.json()).not.toBeNull()

    // The one call that was broken (403 SESSION_NOT_FRESH pre-fix — see this file's header
    // comment for the exact body better-auth returns without `session.freshAge: 0`).
    const listSessions = await fetch(`${baseUrl}/api/auth/list-sessions`, { headers: { cookie, ...TRUSTED_ORIGIN_HEADERS } })
    expect(listSessions.status).toBe(200)
    const sessions = (await listSessions.json()) as unknown[]
    expect(Array.isArray(sessions)).toBe(true)
    expect(sessions.length).toBeGreaterThan(0)
    const listed = await fetch(`${baseUrl}/v1/device/sessions`, { headers: { cookie, ...TRUSTED_ORIGIN_HEADERS } })
    expect(listed.status).toBe(200)
    const devices = await listed.json() as { id: string; region: string | null }[]
    expect(devices.length).toBeGreaterThan(0)
    for (const device of devices) {
      expect(Object.keys(device).sort()).toEqual(['id', 'region', 'updatedAt', 'userAgent'])
      expect(device.region).toBe('unknown')
      expect(sessions).toContainEqual(expect.objectContaining({ id: device.id }))
    }
    const guest = await fetch(`${baseUrl}/v1/device/sessions`)
    expect(guest.status).toBe(401)
  })

  it('[control, not a regression guard — passes identically before and after this PR] revoke-session was never gated by freshness — a device could already be revoked on a stale session; only viewing the list was broken', async () => {
    const signUp = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ email: 'req014-revoke@example.com', password: 'a-fine-strong-password-1', name: 'Req 014 Revoke' }),
    })
    expect(signUp.status).toBe(200)
    const signIn = await verifyAndSignIn('req014-revoke@example.com', 'a-fine-strong-password-1')
    const cookie = signIn.headers.get('set-cookie')!.split(';')[0]!
    const body = (await signIn.json()) as { token: string }

    await prisma.session.updateMany({
      where: { user: { email: 'req014-revoke@example.com' } },
      data: { createdAt: new Date(Date.now() - PAST_DEFAULT_FRESH_AGE_MS) },
    })

    const revoke = await fetch(`${baseUrl}/api/auth/revoke-session`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ token: body.token }),
    })
    expect(revoke.status).toBe(200)
  })

  // ADR-0027's pinned trade-off (Musti's #299 review, F2): `/unlink-account` is the OTHER real
  // consumer of `freshSessionMiddleware` in better-auth (`dist/api/routes/account.mjs`, re-verified
  // against 1.7.12) — setting `session.freshAge: 0` removes its freshness requirement too, not only
  // `list-sessions`'s. This asserts the ACCEPTED post-fix behaviour (unlink succeeds on an aged
  // session) so that trade-off is a recorded decision a future change can deliberately revisit,
  // not an unexamined side effect nobody wrote a test against.
  //
  // better-auth ^1.7 breaking change (ticket 14): `/unlink-account`'s body no longer accepts
  // `providerId` — the selector is now the local `account.id` (`accountId: z.string()`,
  // `account.mjs:262`, "Remove `providerId` from every account selector" in the 1.7 upgrade
  // guide). The body below sends that local id, not the provider-side `accountId`.
  // P6 (H2-19): the step-up rule now gates /unlink-account itself, so freshAge: 0 no longer leaves it open: an
  // aged session is refused with FRESH_AUTH_REQUIRED. The account has a second factor (ADR-0117), so a re-entered
  // password does not lift that; signing in again does.
  it('[regression guard, ADR-0027 + H2-19] /unlink-account on an aged session needs the step-up, then succeeds', async () => {
    const signUp = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ email: 'req014-unlink@example.com', password: 'a-fine-strong-password-1', name: 'Req 014 Unlink' }),
    })
    expect(signUp.status).toBe(200)
    const signIn = await verifyAndSignIn('req014-unlink@example.com', 'a-fine-strong-password-1')
    const cookie = signIn.headers.get('set-cookie')!.split(';')[0]!
    const signUpBody = (await signUp.json()) as { user: { id: string } }

    // `/unlink-account` refuses to remove a caller's only linked account
    // (`FAILED_TO_UNLINK_LAST_ACCOUNT`, account.mjs) unconditionally — a real second, linked
    // provider is required to reach the freshness check at all. Real OAuth cannot run in this
    // suite, so the second `Account` row is inserted directly (the same "construct the real DB
    // state, never a fabricated cookie" convention the other tests in this file already use for
    // an aged `Session` row) — this is exactly the row better-auth's own `/callback/google` would
    // have written had the OAuth round trip actually happened.
    await prisma.account.create({
      data: {
        userId: signUpBody.user.id,
        providerId: 'google',
        accountId: 'req014-unlink-google-sub',
      },
    })

    await prisma.session.updateMany({
      where: { user: { email: 'req014-unlink@example.com' } },
      data: { createdAt: new Date(Date.now() - PAST_DEFAULT_FRESH_AGE_MS) },
    })

    const linkedAccount = await prisma.account.findFirstOrThrow({
      where: { user: { email: 'req014-unlink@example.com' } },
    })

    const unlinkRequest = (withCookie: string = cookie): Promise<Response> =>
      fetch(`${baseUrl}/api/auth/unlink-account`, {
        method: 'POST',
        headers: { cookie: withCookie, 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
        body: JSON.stringify({ accountId: linkedAccount.id }),
      })
    const refused = await unlinkRequest()
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { code?: string }).code).toBe('FRESH_AUTH_REQUIRED')

    const stepUp = await fetch(`${baseUrl}/api/auth/verify-password`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ password: 'a-fine-strong-password-1' }),
    })
    expect(stepUp.status).toBe(403)
    expect(((await stepUp.json()) as { code?: string }).code).toBe('SECOND_FACTOR_REQUIRED')
    expect((await unlinkRequest()).status).toBe(403)

    const unlink = await unlinkRequest(await signInAgain('req014-unlink@example.com'))
    expect(unlink.status).toBe(200)
    expect(await unlink.json()).toEqual({ status: true })
  })
})
