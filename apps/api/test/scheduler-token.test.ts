// ADR-0118 §8: the reminder run is accepted only with an OIDC token Google signed for the scheduler's service account.
import { createSign, generateKeyPairSync, type JsonWebKey } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { googleCertificates, resolveSchedulerAuth, SchedulerTokenVerifier } from '../src/reminders/scheduler-token.js'

const AUDIENCE = 'https://api.steuereule.example/internal/reminders/run'
const ACCOUNT = 'steuereule-reminders@project.iam.gserviceaccount.com'
const NOW = Date.UTC(2026, 11, 2, 8, 0, 0)

const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return { jwk: publicKey.export({ format: 'jwk' }), privateKey }
}
const google = pair()
const stranger = pair()
const KEYS = [{ ...google.jwk, kid: 'google-1', alg: 'RS256', use: 'sig' }]

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

function token(claims: Record<string, unknown> = {}, options: { key?: typeof google.privateKey; header?: Record<string, unknown> } = {}): string {
  const header = b64({ alg: 'RS256', kid: 'google-1', typ: 'JWT', ...options.header })
  const payload = b64({
    iss: 'https://accounts.google.com',
    aud: AUDIENCE,
    email: ACCOUNT,
    email_verified: true,
    iat: NOW / 1000 - 10,
    exp: NOW / 1000 + 3600,
    ...claims,
  })
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${payload}`)
  return `${header}.${payload}.${signer.sign(options.key ?? google.privateKey).toString('base64url')}`
}

const verifier = new SchedulerTokenVerifier({ audience: AUDIENCE, serviceAccount: ACCOUNT }, async () => KEYS)
const accepts = (authorization: string | undefined) => verifier.verify(authorization, NOW)

describe('SchedulerTokenVerifier', () => {
  it('accepts the scheduler’s token', async () => {
    expect(await accepts(`Bearer ${token()}`)).toBe(true)
    expect(await accepts(`Bearer ${token({ iss: 'accounts.google.com', aud: [AUDIENCE] })}`)).toBe(true)
  })

  it('refuses no token, another scheme and a malformed one', async () => {
    expect(await accepts(undefined)).toBe(false)
    expect(await accepts(`Basic ${token()}`)).toBe(false)
    expect(await accepts('Bearer abc.def')).toBe(false)
    expect(await accepts('Bearer !!.??.**')).toBe(false)
  })

  it('refuses a token signed by another key, or with its signature changed', async () => {
    expect(await accepts(`Bearer ${token({}, { key: stranger.privateKey })}`)).toBe(false)
    const [header, payload] = token().split('.')
    expect(await accepts(`Bearer ${header}.${payload}.${Buffer.from('forged').toString('base64url')}`)).toBe(false)
  })

  it('refuses a payload changed after signing', async () => {
    const [header, , signature] = token().split('.')
    const payload = b64({ iss: 'https://accounts.google.com', aud: AUDIENCE, email: ACCOUNT, email_verified: true, iat: NOW / 1000, exp: NOW / 1000 + 60 })
    expect(await accepts(`Bearer ${header}.${payload}.${signature}`)).toBe(false)
  })

  it('refuses another algorithm and an unknown key id', async () => {
    expect(await accepts(`Bearer ${token({}, { header: { alg: 'none' } })}`)).toBe(false)
    expect(await accepts(`Bearer ${token({}, { header: { alg: 'HS256' } })}`)).toBe(false)
    expect(await accepts(`Bearer ${token({}, { header: { kid: 'other' } })}`)).toBe(false)
  })

  it('refuses another issuer, audience or service account, and an unverified one', async () => {
    expect(await accepts(`Bearer ${token({ iss: 'https://evil.example' })}`)).toBe(false)
    expect(await accepts(`Bearer ${token({ aud: 'https://api.steuereule.example/other' })}`)).toBe(false)
    expect(await accepts(`Bearer ${token({ email: 'someone@project.iam.gserviceaccount.com' })}`)).toBe(false)
    expect(await accepts(`Bearer ${token({ email_verified: false })}`)).toBe(false)
  })

  it('refuses an expired token and one issued in the future', async () => {
    expect(await accepts(`Bearer ${token({ exp: NOW / 1000 - 120 })}`)).toBe(false)
    expect(await accepts(`Bearer ${token({ iat: NOW / 1000 + 600 })}`)).toBe(false)
    expect(await accepts(`Bearer ${token({ exp: undefined })}`)).toBe(false)
  })
})

describe('resolveSchedulerAuth', () => {
  it('is off without the service account, and on with it for the run on this API’s origin', () => {
    expect(resolveSchedulerAuth({})).toBeUndefined()
    expect(resolveSchedulerAuth({ REMINDER_SCHEDULER_SERVICE_ACCOUNT: '  ' })).toBeUndefined()
    expect(resolveSchedulerAuth({ REMINDER_SCHEDULER_SERVICE_ACCOUNT: ACCOUNT, BETTER_AUTH_URL: 'https://api.steuereule.example/' })).toEqual({ audience: AUDIENCE, serviceAccount: ACCOUNT })
    expect(resolveSchedulerAuth({ REMINDER_SCHEDULER_SERVICE_ACCOUNT: ACCOUNT, BETTER_AUTH_URL: 'https://api.steuereule.example///' })?.audience).toBe(AUDIENCE)
    expect(resolveSchedulerAuth({ REMINDER_SCHEDULER_SERVICE_ACCOUNT: ACCOUNT, BETTER_AUTH_URL: 'https://api.steuereule.example' })?.audience).toBe(AUDIENCE)
  })
})

describe('googleCertificates', () => {
  it('fetches Google’s keys once while they are fresh, and again on an unknown key id', async () => {
    const calls: string[] = []
    const keys: JsonWebKey[] = KEYS
    const source = googleCertificates(async (url) => {
      calls.push(url)
      return { ok: true, headers: new Headers({ 'cache-control': 'public, max-age=3600' }), json: async () => ({ keys }) }
    })
    await source(NOW)
    await source(NOW + 1000)
    expect(calls).toEqual(['https://www.googleapis.com/oauth2/v3/certs'])
    // A refresh for an unknown key id, at most once a minute, so forged key ids cannot make it fetch on every call.
    await source(NOW + 2000, { refresh: true })
    expect(calls).toHaveLength(1)
    await source(NOW + 120_000, { refresh: true })
    expect(calls).toHaveLength(2)
    await source(NOW + 120_000 + 3_600_000)
    expect(calls).toHaveLength(3)
  })

  it('a failed fetch yields no keys, so nothing is accepted', async () => {
    const source = googleCertificates(async () => ({ ok: false, headers: new Headers(), json: async () => ({}) }))
    expect(await source(NOW)).toEqual([])
  })
})
