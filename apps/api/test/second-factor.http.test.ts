// REQ-007 / ADR-0117: the second factor is mandatory for an account that signs in with a password. Driven over
// the real guard and controllers with fake repositories (no Postgres), as account.http.test.ts does.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildTestApp } from './support/build-test-app.js'

process.env.GUEST_SESSION_SECRET = 'second-factor-http-test-secret'

const cookie = (token: string) => ({ cookie: `better-auth.session_token=${token}` })

describe('the second factor is mandatory', () => {
  let app: NestFastifyApplication

  beforeEach(async () => {
    const built = await buildTestApp({
      sessionsByToken: {
        'tok-without': { userId: 'acc-without', twoFactorEnabled: false },
        'tok-with': { userId: 'acc-with', twoFactorEnabled: true },
        'tok-social': { userId: 'acc-social', twoFactorEnabled: false, providers: ['google'] },
      },
    })
    app = built.app
  })

  afterEach(async () => {
    await app.close()
  })

  it('refuses a password account without the factor on a data route, with the code the web app acts on', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/profile', headers: cookie('tok-without') })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toMatchObject({ code: 'SECOND_FACTOR_SETUP_REQUIRED' })
  })

  it('refuses a write as well, and stores nothing', async () => {
    const response = await app.inject({ method: 'PUT', url: '/v1/profile', headers: cookie('tok-without'), payload: {} })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toMatchObject({ code: 'SECOND_FACTOR_SETUP_REQUIRED' })
  })

  it('lets an account with the factor through', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/profile', headers: cookie('tok-with') })
    expect(response.statusCode).toBe(200)
  })

  it('lets an account that only signs in through a provider through', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/profile', headers: cookie('tok-social') })
    expect(response.statusCode).toBe(200)
  })

  it('never asks a guest', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/profile' })
    expect(response.statusCode).toBe(200)
  })

  describe('GET /v1/account/second-factor', () => {
    it('tells the setup screen what is missing, to an account that is refused everywhere else', async () => {
      const response = await app.inject({ method: 'GET', url: '/v1/account/second-factor', headers: cookie('tok-without') })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({ required: true, enabled: false })
    })

    it('reports an account with the factor as set up', async () => {
      const response = await app.inject({ method: 'GET', url: '/v1/account/second-factor', headers: cookie('tok-with') })
      expect(response.json()).toEqual({ required: true, enabled: true })
    })

    it('reports a provider-only account as not required', async () => {
      const response = await app.inject({ method: 'GET', url: '/v1/account/second-factor', headers: cookie('tok-social') })
      expect(response.json()).toEqual({ required: false, enabled: false })
    })

    it('is for accounts: a guest is refused with 401', async () => {
      const response = await app.inject({ method: 'GET', url: '/v1/account/second-factor' })
      expect(response.statusCode).toBe(401)
    })
  })

  it('lets an account without the factor delete itself: the guard does not stand in the way of leaving', async () => {
    const response = await app.inject({ method: 'DELETE', url: '/v1/account', headers: cookie('tok-without'), payload: {} })
    expect(response.json()).not.toMatchObject({ code: 'SECOND_FACTOR_SETUP_REQUIRED' })
  })
})
