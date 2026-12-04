// ADR-0122 rules 7-8 over real HTTP: the app announces a purchase, hands the store's proof over, and a store's server
// notification withdraws it. The store itself is the fake verifier; its signatures are proven in the verifier tests.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FakeUnlockRepository } from './fakes/fake-unlock.repository.js'
import { buildTestApp } from './support/build-test-app.js'

const cookie = 'better-auth.session_token=tok-a'
const PRODUCT = 'de.steuereule.unlock.standard'

describe('in-app purchase routes', () => {
  let app: NestFastifyApplication
  let unlocks: FakeUnlockRepository

  beforeEach(async () => {
    unlocks = new FakeUnlockRepository()
    unlocks.users.add('user-a')
    app = (await buildTestApp({ sessionsByToken: { 'tok-a': 'user-a' }, unlockRepository: unlocks })).app
  })
  afterEach(async () => {
    await app.close()
  })

  const intent = async () => {
    const response = await app.inject({ method: 'POST', url: '/v1/unlock/store-intent', headers: { cookie }, payload: { taxYear: 2025, tier: 'standard' } })
    expect(response.statusCode).toBe(200)
    return response.json() as { intentId: string; productId: string }
  }

  it('needs an account', async () => {
    expect((await app.inject({ method: 'POST', url: '/v1/unlock/store-intent', payload: { taxYear: 2025, tier: 'standard' } })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/v1/unlock/store-purchase', payload: {} })).statusCode).toBe(401)
  })

  it('announces a purchase and answers with the intent and the product', async () => {
    const body = await intent()
    expect(body.productId).toBe(PRODUCT)
    expect(body.intentId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('refuses a malformed intent request', async () => {
    for (const payload of [{ taxYear: 2025 }, { taxYear: 2025, tier: 'gold' }, { taxYear: 1999, tier: 'standard' }, { taxYear: 2025, tier: 'standard', userId: 'x' }]) {
      expect((await app.inject({ method: 'POST', url: '/v1/unlock/store-intent', headers: { cookie }, payload })).statusCode, JSON.stringify(payload)).toBe(400)
    }
  })

  it('unlocks on a confirmed purchase and withdraws on the store notification', async () => {
    const { intentId } = await intent()
    const purchase = await app.inject({ method: 'POST', url: '/v1/unlock/store-purchase', headers: { cookie }, payload: { platform: 'ios', intentId, transaction: `fake:t1:${PRODUCT}:${intentId}` } })
    expect(purchase.statusCode).toBe(200)
    expect(purchase.json()).toEqual({ status: 'freigeschaltet' })
    expect(unlocks.rows).toEqual([expect.objectContaining({ sessionId: 'apple:t1', status: 'bezahlt' })])

    const refused = await app.inject({ method: 'POST', url: '/v1/zahlung/apple/notifications', headers: { authorization: 'forged', 'content-type': 'application/json' }, payload: JSON.stringify({ revoke: 't1' }) })
    expect(refused.statusCode).toBe(401)
    expect(unlocks.rows[0]).toMatchObject({ status: 'bezahlt' })

    const refund = await app.inject({ method: 'POST', url: '/v1/zahlung/apple/notifications', headers: { authorization: 'fake-store-signature', 'content-type': 'application/json' }, payload: JSON.stringify({ revoke: 't1' }) })
    expect(refund.statusCode).toBe(200)
    expect(unlocks.rows[0]).toMatchObject({ status: 'erstattet' })
  })

  it('refuses a purchase the store does not confirm for this intent', async () => {
    const { intentId } = await intent()
    const response = await app.inject({ method: 'POST', url: '/v1/unlock/store-purchase', headers: { cookie }, payload: { platform: 'ios', intentId, transaction: `fake:t1:${PRODUCT}:other-token` } })
    expect(response.statusCode).toBe(422)
    expect(response.json()).toMatchObject({ code: 'STORE_PURCHASE_INVALID' })
    expect(unlocks.rows).toHaveLength(0)
  })

  it('takes the Google notification route too', async () => {
    const response = await app.inject({ method: 'POST', url: '/v1/zahlung/google/notifications', headers: { authorization: 'fake-store-signature', 'content-type': 'application/json' }, payload: JSON.stringify({ revoke: 'GPA.1' }) })
    expect(response.statusCode).toBe(200)
  })
})
