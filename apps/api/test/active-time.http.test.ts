// ADR-0126 §6 over real HTTP: the active time per tax year, the notice, its switch and its deletion.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildTestApp } from './support/build-test-app.js'

const cookie = 'better-auth.session_token=tok-active'

describe('/v1/aktive-zeit', () => {
  let app: NestFastifyApplication

  beforeEach(async () => {
    app = (await buildTestApp({ sessionsByToken: { 'tok-active': 'user-active' } })).app
  })

  afterEach(async () => {
    await app.close()
  })

  it('needs an account', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/aktive-zeit' })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/v1/steuerjahre/2026/aktive-zeit', payload: { minutes: 1 } })).statusCode).toBe(401)
  })

  it('counts nothing before the notice is answered, then counts, switches off, and deletes', async () => {
    const add = () => app.inject({ method: 'POST', url: '/v1/steuerjahre/2026/aktive-zeit', headers: { cookie }, payload: { minutes: 5 } })
    const state = async () => (await app.inject({ method: 'GET', url: '/v1/aktive-zeit', headers: { cookie } })).json()
    expect((await add()).statusCode).toBe(204)
    expect(await state()).toEqual({ tracking: false, informed: false, years: [] })

    const on = await app.inject({ method: 'PUT', url: '/v1/aktive-zeit', headers: { cookie }, payload: { tracking: true } })
    expect(on.json()).toEqual({ tracking: true, informed: true, years: [] })
    await add()
    expect(await state()).toEqual({ tracking: true, informed: true, years: [{ year: 2026, minutes: 5 }] })

    const off = await app.inject({ method: 'PUT', url: '/v1/aktive-zeit', headers: { cookie }, payload: { tracking: false } })
    expect(off.json()).toMatchObject({ tracking: false, informed: true })
    await add()
    expect((await state()).years).toEqual([{ year: 2026, minutes: 5 }])

    expect((await app.inject({ method: 'DELETE', url: '/v1/aktive-zeit', headers: { cookie } })).json()).toEqual({ tracking: false, informed: true, years: [] })
  })

  it('refuses more than five minutes in one call, and none', async () => {
    for (const minutes of [0, 6, 2.5]) {
      const response = await app.inject({ method: 'POST', url: '/v1/steuerjahre/2026/aktive-zeit', headers: { cookie }, payload: { minutes } })
      expect(response.statusCode, `minutes ${String(minutes)}`).toBe(400)
    }
  })

  it('refuses a year the app has no tax year for', async () => {
    expect((await app.inject({ method: 'POST', url: '/v1/steuerjahre/1999/aktive-zeit', headers: { cookie }, payload: { minutes: 1 } })).statusCode).toBe(400)
  })
})
