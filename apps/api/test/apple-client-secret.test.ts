import { generateKeyPairSync, createVerify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { AppleClientSecret, resolveAppleClientSecretGenerator } from '../src/auth/apple-client-secret.js'
import { resolveAppleClientSecret } from '../src/auth/better-auth-env.js'

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const key = { teamId: 'TEAM123456', keyId: 'KEY1234567', privateKey: pem, clientId: 'de.steuereule.web' }
const parts = (jwt: string) => jwt.split('.') as [string, string, string]
const claims = (jwt: string) => JSON.parse(Buffer.from(parts(jwt)[1], 'base64url').toString())

describe('AppleClientSecret', () => {
  it('signs the ES256 JWT Apple expects, valid well under six months', () => {
    const at = Date.parse('2026-12-04T10:00:00Z')
    const jwt = new AppleClientSecret(key, () => at).current()
    const [header, payload, signature] = parts(jwt)

    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'KEY1234567', typ: 'JWT' })
    expect(claims(jwt)).toMatchObject({ iss: 'TEAM123456', sub: 'de.steuereule.web', aud: 'https://appleid.apple.com', iat: at / 1000 })
    expect(claims(jwt).exp - claims(jwt).iat).toBeLessThan(180 * 24 * 3600)
    expect(createVerify('SHA256').update(`${header}.${payload}`).verify({ key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true)
  })

  it('keeps the secret for 30 days and signs a new one after that', () => {
    let now = Date.parse('2026-12-04T10:00:00Z')
    const secret = new AppleClientSecret(key, () => now)
    const first = secret.current()
    now += 29 * 24 * 3600 * 1000
    expect(secret.current()).toBe(first)
    now += 2 * 24 * 3600 * 1000
    const renewed = secret.current()
    expect(renewed).not.toBe(first)
    expect(claims(renewed).iat).toBe(now / 1000)
  })
})

describe('the Apple client secret of the environment', () => {
  const generated = { APPLE_CLIENT_ID: 'de.steuereule.web', APPLE_SIGN_IN_TEAM_ID: 'T', APPLE_SIGN_IN_KEY_ID: 'K', APPLE_SIGN_IN_PRIVATE_KEY: pem }

  it('is generated when the Apple key is set, accepting a single-line PEM', () => {
    const secret = resolveAppleClientSecret(generated)
    expect(typeof secret).toBe('function')
    expect(parts((secret as () => string)())).toHaveLength(3)
    expect(resolveAppleClientSecretGenerator({ ...generated, APPLE_SIGN_IN_PRIVATE_KEY: pem.replace(/\n/g, '\\n') })?.current()).toBeTruthy()
  })

  it('stays the static value for existing setups, and is absent when nothing is set', () => {
    expect(resolveAppleClientSecret({ APPLE_CLIENT_SECRET: 'static' })).toBe('static')
    expect(resolveAppleClientSecret({})).toBeUndefined()
    expect(resolveAppleClientSecretGenerator({ ...generated, APPLE_SIGN_IN_KEY_ID: undefined })).toBeUndefined()
  })
})
