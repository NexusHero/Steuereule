import * as Crypto from 'expo-crypto'

/** A PKCE pair (RFC 7636): the verifier stays in the app, the challenge (its SHA-256) goes to the server. */
export interface PkcePair {
  readonly verifier: string
  readonly challenge: string
}

const toBase64Url = (base64: string): string => base64.replace(/\+/g, '-').replace(/\//g, '_').replaceAll('=', '')

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/**
 * A fresh pair for one social sign-in of the app (ADR-0122): 32 random bytes as the verifier (43 characters), the
 * challenge its SHA-256, both base64url. The server hands the session out only for the verifier, so a code someone
 * else caught on the way back to the app opens nothing.
 */
export async function createPkcePair(): Promise<PkcePair> {
  const verifier = toBase64Url(bytesToBase64(Crypto.getRandomBytes(32)))
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 })
  return { verifier, challenge: toBase64Url(digest) }
}
