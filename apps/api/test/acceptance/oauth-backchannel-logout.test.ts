import { describe, expect, it } from 'vitest'
import { baseUrl, prisma, signUp, useAcceptanceServer } from '../support/acceptance-server.js'

const ALLOWED_ORIGIN = 'https://allowed.example.com'
const REDIRECT = 'http://127.0.0.1:8765/callback'
/** A web client of a signed-in user (create-client) needs an https redirect. */
const WEB_REDIRECT = 'https://app.example.com/callback'

/**
 * Back-channel logout makes the server POST to an address the client chose (OIDC Back-Channel Logout 1.0). A client
 * registers without an account (ADR-0052 amendment 5), and the API's egress reaches the private network that holds
 * the database and Redis, so that address is a request the server sends into its own network on the client's
 * behalf. The plugin checks the host name only as written and never resolves it; the delivery uses the global fetch
 * with no seam to check the resolved address. No assistant uses back-channel logout, so no client may register one
 * (ADR-0052 amendment 12).
 */
describe('Back-channel logout is refused for every client (ADR-0052 amendment 12)', () => {
  useAcceptanceServer({
    env: {
      GUEST_SESSION_SECRET: 'backchannel-logout-secret',
      BETTER_AUTH_SECRET: 'backchannel-logout-better-auth-secret-0123456789',
      BETTER_AUTH_URL: 'http://127.0.0.1:39983',
      CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    },
    cleanup: async () => {
      await prisma.$executeRawUnsafe('DELETE FROM "OauthClient"').catch(() => {})
      await prisma.session.deleteMany().catch(() => {})
      await prisma.account.deleteMany().catch(() => {})
      await prisma.user.deleteMany().catch(() => {})
    },
  })

  function register(extra: Record<string, unknown> = {}): Promise<Response> {
    return fetch(`${baseUrl}/api/auth/oauth2/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Probe',
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        ...extra,
      }),
    })
  }

  async function expectRefused(response: Response): Promise<void> {
    expect(response.status).toBe(400)
    expect(((await response.json()) as { error?: string }).error).toBe('invalid_client_metadata')
  }

  it.each([
    ['a loopback address over https', 'https://127.0.0.1/logout'],
    ['a loopback name over http', 'http://localhost/logout'],
    ['a private address', 'https://10.0.0.1/logout'],
    ['the metadata server', 'https://169.254.169.254/computeMetadata/v1/'],
    // A public-looking name its owner points at a private address, at registration or later (DNS rebinding): the
    // refusal does not depend on what the name resolves to, so the test needs no resolver.
    ['a name that resolves to a private address', 'https://rebind.attacker.example/logout'],
    ['a public https host', 'https://logout.example.com/backchannel'],
  ])('refuses a registration with %s and stores no client', async (_label, uri) => {
    await expectRefused(await register({ backchannel_logout_uri: uri }))
    expect(await prisma.oauthClient.count()).toBe(0)
  })

  it('refuses backchannel_logout_session_required on its own', async () => {
    await expectRefused(await register({ backchannel_logout_session_required: true }))
    expect(await prisma.oauthClient.count()).toBe(0)
  })

  it('still registers a client that asks for no back-channel logout', async () => {
    const response = await register()
    expect(response.status).toBe(201)
    const { client_id } = (await response.json()) as { client_id: string }
    expect(await prisma.oauthClient.findUniqueOrThrow({ where: { clientId: client_id } })).toMatchObject({ backchannelLogoutUri: null })
  })

  it('refuses a back-channel logout target on create-client and update-client of a signed-in user', async () => {
    const { cookie } = await signUp('backchannel-owner@example.com')
    const headers = { 'content-type': 'application/json', cookie, origin: ALLOWED_ORIGIN }
    await expectRefused(
      await fetch(`${baseUrl}/api/auth/oauth2/create-client`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ client_name: 'Own', redirect_uris: [WEB_REDIRECT], backchannel_logout_uri: 'https://10.0.0.1/logout' }),
      }),
    )
    const created = await fetch(`${baseUrl}/api/auth/oauth2/create-client`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ client_name: 'Own', redirect_uris: [WEB_REDIRECT] }),
    })
    expect(created.status).toBe(201)
    const { client_id } = (await created.json()) as { client_id: string }

    await expectRefused(
      await fetch(`${baseUrl}/api/auth/oauth2/update-client`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ client_id, update: { backchannel_logout_uri: 'https://rebind.attacker.example/logout' } }),
      }),
    )
    expect(await prisma.oauthClient.findUniqueOrThrow({ where: { clientId: client_id } })).toMatchObject({ backchannelLogoutUri: null })
  })

  it.each(['/.well-known/oauth-authorization-server', '/api/auth/.well-known/oauth-authorization-server', '/api/auth/.well-known/openid-configuration'])(
    '%s does not advertise back-channel logout',
    async (path) => {
      const response = await fetch(`${baseUrl}${path}`)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ backchannel_logout_supported: false, backchannel_logout_session_supported: false })
    },
  )
})
