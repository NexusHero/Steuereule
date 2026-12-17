// #652 (ADR-0119): the prepayment endpoint over real HTTP against the fakes. The contract test of the ticket:
// no proposal while the range of the estimate covers the prepayments; a proposal once it lies 400 € away.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildTestApp } from './support/build-test-app.js'
import type { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import type { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import type { MasterDataRecord } from '../src/master-data/master-data.repository.js'

process.env.GUEST_SESSION_SECRET = 'prepayment-http-test-secret'

const ACCOUNT = { cookie: 'better-auth.session_token=tok-a' }
const URL = '/v1/steuerjahre/2026/vorauszahlungen'

describe('GET/PUT /v1/steuerjahre/:jahr/vorauszahlungen', () => {
  let app: NestFastifyApplication
  let interview: FakeInterviewAnswerRepository
  let lstb: FakeLstbRepository

  beforeEach(async () => {
    const built = await buildTestApp({ sessionsByToken: { 'tok-a': 'account-a' }, prepaymentToday: '2026-04-01' })
    app = built.app
    interview = built.interviewRepository
    lstb = built.lstbRepository
    // An employee whose wage tax leaves about 2 800 € to pay for the year (estimate of the app).
    interview.seed('account-a', 2026, { job: 'Angestellt' })
    // No church member: the church tax is known to be nothing, so the estimate is complete.
    await built.masterDataRepository.save('account-a', { religion: 'VD' } as MasterDataRecord)
    lstb.seed({ userId: 'account-a', taxYear: 2026, bruttoarbeitslohn: '60000', lohnsteuer: '6000', sozialversicherung: '12000' })
  })

  afterEach(async () => {
    await app.close()
  })

  it('a guest gets no prepayment state', async () => {
    expect((await app.inject({ method: 'GET', url: URL })).statusCode).toBe(401)
  })

  it('exposes an explicit zero and takes the saved notice only on confirmation of that exact discrepancy', async () => {
    interview.seed('account-a', 2026, { job: 'Angestellt', 'vorauszahlungen-gate': 'Ja', 'vorauszahlungen-betrag': '0' })
    const payload = { noticeDate: null, amountsEur: [300, 300, 300, 300] }
    const save = (extra: object) => app.inject({ method: 'PUT', url: URL, headers: ACCOUNT, payload: { ...payload, ...extra } })
    const saved = await save({})
    expect(saved.statusCode).toBe(200)
    expect(saved.json()).toMatchObject({ paidInInterviewEur: 0, noticeTotalEur: 1200 })
    const tagged = { ...ACCOUNT, 'x-tax-money': 'minor-v1' }
    expect((await app.inject({ method: 'GET', url: URL, headers: tagged })).json()).toMatchObject({
      paidInInterviewEur: { cent: 0 }, noticeTotalEur: { cent: 120000 },
    })
    expect((await save({ replacePaidEur: 500 })).statusCode).toBe(409)
    expect((await save({ replacePaidEur: 0, amountsEur: [301, 300, 300, 300] })).statusCode).toBe(409)
    const adopted = await app.inject({ method: 'PUT', url: URL, headers: tagged, payload: {
      noticeDate: null, amountsEur: payload.amountsEur.map(() => ({ cent: 30000 })), replacePaidEur: { cent: 0 },
    } })
    expect(adopted.statusCode).toBe(200)
    expect(adopted.json()).not.toHaveProperty('paidInInterviewEur')
    expect((await app.inject({ method: 'GET', url: '/v1/steuerjahre/2026/steuerschaetzung', headers: ACCOUNT })).json()).toMatchObject({ prepayments: 1200 })
  })

  it('without a notice: no proposal, the next due date', async () => {
    const response = await app.inject({ method: 'GET', url: URL, headers: ACCOUNT })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ year: 2026, notice: null, proposal: { kind: 'open', reason: 'no-notice' }, letter: null })
  })

  it('no proposal while the range of the estimate covers the prepayments, a proposal when the whole range is 400 € away', async () => {
    const estimate = (await app.inject({ method: 'GET', url: '/v1/steuerjahre/2026/steuerschaetzung', headers: ACCOUNT })).json() as { kind: string; result: { from: number; to: number } }
    expect(estimate.kind).toBe('spanne')
    const middle = Math.round(-(estimate.result.from + estimate.result.to) / 2)
    const quarter = (total: number) => [total / 4, total / 4, total / 4, total / 4]

    const covered = await app.inject({ method: 'PUT', url: URL, headers: ACCOUNT, payload: { noticeDate: '2025-11-14', amountsEur: quarter(Math.round(middle / 4) * 4) } })
    expect(covered.statusCode).toBe(200)
    expect(covered.json()).toMatchObject({ notice: { noticeDate: '2025-11-14' }, proposal: { kind: 'none', reason: 'range-covers' }, letter: null })

    const tooHigh = await app.inject({ method: 'PUT', url: URL, headers: ACCOUNT, payload: { noticeDate: '2025-11-14', amountsEur: quarter(Math.ceil((-estimate.result.from + 2000) / 4) * 4) } })
    expect(tooHigh.json()).toMatchObject({ proposal: { kind: 'reduce' } })
    expect((tooHigh.json() as { letter: string }).letter).toContain('Antrag auf Herabsetzung der Einkommensteuer-Vorauszahlungen 2026')
  })

  it('preserves the exact amount in the notice and the estimated balance', async () => {
    const payload = { noticeDate: null, amountsEur: [1234.56, 0, 0, 0] }
    const saved = await app.inject({ method: 'PUT', url: URL, headers: ACCOUNT, payload })
    expect(saved.statusCode).toBe(200)
    expect(saved.json()).toMatchObject({ notice: payload })
    expect((await app.inject({ method: 'GET', url: '/v1/steuerjahre/2026/steuerschaetzung', headers: ACCOUNT })).json()).toMatchObject({ prepayments: 1234.56 })
  })

  it.each([0, 3])('identifies the exact instalment with fractional cents at index %i', async index => {
    const amountsEur = [0, 0, 0, 0]
    amountsEur[index] = 100.555
    const response = await app.inject({ method: 'PUT', url: URL, headers: ACCOUNT, payload: { noticeDate: null, amountsEur } })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({
      code: 'VALIDATION_FAILED',
      fields: [{ field: 'amountsEur.' + index, message: `Gib die ${index + 1}. Rate in Euro mit höchstens zwei Nachkommastellen an.` }],
    })
  })
})
