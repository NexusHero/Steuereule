// REQ-007 — the WebAuthn passkey half (better-auth `@better-auth/passkey` plugin, ticket 14),
// real Postgres + real HTTP against the real `buildApp()`. Proves the acceptance clauses the
// plugin *actually implements*, and states — loudly, not silently — the two ADR-052 clauses it
// does not (see "Honest boundary" below and the REQ-007 register row).
//
// What this test proves against the real deployed artifact:
//   (1) opt-in — a fresh account starts with zero passkeys; adding one is voluntary, never a
//       sign-up requirement.
//   (2) registration — `GET /passkey/generate-register-options` → `POST /passkey/verify-registration`
//       persists a WebAuthn credential (challenge + attestation over the plugin's own routes),
//       and the stored public key is what the plugin verifies against on the next sign-in.
//   (3) passwordless sign-in — `GET /passkey/generate-authenticate-options` →
//       `POST /passkey/verify-authentication` mints a real session for the owning user, with no
//       primary factor (email/password) first.
//   (4) list + delete are session- and ownership-gated — a second account's session cannot
//       delete the first account's passkey.
//
// What the WebAuthn mock does NOT prove (stated here, not hidden — no silent weakening):
//   The "mocked authenticator" is a freshly generated P-256 keypair in the test process that
//   builds a real WebAuthn registration/authentication response (attestation object, authData,
//   clientDataJSON, ECDSA signature — CBOR via `@levischuck/tiny-cbor`, the same library
//   SimpleWebAuthn decodes with). The plugin then verifies it through SimpleWebAuthn's REAL
//   `verifyRegistrationResponse`/`verifyAuthenticationResponse`: signature verification,
//   challenge binding, RP-ID-hash and origin matching are all genuinely exercised. What is NOT
//   exercised is the real browser `navigator.credentials` ceremony (`@simplewebauthn/browser`'s
//   `startRegistration`/`startAuthentication`) and any real hardware/authenticator attestation —
//   the authenticator is not a platform authenticator, so hardware-backed user-verification and
//   attested hardware statements are out of reach (the plugin requests `attestation: "none"`,
//   which is what a privacy-preserving platform returns; real attested hardware is not simulated).
//
// Honest boundary — two ADR-052 clauses the plugin does NOT implement (ADR-0035: framework
// standard, no Eigenbau — documented rather than interposed):
//   (a) "Login-Prompt nach Primärfaktor" — the plugin implements passkeys as a *passwordless*
//       sign-in method, NOT as a second factor inside better-auth's two-factor challenge flow.
//       `twoFactorMethods` only ever carries `totp`/`otp`; a passkey never appears there. The
//       test below pins this: registering a passkey does not make email+password login prompt
//       for it (no `twoFactorRedirect`, a session is minted directly).
//   (b) "Entfernung nur nach Re-Authentifizierung" — `deletePasskey` is session- AND
//       ownership-gated but does NOT require a password re-authentication the way TOTP's
//       `disable` does. The delete test below sends `{ id }` and no password, and it succeeds —
//       the plugin's own coverage, recorded here rather than forced with bespoke middleware on
//       the plugin's route (TOTP's re-auth is proven separately in req-007-totp.test.ts).
import { hashSessionToken } from '../../src/session/hashed-session-token-adapter.js'
import { MockAuthenticator, cookieNamed, ORIGIN } from '../support/passkey-device.js'
import type { BetterAuthBundle } from '../../src/auth/better-auth.js'
import { BETTER_AUTH_BUNDLE } from '../../src/auth/auth.tokens.js'
import { EMAIL_SENDER, type EmailSender } from '../../src/mail/email-sender.js'
import { describe, expect, it, vi } from 'vitest'
import { app, baseUrl, prisma, useAcceptanceServer, verifyAndSignIn } from '../support/acceptance-server.js'

const PASSWORD = 'a-fine-strong-password-1'
const TRUSTED_ORIGIN_HEADERS = { origin: ORIGIN }

describe('REQ-007 — WebAuthn passkey (passwordless sign-in), against the real server', () => {
  useAcceptanceServer({
    env: {
      GUEST_SESSION_SECRET: 'req-007-passkey-secret',
      BETTER_AUTH_SECRET: 'req-007-passkey-better-auth-secret-0123456789',
      // Credentials belong to the browser's web host even when the API is served separately.
      WEB_APP_URL: ORIGIN,
      BETTER_AUTH_URL: 'https://api.example.com',
      CORS_ALLOWED_ORIGINS: ORIGIN,
    },
    cleanup: async () => {
      await prisma.passkey.deleteMany()
      await prisma.twoFactor.deleteMany()
      await prisma.session.deleteMany()
      await prisma.account.deleteMany()
      await prisma.verification.deleteMany()
      await prisma.user.deleteMany()
      await prisma.profile.deleteMany()
    },
  })

  it('rolls back the new account and offline key when the device record cannot be stored', async () => {
    const email = 'onboarding-rollback@example.test'
    const mail = vi.spyOn(app.get<EmailSender>(EMAIL_SENDER), 'sendVerificationEmail').mockResolvedValue(undefined)
    const { adapter } = await app.get<BetterAuthBundle>(BETTER_AUTH_BUNDLE).auth.$context
    const transaction = adapter.transaction.bind(adapter)
    let failedWrite = false
    const storage = vi.spyOn(adapter, 'transaction').mockImplementation((work) => transaction(async (tx) => {
      const create = tx.create.bind(tx)
      tx.create = async (input) => {
        if (input.model === 'passkey') {
          failedWrite = true
          throw new Error('Simulated storage error')
        }
        return create(input)
      }
      return work(tx)
    }))
    const post = (path: string, body: object, cookie = '') => fetch(baseUrl + '/api/auth/' + path, {
      method: 'POST',
      headers: { ...TRUSTED_ORIGIN_HEADERS, 'content-type': 'application/json', cookie },
      body: JSON.stringify(body),
    })
    try {
      const form = { email, recovery: false }
      const sent = await post('enrol/request', form)
      expect(sent.status).toBe(200)
      const { requestId } = await sent.json() as { requestId: string }
      const confirmed = await post('enrol/confirm', { ...form, requestId, code: mail.mock.calls[0]![0].enrolmentCode })
      expect(confirmed.status).toBe(200)
      const { nonce } = await confirmed.json() as { nonce: string }
      const cookie = cookieNamed(confirmed.headers.get('set-cookie'), 'steuereule.enrol')
      const options = await fetch(baseUrl + '/api/auth/passkey/generate-register-options?context=' + nonce, { headers: { ...TRUSTED_ORIGIN_HEADERS, cookie } })
      expect(options.status).toBe(200)
      const response = new MockAuthenticator().registrationResponse(await options.json() as { challenge: string })
      const before = await prisma.verification.count({ where: { identifier: { startsWith: 'enrol-backup:' } } })
      const result = await post('passkey/verify-registration', { response, createSession: true }, cookie + '; ' + cookieNamed(options.headers.get('set-cookie'), 'passkey'))
      expect(failedWrite).toBe(true)
      expect(result.ok).toBe(false)
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull()
      expect(await prisma.verification.count({ where: { identifier: { startsWith: 'enrol-backup:' } } })).toBe(before)
    } finally {
      storage.mockRestore()
      mail.mockRestore()
    }
  })

  async function signUp(email: string): Promise<string> {
    const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ email, password: PASSWORD, name: 'Req 007 Passkey' }),
    })
    expect(response.status).toBe(200)
    const signedIn = await verifyAndSignIn(email, PASSWORD, { enrollSecondFactor: false })
    return cookieNamed(signedIn.headers.get('set-cookie'), 'session_token')
  }

  /** Registers one passkey for a signed-in account, returning the mock authenticator (whose
   *  keypair backs the credential) and the persisted passkey id from the plugin response. */
  async function registerPasskey(cookie: string, name = 'test key'): Promise<{ authenticator: MockAuthenticator; passkeyId: string }> {
    const optionsRes = await fetch(`${baseUrl}/api/auth/passkey/generate-register-options`, {
      headers: { cookie },
    })
    expect(optionsRes.status).toBe(200)
    const options = (await optionsRes.json()) as { challenge: string }
    expect(options).toMatchObject({ authenticatorSelection: { residentKey: 'required', userVerification: 'required' } })
    const challengeCookie = cookieNamed(optionsRes.headers.get('set-cookie'), 'passkey')

    const authenticator = new MockAuthenticator()
    const verifyRes = await fetch(`${baseUrl}/api/auth/passkey/verify-registration`, {
      method: 'POST',
      headers: { cookie: `${cookie}; ${challengeCookie}`, 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ response: authenticator.registrationResponse(options), name }),
    })
    expect(verifyRes.status).toBe(200)
    const passkey = (await verifyRes.json()) as { id: string; credentialID: string; name: string }
    expect(passkey.credentialID).toBe(authenticator.credentialID)
    expect(passkey.name).toBe(name)
    return { authenticator, passkeyId: passkey.id }
  }

  it('is opt-in: a fresh account starts with no passkeys', async () => {
    const cookie = await signUp('req007-passkey-optin@example.com')
    const list = await fetch(`${baseUrl}/api/auth/passkey/list-user-passkeys`, { headers: { cookie } })
    expect(list.status).toBe(200)
    expect(await list.json()).toEqual([])
  })

  it('registers a passkey (challenge → attestation → persisted) and stores the verifiable public key', async () => {
    const cookie = await signUp('req007-passkey-reg@example.com')
    const { authenticator } = await registerPasskey(cookie)

    // The persisted row carries the COSE public key the next sign-in verifies against, base64-
    // encoded (a public key, not a secret — REQ-003's field-encryption applies to secrets).
    const row = await prisma.passkey.findFirst({ where: { user: { email: 'req007-passkey-reg@example.com' } } })
    expect(row).not.toBeNull()
    expect(row!.credentialID).toBe(authenticator.credentialID)
    // The plugin persists the COSE public key via better-auth's `base64.encode` — *standard*
    // base64 (`+`/`/`/`=`), not the base64url the WebAuthn JSON fields use — so compare against
    // the standard encoding here, not `b64u`.
    expect(row!.publicKey).toBe(Buffer.from(authenticator.cosePublicKey).toString('base64'))
    expect(row!.deviceType).toBe('singleDevice')
    expect(row!.backedUp).toBe(false)
  })

  it('signs in passwordlessly with a registered passkey — no primary factor first', async () => {
    const cookie = await signUp('req007-passkey-login@example.com')
    const { authenticator } = await registerPasskey(cookie)

    // A fresh, logged-out caller obtains authentication options (the route is public).
    const optionsRes = await fetch(`${baseUrl}/api/auth/passkey/generate-authenticate-options`)
    expect(optionsRes.status).toBe(200)
    const options = (await optionsRes.json()) as { challenge: string }
    expect(options).toMatchObject({ userVerification: 'required' })
    const challengeCookie = cookieNamed(optionsRes.headers.get('set-cookie'), 'passkey')

    const verifyRes = await fetch(`${baseUrl}/api/auth/passkey/verify-authentication`, {
      method: 'POST',
      headers: { cookie: challengeCookie, 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ response: authenticator.authenticationResponse(options) }),
    })
    expect(verifyRes.status).toBe(200)
    const sessionCookie = cookieNamed(verifyRes.headers.get('set-cookie'), 'session_token')

    const session = await fetch(`${baseUrl}/api/auth/get-session`, { headers: { cookie: sessionCookie } })
    expect(((await session.json()) as { user: { email: string } }).user.email).toBe('req007-passkey-login@example.com')
  })

  it('lists the registered passkey and removes it by id (session-gated, no password re-auth)', async () => {
    const cookie = await signUp('req007-passkey-delete@example.com')
    const { passkeyId } = await registerPasskey(cookie)

    const list = await fetch(`${baseUrl}/api/auth/passkey/list-user-passkeys`, { headers: { cookie } })
    const listed = (await list.json()) as { id: string }[]
    expect(listed.map((p) => p.id)).toContain(passkeyId)

    // Honest boundary (b): the body is `{ id }` only — no password. The plugin's delete is
    // session- and ownership-gated, not re-auth-gated; this succeeding is the plugin's own
    // coverage (see the module header), not a re-auth requirement being met.
    const del = await fetch(`${baseUrl}/api/auth/passkey/delete-passkey`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ id: passkeyId }),
    })
    expect(del.status).toBe(200)

    expect(await prisma.passkey.count({ where: { id: passkeyId } })).toBe(0)
  })

  it('rejects deleting another account\'s passkey (ownership isolation)', async () => {
    const ownerCookie = await signUp('req007-passkey-owner@example.com')
    const { passkeyId } = await registerPasskey(ownerCookie)

    const attackerCookie = await signUp('req007-passkey-attacker@example.com')
    const del = await fetch(`${baseUrl}/api/auth/passkey/delete-passkey`, {
      method: 'POST',
      headers: { cookie: attackerCookie, 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ id: passkeyId }),
    })
    expect(del.status).toBeGreaterThanOrEqual(400)
    expect(await prisma.passkey.count({ where: { id: passkeyId } })).toBe(1)
  })

  it('documents the honest boundary: registering a passkey does not make email+password login prompt for it (passkey is passwordless, not 2FA)', async () => {
    const cookie = await signUp('req007-passkey-not2fa@example.com')
    await registerPasskey(cookie)

    // Honest boundary (a): a passkey never appears in `twoFactorMethods` — it is a passwordless
    // sign-in alternative, not a second factor in the TOTP challenge flow. After registering one,
    // email+password sign-in still mints a session directly, with no two-factor challenge.
    const signIn = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
      body: JSON.stringify({ email: 'req007-passkey-not2fa@example.com', password: PASSWORD }),
    })
    expect(signIn.status).toBe(200)
    const body = (await signIn.json()) as { twoFactorRedirect?: boolean; twoFactorMethods?: string[] }
    expect(body.twoFactorRedirect).toBeUndefined()
    expect(body.twoFactorMethods).toBeUndefined()
    // A session was minted directly, not a challenge.
    const sessionCookie = cookieNamed(signIn.headers.get('set-cookie'), 'session_token')
    const session = await fetch(`${baseUrl}/api/auth/get-session`, { headers: { cookie: sessionCookie } })
    expect(((await session.json()) as { user: { email: string } }).user.email).toBe('req007-passkey-not2fa@example.com')
  })

  // ADR-0106 D2: a stolen cookie could register its own passkey and sign in with it after the victim changed
  // the password. Registration now needs a fresh sign-in or a password re-entered within five minutes.
  describe('step-up before registering a passkey (ADR-0106 D2)', () => {
    async function ageSession(cookie: string): Promise<void> {
      const token = hashSessionToken(decodeURIComponent(cookie.split('=')[1]!).split('.')[0]!)
      await prisma.session.update({ where: { token }, data: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } })
    }

    it('refuses an older session with FRESH_AUTH_REQUIRED', async () => {
      const cookie = await signUp('req007-stepup-refused@example.com')
      await ageSession(cookie)
      const optionsRes = await fetch(`${baseUrl}/api/auth/passkey/generate-register-options`, { headers: { cookie } })
      expect(optionsRes.status).toBe(403)
      expect(((await optionsRes.json()) as { code?: string }).code).toBe('FRESH_AUTH_REQUIRED')
      expect(await prisma.passkey.count()).toBe(0)
    })

    it('lets the same session register after the password is re-entered', async () => {
      const cookie = await signUp('req007-stepup-verified@example.com')
      await ageSession(cookie)
      const wrong = await fetch(`${baseUrl}/api/auth/verify-password`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
        body: JSON.stringify({ password: 'not-the-password-at-all' }),
      })
      expect(wrong.status).toBe(400)
      const stillRefused = await fetch(`${baseUrl}/api/auth/passkey/generate-register-options`, { headers: { cookie } })
      expect(stillRefused.status).toBe(403)

      const verified = await fetch(`${baseUrl}/api/auth/verify-password`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json', ...TRUSTED_ORIGIN_HEADERS },
        body: JSON.stringify({ password: PASSWORD }),
      })
      expect(verified.status).toBe(200)
      await registerPasskey(cookie)
      expect(await prisma.passkey.count()).toBe(1)
    })
  })
})
