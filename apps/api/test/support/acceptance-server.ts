// Boots the real app for a DB-gated acceptance or integration suite: `buildApp()` from
// src/main.ts on an ephemeral loopback port (never `.inject()`), the app's own PrismaService,
// both rate limiters reset and the suite's own rows deleted after every case, the app closed
// at the end.
//
// The environment is applied the moment `useAcceptanceServer()` is called — while the test
// file is still being collected — and src/main.js is only imported inside `beforeAll`. The app
// must never be loaded before the suite's own secrets and URLs are in place, so this module
// imports nothing from src/ that reads the environment at load time.
//
// `app`, `baseUrl` and `prisma` are live bindings of the one server of the importing test
// file (Vitest isolates modules per file); they are set once `beforeAll` has run.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import type { PrismaClient } from '@prisma/client'
import { APP_PLATFORM_HEADER } from '@steuereule/core'
import { afterAll, afterEach, beforeAll, expect } from 'vitest'
import { fixtureClient } from './database-fixture.js'
import { resetRateLimiters } from './reset-rate-limiters.js'

export let app: NestFastifyApplication
export let baseUrl: string
export let prisma: PrismaClient

export interface AcceptanceServerOptions {
  /** Set on `process.env` before the app is imported; every suite passes its own secrets and URL. */
  readonly env: Readonly<Record<string, string>> & { readonly CORS_ALLOWED_ORIGINS: string }
  /** Deletes the rows the suite's cases leave behind; runs after every case, after the rate limiters are reset. */
  readonly cleanup: () => Promise<void>
}

export function useAcceptanceServer(options: AcceptanceServerOptions): void {
  Object.assign(process.env, options.env)

  beforeAll(async () => {
    const { buildApp } = await import('../../src/main.js')
    app = await buildApp()
    await app.listen(0, '127.0.0.1')
    baseUrl = await app.getUrl()
    // The encrypted client, like the app: e-mail lookups in the suites go through the hash (ADR-0109). The
    // suite's own seeding, cleanup and assertions run as `test-fixture`; its requests run as their user (P11).
    const { ENCRYPTED_PRISMA } = await import('../../src/prisma/encrypted-prisma.provider.js')
    prisma = fixtureClient(app.get<PrismaClient>(ENCRYPTED_PRISMA))
  })

  afterEach(async () => {
    secondFactorSecrets.clear()
    resetRateLimiters(app)
    await options.cleanup()
  })

  afterAll(async () => {
    await app.close()
  })
}

const JSON_HEADERS = { 'content-type': 'application/json' }

/** The TOTP secret of every account a suite enrolled, by e-mail: the later sign-ins of the same case answer with it. */
const secondFactorSecrets = new Map<string, string>()

/** The Set-Cookie line of the session cookie in a response (better-auth names it `<prefix>.session_token`). */
function sessionSetCookie(response: Response): string {
  const line = response.headers.getSetCookie().find((candidate) => candidate.includes('session_token='))
  if (!line) throw new Error(`no session cookie in the response (${response.status})`)
  return line
}

/**
 * A response of a completed sign-in: the body of the completing call, the session cookie first, and the guest
 * cookie clearing of the guest takeover (ADR-0012) wherever in the sign-in it happened. `earlier` are the responses
 * of the steps before.
 */
function completedSignIn(response: Response, body: string, earlier: readonly Response[] = []): Response {
  const headers = new Headers({ 'content-type': 'application/json' })
  // A browser gets the session as a cookie; the native app as the signed token in `set-auth-token`, and never both
  // (ADR-0122 rule 4, session-token-scope.ts).
  const bearer = response.headers.get('set-auth-token')
  if (bearer !== null) headers.set('set-auth-token', bearer)
  else headers.append('set-cookie', sessionSetCookie(response))
  for (const step of [...earlier, response]) {
    for (const line of step.headers.getSetCookie()) if (line.startsWith('se_guest_session=')) headers.append('set-cookie', line)
  }
  return new Response(body, { status: response.status, headers })
}

/** `origin` undefined: a native client, which sends no Origin (ADR-0122). */
async function postAuth(target: { readonly baseUrl: string }, path: string, origin: string | undefined, cookie: string | undefined, body: unknown, extra: Record<string, string> = {}): Promise<Response> {
  // A cookie the caller sends along (a guest's) travels beside the one this call needs.
  const { cookie: extraCookie, ...otherHeaders } = extra
  const cookies = [cookie, extraCookie].filter((value): value is string => value !== undefined && value !== '')
  return fetch(`${target.baseUrl}/api/auth${path}`, {
    method: 'POST',
    headers: { ...JSON_HEADERS, ...(origin !== undefined ? { origin } : {}), ...(cookies.length > 0 ? { cookie: cookies.join('; ') } : {}), ...otherHeaders },
    body: JSON.stringify(body),
  })
}

/**
 * Turns on TOTP for the signed-in account, the way the app's setup does (REQ-007, ADR-0117): enable with the
 * password, then confirm one code. Confirming rotates the session, so the cookie in the returned response is the
 * one to use from then on. The secret is kept for {@link verifyAndSignIn}.
 */
export async function enrollSecondFactor(
  email: string,
  password: string,
  cookie: string,
  options: { readonly origin?: string; readonly server?: { readonly baseUrl: string }; readonly earlier?: readonly Response[] } = {},
): Promise<Response> {
  const { generateTotp, secretFromTotpUri } = await import('./totp.js')
  const target = options.server ?? { baseUrl }
  const origin = options.origin ?? process.env.CORS_ALLOWED_ORIGINS!
  const enabled = await postAuth(target, '/two-factor/enable', origin, cookie, { password })
  expect(enabled.status).toBe(200)
  const secret = secretFromTotpUri(((await enabled.json()) as { totpURI: string }).totpURI)
  const confirmed = await postAuth(target, '/two-factor/verify-totp', origin, cookie, { code: generateTotp(secret) })
  expect(confirmed.status).toBe(200)
  secondFactorSecrets.set(email, secret)
  return completedSignIn(confirmed, await confirmed.text(), options.earlier)
}

/**
 * Marks an address verified, as the link in the mail would, and signs the account in (sign-up returns no
 * session, ADR-0109). A second factor is mandatory (ADR-0117), so the account is signed in COMPLETELY: the first
 * time its factor is set up like the app does, later times the challenge is answered with the stored secret.
 * The returned response carries the session cookie of the completed sign-in. `enrollSecondFactor: false` is for
 * the suites of the factor itself: they get the plain first-factor response of an account without one.
 * Suites that boot their own server pass its `server`. `native` signs in as the app does (ADR-0122): its platform
 * header and no Origin; the completed sign-in then carries the session token in `set-auth-token` and no session
 * cookie. The account's factor must exist already (a browser sign-in sets it up), as the app only answers it.
 */
export async function verifyAndSignIn(
  email: string,
  password: string,
  options: {
    readonly origin?: string
    readonly headers?: Record<string, string>
    readonly server?: { readonly baseUrl: string; readonly prisma: PrismaClient; readonly app?: NestFastifyApplication }
    readonly enrollSecondFactor?: boolean
    readonly native?: 'ios' | 'android'
  } = {},
): Promise<Response> {
  const target = options.server ?? { baseUrl, prisma }
  const origin = options.native !== undefined ? undefined : (options.origin ?? process.env.CORS_ALLOWED_ORIGINS!)
  const headers = options.native !== undefined ? { ...options.headers, [APP_PLATFORM_HEADER]: options.native } : options.headers
  if (options.native !== undefined && !secondFactorSecrets.has(email)) throw new Error(`${email}: sign in once in the browser first, the app only answers the second factor`)
  await target.prisma.user.update({ where: { email }, data: { emailVerified: true } })
  const first = await postAuth(target, '/sign-in/email', origin, undefined, { email, password }, headers)
  if (options.enrollSecondFactor === false || first.status !== 200) return first
  // The calls that set the factor up or answer its challenge are the suite's own setup: they must not use up the
  // limiter budget of the two-factor paths (3 per 10 s) that the case then runs on, so the counters start clean.
  const limiterApp = options.server ? options.server.app : app
  try {
    return await completeSignIn(email, password, headers !== undefined ? { headers } : {}, target, origin, first)
  } finally {
    if (limiterApp) resetRateLimiters(limiterApp)
  }
}

async function completeSignIn(
  email: string,
  password: string,
  options: { readonly headers?: Record<string, string> },
  target: { readonly baseUrl: string },
  origin: string | undefined,
  first: Response,
): Promise<Response> {
  const body = await first.text()
  const parsed = JSON.parse(body) as { twoFactorRedirect?: boolean }
  if (parsed.twoFactorRedirect !== true) {
    // The first time: this session only exists to set the factor up; the confirmation returns the session to keep.
    const cookie = sessionSetCookie(first).split(';')[0]!
    return enrollSecondFactor(email, password, cookie, { ...(origin !== undefined ? { origin } : {}), server: target, earlier: [first] })
  }
  const secret = secondFactorSecrets.get(email)
  if (!secret) throw new Error(`${email} has a second factor this suite did not set up: sign in with the secret it knows`)
  const { generateTotp } = await import('./totp.js')
  const challengeCookie = first.headers.getSetCookie().find((candidate) => candidate.includes('two_factor='))?.split(';')[0]
  const completed = await postAuth(target, '/two-factor/verify-totp', origin, challengeCookie, { code: generateTotp(secret) }, options.headers)
  return completed.status === 200 ? completedSignIn(completed, await completed.text(), [first]) : completed
}

/**
 * The step-up of an account with a second factor (ADR-0117, `step-up.ts`): a password alone proves nothing for it,
 * so it signs in again with password and code. That ends in a new session, which is fresh. Returns its cookie.
 */
export async function signInAgain(email: string, password = 'a-fine-strong-password-1'): Promise<string> {
  const response = await verifyAndSignIn(email, password)
  expect(response.status).toBe(200)
  return response.headers.get('set-cookie')!.split(';')[0]!
}

/**
 * Creates a fresh, verified account over real HTTP and returns its session cookie and userId. Node's
 * fetch() sends Sec-Fetch-Mode, so the calls carry the allowed Origin like a real browser.
 */
export async function signUp(
  email: string,
  account: { readonly password?: string; readonly name?: string } = {},
): Promise<{ cookie: string; userId: string }> {
  const password = account.password ?? 'a-fine-strong-password-1'
  const created = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: process.env.CORS_ALLOWED_ORIGINS! },
    body: JSON.stringify({ email, password, name: account.name ?? 'Test User' }),
  })
  expect(created.status).toBe(200)
  const response = await verifyAndSignIn(email, password)
  expect(response.status).toBe(200)
  const user = await prisma.user.findUniqueOrThrow({ where: { email } })
  return { cookie: response.headers.get('set-cookie')!.split(';')[0]!, userId: user.id }
}
