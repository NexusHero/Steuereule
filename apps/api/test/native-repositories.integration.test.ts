// Real Postgres (ADR-0122, ADR-0118 amendment 2026-12-04): device tokens, browser subscriptions and purchase intents are
// stored encrypted, found by their hash, bound to the session that registered them, never removed by another account's
// registration, and invisible to another account (RLS).
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import type { PrismaClient } from '@prisma/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { PUSH_DEVICE_REPOSITORY, type PushDeviceRepository } from '../src/reminders/push-device.repository.js'
import { WEB_PUSH_SUBSCRIPTION_REPOSITORY, type WebPushSubscriptionRepository } from '../src/reminders/web-push-subscription.repository.js'
import { PrismaService } from '../src/prisma/prisma.service.js'
import { STORE_INTENT_REPOSITORY, StoreTransactionBoundError, type StoreIntentRepository } from '../src/unlock/store-intent.repository.js'
import { asDatabaseUser, asFixture, fixtureClient } from './support/database-fixture.js'

const A = 'native-a'
const B = 'native-b'
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'
const AT = new Date('2026-12-04T10:00:00Z')
const NOW = new Date('2026-12-05T10:00:00Z')
const SA = 'native-session-a'
const SA2 = 'native-session-a2'
const SB = 'native-session-b'
const sub = (endpoint: string) => ({ endpoint, p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' })

describe('the native-app repositories, real Postgres', () => {
  let app: NestFastifyApplication
  let prisma: PrismaClient
  let devices: PushDeviceRepository
  let subscriptions: WebPushSubscriptionRepository
  let intents: StoreIntentRepository

  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { logger: false })
    await app.init()
    prisma = fixtureClient(app.get(PrismaService))
    devices = app.get<PushDeviceRepository>(PUSH_DEVICE_REPOSITORY)
    subscriptions = app.get<WebPushSubscriptionRepository>(WEB_PUSH_SUBSCRIPTION_REPOSITORY)
    intents = app.get<StoreIntentRepository>(STORE_INTENT_REPOSITORY)
  })

  beforeEach(async () => {
    for (const id of [A, B]) await prisma.user.upsert({ where: { id }, create: { id, name: 'Push', email: `${id}@example.com`, emailVerified: true }, update: {} })
    const live = { createdAt: AT, expiresAt: new Date('2026-12-10T10:00:00Z') }
    await prisma.session.createMany({ data: [
      { id: SA, userId: A, token: `sha256:${SA}`, ...live },
      { id: SA2, userId: A, token: `sha256:${SA2}`, ...live },
      { id: SB, userId: B, token: `sha256:${SB}`, ...live },
    ] })
  })

  afterEach(async () => {
    await prisma.session.deleteMany({ where: { id: { in: [SA, SA2, SB] } } })
    await prisma.pushDevice.deleteMany({ where: { userId: { in: [A, B] } } })
    await prisma.webPushSubscription.deleteMany({ where: { userId: { in: [A, B] } } })
    await prisma.storePurchaseIntent.deleteMany({ where: { userId: { in: [A, B] } } })
  })

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [A, B] } } })
    await app.close()
  })

  describe('push devices', () => {
    it('registers a token once, refreshes it, lists it, and keeps it encrypted at rest', async () => {
      const own = asDatabaseUser(A, devices)
      await own.register(A, SA, TOKEN, 'ios', AT)
      await own.register(A, SA, TOKEN, 'ios', new Date('2026-12-05T10:00:00Z'))

      expect(await own.listForUser(A, NOW)).toEqual([{ platform: 'ios', token: TOKEN }])
      const [raw] = await prisma.$queryRawUnsafe<{ token: string }[]>(`SELECT "token" FROM "PushGeraet" WHERE "userId" = '${A}'`)
      expect(raw!.token).not.toContain(TOKEN)
      expect(await prisma.pushDevice.count({ where: { userId: A } })).toBe(1)
    })

    it('ends with the session that registered it: deleting the session deletes the row, a new sign-in rebinds it', async () => {
      await asDatabaseUser(A, devices).register(A, SA, TOKEN, 'ios', AT)
      await asDatabaseUser(A, devices).register(A, SA2, TOKEN, 'ios', AT)
      expect(await prisma.pushDevice.findMany({ where: { userId: A }, select: { sessionId: true } })).toEqual([{ sessionId: SA2 }])
      await prisma.session.delete({ where: { id: SA } })
      expect(await prisma.pushDevice.count({ where: { userId: A } })).toBe(1)
      await prisma.session.delete({ where: { id: SA2 } })
      expect(await prisma.pushDevice.count({ where: { userId: A } })).toBe(0)
    })

    it('skips and removes a row whose session expired or passed the absolute cap, and a row without a session', async () => {
      await asDatabaseUser(A, devices).register(A, SA, TOKEN, 'ios', AT)
      await prisma.session.update({ where: { id: SA }, data: { expiresAt: new Date('2026-12-05T09:00:00Z') } })
      expect(await asFixture(() => devices.listForUser(A, NOW))).toEqual([])
      expect(await prisma.pushDevice.count({ where: { userId: A } })).toBe(0)

      await asDatabaseUser(A, devices).register(A, SA2, TOKEN, 'ios', AT)
      await prisma.session.update({ where: { id: SA2 }, data: { createdAt: new Date('2026-01-01T00:00:00Z') } })
      expect(await asFixture(() => devices.listForUser(A, NOW))).toEqual([])

      await prisma.pushDevice.create({ data: { userId: A, token: TOKEN, platform: 'ios' } })
      expect(await asFixture(() => devices.listForUser(A, NOW))).toEqual([])
      expect(await prisma.pushDevice.count({ where: { userId: A } })).toBe(0)
    })

    it('a registration of the same token by another account leaves the first account’s row alone', async () => {
      await asDatabaseUser(A, devices).register(A, SA, TOKEN, 'android', AT)
      await asDatabaseUser(B, devices).register(B, SB, TOKEN, 'android', AT)

      expect(await asDatabaseUser(A, devices).listForUser(A, NOW)).toHaveLength(1)
      expect(await asDatabaseUser(B, devices).listForUser(B, NOW)).toHaveLength(1)
      await asDatabaseUser(A, devices).remove(A, TOKEN)
      expect(await asDatabaseUser(A, devices).listForUser(A, NOW)).toEqual([])
      expect(await asDatabaseUser(B, devices).listForUser(B, NOW)).toHaveLength(1)
    })

    it('removes a token the provider reported invalid, whoever held it', async () => {
      await asDatabaseUser(A, devices).register(A, SA, TOKEN, 'ios', AT)
      await asDatabaseUser(B, devices).register(B, SB, TOKEN, 'ios', AT)
      await asFixture(() => devices.removeToken(TOKEN))
      expect(await prisma.pushDevice.count({ where: { userId: { in: [A, B] } } })).toBe(0)
    })
  })

  describe('web push subscriptions', () => {
    it('registers an endpoint once, lists it, and keeps endpoint and keys encrypted at rest', async () => {
      const own = asDatabaseUser(A, subscriptions)
      await own.register(A, SA, sub('https://fcm.googleapis.com/fcm/send/abc'), AT)
      await own.register(A, SA, sub('https://fcm.googleapis.com/fcm/send/abc'), AT)

      expect(await own.listForUser(A, NOW)).toEqual([sub('https://fcm.googleapis.com/fcm/send/abc')])
      const [raw] = await prisma.$queryRawUnsafe<{ endpoint: string; auth: string }[]>(`SELECT "endpoint", "auth" FROM "WebPushAbo" WHERE "userId" = '${A}'`)
      expect(raw!.endpoint).not.toContain('fcm.googleapis.com')
      expect(raw!.auth).not.toContain('tBHItJI5svbpez7KI4CCXg')
      expect(await prisma.webPushSubscription.count({ where: { userId: A } })).toBe(1)
    })

    it('ends with its session, and another account’s registration of the endpoint leaves the first row alone', async () => {
      await asDatabaseUser(A, subscriptions).register(A, SA, sub('https://updates.push.services.mozilla.com/x'), AT)
      await asDatabaseUser(B, subscriptions).register(B, SB, sub('https://updates.push.services.mozilla.com/x'), AT)

      expect(await asDatabaseUser(A, subscriptions).listForUser(A, NOW)).toHaveLength(1)
      expect(await asDatabaseUser(B, subscriptions).listForUser(B, NOW)).toHaveLength(1)
      await prisma.session.delete({ where: { id: SA } })
      expect(await asDatabaseUser(A, subscriptions).listForUser(A, NOW)).toEqual([])
      expect(await asDatabaseUser(B, subscriptions).listForUser(B, NOW)).toHaveLength(1)
      await prisma.session.update({ where: { id: SB }, data: { expiresAt: new Date('2026-12-05T09:00:00Z') } })
      expect(await asFixture(() => subscriptions.listForUser(B, NOW))).toEqual([])
      expect(await prisma.webPushSubscription.count({ where: { userId: B } })).toBe(0)
    })

    it('removes an endpoint the push service reported gone', async () => {
      await asDatabaseUser(A, subscriptions).register(A, SA, sub('https://fcm.googleapis.com/fcm/send/gone'), AT)
      await asFixture(() => subscriptions.removeEndpoint('https://fcm.googleapis.com/fcm/send/gone'))
      expect(await prisma.webPushSubscription.count({ where: { userId: A } })).toBe(0)
    })
  })

  describe('store purchase intents', () => {
    it('reuses the open intent of the year and tier, and finds only its own', async () => {
      const own = asDatabaseUser(A, intents)
      const created = await own.create(A, 2025, 'standard')
      expect(created).toMatchObject({ userId: A, taxYear: 2025, tier: 'standard', transactionRef: null })
      expect((await own.findOpen(A, 2025, 'standard'))?.id).toBe(created.id)
      expect(await own.findOpen(A, 2025, 'selbststaendig')).toBeNull()
      expect((await own.find(A, created.id))?.id).toBe(created.id)
      expect(await asDatabaseUser(B, intents).find(B, created.id)).toBeNull()
    })

    it('binds a transaction once: the same again is fine, another intent or another transaction is refused', async () => {
      const own = asDatabaseUser(A, intents)
      const first = await own.create(A, 2025, 'standard')
      const second = await own.create(A, 2026, 'standard')

      await own.bind(A, first.id, 'apple:1')
      await own.bind(A, first.id, 'apple:1')
      expect(await own.findOpen(A, 2025, 'standard')).toBeNull()
      await expect(own.bind(A, second.id, 'apple:1')).rejects.toBeInstanceOf(StoreTransactionBoundError)
      await expect(own.bind(A, first.id, 'apple:2')).rejects.toBeInstanceOf(StoreTransactionBoundError)
      await expect(asDatabaseUser(B, intents).bind(B, first.id, 'apple:3')).rejects.toBeInstanceOf(StoreTransactionBoundError)
    })
  })
})
