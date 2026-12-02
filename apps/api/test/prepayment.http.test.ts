// #652 (ADR-0118): the prepayment endpoint over real HTTP against the fakes. The contract test of the ticket:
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

  it('rejects an amount that is not a whole number of euros', async () => {
    const response = await app.inject({ method: 'PUT', url: URL, headers: ACCOUNT, payload: { noticeDate: null, amountsEur: [100.5, 0, 0, 0] } })
    expect(response.statusCode).toBe(400)
  })
})
