import { createVerify, X509Certificate, type KeyObject } from 'node:crypto'
import { APPLE_ROOT_CA_G3_DER_BASE64 } from './apple-root-ca.js'
import { StoreVerificationError } from './store-verifier.js'

/** Marker extensions Apple puts into the certificates of its signing chain (leaf: Mac App Store receipt signing, intermediate: WWDR G6 and later). */
const LEAF_MARKER_OID = Buffer.from('2a864886f76364060b01', 'hex') // 1.2.840.113635.100.6.11.1
const INTERMEDIATE_MARKER_OID = Buffer.from('2a864886f76364060201', 'hex') // 1.2.840.113635.100.6.2.1

let rootCache: X509Certificate | undefined
const appleRoot = (): X509Certificate => (rootCache ??= new X509Certificate(Buffer.from(APPLE_ROOT_CA_G3_DER_BASE64, 'base64')))

function certificateOf(base64: unknown): X509Certificate {
  if (typeof base64 !== 'string') throw new StoreVerificationError('The signed payload carries no certificate chain.')
  try {
    return new X509Certificate(Buffer.from(base64, 'base64'))
  } catch (error) {
    throw new StoreVerificationError('The certificate chain of the signed payload is unreadable.', { cause: error })
  }
}

/**
 * Checks the chain a signed Apple payload brings (leaf, intermediate, Apple Root CA - G3): each certificate signed by
 * the next and valid at `now`, the intermediate signed by the pinned root, and Apple's marker extensions on the two.
 * Returns the leaf's public key, the one the payload's signature is checked against. No network, no revocation lookup.
 */
export function verifiedAppleChainKey(x5c: unknown, now: Date, root: X509Certificate = appleRoot()): KeyObject {
  if (!Array.isArray(x5c) || x5c.length < 3) throw new StoreVerificationError('The signed payload carries no certificate chain.')
  const leaf = certificateOf(x5c[0])
  const intermediate = certificateOf(x5c[1])
  const sent = certificateOf(x5c[2])
  if (!sent.raw.equals(root.raw)) throw new StoreVerificationError('The certificate chain does not end at Apple Root CA - G3.')
  const at = now.getTime()
  for (const certificate of [leaf, intermediate, root]) {
    if (at < new Date(certificate.validFrom).getTime() || at > new Date(certificate.validTo).getTime()) throw new StoreVerificationError('A certificate of the chain is not valid now.')
  }
  if (!leaf.verify(intermediate.publicKey) || !intermediate.verify(root.publicKey)) throw new StoreVerificationError('The certificate chain is not signed link by link.')
  if (!leaf.raw.includes(LEAF_MARKER_OID) || !intermediate.raw.includes(INTERMEDIATE_MARKER_OID)) throw new StoreVerificationError('The certificates are not Apple’s signing certificates.')
  return leaf.publicKey
}

/** Verifies a JWS signed by Apple (ES256, certificate chain in `x5c`) and returns its payload. */
/** `root` is Apple Root CA - G3 unless a test brings its own chain. */
export function verifyAppleJws(jws: string, now = new Date(), root?: X509Certificate): Record<string, unknown> {
  const parts = jws.split('.')
  if (parts.length !== 3 || !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) throw new StoreVerificationError('Not a signed Apple payload.')
  const [encodedHeader, encodedPayload, encodedSignature] = parts as [string, string, string]
  let header: { alg?: unknown; x5c?: unknown }
  let payload: Record<string, unknown>
  try {
    header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'))
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'))
  } catch (error) {
    throw new StoreVerificationError('The signed payload is unreadable.', { cause: error })
  }
  if (header.alg !== 'ES256') throw new StoreVerificationError('The signed payload is not ES256.')
  const key = verifiedAppleChainKey(header.x5c, now, root)
  const signature = Buffer.from(encodedSignature, 'base64url')
  const valid = createVerify('SHA256').update(`${encodedHeader}.${encodedPayload}`).verify({ key, dsaEncoding: 'ieee-p1363' }, signature)
  if (!valid) throw new StoreVerificationError('The signature of the payload is invalid.')
  return payload
}
