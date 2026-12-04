import { createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { GoogleAccessTokens, parseGoogleServiceAccount } from '../src/common/google-service-account.js'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const account = { clientEmail: 'push@project.iam.gserviceaccount.com', privateKey: pem, tokenUri: 'https://oauth.example/token' }
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'

function tokenServer(answers: Array<{ status?: number; body: unknown }>) {
  const requests: Array<{ url: string; method: string | undefined; form: URLSearchParams }> = []
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    requests.push({ url, method: init?.method, form: new URLSearchParams(String(init?.body)) })
    const answer = answers[Math.min(requests.length, answers.length) - 1]!
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 })
  }) as typeof fetch
  return { fetchImpl, requests }
}

describe('parseGoogleServiceAccount', () => {
  it('reads the key file JSON, with Google’s token endpoint as the default', () => {
    expect(parseGoogleServiceAccount(JSON.stringify({ client_email: 'a@b', private_key: 'k' }))).toEqual({ clientEmail: 'a@b', privateKey: 'k', tokenUri: 'https://oauth2.googleapis.com/token' })
    expect(parseGoogleServiceAccount(JSON.stringify({ client_email: 'a@b', private_key: 'k', token_uri: 'https://t' }))?.tokenUri).toBe('https://t')
  })

  it('is undefined for an unset or blank value and an error for an unusable file', () => {
    expect(parseGoogleServiceAccount(undefined)).toBeUndefined()
    expect(parseGoogleServiceAccount('  ')).toBeUndefined()
    expect(() => parseGoogleServiceAccount('{}')).toThrow('client_email and private_key')
    expect(() => parseGoogleServiceAccount('nope')).toThrow()
  })
})

describe('GoogleAccessTokens', () => {
  it('exchanges a signed JWT assertion (RFC 7523) for the access token', async () => {
    const { fetchImpl, requests } = tokenServer([{ body: { access_token: 'ya29.one', expires_in: 3600 } }])
    const now = Date.parse('2026-12-04T10:00:00Z')

    await expect(new GoogleAccessTokens(account, SCOPE, fetchImpl, () => now).token()).resolves.toBe('ya29.one')

    expect(requests[0]).toMatchObject({ url: 'https://oauth.example/token', method: 'POST' })
    expect(requests[0]!.form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer')
    const [header, payload, signature] = requests[0]!.form.get('assertion')!.split('.') as [string, string, string]
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' })
    expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toEqual({ iss: account.clientEmail, scope: SCOPE, aud: account.tokenUri, iat: now / 1000, exp: now / 1000 + 3600 })
    expect(createVerify('RSA-SHA256').update(`${header}.${payload}`).verify(publicKey, Buffer.from(signature, 'base64url'))).toBe(true)
  })

  it('serves the cached token until a minute before it expires, then asks again', async () => {
    const { fetchImpl, requests } = tokenServer([{ body: { access_token: 'one', expires_in: 3600 } }, { body: { access_token: 'two', expires_in: 3600 } }])
    let now = Date.parse('2026-12-04T10:00:00Z')
    const tokens = new GoogleAccessTokens(account, SCOPE, fetchImpl, () => now)

    expect(await tokens.token()).toBe('one')
    now += 58 * 60_000
    expect(await tokens.token()).toBe('one')
    expect(requests).toHaveLength(1)
    now += 2 * 60_000
    expect(await tokens.token()).toBe('two')
    expect(requests).toHaveLength(2)
  })

  it('assumes an hour when Google names no lifetime', async () => {
    const { fetchImpl, requests } = tokenServer([{ body: { access_token: 'one' } }])
    let now = 0
    const tokens = new GoogleAccessTokens(account, SCOPE, fetchImpl, () => now)
    await tokens.token()
    now += 30 * 60_000
    await tokens.token()
    expect(requests).toHaveLength(1)
  })

  it('throws when Google refuses or answers without a token, and keeps nothing', async () => {
    await expect(new GoogleAccessTokens(account, SCOPE, tokenServer([{ status: 401, body: {} }]).fetchImpl).token()).rejects.toThrow('failed (401)')
    await expect(new GoogleAccessTokens(account, SCOPE, tokenServer([{ body: {} }]).fetchImpl).token()).rejects.toThrow('without access_token')
  })
})
