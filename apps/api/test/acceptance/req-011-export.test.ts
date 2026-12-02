// REQ-011 (#48) — DSGVO data export, the BE-A "export" slice of ADR-0013. Real
// Postgres, real HTTP against the actual `buildApp()` boot (never `.inject()`), real
// Chromium via PlaywrightPdfRenderer (ADR-0013 §7) — the full T1 round-trip, not an
// approximation of it. Account deletion (BE-B, DELETE /v1/account) is covered by the
// sibling `req-011-export-delete.test.ts` and is intentionally out of scope here.
//
// Named after the acceptance criterion, not an implementation file, per this suite's
// own convention (see req-005/006/009/010): this is the ATDD gate CI's `integration`
// job runs, distinct from account-export.integration.test.ts's finer-grained,
// developer-level Postgres/wiring proofs.
import { beforeAll, describe, expect, it } from 'vitest'
import { baseUrl, prisma, signInAgain, useAcceptanceServer, verifyAndSignIn } from '../support/acceptance-server.js'

const ALLOWED_ORIGIN = 'https://allowed.example.com'
const TRUSTED_ORIGIN_HEADERS = { origin: ALLOWED_ORIGIN }

const PROFILE_PAYLOAD = {
  firstName: 'Anna',
  lastName: 'Beispiel',
  steuerId: '02476291358',
  steuernummer: '18181508155',
}

describe('REQ-011 — DSGVO data export (Art. 15/20), against the real server', () => {
  useAcceptanceServer({
    env: {
      GUEST_SESSION_SECRET: 'req-011-export-secret',
      BETTER_AUTH_SECRET: 'req-011-export-better-auth-secret-0123456789',
      BETTER_AUTH_URL: 'http://127.0.0.1:39995',
      CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    },
    cleanup: async () => {
      await prisma.session.deleteMany()
      await prisma.account.deleteMany()
      await prisma.user.deleteMany()
      await prisma.profile.deleteMany()
      await prisma.$executeRawUnsafe(`DELETE FROM "TaxDataAccessLog"`)
    },
  })

  beforeAll(async () => {
    await prisma.session.deleteMany()
    await prisma.account.deleteMany()
    await prisma.user.deleteMany()
    await prisma.profile.deleteMany()
    await prisma.capital.deleteMany()
    await prisma.$executeRawUnsafe(`DELETE FROM "TaxDataAccessLog"`)
  })

  async function signUpAndSaveProfile(
    email: string,
    profile: typeof PROFILE_PAYLOAD = PROFILE_PAYLOAD,
  ): Promise<{ cookie: string; userId: string }> {
    const signUp = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ email, password: 'a-fine-strong-password-1', name: 'Anna Beispiel' }),
    })
    expect(signUp.status).toBe(200)
    const body = (await signUp.json()) as { user: { id: string } }
    const signedIn = await verifyAndSignIn(email, 'a-fine-strong-password-1')
    const cookie = signedIn.headers.get('set-cookie')!.split(';')[0]!

    const put = await fetch(`${baseUrl}/v1/profile`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie, ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify(profile),
    })
    expect(put.status).toBe(200)

    return { cookie, userId: body.user.id }
  }

  it('JSON export returns the assembled data set (account + decrypted profile + empty taxData + own access log)', async () => {
    const { cookie } = await signUpAndSaveProfile('acceptance-json@example.com')

    const response = await fetch(`${baseUrl}/v1/account/export?format=json`, { headers: { cookie } })

    expect(response.status).toBe(200)
    const document = (await response.json()) as {
      schemaVersion: string
      account: { email: string }
      profile: typeof PROFILE_PAYLOAD & { createdAt: string; updatedAt: string }
      taxData: unknown[]
      accessLog: unknown[]
    }
    expect(document.schemaVersion).toBe('1.0')
    expect(document.account.email).toBe('acceptance-json@example.com')
    expect(document.profile).toMatchObject(PROFILE_PAYLOAD)
    expect(document.taxData).toEqual([])
    expect(Array.isArray(document.accessLog)).toBe(true)
  })

  it('JSON export carries the stored tax figures decrypted (Art. 15/20) — written through the real API, read back as plaintext', async () => {
    const { cookie } = await signUpAndSaveProfile('acceptance-taxdata@example.com')
    const put = await fetch(`${baseUrl}/v1/steuerjahre/2025/kapital/kapitalertraege`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ kind: 'erfasst', value: 1200 }),
    })
    expect(put.status).toBe(200)

    const response = await fetch(`${baseUrl}/v1/account/export?format=json`, { headers: { cookie } })
    const document = (await response.json()) as {
      taxData: { area: string; taxYear: number | null; fields: Record<string, unknown> }[]
    }
    const capital = document.taxData.find((entry) => entry.area === 'Kapitalerträge')
    expect(capital).toMatchObject({ taxYear: 2025, fields: { kapitalertraege: '1200' } })
    expect(capital!.fields).not.toHaveProperty('userId')
  })

  it('PDF export returns a real PDF document via the PdfRenderer seam (real Chromium, not a stub)', async () => {
    const { cookie } = await signUpAndSaveProfile('acceptance-pdf@example.com')

    const response = await fetch(`${baseUrl}/v1/account/export?format=pdf`, { headers: { cookie } })

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/application\/pdf/)
    const bytes = Buffer.from(await response.arrayBuffer())
    expect(bytes.subarray(0, 5).toString('ascii')).toBe('%PDF-')
  })

  // Found live via a real cross-origin browser QA pass on the Datenschutz screen
  // (steuereule#152) — `curl`/Node's `fetch()` never enforce CORS, so they happily read
  // `Content-Disposition` regardless of this header; only a real browser hides it from
  // page JS unless the server opts in via `Access-Control-Expose-Headers`. Without it,
  // `exportDownload.ts`'s filename read silently falls back to a generic name for every
  // deployment where the web app and API are on different origins (ADR-0011's whole
  // cross-origin architecture) — the exact class of invisible-to-non-browser-tooling bug
  // #106/#108 already taught this codebase to watch for (see cors.acceptance.test.ts).
  it('exposes Content-Disposition cross-origin so a real browser can read the export filename (ADR-0011)', async () => {
    const { cookie } = await signUpAndSaveProfile('acceptance-expose-headers@example.com')

    const response = await fetch(`${baseUrl}/v1/account/export?format=json`, {
      headers: { cookie, ...TRUSTED_ORIGIN_HEADERS },
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toMatch(/filename="steuereule-export-\d{4}-\d{2}-\d{2}\.json"/)
    const exposedHeaders = (response.headers.get('access-control-expose-headers') ?? '').toLowerCase()
    expect(exposedHeaders).toContain('content-disposition')
  })

  it('trust boundary: user A cannot export user B’s data — there is no id parameter to forge, only the guard-derived session', async () => {
    const userA = await signUpAndSaveProfile('acceptance-a@example.com', PROFILE_PAYLOAD)
    const userB = await signUpAndSaveProfile('acceptance-b@example.com', {
      ...PROFILE_PAYLOAD,
      firstName: 'Jonas',
      steuerId: '65929970489',
    })

    const exportA = (await (await fetch(`${baseUrl}/v1/account/export`, { headers: { cookie: userA.cookie } })).json()) as {
      profile: { firstName: string }
    }
    const exportB = (await (await fetch(`${baseUrl}/v1/account/export`, { headers: { cookie: userB.cookie } })).json()) as {
      profile: { firstName: string }
    }

    expect(exportA.profile.firstName).toBe('Anna')
    expect(exportB.profile.firstName).toBe('Jonas')

    // No id parameter exists anywhere on the route to smuggle another user's id
    // through — attempting one is rejected outright by the whitelisted DTO, never
    // silently ignored or honoured.
    const spoofAttempt = await fetch(`${baseUrl}/v1/account/export?userId=${userB.userId}`, {
      headers: { cookie: userA.cookie },
    })
    expect(spoofAttempt.status).toBe(400)
  })

  it('secrets are never exported: no password hash, no session/verification token, ever', async () => {
    const { cookie, userId } = await signUpAndSaveProfile('acceptance-secrets@example.com')
    const account = await prisma.account.findFirst({ where: { userId, providerId: 'credential' } })
    expect(account?.password).toBeTruthy()

    const jsonBody = await (await fetch(`${baseUrl}/v1/account/export?format=json`, { headers: { cookie } })).text()
    expect(jsonBody.toLowerCase()).not.toContain(account!.password!.toLowerCase())
    for (const forbidden of ['password', 'accesstoken', 'refreshtoken', 'idtoken', 'sessiontoken', 'verificationtoken']) {
      expect(jsonBody.toLowerCase()).not.toContain(forbidden)
    }
  })

  it('every export (both formats) appends exactly one READ/export audit entry — the Art. 30 accountability record for this access', async () => {
    const { cookie, userId } = await signUpAndSaveProfile('acceptance-audit@example.com')

    await fetch(`${baseUrl}/v1/account/export?format=json`, { headers: { cookie } })
    await fetch(`${baseUrl}/v1/account/export?format=pdf`, { headers: { cookie } })

    const exportReads = await prisma.taxDataAccessLog.findMany({
      where: { userId, action: 'READ', resource: 'export' },
    })
    expect(exportReads).toHaveLength(2)
  })

  it('a guest session that never signed up has no account to export — an honest 404, not a fabricated empty document', async () => {
    const response = await fetch(`${baseUrl}/v1/account/export`)
    expect(response.status).toBe(404)
  })

  // Found live in the pentest of 2026-11-23 (ADR-0107 L1): the full DSGVO export had no fresh-auth,
  // asymmetric with account deletion — a stale stolen cookie exfiltrated everything with no re-auth.
  it('requires fresh auth: a stale session is refused (400); a password alone does not open it, signing in again does', async () => {
    const { cookie, userId } = await signUpAndSaveProfile('acceptance-freshauth@example.com')

    // A freshly signed-up session is still fresh — export works.
    expect((await fetch(`${baseUrl}/v1/account/export`, { headers: { cookie } })).status).toBe(200)

    // Age the session past the fresh window; the stolen-cookie scenario.
    await prisma.session.updateMany({
      where: { userId },
      data: { createdAt: new Date(Date.now() - 10 * 60 * 1000) },
    })

    const staleExport = await fetch(`${baseUrl}/v1/account/export`, { headers: { cookie } })
    expect(staleExport.status).toBe(400)

    // The account has a second factor (ADR-0117): re-entering the password records no step-up grant for it.
    const verify = await fetch(`${baseUrl}/api/auth/verify-password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ password: 'a-fine-strong-password-1' }),
    })
    expect(verify.status).toBe(403)
    expect(((await verify.json()) as { code?: string }).code).toBe('SECOND_FACTOR_REQUIRED')
    expect((await fetch(`${baseUrl}/v1/account/export`, { headers: { cookie } })).status).toBe(400)

    // Signing in again, password and code, ends in a new session, which is fresh.
    const fresh = await signInAgain('acceptance-freshauth@example.com')
    expect((await fetch(`${baseUrl}/v1/account/export`, { headers: { cookie: fresh } })).status).toBe(200)
  })
})
