import { createHash, generateKeyPairSync, X509Certificate } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { APPLE_ROOT_CA_G3_DER_BASE64, APPLE_ROOT_CA_G3_SHA256 } from '../src/unlock/apple-root-ca.js'
import { verifyAppleJws } from '../src/unlock/apple-jws.js'
import { AppleStoreVerifier } from '../src/unlock/apple-store-verifier.js'
import { StoreUnavailableError, StoreVerificationError } from '../src/unlock/store-verifier.js'
import { signAppleJws, testRoot, TEST_INTERMEDIATE_DER_BASE64, TEST_LEAF_DER_BASE64, TEST_ROOT_DER_BASE64 } from './fixtures/apple-test-pki.js'

const NOW = new Date('2027-01-15T10:00:00Z')
const TOKEN = '0f9c2a52-7a53-4a56-9b5c-0d3d3a1f7e11'
const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const config = { issuerId: 'issuer', keyId: 'KEYID', bundleId: 'de.steuereule.app', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }

const transaction = (overrides: Record<string, unknown> = {}) => ({
  transactionId: '2000000123',
  bundleId: 'de.steuereule.app',
  productId: 'de.steuereule.unlock.standard',
  environment: 'Production',
  appAccountToken: TOKEN.toUpperCase(),
  price: 34990,
  currency: 'EUR',
  ...overrides,
})

function verifierWith(current: Record<string, unknown> | number) {
  const calls: { url: string; authorization: string | null }[] = []
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, authorization: new Headers(init?.headers).get('authorization') })
    if (typeof current === 'number') return new Response('{}', { status: current })
    return new Response(JSON.stringify({ signedTransactionInfo: signAppleJws(current) }), { status: 200 })
  }) as typeof fetch
  return { verifier: new AppleStoreVerifier(config, fetchImpl, () => NOW, testRoot()), calls }
}

describe('Apple root pin', () => {
  it('the pinned Apple Root CA G3 matches the fingerprint Apple publishes', () => {
    const der = Buffer.from(APPLE_ROOT_CA_G3_DER_BASE64, 'base64')
    const fingerprint = createHash('sha256').update(der).digest('hex').toUpperCase().match(/../g)!.join(':')
    expect(fingerprint).toBe(APPLE_ROOT_CA_G3_SHA256)
    expect(new X509Certificate(der).subject).toContain('Apple Root CA - G3')
  })
})

describe('verifyAppleJws', () => {
  it('accepts a payload signed through the chain to the root', () => {
    expect(verifyAppleJws(signAppleJws({ a: 1 }), NOW, testRoot())).toEqual({ a: 1 })
  })

  it('refuses a chain that does not end at the trusted root', () => {
    // The real pinned root is not the test root.
    expect(() => verifyAppleJws(signAppleJws({ a: 1 }), NOW)).toThrow(StoreVerificationError)
  })

  it('refuses a payload whose body was changed after signing', () => {
    const [header, , signature] = signAppleJws({ a: 1 }).split('.')
    const forged = `${header}.${Buffer.from(JSON.stringify({ a: 2 })).toString('base64url')}.${signature}`
    expect(() => verifyAppleJws(forged, NOW, testRoot())).toThrow(StoreVerificationError)
  })

  it('refuses a chain with the certificates out of order', () => {
    const jws = signAppleJws({ a: 1 }, [TEST_LEAF_DER_BASE64, TEST_ROOT_DER_BASE64, TEST_INTERMEDIATE_DER_BASE64])
    expect(() => verifyAppleJws(jws, NOW, testRoot())).toThrow(StoreVerificationError)
  })

  it('refuses a chain that is not valid at that time', () => {
    expect(() => verifyAppleJws(signAppleJws({ a: 1 }), new Date('2020-01-01T00:00:00Z'), testRoot())).toThrow(StoreVerificationError)
  })

  it('refuses text that is not a JWS', () => {
    expect(() => verifyAppleJws('not a jws', NOW, testRoot())).toThrow(StoreVerificationError)
  })
})

describe('AppleStoreVerifier', () => {
  it('reads the purchase from Apple’s own current record, asked with our key', async () => {
    const { verifier, calls } = verifierWith(transaction())
    const purchase = await verifier.verifyPurchase(signAppleJws(transaction()))

    expect(purchase).toEqual({ transactionRef: 'apple:2000000123', productId: 'de.steuereule.unlock.standard', accountToken: TOKEN, state: 'purchased', test: false, amountCents: 3499 })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://api.storekit.itunes.apple.com/inApps/v1/transactions/2000000123')
    expect(calls[0]!.authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/)
  })

  it('asks the sandbox for a sandbox transaction and marks it as a test purchase', async () => {
    const sandbox = transaction({ environment: 'Sandbox' })
    const { verifier, calls } = verifierWith(sandbox)
    const purchase = await verifier.verifyPurchase(signAppleJws(sandbox))

    expect(calls[0]!.url).toContain('api.storekit-sandbox.itunes.apple.com')
    expect(purchase.test).toBe(true)
  })

  it('says revoked when Apple records a revocation, whatever the app’s copy says', async () => {
    const { verifier } = verifierWith(transaction({ revocationDate: 1_700_000_000_000 }))
    await expect(verifier.verifyPurchase(signAppleJws(transaction()))).resolves.toMatchObject({ state: 'revoked' })
  })

  it('refuses a transaction of another app', async () => {
    const { verifier, calls } = verifierWith(transaction())
    await expect(verifier.verifyPurchase(signAppleJws(transaction({ bundleId: 'com.other.app' })))).rejects.toBeInstanceOf(StoreVerificationError)
    expect(calls).toHaveLength(0)
  })

  it('refuses a forged transaction without asking Apple', async () => {
    const { verifier, calls } = verifierWith(transaction())
    await expect(verifier.verifyPurchase('a.b.c')).rejects.toBeInstanceOf(StoreVerificationError)
    expect(calls).toHaveLength(0)
  })

  it('refuses an Apple answer for another transaction', async () => {
    const { verifier } = verifierWith(transaction({ transactionId: '999' }))
    await expect(verifier.verifyPurchase(signAppleJws(transaction()))).rejects.toBeInstanceOf(StoreVerificationError)
  })

  it('maps an unknown transaction to a verification error and an outage to unavailable', async () => {
    await expect(verifierWith(404).verifier.verifyPurchase(signAppleJws(transaction()))).rejects.toBeInstanceOf(StoreVerificationError)
    await expect(verifierWith(500).verifier.verifyPurchase(signAppleJws(transaction()))).rejects.toBeInstanceOf(StoreUnavailableError)
  })

  describe('server notifications', () => {
    const notification = (type: string, bundleId = 'de.steuereule.app') =>
      Buffer.from(JSON.stringify({ signedPayload: signAppleJws({ notificationType: type, data: { bundleId, signedTransactionInfo: signAppleJws(transaction()) } }) }))

    it('turns a refund into a revoked transaction', async () => {
      await expect(verifierWith(200).verifier.readNotification(notification('REFUND'))).resolves.toEqual({ kind: 'revoked', transactionRef: 'apple:2000000123' })
    })

    it('ignores notices that do not withdraw the purchase', async () => {
      await expect(verifierWith(200).verifier.readNotification(notification('DID_RENEW'))).resolves.toEqual({ kind: 'ignored' })
    })

    it('refuses a notice for another app and one that is not signed by Apple', async () => {
      await expect(verifierWith(200).verifier.readNotification(notification('REFUND', 'com.other.app'))).rejects.toBeInstanceOf(StoreVerificationError)
      await expect(verifierWith(200).verifier.readNotification(Buffer.from(JSON.stringify({ signedPayload: 'a.b.c' })))).rejects.toBeInstanceOf(StoreVerificationError)
      await expect(verifierWith(200).verifier.readNotification(Buffer.from('nope'))).rejects.toBeInstanceOf(StoreVerificationError)
    })
  })
})
