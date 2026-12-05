import * as AppleAuthentication from 'expo-apple-authentication'
import * as Crypto from 'expo-crypto'
import { currentNativePlatform } from './platform'
import type { AppleIdentity } from './appleIdentity'

export type { AppleIdentity }

const NONCE_BYTES = 32

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * A fresh nonce per sign-in: Apple writes its SHA-256 into the identity token, better-auth checks it against the raw
 * value sent with the token (its Apple provider compares "exact or SHA-256"). A token caught from another sign-in
 * carries another nonce and is refused.
 */
async function freshNonce(): Promise<{ readonly raw: string; readonly hashed: string }> {
  const raw = hex(Crypto.getRandomBytes(NONCE_BYTES))
  const hashed = hex(new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, new TextEncoder().encode(raw))))
  return { raw, hashed }
}

export const appleIdentity = {
  isSupported: currentNativePlatform() === 'ios',
  request: async (): Promise<AppleIdentity> => {
    try {
      const nonce = await freshNonce()
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
        nonce: nonce.hashed,
      })
      return credential.identityToken !== null ? { status: 'ok', token: credential.identityToken, nonce: nonce.raw } : { status: 'unavailable' }
    } catch (error) {
      return (error as { code?: string }).code === 'ERR_REQUEST_CANCELED' ? { status: 'cancelled' } : { status: 'unavailable' }
    }
  },
}
