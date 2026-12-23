// REQ-011 — DSGVO export/delete (ADR-0013). Real Postgres, real HTTP against the
// actual `buildApp()` boot (never `.inject()`), same convention as every other
// acceptance suite (ADR-0010/ADR-0012).
//
// This file covers the deletion half (BE-B, #128); the export half (BE-A, #127) lives
// in the sibling `req-011-export.test.ts`. Both were built on parallel branches, which
// is why they are split across two files rather than one — keep the split, it maps to
// the two endpoints. Backend is a single track again (ADR-0015), so there is no longer
// a second author to coordinate with before editing either file.
import { hashSessionToken } from '../../src/session/hashed-session-token-adapter.js'
import { describe, expect, it } from 'vitest'
import { baseUrl, prisma, signInAgain, signUp as signUpAccount, useAcceptanceServer, verifyAndSignIn } from '../support/acceptance-server.js'

const ALLOWED_ORIGIN = 'https://allowed.example.com'
// See req-005/req-009/req-010: Node's fetch() sends Sec-Fetch-Mode by default, so every
// state-changing better-auth call needs a trusted Origin, same as a real browser.
const TRUSTED_ORIGIN_HEADERS = { origin: ALLOWED_ORIGIN }

const STRONG_PASSWORD = 'a-fine-strong-password-1'

describe('REQ-011 T1 — DELETE /v1/account, against the real server (ADR-0013)', () => {
  useAcceptanceServer({
    env: {
      GUEST_SESSION_SECRET: 'req-011-secret',
      BETTER_AUTH_SECRET: 'req-011-better-auth-secret-0123456789',
      BETTER_AUTH_URL: 'http://127.0.0.1:39995',
      CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    },
    cleanup: async () => {
      await prisma.session.deleteMany()
      await prisma.account.deleteMany()
      await prisma.verification.deleteMany()
      await prisma.user.deleteMany()
      await prisma.profile.deleteMany()
      await prisma.legalHold.deleteMany()
      await prisma.$executeRawUnsafe(`DELETE FROM "TaxDataAccessLog"`)
    },
  })

  /** Signs a brand-new account up (fresh session — createdAt is "now") and returns its
   *  userId + session cookie, ready to drive PUT /v1/profile or DELETE /v1/account. */
  const signUp = (email: string) => signUpAccount(email, { password: STRONG_PASSWORD, name: 'REQ-011' })

  async function saveProfile(cookie: string, steuerId: string): Promise<void> {
    const response = await fetch(`${baseUrl}/v1/profile`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ firstName: 'Erika', lastName: 'Musterfrau', steuerId, steuernummer: null }),
    })
    expect(response.status).toBe(200)
  }

  /** Backdates a signed-in account's session past the fresh-auth window (ADR-0013 §6),
   *  so DELETE /v1/account is forced onto the password-re-verification branch.
   *
   *  The `Set-Cookie` value is better-auth's own `<token>.<HMAC signature>` envelope,
   *  URL-encoded (see `better-auth/cookies`) — only the `<token>` part before the first
   *  `.` is the raw value stored in the `Session.token` column. An earlier version of
   *  this helper matched on the *whole* cookie value (signature included), which never
   *  matched any row: `updateMany` silently updated zero rows, the session never
   *  actually went stale, and both this test and the rate-limit test below passed the
   *  fresh-auth branch on the very first (unauthenticated-as-stale) attempt — a bug in
   *  the test, caught by the real-Postgres integration run before this reached review. */
  async function makeSessionStale(cookie: string): Promise<void> {
    const rawValue = decodeURIComponent(cookie.split('=').slice(1).join('='))
    const token = hashSessionToken(rawValue.split('.')[0]!)
    const staleCreatedAt = new Date(Date.now() - 10 * 60 * 1000) // 10 minutes ago
    const { count } = await prisma.session.updateMany({ where: { token }, data: { createdAt: staleCreatedAt } })
    if (count !== 1) {
      throw new Error(`makeSessionStale: expected to backdate exactly 1 session row, updated ${count}`)
    }
  }

  async function deleteAccount(cookie: string, body: Record<string, unknown>): Promise<Response> {
    return fetch(`${baseUrl}/v1/account`, {
      method: 'DELETE',
      headers: { cookie, 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify(body),
    })
  }

  it('irrecoverability — a fresh session deletes the Profile row for real (no soft-delete flag), and the response is honest', async () => {
    const { userId, cookie } = await signUp('req011-happy@example.com')
    await saveProfile(cookie, '02476291358')

    const response = await deleteAccount(cookie, { confirm: true })
    expect(response.status).toBe(200)
    const result = (await response.json()) as {
      deleted: { profile: boolean; account: boolean }
      retainedAnonymisedAuditRows: number
      retainedUnderLegalHold: number
    }

    // Secrets-excluded, honest shape (ADR-0013 §8) — exactly these top-level keys; legalHolds says what a hold kept (P7).
    expect(Object.keys(result).sort()).toEqual(['deleted', 'legalHolds', 'retainedAnonymisedAuditRows', 'retainedUnderLegalHold'])
    expect(result.deleted).toEqual({ profile: true, account: true })
    expect(result.retainedAnonymisedAuditRows).toBeGreaterThan(0)
    expect(result.retainedUnderLegalHold).toBe(0)

    // Genuine server-side erasure — the row is gone, not flagged.
    const profile = await prisma.profile.findUnique({ where: { userId } })
    expect(profile).toBeNull()
    // The better-auth account, its session and its verification token are all gone too.
    const user = await prisma.user.findUnique({ where: { id: userId } })
    expect(user).toBeNull()
    const sessions = await prisma.session.findMany({ where: { userId } })
    expect(sessions).toHaveLength(0)
    const verifications = await prisma.verification.findMany({ where: { identifier: 'req011-happy@example.com' } })
    expect(verifications).toHaveLength(0)

    // The client's session cookie is cleared (ADR-0013's frozen contract).
    const setCookies = response.headers.getSetCookie()
    const cleared = setCookies.find((c) => c.startsWith(cookie.split('=')[0] + '='))
    expect(cleared).toBeDefined()
    expect(cleared).toMatch(/Max-Age=0/)
  })

  it('audit-count preserved under anonymisation — rows are retained, only userId is severed to a tombstone', async () => {
    const { userId, cookie } = await signUp('req011-audit-count@example.com')
    await saveProfile(cookie, '02476291358')
    // A second GET appends a second (READ) audit row, so there is more than one to
    // prove the *count* survives, not just "at least one row remained".
    await fetch(`${baseUrl}/v1/profile`, { headers: { cookie } })

    const beforeCount = await prisma.taxDataAccessLog.count({ where: { userId } })
    expect(beforeCount).toBeGreaterThanOrEqual(2)

    const response = await deleteAccount(cookie, { confirm: true })
    expect(response.status).toBe(200)

    // No row was deleted — the total row count for this now-anonymised history is
    // unchanged, only accessible under the tombstone id instead of the real userId.
    const stillUnderRealUserId = await prisma.taxDataAccessLog.count({ where: { userId } })
    expect(stillUnderRealUserId).toBe(0)
    const rows = await prisma.$queryRaw<{ userId: string }[]>`
      SELECT "userId" FROM "TaxDataAccessLog" WHERE "userId" LIKE 'deleted:%'
    `
    expect(rows).toHaveLength(beforeCount)
    expect(rows.every((row) => row.userId !== userId)).toBe(true)
  })

  it('trust boundary — deleting account A never touches account B’s profile, session, or audit history', async () => {
    const a = await signUp('req011-trust-a@example.com')
    await saveProfile(a.cookie, '02476291358')
    const b = await signUp('req011-trust-b@example.com')
    await saveProfile(b.cookie, '65929970489')

    const response = await deleteAccount(a.cookie, { confirm: true })
    expect(response.status).toBe(200)

    // A is gone...
    expect(await prisma.profile.findUnique({ where: { userId: a.userId } })).toBeNull()
    expect(await prisma.user.findUnique({ where: { id: a.userId } })).toBeNull()
    // ...B is completely untouched.
    const bProfile = await prisma.profile.findUnique({ where: { userId: b.userId } })
    expect(bProfile).not.toBeNull()
    expect(await prisma.user.findUnique({ where: { id: b.userId } })).not.toBeNull()
    const bAuditRows = await prisma.taxDataAccessLog.count({ where: { userId: b.userId } })
    expect(bAuditRows).toBeGreaterThan(0)

    // There is no id parameter to even attempt to forge with (ADR-0013 §6) — an extra
    // body field is simply rejected by the global ValidationPipe's
    // forbidNonWhitelisted, proving the surface is structurally closed, not merely
    // "not exploited in this test".
    const forged = await deleteAccount(b.cookie, { confirm: true, userId: 'someone-elses-id' })
    expect(forged.status).toBe(400)
    expect(await prisma.user.findUnique({ where: { id: b.userId } })).not.toBeNull()
  })

  it('confirmation gate — omitted or false `confirm` is rejected with 400, and nothing is torn down', async () => {
    const { userId, cookie } = await signUp('req011-confirm-gate@example.com')
    await saveProfile(cookie, '02476291358')

    const omitted = await deleteAccount(cookie, {})
    expect(omitted.status).toBe(400)
    const falseConfirm = await deleteAccount(cookie, { confirm: false })
    expect(falseConfirm.status).toBe(400)

    // Neither request came anywhere near the teardown transaction.
    expect(await prisma.profile.findUnique({ where: { userId } })).not.toBeNull()
    expect(await prisma.user.findUnique({ where: { id: userId } })).not.toBeNull()
  })

  it('atomicity/rollback — an injected mid-transaction failure rolls back the entire teardown, nothing partially deleted', async () => {
    const { userId, cookie } = await signUp('req011-atomic@example.com')
    await saveProfile(cookie, '02476291358')
    const auditRowsBefore = await prisma.taxDataAccessLog.count({ where: { userId } })

    const { deleteAccountTransaction } = await import('../../src/account/delete-account-transaction.prisma.js')
    await expect(
      deleteAccountTransaction(prisma, userId, {
        simulateFailureAfterProfileStep: () => {
          throw new Error('simulated mid-transaction failure (REQ-011 ATDD)')
        },
      }),
    ).rejects.toThrow('simulated mid-transaction failure')

    // Nothing committed — not the Profile delete that ran earlier in the same
    // transaction, not the audit anonymisation/account teardown that never ran at all.
    const profile = await prisma.profile.findUnique({ where: { userId } })
    expect(profile).not.toBeNull()
    const user = await prisma.user.findUnique({ where: { id: userId } })
    expect(user).not.toBeNull()
    const auditRowsAfter = await prisma.taxDataAccessLog.count({ where: { userId } })
    expect(auditRowsAfter).toBe(auditRowsBefore)
  })

  it('Löschschutz — without an active hold, deletion proceeds normally', async () => {
    const { userId, cookie } = await signUp('req011-no-hold@example.com')
    await saveProfile(cookie, '02476291358')

    const response = await deleteAccount(cookie, { confirm: true })
    expect(response.status).toBe(200)
    const result = (await response.json()) as { deleted: { profile: boolean }; retainedUnderLegalHold: number }
    expect(result.deleted.profile).toBe(true)
    expect(result.retainedUnderLegalHold).toBe(0)
    expect(await prisma.profile.findUnique({ where: { userId } })).toBeNull()
  })

  it('Löschschutz — an active hold on "profile" exempts the row, but the account is still torn down', async () => {
    const { userId, cookie } = await signUp('req011-active-hold@example.com')
    await saveProfile(cookie, '02476291358')
    await prisma.legalHold.create({
      data: { userId, resource: 'profile', holdUntil: new Date(Date.now() + 60 * 60 * 1000) },
    })

    const response = await deleteAccount(cookie, { confirm: true })
    expect(response.status).toBe(200)
    const result = (await response.json()) as {
      deleted: { profile: boolean; account: boolean }
      retainedUnderLegalHold: number
    }
    expect(result.deleted).toEqual({ profile: false, account: true })
    expect(result.retainedUnderLegalHold).toBeGreaterThanOrEqual(1)

    // The tax-data-adjacent row is retained under legal obligation...
    const profile = await prisma.profile.findUnique({ where: { userId } })
    expect(profile).not.toBeNull()
    // ...but the account/login identity is still fully gone (ADR-0013's frozen
    // contract types `account` as always `true` — Löschschutz never exempts login).
    expect(await prisma.user.findUnique({ where: { id: userId } })).toBeNull()
  })

  // Art. 17 covers the tax figures, not only the profile: these tables carry no FK to
  // User, so before this case they silently survived "Konto löschen".
  async function seedTaxData(userId: string): Promise<void> {
    await prisma.taxYear.create({ data: { userId, taxYear: 2025, baseEstimate: 0, openItems: 0 } })
    await prisma.capital.create({ data: { userId, taxYear: 2025 } })
    await prisma.lstb.create({ data: { userId, taxYear: 2025 } })
    await prisma.rentalProperty.create({ data: { userId, taxYear: 2025 } })
  }

  async function countTaxData(userId: string): Promise<number> {
    const counts = await Promise.all([
      prisma.taxYear.count({ where: { userId } }),
      prisma.capital.count({ where: { userId } }),
      prisma.lstb.count({ where: { userId } }),
      prisma.rentalProperty.count({ where: { userId } }),
    ])
    return counts.reduce((sum, count) => sum + count, 0)
  }

  it('erasure reaches the tax data — every userId-keyed tax table is emptied for that user, and only that user', async () => {
    const a = await signUp('req011-taxdata-a@example.com')
    const b = await signUp('req011-taxdata-b@example.com')
    await seedTaxData(a.userId)
    await seedTaxData(b.userId)

    const response = await deleteAccount(a.cookie, { confirm: true })
    expect(response.status).toBe(200)

    expect(await countTaxData(a.userId)).toBe(0)
    expect(await countTaxData(b.userId)).toBe(4)
    for (const id of [a.userId, b.userId]) {
      await prisma.taxYear.deleteMany({ where: { userId: id } })
      await prisma.capital.deleteMany({ where: { userId: id } })
      await prisma.lstb.deleteMany({ where: { userId: id } })
      await prisma.rentalProperty.deleteMany({ where: { userId: id } })
    }
  })

  it('Löschschutz — a hold on "taxData" retains the tax tables while the account is still torn down', async () => {
    const { userId, cookie } = await signUp('req011-taxdata-hold@example.com')
    await seedTaxData(userId)
    await prisma.legalHold.create({
      data: { userId, resource: 'taxData', holdUntil: new Date(Date.now() + 60 * 60 * 1000) },
    })

    const response = await deleteAccount(cookie, { confirm: true })
    const result = (await response.json()) as { retainedUnderLegalHold: number }
    expect(result.retainedUnderLegalHold).toBeGreaterThanOrEqual(4)
    expect(await countTaxData(userId)).toBe(4)
    expect(await prisma.user.findUnique({ where: { id: userId } })).toBeNull()
    await prisma.taxYear.deleteMany({ where: { userId } })
    await prisma.capital.deleteMany({ where: { userId } })
    await prisma.lstb.deleteMany({ where: { userId } })
    await prisma.rentalProperty.deleteMany({ where: { userId } })
  })

  it('Löschschutz — an expired hold (holdUntil in the past) does not exempt anything', async () => {
    const { userId, cookie } = await signUp('req011-expired-hold@example.com')
    await saveProfile(cookie, '02476291358')
    await prisma.legalHold.create({
      data: { userId, resource: 'profile', holdUntil: new Date(Date.now() - 60 * 60 * 1000) },
    })

    const response = await deleteAccount(cookie, { confirm: true })
    expect(response.status).toBe(200)
    const result = (await response.json()) as { deleted: { profile: boolean }; retainedUnderLegalHold: number }
    expect(result.deleted.profile).toBe(true)
    expect(result.retainedUnderLegalHold).toBe(0)
    expect(await prisma.profile.findUnique({ where: { userId } })).toBeNull()
  })

  it('a guest session (no real account) cannot delete — there is no account here to tear down', async () => {
    const response = await fetch(`${baseUrl}/v1/account`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ confirm: true }),
    })
    expect(response.status).toBe(403)
  })

  it('fresh-auth — with a second factor a stale session is rejected without a password and with the right one alone; signing in again deletes', async () => {
    const { userId, cookie } = await signUp('req011-fresh-auth@example.com')
    await saveProfile(cookie, '02476291358')
    await makeSessionStale(cookie)

    const withoutPassword = await deleteAccount(cookie, { confirm: true })
    expect(withoutPassword.status).toBe(400)
    expect(await prisma.profile.findUnique({ where: { userId } })).not.toBeNull()

    // The account has a second factor (ADR-0117): the right password alone is no proof for it.
    const withCorrectPassword = await deleteAccount(cookie, { confirm: true, password: STRONG_PASSWORD })
    expect(withCorrectPassword.status).toBe(403)
    expect(((await withCorrectPassword.json()) as { code?: string }).code).toBe('SECOND_FACTOR_REQUIRED')
    expect(await prisma.profile.findUnique({ where: { userId } })).not.toBeNull()

    const afterSigningInAgain = await deleteAccount(await signInAgain('req011-fresh-auth@example.com', STRONG_PASSWORD), { confirm: true })
    expect(afterSigningInAgain.status).toBe(200)
    expect(await prisma.profile.findUnique({ where: { userId } })).toBeNull()
  })

  // An account from before the rule that has not set its factor up yet may only delete itself (ADR-0117). It has no
  // second factor to prove itself with, so the password in the request is its proof.
  it('fresh-auth — without a second factor a stale session is rejected without a password, and with a wrong one, but succeeds with the right one', async () => {
    const email = 'req011-fresh-auth-no-factor@example.com'
    const created = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ email, password: STRONG_PASSWORD, name: 'REQ-011' }),
    })
    expect(created.status).toBe(200)
    const signedIn = await verifyAndSignIn(email, STRONG_PASSWORD, { enrollSecondFactor: false })
    expect(signedIn.status).toBe(200)
    const cookie = signedIn.headers.getSetCookie().find((line) => line.includes('session_token='))!.split(';')[0]!
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email } })
    await makeSessionStale(cookie)

    const withoutPassword = await deleteAccount(cookie, { confirm: true })
    expect(withoutPassword.status).toBe(400)
    expect(await prisma.user.findUnique({ where: { id: userId } })).not.toBeNull()

    const withWrongPassword = await deleteAccount(cookie, { confirm: true, password: 'definitely-wrong' })
    expect(withWrongPassword.status).toBe(401)
    expect(await prisma.user.findUnique({ where: { id: userId } })).not.toBeNull()

    const withCorrectPassword = await deleteAccount(cookie, { confirm: true, password: STRONG_PASSWORD })
    expect(withCorrectPassword.status).toBe(200)
    expect(await prisma.user.findUnique({ where: { id: userId } })).toBeNull()
  })

  it('repeated wrong-password delete attempts trip the throttler limit on the re-verification step', async () => {
    const { cookie } = await signUp('req011-rate-limited@example.com')
    await makeSessionStale(cookie)

    const attempts: number[] = []
    for (let i = 0; i < 12; i += 1) {
      const response = await deleteAccount(cookie, { confirm: true, password: 'definitely-wrong' })
      attempts.push(response.status)
    }

    // 3 wrong passwords are allowed per account per 10s (VERIFY_PASSWORD_THROTTLE),
    // then the throttler answers 429 before the fresh-auth check runs again.
    expect(attempts).toContain(429)
  })
})
