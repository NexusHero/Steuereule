// ADR-0122 rule 12: an app older than MIN_APP_VERSION gets 426 { code, minVersion }; the web (no header), a current
// app, the health probes and an unset minimum are untouched.
import Fastify, { type FastifyInstance } from 'fastify'
import { APP_PLATFORM_HEADER, APP_UPDATE_REQUIRED_CODE, APP_VERSION_HEADER } from '@steuereule/core'
import { afterEach, describe, expect, it } from 'vitest'
import { installMinimumAppVersion, resolveMinimumAppVersion } from '../src/app-version/minimum-app-version.js'

async function server(minimum: string | undefined): Promise<FastifyInstance> {
  const app = Fastify()
  installMinimumAppVersion(app, minimum)
  app.get('/v1/profile', async () => ({ ok: true }))
  app.post('/api/auth/sign-in/email', async () => ({ ok: true }))
  app.get('/v1/health/ready', async () => ({ status: 'ok' }))
  await app.ready()
  return app
}

let app: FastifyInstance | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

describe('the minimum app version (ADR-0122 rule 12)', () => {
  it('blocks native builds before the revision rollout even during an emergency write rollback', async () => {
    for (const env of [{}, { REQUIRE_WRITE_REVISION: 'false', MIN_APP_VERSION: '2.0.0' }]) {
      expect(resolveMinimumAppVersion({ NODE_ENV: 'production', ...env })).toBe('2.0.1')
    }
    expect(resolveMinimumAppVersion({ NODE_ENV: 'production', MIN_APP_VERSION: '2.3.0' })).toBe('2.3.0')
    app = await server(resolveMinimumAppVersion({ NODE_ENV: 'production' }))
    const request = (version: string) => app!.inject({ method: 'GET', url: '/v1/profile', headers: { [APP_VERSION_HEADER]: version } })
    expect((await request('2.0.0')).statusCode).toBe(426)
    expect((await request('2.0.1')).statusCode).toBe(200)
  })
  it('refuses an older app with 426 and the code, the minimum and a German request to update', async () => {
    app = await server('2.0.0')
    const response = await app.inject({ method: 'GET', url: '/v1/profile', headers: { [APP_VERSION_HEADER]: '1.9.9', [APP_PLATFORM_HEADER]: 'ios' } })
    expect(response.statusCode).toBe(426)
    expect(response.json()).toMatchObject({ statusCode: 426, code: APP_UPDATE_REQUIRED_CODE, minVersion: '2.0.0' })
    expect(response.json().message).toMatch(/aktualisiere/i)
  })

  it('refuses before the sign-in too, so an app that is too old never gets a session', async () => {
    app = await server('2.0.0')
    const response = await app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { [APP_VERSION_HEADER]: '1.0.0' }, payload: {} })
    expect(response.statusCode).toBe(426)
  })

  it('lets the minimum itself and newer versions through', async () => {
    app = await server('2.0.0')
    for (const version of ['2.0.0', '2.0.1', '2.1.0', '10.0.0']) {
      expect((await app.inject({ method: 'GET', url: '/v1/profile', headers: { [APP_VERSION_HEADER]: version } })).statusCode, version).toBe(200)
    }
  })

  it('does not touch a request without the header (the web)', async () => {
    app = await server('2.0.0')
    expect((await app.inject({ method: 'GET', url: '/v1/profile' })).statusCode).toBe(200)
  })

  it('treats a version it cannot read as too old', async () => {
    app = await server('2.0.0')
    expect((await app.inject({ method: 'GET', url: '/v1/profile', headers: { [APP_VERSION_HEADER]: 'banana' } })).statusCode).toBe(426)
  })

  it('exempts the health probes', async () => {
    app = await server('2.0.0')
    expect((await app.inject({ method: 'GET', url: '/v1/health/ready', headers: { [APP_VERSION_HEADER]: '1.0.0' } })).statusCode).toBe(200)
  })

  it('checks nothing while MIN_APP_VERSION is unset', async () => {
    app = await server(undefined)
    expect((await app.inject({ method: 'GET', url: '/v1/profile', headers: { [APP_VERSION_HEADER]: '0.0.1' } })).statusCode).toBe(200)
  })

  it('reads MIN_APP_VERSION from the environment; blank means unset', () => {
    expect(resolveMinimumAppVersion({ MIN_APP_VERSION: ' 2.1.0 ' })).toBe('2.1.0')
    expect(resolveMinimumAppVersion({ MIN_APP_VERSION: '  ' })).toBeUndefined()
    expect(resolveMinimumAppVersion({})).toBeUndefined()
  })
})
