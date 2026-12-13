import { createHash, generateKeyPairSync, randomBytes, sign as signCrypto } from 'node:crypto'
import { encodeCBOR } from '@levischuck/tiny-cbor'
export const ORIGIN = 'https://passkey.example.com'
const RP_ID = 'passkey.example.com'

const b64u = (buf: Uint8Array | Buffer): string => Buffer.from(buf).toString('base64url')
const sha256 = (data: Uint8Array | Buffer): Buffer => createHash('sha256').update(data).digest()

/**
 * A test-double WebAuthn authenticator: a freshly generated P-256 keypair that produces real,
 * self-consistent WebAuthn registration and authentication responses for a fixed RP ID/origin.
 * The responses are not canned — they carry the actual challenge the server minted, and the
 * authentication response carries a real ECDSA signature over the authenticator data (the
 * registration response uses `attestation: "none"`, which is signature-less by design — proof of
 * possession is asserted on the *authentication* signature). So the plugin verifies them through
 * SimpleWebAuthn's real crypto path, not a stubbed verifier. Only the "authenticator" is fake:
 * the key lives in this test process, not on a platform/hardware authenticator (see the module
 * header's "does NOT prove" note).
 */
export class MockAuthenticator {
  private readonly privateKey: ReturnType<typeof generateKeyPairSync>['privateKey']
  private readonly publicKey: ReturnType<typeof generateKeyPairSync>['publicKey']
  private readonly credentialId: Buffer
  /** The COSE-encoded public key (x/y) — the exact bytes the plugin stores as `publicKey`. */
  readonly cosePublicKey: Uint8Array

  constructor() {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    this.privateKey = privateKey
    this.publicKey = publicKey
    this.credentialId = randomBytes(32)
    const jwk = publicKey.export({ format: 'jwk' })
    // COSE key for P-256/ES256: kty=2 (EC2), alg=-7 (ES256), crv=1 (P-256), x/y = 32-byte
    // coordinates (COSEKEYS mapping read from @simplewebauthn/server's cose.js).
    this.cosePublicKey = encodeCBOR(
      new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x!, 'base64url')],
        [-3, Buffer.from(jwk.y!, 'base64url')],
      ]),
    )
  }

  /** Base64url of the credential ID — the plugin's `credentialID` lookup key on sign-in. */
  get credentialID(): string {
    return b64u(this.credentialId)
  }

  /**
   * Builds a `RegistrationResponseJSON` for the given registration options (attestation
   * `"none"`, the plugin's own request). The challenge/origin/RP ID are taken from the real
   * server-minted options so the plugin's `verifyRegistrationResponse` accepts them.
   */
  registrationResponse(options: { challenge: string }): Record<string, unknown> {
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin: ORIGIN, crossOrigin: false }),
    )
    const rpIdHash = sha256(Buffer.from(RP_ID, 'utf8'))
    // Flags: UP (0x01) | UV (0x04) | AT (0x40) — attested credential data present, no backup
    // state. Both registration and login require user verification.
    const flags = Buffer.from([0x45])
    const signCount = Buffer.from([0, 0, 0, 0])
    const aaguid = Buffer.alloc(16) // all-zero AAGUID — what `attestation: "none"` yields
    const credIdLen = Buffer.alloc(2)
    credIdLen.writeUInt16BE(this.credentialId.length)
    const attestedCredentialData = Buffer.concat([aaguid, credIdLen, this.credentialId, this.cosePublicKey])
    const authData = Buffer.concat([rpIdHash, flags, signCount, attestedCredentialData])
    // `fmt: "none"` carries an empty attStmt and no attestation signature — the plugin requests
    // `attestation: "none"`, so the credential's proof of possession is deferred to the
    // *authentication* signature (below), not asserted here.
    const attestationObject = encodeCBOR(
      new Map<string, unknown>([
        ['fmt', 'none'],
        ['attStmt', new Map<string, unknown>()],
        ['authData', authData],
      ]) as Parameters<typeof encodeCBOR>[0],
    )
    return {
      id: b64u(this.credentialId),
      rawId: b64u(this.credentialId),
      response: {
        clientDataJSON: b64u(clientDataJSON),
        attestationObject: b64u(attestationObject),
        transports: ['internal'],
      },
      type: 'public-key',
      clientExtensionResults: {},
    }
  }

  /**
   * Builds an `AuthenticationResponseJSON` for the given authentication options. Same real
   * signature path as registration; the plugin looks the credential up by `id` (credentialID)
   * and verifies the signature against the stored public key.
   */
  authenticationResponse(options: { challenge: string }): Record<string, unknown> {
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin: ORIGIN, crossOrigin: false }),
    )
    const clientDataHash = sha256(clientDataJSON)
    const rpIdHash = sha256(Buffer.from(RP_ID, 'utf8'))
    // Flags: UP (0x01) | UV (0x04) — no attested credential data on assertion.
    const flags = Buffer.from([0x05])
    const signCount = Buffer.from([0, 0, 0, 0])
    const authData = Buffer.concat([rpIdHash, flags, signCount])
    const signature = signCrypto('sha256', Buffer.concat([authData, clientDataHash]), this.privateKey)
    return {
      id: b64u(this.credentialId),
      rawId: b64u(this.credentialId),
      response: {
        clientDataJSON: b64u(clientDataJSON),
        authenticatorData: b64u(authData),
        signature: b64u(signature),
        userHandle: null,
      },
      type: 'public-key',
      clientExtensionResults: {},
    }
  }
}

/** Pulls one `name=value` cookie pair out of a (possibly multi-cookie) Set-Cookie header. */
export function cookieNamed(setCookie: string | null, name: string): string {
  const match = setCookie?.match(new RegExp(`([^, ]*${name}=[^;]*)`))
  if (!match) throw new Error(`no ${name} cookie in set-cookie: ${setCookie}`)
  return match[1]!
}
