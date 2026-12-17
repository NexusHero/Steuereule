// ADR-0106 D2/D5 — an assistant connection (OAuth consent + refresh token) made from a stolen session.
// Before: any session cookie could consent without re-authentication, and the refresh token kept minting
// access tokens after the victim changed the password. Now consent needs a fresh sign-in or a re-entered
// password, and a password change ends every assistant connection of the account.
// An assistant connection also ends 30 days after the sign-in that granted it, however often it is refreshed:
// that sign-in carried the second factor (ADR-0117), the refresh does not (ADR-0052 amendment 13).
// Real Postgres, real HTTP against `buildApp()`.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createHash, randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { baseUrl, prisma, signUp, useAcceptanceServer } from '../support/acceptance-server.js'

const ORIGIN = 'https://allowed.example.com'
const PASSWORD = 'a-fine-strong-password-1'
const REDIRECT = 'http://127.0.0.1:49999/callback'
const SCOPE = 'openid steuerdaten:read offline_access'

describe('assistant connections and step-up (ADR-0106 D2/D5)', () => {
  useAcceptanceServer({
    env: {
      GUEST_SESSION_SECRET: 'oauth-step-up-secret',
      BETTER_AUTH_SECRET: 'oauth-step-up-better-auth-secret-0123456789',
      BETTER_AUTH_URL: 'http://127.0.0.1:39983',
      CORS_ALLOWED_ORIGINS: ORIGIN,
    },
    // OauthResource stays: the MCP resource is seeded once per process (ensureMcpResource).
    cleanup: async () => {
      for (const table of ['OauthRefreshToken', 'OauthAccessToken', 'OauthConsent', 'OauthClientResource', 'OauthClient']) {
        await prisma.$executeRawUnsafe(`DELETE FROM "${table}"`).catch(() => {})
      }
      await prisma.session.deleteMany()
      await prisma.account.deleteMany()
      await prisma.verification.deleteMany()
      await prisma.user.deleteMany()
    },
  })

  const resource = (): string => `${process.env.BETTER_AUTH_URL}/mcp`
  const form = (body: Record<string, string>): RequestInit => ({
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  })

  async function registerClient(): Promise<string> {
    const response = await fetch(`${baseUrl}/api/auth/oauth2/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Probe', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
    })
    expect(response.status).toBe(201)
    return ((await response.json()) as { client_id: string }).client_id
  }

  /** authorize → consent with the given cookie; returns the consent response and the PKCE verifier. */
  async function consent(cookie: string, clientId: string): Promise<{ response: Response; verifier: string }> {
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const query = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, scope: SCOPE, state: 's', code_challenge: challenge, code_challenge_method: 'S256', resource: resource() })
    const authorize = await fetch(`${baseUrl}/api/auth/oauth2/authorize?${query}`, { headers: { cookie }, redirect: 'manual' })
    const consentUrl = authorize.headers.get('location') ?? ((await authorize.json()) as { url: string }).url
    const response = await fetch(`${baseUrl}/api/auth/oauth2/consent`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ accept: true, scope: SCOPE, oauth_query: new URL(consentUrl).searchParams.toString() }),
    })
    return { response, verifier }
  }

  async function connect(cookie: string): Promise<{ clientId: string; refreshToken: string; accessToken: string }> {
    const clientId = await registerClient()
    const { response, verifier } = await consent(cookie, clientId)
    expect(response.status).toBe(200)
    const code = new URL(((await response.json()) as { url: string }).url).searchParams.get('code')!
    const token = await fetch(`${baseUrl}/api/auth/oauth2/token`, form({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: resource() }))
    expect(token.status).toBe(200)
    const tokens = (await token.json()) as { refresh_token: string; access_token: string }
    return { clientId, refreshToken: tokens.refresh_token, accessToken: tokens.access_token }
  }

  it('enforces read-only OAuth access over MCP HTTP and rejects both tokens after disconnect', async () => {
    const { cookie } = await signUp('oauth-mcp-reader@example.com')
    const { clientId, accessToken, refreshToken } = await connect(cookie)
    const endpoint = new URL(baseUrl + '/mcp')
    const client = new Client({ name: 'local-read-only', version: '1' })
    const headers = { authorization: 'Bearer ' + accessToken }
    await client.connect(new StreamableHTTPClientTransport(endpoint, { requestInit: { headers } }))
    try {
      const read = () => client.callTool({ name: 'maske_lesen', arguments: { taxYear: 2025, screen: 'lstb', nurGefuellte: true } })
      const before = await read()
      expect(before.isError).not.toBe(true)
      const denied = await client.callTool({ name: 'maske_eintragen', arguments: { taxYear: 2025, screen: 'lstb', field: 'lohnsteuer', value: { cent: 73000 } } })
      expect(denied.isError).toBe(true)
      expect(JSON.stringify(denied.content)).toContain('MISSING_SCOPE')
      expect((await read()).content).toEqual(before.content)

      const disconnect = await fetch(baseUrl + '/v1/assistenten/' + encodeURIComponent(clientId), {
        method: 'DELETE', headers: { cookie, origin: ORIGIN },
      })
      expect(disconnect.status).toBe(200)
      const closed = await fetch(endpoint, { method: 'POST', headers: { ...headers, accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'tools/list', params: {} }) })
      expect(closed.status).toBe(401)
      const refresh = await fetch(baseUrl + '/api/auth/oauth2/token', form({
        grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, resource: resource(),
      }))
      expect(refresh.status).toBe(400)
    } finally {
      await client.close()
    }
  })

  it('refuses consent from a session older than the step-up window (D2)', async () => {
    const { cookie, userId } = await signUp('oauth-stepup-old@example.com')
    await prisma.session.updateMany({ where: { userId }, data: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } })
    const { response } = await consent(cookie, await registerClient())
    expect(response.status).toBe(403)
    expect(((await response.json()) as { code?: string }).code).toBe('FRESH_AUTH_REQUIRED')
    expect(await prisma.oauthConsent.count({ where: { userId } })).toBe(0)
  })

  // ADR-0107 L2 (post-merge review): step-up gates /oauth2/consent, and also /oauth2/update-consent,
  // /oauth2/continue and /link-social. Those three had only a set-membership unit test; this is the HTTP
  // breaking-then-passing assertion that the exact-string matcher actually fires for each path from a stale
  // session. Removing a path from BETTER_AUTH_STEP_UP makes its case fall through to the handler (not 403).
  it('refuses consent-widening, authorize-continuation and social-linking from a stale session (L2)', async () => {
    const { cookie, userId } = await signUp('oauth-stepup-siblings@example.com')
    await prisma.session.updateMany({ where: { userId }, data: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } })

    for (const path of ['/oauth2/update-consent', '/oauth2/continue', '/link-social']) {
      const res = await fetch(`${baseUrl}/api/auth${path}`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json', origin: ORIGIN },
        body: JSON.stringify({}),
      })
      expect(res.status, path).toBe(403)
      expect(((await res.json()) as { code?: string }).code, path).toBe('FRESH_AUTH_REQUIRED')
    }
  })

  it('ends the assistant connection when the password changes (D5)', async () => {
    const { cookie, userId } = await signUp('oauth-stepup-change@example.com')
    const { clientId, refreshToken } = await connect(cookie)

    const before = await fetch(`${baseUrl}/api/auth/oauth2/token`, form({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, resource: resource() }))
    expect(before.status).toBe(200)
    const rotated = ((await before.json()) as { refresh_token: string }).refresh_token

    const change = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ currentPassword: PASSWORD, newPassword: 'another-fine-password-2' }),
    })
    expect(change.status).toBe(200)

    const after = await fetch(`${baseUrl}/api/auth/oauth2/token`, form({ grant_type: 'refresh_token', refresh_token: rotated, client_id: clientId, resource: resource() }))
    expect(after.status).toBeGreaterThanOrEqual(400)
    expect(await prisma.oauthConsent.count({ where: { userId } })).toBe(0)
    expect(await prisma.oauthRefreshToken.count({ where: { userId } })).toBe(0)
  })

  it('refuses a refresh 30 days after the sign-in that granted the connection, and keeps it before', async () => {
    const { cookie, userId } = await signUp('oauth-grant-lifetime@example.com')
    const { clientId, refreshToken } = await connect(cookie)
    const day = 24 * 60 * 60 * 1000

    await prisma.oauthRefreshToken.updateMany({ where: { userId }, data: { authTime: new Date(Date.now() - 29 * day) } })
    const young = await fetch(`${baseUrl}/api/auth/oauth2/token`, form({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, resource: resource() }))
    expect(young.status).toBe(200)
    const rotated = ((await young.json()) as { refresh_token: string }).refresh_token

    // The rotated token carries the same sign-in time: rotating does not move the limit.
    await prisma.oauthRefreshToken.updateMany({ where: { userId }, data: { authTime: new Date(Date.now() - 31 * day) } })
    const old = await fetch(`${baseUrl}/api/auth/oauth2/token`, form({ grant_type: 'refresh_token', refresh_token: rotated, client_id: clientId, resource: resource() }))
    expect(old.status).toBe(400)
    expect(((await old.json()) as { error?: string }).error).toBe('invalid_grant')
  })

  it('refuses a refresh whose grant carries no sign-in time', async () => {
    const { cookie, userId } = await signUp('oauth-grant-no-auth-time@example.com')
    const { clientId, refreshToken } = await connect(cookie)
    await prisma.oauthRefreshToken.updateMany({ where: { userId }, data: { authTime: null } })
    const response = await fetch(`${baseUrl}/api/auth/oauth2/token`, form({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, resource: resource() }))
    expect(response.status).toBe(400)
    expect(((await response.json()) as { error?: string }).error).toBe('invalid_grant')
  })
})
