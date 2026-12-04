import { createSign } from 'node:crypto'

/** A Google service account key file as JSON (the part the token request needs). */
export interface GoogleServiceAccount {
  readonly clientEmail: string
  readonly privateKey: string
  readonly tokenUri: string
}

/** The service account of an env value holding the key file's JSON; undefined when unset, an error when unreadable. */
export function parseGoogleServiceAccount(json: string | undefined): GoogleServiceAccount | undefined {
  if (json === undefined || json.trim() === '') return undefined
  const parsed = JSON.parse(json) as { client_email?: unknown; private_key?: unknown; token_uri?: unknown }
  if (typeof parsed.client_email !== 'string' || typeof parsed.private_key !== 'string') throw new Error('The Google service account JSON needs client_email and private_key.')
  return { clientEmail: parsed.client_email, privateKey: parsed.private_key, tokenUri: typeof parsed.token_uri === 'string' ? parsed.token_uri : 'https://oauth2.googleapis.com/token' }
}

type Fetch = typeof fetch

/**
 * An OAuth access token of a service account for one scope (the JWT-bearer grant of RFC 7523), cached until shortly
 * before it expires. Used for FCM and for the Play Developer API: no Google SDK, one signed request.
 */
export class GoogleAccessTokens {
  private cached: { token: string; expiresAt: number } | undefined

  constructor(
    private readonly account: GoogleServiceAccount,
    private readonly scope: string,
    private readonly fetchImpl: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async token(): Promise<string> {
    if (this.cached !== undefined && this.cached.expiresAt - 60_000 > this.now()) return this.cached.token
    const issued = Math.floor(this.now() / 1000)
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iss: this.account.clientEmail, scope: this.scope, aud: this.account.tokenUri, iat: issued, exp: issued + 3600 })}`
    const assertion = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(this.account.privateKey).toString('base64url')}`
    const response = await this.fetchImpl(this.account.tokenUri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw new Error(`Google token request failed (${response.status}).`)
    const body = (await response.json()) as { access_token?: unknown; expires_in?: unknown }
    if (typeof body.access_token !== 'string') throw new Error('Google token response without access_token.')
    this.cached = { token: body.access_token, expiresAt: this.now() + (typeof body.expires_in === 'number' ? body.expires_in : 3600) * 1000 }
    return this.cached.token
  }
}
