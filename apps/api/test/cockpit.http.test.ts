// REQ-001 — full-stack (guard + controller) tests against the fake TaxYearRepository,
// driven over real HTTP via light-my-request — no live Postgres required. Complements
// cockpit.service.test.ts (pure service logic) by proving the wiring: the response
// shape matches the frozen frontend contract exactly, userId scoping genuinely flows
// from the guard-set cookie, and "no tax year yet" is a 200 null, never a 404.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolveGuestSessionSecret, verifyGuestSession } from '../src/session/guest-session.js'
import { buildTestApp, extractSessionCookie } from './support/build-test-app.js'
import type { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import type { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import type { FakeTaxYearRepository } from './fakes/fake-tax-year.repository.js'

process.env.GUEST_SESSION_SECRET = 'cockpit-http-test-secret'

/** Recovers the trusted userId the app minted, from the raw `Set-Cookie`/`Cookie` pair. */
function userIdFromCookie(cookie: string): string {
  const rawValue = cookie.slice(cookie.indexOf('=') + 1)
  const userId = verifyGuestSession(decodeURIComponent(rawValue), resolveGuestSessionSecret())
  if (!userId) {
    throw new Error('test harness: could not recover userId from the session cookie')
  }
  return userId
}

describe('GET /v1/steuerjahre/:jahr/cockpit', () => {
  let app: NestFastifyApplication
  let taxYearRepository: FakeTaxYearRepository
  let lstbRepository: FakeLstbRepository
  let interviewRepository: FakeInterviewAnswerRepository

  beforeEach(async () => {
    const built = await buildTestApp()
    app = built.app
    taxYearRepository = built.taxYearRepository
    lstbRepository = built.lstbRepository
    interviewRepository = built.interviewRepository
  })

  afterEach(async () => {
    await app.close()
  })

  it('REQ-001 returns 200 null for a fresh guest with no seeded tax year — the honest empty state, not a 404', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/steuerjahre/2026/cockpit' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toBeNull()
  })

  it('REQ-001 returns the CockpitSummaryDto shape the frozen frontend contract expects (now the deterministic stand)', async () => {
    const first = await app.inject({ method: 'GET', url: '/v1/steuerjahre/2026/cockpit' })
    const cookie = extractSessionCookie(first.headers['set-cookie'])!
    const userId = userIdFromCookie(cookie)
    // Seed the real facts the Cockpit now folds (ticket 15): a tax-year projection, the
    // Angestellte declaration, and an LStB with two fields still open.
    taxYearRepository.seed(userId, { taxYear: 2026, openItems: 3 })
    interviewRepository.seed(userId, 2026, { job: 'Angestellt' })
    lstbRepository.seed({ userId, taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: null, sozialversicherung: null })

    const response = await app.inject({
      method: 'GET',
      url: '/v1/steuerjahre/2026/cockpit',
      headers: { cookie },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({
      taxYear: 2026,
      // 2 open LStB fields × 60 uncertainty around the settled 50000.
      status: { kind: 'spanne', from: 49880, to: 50120, openItems: 2, conflicts: 0, unconfirmedItems: 0, unconfirmedSum: 0 },
      openItems: 3,
      // ADR-0098 §8: nothing recorded as filed yet.
      submission: null,
      capabilities: { selbststaendig: false },
      filingPath: 'papier',
    })
  })

  it('REQ-001 scopes strictly to the caller’s userId via UserContextGuard, never a client-supplied id', async () => {
    const seededUserId = 'attacker-does-not-control-this'
    taxYearRepository.seed(seededUserId, { taxYear: 2026, openItems: 3 })

    // A fresh request has no cookie — the guard mints a brand-new guest userId, which
    // can never equal `seededUserId`, so the seeded row must not be visible.
    const response = await app.inject({ method: 'GET', url: '/v1/steuerjahre/2026/cockpit' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toBeNull()
  })

  it('REQ-001 scopes strictly to steuerjahr: a seeded 2026 row never answers for 2025', async () => {
    const first = await app.inject({ method: 'GET', url: '/v1/steuerjahre/2026/cockpit' })
    const cookie = extractSessionCookie(first.headers['set-cookie'])!
    taxYearRepository.seed(userIdFromCookie(cookie), { taxYear: 2026, openItems: 3 })

    const response = await app.inject({ method: 'GET', url: '/v1/steuerjahre/2025/cockpit', headers: { cookie } })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toBeNull()
  })

  it('a non-numeric year in the path is rejected with 400, never silently coerced', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/steuerjahre/not-a-year/cockpit' })

    expect(response.statusCode).toBe(400)
  })

  it('REQ-001 an absurd/out-of-int4-range year is rejected with a clean 400, never an unhandled 500 (Musti review, R1)', async () => {
    // Parses fine as a JS integer, but exceeds Postgres int4 (max 2147483647) — without
    // boundary validation this used to reach Prisma and surface as an unhandled 500.
    const response = await app.inject({ method: 'GET', url: '/v1/steuerjahre/3000000000/cockpit' })

    expect(response.statusCode).toBe(400)
  })

  it('REQ-001 a year below the sensible tax-year window is rejected with 400', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/steuerjahre/1999/cockpit' })

    expect(response.statusCode).toBe(400)
  })
})
