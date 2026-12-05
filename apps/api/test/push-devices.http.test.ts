// ADR-0122 rule 11 and ADR-0118 amendment 2026-12-04 over real HTTP: a device or a browser registers, signs out, and
// switches the push kinds on through the one consent endpoint; nothing is open to a guest or an assistant.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PUSH_DEVICE_REPOSITORY } from '../src/reminders/push-device.repository.js'
import { WEB_PUSH_SUBSCRIPTION_REPOSITORY } from '../src/reminders/web-push-subscription.repository.js'
import { FakeWebPushTransport } from '../src/reminders/web-push-transport.js'
import type { FakePushDeviceRepository, FakeWebPushSubscriptionRepository } from './fakes/fake-push.repositories.js'
import { buildTestApp } from './support/build-test-app.js'

const cookie = 'better-auth.session_token=tok-a'
const other = 'better-auth.session_token=tok-b'
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'
const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } }

describe('POST/DELETE /v1/push-devices', () => {
  let app: NestFastifyApplication
  let devices: FakePushDeviceRepository

  beforeEach(async () => {
    app = (await buildTestApp({ sessionsByToken: { 'tok-a': 'user-a', 'tok-b': 'user-b' } })).app
    devices = app.get(PUSH_DEVICE_REPOSITORY)
  })
  afterEach(async () => {
    await app.close()
  })

  it('needs an account', async () => {
    expect((await app.inject({ method: 'POST', url: '/v1/push-devices', payload: { token: TOKEN, platform: 'ios' } })).statusCode).toBe(401)
    expect((await app.inject({ method: 'DELETE', url: '/v1/push-devices', payload: { token: TOKEN } })).statusCode).toBe(401)
  })

  it('registers a device with 204, idempotently, and removes it on sign-out', async () => {
    for (let i = 0; i < 2; i += 1) {
      const response = await app.inject({ method: 'POST', url: '/v1/push-devices', headers: { cookie }, payload: { token: TOKEN, platform: 'ios' } })
      expect(response.statusCode).toBe(204)
      expect(response.body).toBe('')
    }
    expect(await devices.listForUser('user-a')).toEqual([{ platform: 'ios', token: TOKEN }])
    expect((await app.inject({ method: 'DELETE', url: '/v1/push-devices', headers: { cookie }, payload: { token: TOKEN } })).statusCode).toBe(204)
    expect(await devices.listForUser('user-a')).toEqual([])
    expect((await app.inject({ method: 'DELETE', url: '/v1/push-devices', headers: { cookie }, payload: { token: TOKEN } })).statusCode).toBe(204)
  })

  it('binds the device to the session that registered it', async () => {
    await app.inject({ method: 'POST', url: '/v1/push-devices', headers: { cookie }, payload: { token: TOKEN, platform: 'ios' } })
    expect(devices.rows).toMatchObject([{ userId: 'user-a', sessionId: 'sess-tok-a', token: TOKEN }])
    devices.endSession('sess-tok-a')
    expect(await devices.listForUser('user-a')).toEqual([])
  })

  it('a device that signs in as someone else never removes the first account’s row; that one ends with its session', async () => {
    await app.inject({ method: 'POST', url: '/v1/push-devices', headers: { cookie }, payload: { token: TOKEN, platform: 'android' } })
    await app.inject({ method: 'POST', url: '/v1/push-devices', headers: { cookie: other }, payload: { token: TOKEN, platform: 'android' } })
    expect(await devices.listForUser('user-a')).toHaveLength(1)
    expect(await devices.listForUser('user-b')).toHaveLength(1)
    await app.inject({ method: 'DELETE', url: '/v1/push-devices', headers: { cookie }, payload: { token: TOKEN } })
    expect(await devices.listForUser('user-a')).toEqual([])
    expect(await devices.listForUser('user-b')).toHaveLength(1)
  })

  it('refuses an unknown platform, an empty or malformed token and extra fields', async () => {
    const fcm = 'dGVzdC1mY20tdG9rZW4:APA91bH-abc_defghijklmnopqrstuvwxyz0123456789'
    for (const payload of [
      { token: TOKEN, platform: 'windows' },
      { token: '', platform: 'ios' },
      { token: 'has space', platform: 'ios' },
      { platform: 'ios' },
      { token: TOKEN, platform: 'ios', userId: 'x' },
      // The APNs token goes into a request path: only hex, nothing that could steer it elsewhere.
      { token: `${TOKEN}/../other`, platform: 'ios' },
      { token: `${TOKEN}?x=1`, platform: 'ios' },
      { token: `${TOKEN}#`, platform: 'ios' },
      { token: TOKEN.slice(0, 32), platform: 'ios' },
      { token: fcm, platform: 'ios' },
      { token: `${fcm}/x`, platform: 'android' },
      { token: `${fcm}.x`, platform: 'android' },
    ]) {
      expect((await app.inject({ method: 'POST', url: '/v1/push-devices', headers: { cookie }, payload })).statusCode, JSON.stringify(payload)).toBe(400)
    }
    expect(await devices.listForUser('user-a')).toEqual([])
    expect((await app.inject({ method: 'POST', url: '/v1/push-devices', headers: { cookie }, payload: { token: fcm, platform: 'android' } })).statusCode).toBe(204)
    expect((await app.inject({ method: 'DELETE', url: '/v1/push-devices', headers: { cookie }, payload: { token: `${TOKEN}/x` } })).statusCode).toBe(400)
  })

  it('lets the account switch a kind on the push channel, and listed with the others', async () => {
    const on = await app.inject({ method: 'PUT', url: '/v1/erinnerungen/filing-deadline/push', headers: { cookie }, payload: { enabled: true } })
    expect(on.statusCode).toBe(200)
    expect(on.json().settings).toContainEqual({ kind: 'filing-deadline', channel: 'push', enabled: true })
    const web = await app.inject({ method: 'PUT', url: '/v1/erinnerungen/prepayment-due/web-push', headers: { cookie }, payload: { enabled: true } })
    expect(web.json().settings).toContainEqual({ kind: 'prepayment-due', channel: 'web-push', enabled: true })
  })
})

describe('/v1/web-push-subscriptions', () => {
  let app: NestFastifyApplication
  let subscriptions: FakeWebPushSubscriptionRepository

  const boot = async (configured: boolean) => {
    app = (await buildTestApp({ sessionsByToken: { 'tok-a': 'user-a' }, ...(configured ? { webPushTransport: new FakeWebPushTransport() } : {}) })).app
    subscriptions = app.get(WEB_PUSH_SUBSCRIPTION_REPOSITORY)
  }
  afterEach(async () => {
    await app.close()
  })

  it('offers the public key to anyone, without making a guest; null while the channel is off', async () => {
    await boot(true)
    const on = await app.inject({ method: 'GET', url: '/v1/web-push-subscriptions/public-key' })
    expect(on.statusCode).toBe(200)
    expect(on.json()).toEqual({ publicKey: 'fake-vapid-public-key' })
    expect(on.headers['set-cookie']).toBeUndefined()
    await app.close()
    await boot(false)
    expect((await app.inject({ method: 'GET', url: '/v1/web-push-subscriptions/public-key' })).json()).toEqual({ publicKey: null })
  })

  it('stores the browser’s PushSubscription JSON with 204 and removes it by endpoint', async () => {
    await boot(true)
    expect((await app.inject({ method: 'POST', url: '/v1/web-push-subscriptions', payload: SUB })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/v1/web-push-subscriptions', headers: { cookie }, payload: SUB })).statusCode).toBe(204)
    expect(await subscriptions.listForUser('user-a')).toEqual([{ endpoint: SUB.endpoint, p256dh: SUB.keys.p256dh, auth: SUB.keys.auth }])
    expect(subscriptions.rows).toMatchObject([{ sessionId: 'sess-tok-a' }])
    expect((await app.inject({ method: 'DELETE', url: '/v1/web-push-subscriptions', headers: { cookie }, payload: { endpoint: SUB.endpoint } })).statusCode).toBe(204)
    expect(await subscriptions.listForUser('user-a')).toEqual([])
  })

  it('refuses an endpoint that is no browser push service, and a body without keys', async () => {
    await boot(true)
    for (const payload of [{ ...SUB, endpoint: 'https://internal.example/hook' }, { ...SUB, endpoint: 'http://fcm.googleapis.com/x' }, { endpoint: SUB.endpoint }, { ...SUB, keys: { p256dh: 'x y', auth: 'a' } }]) {
      expect((await app.inject({ method: 'POST', url: '/v1/web-push-subscriptions', headers: { cookie }, payload })).statusCode, JSON.stringify(payload)).toBe(400)
    }
    expect(await subscriptions.listForUser('user-a')).toEqual([])
  })

  it('answers 503 while web push is not configured', async () => {
    await boot(false)
    const response = await app.inject({ method: 'POST', url: '/v1/web-push-subscriptions', headers: { cookie }, payload: SUB })
    expect(response.statusCode).toBe(503)
    expect(response.json()).toMatchObject({ code: 'WEB_PUSH_NOT_CONFIGURED' })
  })
})
