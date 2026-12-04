import { createSign } from 'node:crypto'

/** Apple accepts a client secret for at most six months; this one lives 150 days and is renewed after 30. */
const LIFETIME_SECONDS = 150 * 24 * 3600
const RENEW_AFTER_MS = 30 * 24 * 3600 * 1000

export interface AppleSignInKey {
  readonly teamId: string
  readonly keyId: string
  /** PEM of the Sign in with Apple key (.p8); `\n` written out is accepted for single-line secrets. */
  readonly privateKey: string
  /** The Services ID (APPLE_CLIENT_ID), the subject of the secret. */
  readonly clientId: string
}

/**
 * Sign in with Apple's client secret is a JWT the operator signs with the Apple key (ES256). Generated here, so it
 * never silently expires: `current()` signs a new one once the held one is older than 30 days.
 */
export class AppleClientSecret {
  private held: { jwt: string; issuedAt: number } | undefined

  constructor(
    private readonly key: AppleSignInKey,
    private readonly now: () => number = Date.now,
  ) {}

  current(): string {
    const at = this.now()
    if (this.held === undefined || at - this.held.issuedAt > RENEW_AFTER_MS) this.held = { jwt: this.sign(at), issuedAt: at }
    return this.held.jwt
  }

  private sign(at: number): string {
    const issued = Math.floor(at / 1000)
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const unsigned = `${encode({ alg: 'ES256', kid: this.key.keyId, typ: 'JWT' })}.${encode({ iss: this.key.teamId, iat: issued, exp: issued + LIFETIME_SECONDS, aud: 'https://appleid.apple.com', sub: this.key.clientId })}`
    const signature = createSign('SHA256').update(unsigned).sign({ key: this.key.privateKey.replace(/\\n/g, '\n'), dsaEncoding: 'ieee-p1363' })
    return `${unsigned}.${signature.toString('base64url')}`
  }
}

const set = (value: string | undefined): string | undefined => (value !== undefined && value.trim() !== '' ? value.trim() : undefined)

/** The generator, when APPLE_SIGN_IN_TEAM_ID, APPLE_SIGN_IN_KEY_ID, APPLE_SIGN_IN_PRIVATE_KEY and APPLE_CLIENT_ID are all set. */
export function resolveAppleClientSecretGenerator(env: NodeJS.ProcessEnv = process.env): AppleClientSecret | undefined {
  const teamId = set(env.APPLE_SIGN_IN_TEAM_ID)
  const keyId = set(env.APPLE_SIGN_IN_KEY_ID)
  const privateKey = set(env.APPLE_SIGN_IN_PRIVATE_KEY)
  const clientId = set(env.APPLE_CLIENT_ID)
  return teamId && keyId && privateKey && clientId ? new AppleClientSecret({ teamId, keyId, privateKey, clientId }) : undefined
}
