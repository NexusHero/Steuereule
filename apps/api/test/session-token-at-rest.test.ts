// A session token is a bearer credential: whoever reads the Session table (a backup, a read replica, an injection,
// an operator) could use every live session. The column must hold only a hash of it, while sign-in, the session
// lookup, the sliding refresh, the session list, revoking one session, revoking the others and sign-out all keep
// working with the raw token the cookie carries (audit 2026-12-02).
//
// This is also the pin against a better-auth upgrade: it runs the product's own options through better-auth's real
// request handler, so a release that looks sessions up in another way fails here instead of silently logging
// everybody out or leaving the token readable.
import { createHash } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { describe, expect, it } from 'vitest'
import { buildOptions } from '../src/auth/better-auth.js'
import type { EmailSender } from '../src/mail/email-sender.js'
import { hashSessionToken, isStoredSessionToken, runInSessionTokenScope, SESSION_TOKEN_HASH_PREFIX, withHashedSessionTokens } from '../src/session/hashed-session-token-adapter.js'
import { secondFactorStatus } from '../src/auth/second-factor-policy.js'
import { createResettableRateLimitStorage } from '../src/auth/rate-limit-storage.js'
import { SESSION_IDLE_EXPIRES_IN_SECONDS, SESSION_UPDATE_AGE_SECONDS } from '../src/session/session-lifetime.js'

const API = 'http://localhost:3000'
const WEB = 'http://localhost:8081'
const EMAIL = 'session-at-rest@example.com'
const PASSWORD = 'a-fine-strong-password-1'
const COOKIE_NAME = 'better-auth.session_token'

interface SessionRow {
  id: string
  token: string
  userId: string
  expiresAt: Date
}

function setUp() {
  const db: Record<string, Array<Record<string, unknown>>> = { user: [], account: [], session: [], verification: [], oauthAccessToken: [], oauthRefreshToken: [], oauthConsent: [], oauthClient: [] }
  const emailSender: EmailSender = {
    sendVerificationEmail: async () => undefined,
    sendPasswordResetEmail: async () => undefined,
    sendExistingAccountNotice: async () => undefined,
    sendUnverifiedAccountWarning: async () => undefined,
    sendReminder: async () => undefined,
  }
  const options = buildOptions({
    prisma: {} as PrismaClient,
    secret: 'session-at-rest-secret-at-least-32-characters',
    baseUrl: API,
    webAppUrl: WEB,
    trustedOrigins: [],
    emailSender,
    rateLimitStorage: createResettableRateLimitStorage({ redisUrl: '' }),
    // The product's options with one difference: the rows live in memory instead of Postgres. The product's own
    // wrapper is still applied around this adapter.
    databaseAdapter: memoryAdapter(db),
  })
  const auth = betterAuth({ ...options, rateLimit: { enabled: false }, plugins: (options.plugins ?? []).filter((plugin) => plugin.id !== 'have-i-been-pwned') })
  // Like the mounted handler: each request runs in its own session-token scope.
  const request = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}): Promise<Response> =>
    runInSessionTokenScope(() =>
      auth.handler(
        new Request(`${API}/api/auth${path}`, {
          method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
          headers: { 'content-type': 'application/json', origin: WEB, ...(init.cookie ? { cookie: init.cookie } : {}) },
          ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        }),
      ),
    )
  const sessions = (): SessionRow[] => db.session as unknown as SessionRow[]
  return { db, auth, request, sessions }
}

type Kit = ReturnType<typeof setUp>

const cookieOf = (response: Response): string => {
  const header = response.headers.getSetCookie().find((line) => line.startsWith(`${COOKIE_NAME}=`))
  if (!header) throw new Error('no session cookie')
  return header.split(';')[0]!
}

/** The raw token inside a signed cookie (`<token>.<signature>`, URL-encoded). */
const rawTokenOf = (cookie: string): string => decodeURIComponent(cookie.slice(COOKIE_NAME.length + 1)).split('.')[0]!

async function signedUpUser(kit: Kit): Promise<void> {
  expect((await kit.request('/sign-up/email', { body: { email: EMAIL, password: PASSWORD, name: 'At Rest' } })).status).toBe(200)
  for (const user of kit.db.user!) user.emailVerified = true
}

async function signIn(kit: Kit): Promise<string> {
  const response = await kit.request('/sign-in/email', { body: { email: EMAIL, password: PASSWORD } })
  expect(response.status).toBe(200)
  return cookieOf(response)
}

const getSession = async (kit: Kit, cookie: string): Promise<unknown> => (await kit.request('/get-session', { cookie })).json()

describe('session token at rest', () => {
  it('stores only a hash: no row holds the token the cookie carries', async () => {
    const kit = setUp()
    await signedUpUser(kit)
    const cookie = await signIn(kit)
    const raw = rawTokenOf(cookie)

    expect(kit.sessions()).toHaveLength(1)
    const stored = kit.sessions()[0]!.token
    expect(isStoredSessionToken(stored)).toBe(true)
    expect(stored).toBe(`${SESSION_TOKEN_HASH_PREFIX}${createHash('sha256').update(raw).digest('hex')}`)
    expect(JSON.stringify(kit.sessions())).not.toContain(raw)
  })

  it('still resolves the session by the raw token of the cookie, and not by the stored hash', async () => {
    const kit = setUp()
    await signedUpUser(kit)
    const cookie = await signIn(kit)
    expect(await getSession(kit, cookie)).toMatchObject({ user: { email: EMAIL } })

    // A reader of the table has the hash only; offering it in place of the token opens nothing.
    const stored = kit.sessions()[0]!.token
    expect(await getSession(kit, `${COOKIE_NAME}=${encodeURIComponent(stored)}`)).toBeNull()
    expect(await getSession(kit, `${COOKIE_NAME}=${encodeURIComponent(`${stored}.forged`)}`)).toBeNull()
  })

  it('keeps the sliding refresh working: the row is updated and stays hashed', async () => {
    const kit = setUp()
    await signedUpUser(kit)
    const cookie = await signIn(kit)
    const before = kit.sessions()[0]!
    // Used a day and more ago: better-auth slides the idle window forward on this request.
    before.expiresAt = new Date(Date.now() + (SESSION_IDLE_EXPIRES_IN_SECONDS - 2 * SESSION_UPDATE_AGE_SECONDS) * 1000)
    const stale = before.expiresAt.getTime()

    expect(await getSession(kit, cookie)).toMatchObject({ user: { email: EMAIL } })
    expect(kit.sessions()).toHaveLength(1)
    expect(kit.sessions()[0]!.expiresAt.getTime()).toBeGreaterThan(stale)
    expect(kit.sessions()[0]!.token).toBe(before.token)
    expect(await getSession(kit, cookie)).not.toBeNull()
  })

  it('lists sessions without tokens, revokes one by id, and revokes the others without ending the current one', async () => {
    const kit = setUp()
    await signedUpUser(kit)
    const current = await signIn(kit)
    const other = await signIn(kit)
    const third = await signIn(kit)
    expect(kit.sessions()).toHaveLength(3)

    const listed = (await (await kit.request('/list-sessions', { cookie: current })).json()) as Array<{ id: string; token?: string }>
    expect(listed).toHaveLength(3)
    for (const session of listed) expect(session.token).toBeUndefined()

    // The device list revokes by id: the plugin swaps in the token before better-auth reads it.
    const otherId = ((await getSession(kit, other)) as { session: { id: string } }).session.id
    expect((await kit.request('/revoke-session', { cookie: current, body: { token: otherId } })).status).toBe(200)
    expect(await getSession(kit, other)).toBeNull()
    expect(await getSession(kit, current)).not.toBeNull()
    expect(kit.sessions()).toHaveLength(2)

    expect((await kit.request('/revoke-other-sessions', { cookie: current, body: {} })).status).toBe(200)
    expect(await getSession(kit, third)).toBeNull()
    expect(await getSession(kit, current)).not.toBeNull()
    expect(kit.sessions()).toHaveLength(1)
  })

  it('revoking the current session by its id ends it and clears the cookie', async () => {
    const kit = setUp()
    await signedUpUser(kit)
    const current = await signIn(kit)
    const id = ((await getSession(kit, current)) as { session: { id: string } }).session.id
    const response = await kit.request('/revoke-session', { cookie: current, body: { token: id } })
    expect(response.status).toBe(200)
    expect(response.headers.getSetCookie().join(';')).toContain(`${COOKIE_NAME}=;`)
    expect(kit.sessions()).toHaveLength(0)
  })

  it('signs out by deleting the hashed row', async () => {
    const kit = setUp()
    await signedUpUser(kit)
    const cookie = await signIn(kit)
    expect((await kit.request('/sign-out', { cookie, body: {} })).status).toBe(200)
    expect(kit.sessions()).toHaveLength(0)
    expect(await getSession(kit, cookie)).toBeNull()
  })

  it('a password change rotates the current session and ends the others', async () => {
    const kit = setUp()
    await signedUpUser(kit)
    const current = await signIn(kit)
    const other = await signIn(kit)
    const changed = await kit.request('/change-password', { cookie: current, body: { currentPassword: PASSWORD, newPassword: 'Ganz-Neues-Passwort-2!' } })
    expect(changed.status).toBe(200)
    expect(await getSession(kit, other)).toBeNull()
    expect(kit.sessions()).toHaveLength(1)
    expect(isStoredSessionToken(kit.sessions()[0]!.token)).toBe(true)
  })
})

describe('the adapter wrapper', () => {
  it('hashes on write and on lookup, returns the raw token, and refuses a lookup it cannot translate', async () => {
    const rows: Array<Record<string, unknown>> = []
    const calls: unknown[] = []
    const base = {
      id: 'fake',
      create: async ({ data }: { data: Record<string, unknown> }) => {
        rows.push(data)
        return data
      },
      findOne: async ({ where }: { where: Array<{ field: string; value: unknown }> }) => {
        calls.push(where)
        return rows.find((row) => row.token === where.find((w) => w.field === 'token')?.value) ?? null
      },
      findMany: async () => rows,
      count: async () => rows.length,
      update: async () => null,
      updateMany: async () => 0,
      delete: async () => undefined,
      deleteMany: async () => 0,
      consumeOne: async () => null,
      incrementOne: async () => null,
      transaction: async (callback: (trx: unknown) => Promise<unknown>) => callback(base),
    }
    const adapter = withHashedSessionTokens(() => base as never)({} as never)

    const created = await adapter.create({ model: 'session', data: { token: 'raw-token', userId: 'u' } })
    expect((created as { token: string }).token).toBe('raw-token')
    expect(rows[0]!.token).toBe(hashSessionToken('raw-token'))
    expect(((await adapter.findOne({ model: 'session', where: [{ field: 'token', value: 'raw-token' }] })) as { token: string }).token).toBe('raw-token')
    expect(await adapter.findOne({ model: 'session', where: [{ field: 'token', value: 'other' }] })).toBeNull()
    // Other models, and the same field name on them, are not touched.
    await adapter.create({ model: 'oauthAccessToken', data: { token: 'untouched' } })
    expect(rows[1]!.token).toBe('untouched')
    await expect(adapter.findOne({ model: 'session', where: [{ field: 'token', value: 'raw', operator: 'contains' }] })).rejects.toThrow(/not supported/)
  })
})

// The second-factor rule (ADR-0117) reads the session user's flag and the account rows through better-auth. This
// pins the shape it relies on, against a better-auth upgrade, with the real handler.
describe('what the second-factor rule reads from better-auth', () => {
  it('a password account without the factor reads as enabled=false, required=true; session.user carries the flag', async () => {
    const kit = setUp()
    await signedUpUser(kit)
    const cookie = await signIn(kit)
    const session = await kit.auth.api.getSession({ headers: new Headers({ cookie }) })
    expect(session?.user).toMatchObject({ twoFactorEnabled: false })
    const bundle = { auth: kit.auth } as never
    expect(await secondFactorStatus(bundle, session!.user.id, false)).toEqual({ enabled: false, required: true })
    expect(await secondFactorStatus(bundle, session!.user.id)).toEqual({ enabled: false, required: true })
  })

  it('an account that has no password row is not required', async () => {
    const kit = setUp()
    await signedUpUser(kit)
    const cookie = await signIn(kit)
    const session = await kit.auth.api.getSession({ headers: new Headers({ cookie }) })
    for (const account of kit.db.account!) account.providerId = 'google'
    expect(await secondFactorStatus({ auth: kit.auth } as never, session!.user.id, false)).toEqual({ enabled: false, required: false })
  })

  it('an account with the factor on reads as enabled', async () => {
    const kit = setUp()
    await signedUpUser(kit)
    const cookie = await signIn(kit)
    const session = await kit.auth.api.getSession({ headers: new Headers({ cookie }) })
    for (const user of kit.db.user!) user.twoFactorEnabled = true
    expect(await secondFactorStatus({ auth: kit.auth } as never, session!.user.id)).toEqual({ enabled: true, required: true })
  })
})
