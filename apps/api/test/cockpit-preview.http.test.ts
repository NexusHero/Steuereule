import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildTestApp } from './support/build-test-app.js'

process.env.GUEST_SESSION_SECRET = 'cockpit-preview-http-test-secret'
const headers = { cookie: 'better-auth.session_token=tok-a', 'x-tax-money': 'minor-v1' }
const base = '/v1/steuerjahre/2025'
const url = base + '/steuerschaetzung'
const preview = url + '/vorschau'

describe('Cockpit decisions over HTTP', () => {
  let built: Awaited<ReturnType<typeof buildTestApp>>
  beforeEach(async () => {
    built = await buildTestApp({ sessionsByToken: { 'tok-a': 'account-a' } })
    built.interviewRepository.seed('account-a', 2025, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein' })
    built.lstbRepository.seed({ userId: 'account-a', taxYear: 2025, bruttoarbeitslohn: '52000', lohnsteuer: '7590', sozialversicherung: '11180' })
  })
  afterEach(async () => { await built.app.close() })

  it('previews the same result as a later save without changing the answer or its revision', async () => {
    const { app } = built
    const commute = { workdays: [1, 2, 3, 4, 5], vacationDays: 20, sickDays: 0, homeOfficeDays: 0, oneWayKm: 35, transport: 'pkw', workplace: 'Werk', publicHolidays: 10 }
    const save = (travelDays: number) => app.inject({ method: 'PUT', url: base + '/arbeitsweg', headers, payload: { ...commute, travelDays } })
    const read = () => app.inject({ method: 'GET', url, headers })
    expect((await save(195)).statusCode).toBe(200)
    const before = await read()
    const result = await app.inject({ method: 'POST', url: preview, headers, payload: { person: 'A', travelDays: 210 } })
    expect(result.statusCode).toBe(200)
    expect(result.json().result.from.cent).toBeGreaterThan(before.json().result.from.cent)
    const unchanged = await read()
    expect(unchanged.json()).toEqual(before.json())
    expect(unchanged.headers['x-case-revision']).toEqual(before.headers['x-case-revision'])
    expect((await save(210)).statusCode).toBe(200)
    expect((await read()).json()).toEqual(result.json())
  })

  it('uses the annual rent in cents for one property, rejecting fractions of a full euro', async () => {
    const { app } = built
    const created = await app.inject({ method: 'POST', url: base + '/vermietung/objekte', headers })
    const propertyId = created.json().properties[0].id
    const rent = (cent: number) => app.inject({ method: 'POST', url: preview, headers, payload: { person: 'A', propertyId, annualRent: { cent } } })
    const result = await rent(1_440_000)
    expect(result.statusCode).toBe(200)
    expect((await rent(1_440_001)).statusCode).toBe(400)
    expect((await app.inject({ method: 'PUT', url: base + '/vermietung/objekte/' + propertyId + '/mieteinnahmen', headers, payload: { kind: 'erfasst', value: { cent: 1_440_000 } } })).statusCode).toBe(200)
    expect(result.json()).toEqual((await app.inject({ method: 'GET', url, headers })).json())
  })

  it('distinguishes an explicit no from an open Swiss allowance and rejects mixed edits', async () => {
    const { app } = built
    built.interviewRepository.seed('account-a', 2025, { job: 'Angestellt', ausland: 'Ja, in die Schweiz', kinder: 'Nein' })
    const ngre = base + '/ch-lohnausweis/n-gre'
    const saved = await app.inject({ method: 'PUT', url: ngre, headers, payload: { familienzulagenChf: { rappen: 240_000 } } })
    expect(saved.statusCode).toBe(200)
    const pending = (await app.inject({ method: 'GET', url, headers })).json()
    expect(pending).toMatchObject({ kind: 'offen', missing: expect.arrayContaining(['zulage-bruttolohn']) })
    const test = (extra: object) => app.inject({ method: 'POST', url: preview, headers, payload: { person: 'A', included: false, ...extra } })
    expect((await test({})).statusCode).toBe(200)
    expect((await test({ travelDays: 15 })).statusCode).toBe(400)
    expect((await test({ person: 'B' })).statusCode).toBe(400)
    expect((await app.inject({ method: 'POST', url: preview, payload: { person: 'A', included: true } })).statusCode).toBe(401)
    const original = await app.inject({ method: 'GET', url: base + '/ch-lohnausweis', headers })
    expect(original.json().nGre).toMatchObject({ familienzulagenChf: { rappen: 240_000 }, familienzulagenImBruttolohn: null })
  })
})
