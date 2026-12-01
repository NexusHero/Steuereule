// ADR-0052 amendment 12. The register, create-client and update-client paths are proven against the real server in
// test/acceptance/oauth-backchannel-logout.test.ts; the admin paths need an admin, so they are pinned here.
import type { BetterAuthPlugin } from 'better-auth'
import { describe, expect, it } from 'vitest'
import { refuseBackchannelLogout, withBackchannelLogoutOff, withoutBackchannelLogout } from '../src/auth/backchannel-logout.js'

const TARGET = { backchannel_logout_uri: 'https://logout.example.com/bc' }

describe('refuseBackchannelLogout', () => {
  it.each(['/oauth2/register', '/oauth2/create-client', '/admin/oauth2/create-client'])('refuses a target in the body of %s', (path) => {
    expect(() => refuseBackchannelLogout(path, { client_name: 'x', ...TARGET })).toThrow(expect.objectContaining({ body: expect.objectContaining({ error: 'invalid_client_metadata' }) }))
    expect(() => refuseBackchannelLogout(path, { backchannel_logout_session_required: false })).toThrow()
  })

  it.each(['/oauth2/update-client', '/admin/oauth2/update-client'])('refuses a target in the update of %s', (path) => {
    expect(() => refuseBackchannelLogout(path, { client_id: 'c', update: TARGET })).toThrow()
    expect(() => refuseBackchannelLogout(path, { client_id: 'c', update: { client_name: 'y' } })).not.toThrow()
  })

  it('leaves other paths and bodies without the fields alone', () => {
    expect(() => refuseBackchannelLogout('/sign-in/email', TARGET)).not.toThrow()
    expect(() => refuseBackchannelLogout('/oauth2/register', { client_name: 'x' })).not.toThrow()
    expect(() => refuseBackchannelLogout('/oauth2/register', undefined)).not.toThrow()
  })
})

describe('withBackchannelLogoutOff', () => {
  const metadata = { issuer: 'https://api.example.com/api/auth', backchannel_logout_supported: true, backchannel_logout_session_supported: true }
  const plugin = (response: Response | undefined): BetterAuthPlugin => ({ id: 'oauth-provider', onRequest: async () => (response ? { response } : undefined) })

  it('rewrites the discovery document the plugin answers with', async () => {
    const wrapped = withBackchannelLogoutOff(plugin(Response.json(metadata)))
    const answered = await wrapped.onRequest!(new Request('https://api.example.com/api/auth/.well-known/openid-configuration'), {} as never)
    expect(await (answered as { response: Response }).response.json()).toEqual(withoutBackchannelLogout(metadata))
    expect(withoutBackchannelLogout(metadata)).toMatchObject({ backchannel_logout_supported: false, backchannel_logout_session_supported: false })
  })

  it('passes requests the plugin does not answer through untouched', async () => {
    const wrapped = withBackchannelLogoutOff(plugin(undefined))
    expect(await wrapped.onRequest!(new Request('https://api.example.com/api/auth/oauth2/token'), {} as never)).toBeUndefined()
  })
})
