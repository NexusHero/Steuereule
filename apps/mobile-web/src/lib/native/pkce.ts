import type { PkcePair } from './pkce.native'

export type { PkcePair } from './pkce.native'

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replaceAll('=', '')
}

/**
 * The browser twin of `pkce.native.ts`: the web build never signs in through the app's code exchange (it redirects
 * the page), but the hook that does is shared, so the same pair is made with Web Crypto here.
 */
export async function createPkcePair(): Promise<PkcePair> {
  const verifier = toBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(32)))
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return { verifier, challenge: toBase64Url(new Uint8Array(digest)) }
}
