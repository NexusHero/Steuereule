// RFC 7636: the challenge is the base64url SHA-256 of the verifier; both are URL-safe and unpadded.
import { createHash, randomBytes } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  CryptoEncoding: { BASE64: 'base64' },
  getRandomBytes: (count: number) => new Uint8Array(randomBytes(count)),
  digestStringAsync: async (_algorithm: string, data: string) => createHash('sha256').update(data).digest('base64'),
}))

import { createPkcePair } from './pkce.native'

describe('createPkcePair', () => {
  it('makes a 43-character verifier and its S256 challenge', async () => {
    const { verifier, challenge } = await createPkcePair()
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'))
  })

  it('makes a new verifier every time', async () => {
    expect((await createPkcePair()).verifier).not.toBe((await createPkcePair()).verifier)
  })
})
