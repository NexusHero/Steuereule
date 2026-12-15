import { describe, expect, it } from 'vitest'
import { baseUrl, prisma, signUp, useAcceptanceServer } from '../support/acceptance-server.js'

describe('minor-v1, real HTTP and encrypted Postgres', () => {
  useAcceptanceServer({
    env: {
      CORS_ALLOWED_ORIGINS: 'https://allowed.example.com',
      GUEST_SESSION_SECRET: 'money-test-secret',
      BETTER_AUTH_SECRET: 'money-test-secret-0123456789-abcdefgh',
      BETTER_AUTH_URL: 'http://127.0.0.1:39992',
    },
    cleanup: async () => {
      await prisma.commute.deleteMany()
      await prisma.lstb.deleteMany()
      await prisma.chSalaryCertificate.deleteMany()
      await prisma.taxYear.deleteMany()
      await prisma.taxDataAccessLog.deleteMany()
      await prisma.session.deleteMany()
      await prisma.account.deleteMany()
      await prisma.user.deleteMany()
    },
  })

  it('reads legacy amounts, refuses currency errors and preserves a cent or a rappen across requests', async () => {
    const { cookie } = await signUp('minor-transport@example.com')
    const root = baseUrl + '/v1/steuerjahre/2025/'
    const headers = { cookie, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    const send = (path: string, body: unknown) => fetch(root + path, { method: 'PUT', headers, body: JSON.stringify(body) })
    const old = await fetch(root + 'lstb/bruttoarbeitslohn', { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'erfasst', value: 50000 }) })
    expect(old.ok).toBe(true)
    const update = await send('lstb/lohnsteuer', { kind: 'erfasst', value: { cent: 150001 } })
    expect(update.status).toBe(200)
    expect(update.headers.get('x-tax-money')).toBe('minor-v1')
    for (const value of [1500, '15.00', { rappen: 1500 }, { cent: 15.01 }, { cent: 1500, rappen: 1500 }]) {
      const wrong = await send('lstb/lohnsteuer', { kind: 'erfasst', value })
      expect(wrong.status).toBe(400)
      expect(await wrong.json()).toMatchObject({ code: 'MONEY_UNIT_INVALID' })
    }
    expect(await (await fetch(root + 'lstb', { headers })).json()).toMatchObject({
      lohnsteuer: { value: { cent: 150001 } }, bruttoarbeitslohn: { value: { cent: 5000000 } },
    })
    expect(await (await fetch(root + 'lstb', { headers: { cookie } })).json()).toMatchObject({ lohnsteuer: { value: 1500.01 } })
    const tools = await send('arbeitsweg', {
      workdays: [1, 2, 3, 4, 5], vacationDays: 0, sickDays: 0, homeOfficeDays: 0,
      oneWayKm: null, transport: null, workplace: null, workEquipmentEur: { cent: 123456 },
    })
    expect(tools.status).toBe(200)
    expect(await (await fetch(root + 'arbeitsweg', { headers })).json()).toMatchObject({
      inputs: { workEquipmentEur: { cent: 123456 } },
    })
    const premium = await send('ch-lohnausweis/vorsorge', { krankenkasseChf: { rappen: 123456 } })
    expect(premium.status).toBe(200)
    const history = await fetch(baseUrl + '/v1/verlauf', { headers })
    expect(history.status).toBe(200)
    expect(await history.json()).toHaveProperty('years')
    expect(await (await fetch(root + 'ch-lohnausweis', { headers })).json()).toMatchObject({ krankenkasseChf: { rappen: 123456 } })
  })
})
