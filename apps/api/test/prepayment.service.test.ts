import { centsFromEuro } from '@steuereule/core'
// Unit tier (ADR-0004): the prepayment proposal (#652, ADR-0119) against a fake notice store and a scripted
// estimate. The core decides the proposal; these tests pin what the service hands it and what it answers.
import { beforeEach, describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { InvalidInputError } from '../src/common/domain-error.js'
import type { BookProjection } from '../src/business/business-summary.service.js'
import { PrepaymentService, type PrepaymentEstimate } from '../src/prepayment/prepayment.service.js'
import type { TaxEstimateStatus } from '../src/tax-estimate/tax-estimate.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakePrepaymentNoticeRepository } from './fakes/fake-prepayment-notice.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'

const USER = 'user-1'
const YEAR = 2026
const NOTICE = { noticeDate: '2025-11-14', amountsEur: [centsFromEuro(2500), centsFromEuro(2500), centsFromEuro(2500), centsFromEuro(2500)] as const }

/** An estimate whose result (positive = refund) is the given range; the rest is filler the service does not read. */
function estimate(result: { from: number; to: number }, extra: Partial<Extract<TaxEstimateStatus, { kind: 'spanne' }>> = {}): TaxEstimateStatus {
  const range = { from: centsFromEuro(0), to: centsFromEuro(0) }
  return {
    kind: 'spanne',
    werbungskosten: centsFromEuro(0),
    provision: range,
    specialExpenses: centsFromEuro(0),
    taxableIncome: range,
    incomeTax: range,
    solidaritaetszuschlag: range,
    anrechnung: centsFromEuro(0),
    result: { from: centsFromEuro(result.from), to: centsFromEuro(result.to) },
    churchTaxOpen: false,
    ...extra,
  }
}

class ScriptedEstimate implements PrepaymentEstimate {
  status: TaxEstimateStatus = estimate({ from: -12000, to: -8000 })
  readonly calls: (BookProjection | null)[] = []
  estimate(_userId: string, _year: number, projection: BookProjection | null): Promise<TaxEstimateStatus> {
    this.calls.push(projection)
    return Promise.resolve(this.status)
  }
}

describe('PrepaymentService', () => {
  let notices: FakePrepaymentNoticeRepository
  let estimates: ScriptedEstimate
  let audit: FakeAuditRepository
  let today: string
  let service: PrepaymentService
  let interview: FakeInterviewAnswerRepository

  beforeEach(() => {
    interview = new FakeInterviewAnswerRepository()
    notices = new FakePrepaymentNoticeRepository()
    estimates = new ScriptedEstimate()
    audit = new FakeAuditRepository()
    today = '2026-04-01'
    service = new PrepaymentService(notices, estimates, new AuditService(audit), () => today, interview)
  })

  it('without a notice proposes nothing and names the next due date', async () => {
    const state = await service.read(USER, YEAR)
    expect(state).toMatchObject({ notice: null, nextDueDate: '2026-06-10', proposal: { kind: 'open', reason: 'no-notice' }, letter: null })
  })

  it('a halved profit: proposes the reduction with the amount for each open date, and the letter', async () => {
    estimates.status = estimate({ from: -5100, to: -4200 }, { business: { selfEmployedEur: centsFromEuro(21000), tradeEur: centsFromEuro(0) } as never })
    const state = await service.save(USER, YEAR, NOTICE)
    expect(state.notice).toEqual({ noticeDate: '2025-11-14', amountsEur: [centsFromEuro(2500), centsFromEuro(2500), centsFromEuro(2500), centsFromEuro(2500)] })
    expect(state.proposal).toMatchObject({ kind: 'reduce', fixedEur: centsFromEuro(10000), targetEur: centsFromEuro(5100) })
    if (state.proposal.kind !== 'reduce') throw new Error('expected a reduction')
    expect(state.proposal.dates.filter((d) => d.open).map((d) => d.proposedEur)).toEqual([866, 866, 868].map(centsFromEuro))
    expect(state.letter).toContain('Antrag auf Herabsetzung der Einkommensteuer-Vorauszahlungen 2026')
    expect(state.letter).toMatch(/Gewinn aus selbständiger Arbeit 2026, hochgerechnet aus den Buchungen Januar bis März: 21\.000\s€/)
  })

  it('takes the prepayments already credited in the estimate out again before it compares', async () => {
    estimates.status = estimate({ from: 4900, to: 5800 }, { prepayments: centsFromEuro(10000) })
    const state = await service.save(USER, YEAR, NOTICE)
    expect(state.proposal).toMatchObject({ kind: 'reduce', expectedTax: { from: centsFromEuro(4200), to: centsFromEuro(5100) } })
  })

  it('proposes nothing while the range of the estimate covers the prepayments', async () => {
    estimates.status = estimate({ from: -12000, to: -8000 })
    const state = await service.save(USER, YEAR, NOTICE)
    expect(state.proposal).toMatchObject({ kind: 'none', reason: 'range-covers' })
    expect(state.letter).toBeNull()
  })

  it('projects the book from the months that are over, and not in January', async () => {
    await service.save(USER, YEAR, NOTICE)
    expect(estimates.calls.at(-1)).toEqual({ completedMonths: 3 })
    today = '2026-01-20'
    estimates.status = estimate({ from: -5100, to: -4200 }, { business: { selfEmployedEur: centsFromEuro(1000), tradeEur: centsFromEuro(0) } as never })
    expect((await service.read(USER, YEAR)).proposal).toEqual({ kind: 'open', reason: 'year-just-started' })
  })

  it('an employee without a book: the estimate is taken as it is', async () => {
    today = '2026-01-20'
    estimates.status = estimate({ from: -5100, to: -4200 })
    expect((await service.save(USER, YEAR, NOTICE)).proposal.kind).toBe('reduce')
  })

  it('stays open while the estimate is open, church tax is missing from it, or an amount is not entered', async () => {
    estimates.status = { kind: 'offen', missing: ['lstb'] }
    expect((await service.save(USER, YEAR, NOTICE)).proposal).toEqual({ kind: 'open', reason: 'estimate-open' })
    estimates.status = estimate({ from: -5100, to: -4200 }, { churchTaxOpen: true })
    expect((await service.read(USER, YEAR)).proposal).toEqual({ kind: 'open', reason: 'church-tax-open' })
    estimates.status = estimate({ from: -5100, to: -4200 })
    expect((await service.save(USER, YEAR, { noticeDate: null, amountsEur: [centsFromEuro(2500), null, centsFromEuro(2500), centsFromEuro(2500)] })).proposal).toEqual({ kind: 'open', reason: 'amounts-missing' })
  })

  it('rejects fractional cents and dates that are not ISO days', async () => {
    await expect(service.save(USER, YEAR, { noticeDate: null, amountsEur: [centsFromEuro(2500), centsFromEuro(-1), centsFromEuro(0), centsFromEuro(0)] })).rejects.toBeInstanceOf(InvalidInputError)
    await expect(service.save(USER, YEAR, { noticeDate: null, amountsEur: [0.1 as ReturnType<typeof centsFromEuro>, centsFromEuro(0), centsFromEuro(0), centsFromEuro(0)] })).rejects.toBeInstanceOf(InvalidInputError)
    await expect(service.save(USER, YEAR, { noticeDate: '14.11.2025', amountsEur: [centsFromEuro(0), centsFromEuro(0), centsFromEuro(0), centsFromEuro(0)] })).rejects.toBeInstanceOf(InvalidInputError)
  })

  it('logs each read of the notice', async () => {
    await service.read(USER, YEAR)
    expect(audit.all().filter((e) => e.userId === USER && e.action === 'READ' && e.resource === 'vorauszahlungsbescheid')).toHaveLength(1)
  })

  it('hands the owl the proposal of the running year, and nothing without one', async () => {
    expect(await service.runningYearProposal(USER)).toBeNull()
    estimates.status = estimate({ from: -5100, to: -4200 }, { business: { selfEmployedEur: centsFromEuro(21000), tradeEur: centsFromEuro(0) } as never })
    await service.save(USER, YEAR, NOTICE)
    expect(await service.runningYearProposal(USER)).toEqual({ year: 2026, kind: 'reduce', fixedEur: 10000, targetEur: 5100, nextDueDate: '2026-06-10', projected: true })
  })

  describe('the paid prepayments of the interview follow the notice', () => {
    const answers = async () => Object.fromEntries((await interview.findAllForUserAndYear(USER, YEAR)).map((row) => [row.questionId, row.value]))

    it('rejects an unrepresentable annual total before storing the notice or touching the interview', async () => {
      const quarter = centsFromEuro(3_000_000)
      await expect(service.save(USER, YEAR, { noticeDate: null, amountsEur: [quarter, quarter, quarter, quarter] })).rejects.toBeInstanceOf(InvalidInputError)
      expect(await notices.find(USER, YEAR)).toBeNull()
      expect(interview.writes).toEqual([])
    })

    it('a complete notice answers the question with the sum of its four dates, so nobody adds them up', async () => {
      await service.save(USER, YEAR, { noticeDate: '2025-11-14', amountsEur: [centsFromEuro(2500), centsFromEuro(2500), centsFromEuro(2600), centsFromEuro(2400)] })
      expect(await answers()).toEqual({ 'vorauszahlungen-gate': 'Ja', 'vorauszahlungen-betrag': 1000000 })
    })

    it('a sum taken from the earlier notice follows the corrected one', async () => {
      await service.save(USER, YEAR, NOTICE)
      await service.save(USER, YEAR, { noticeDate: '2026-05-02', amountsEur: [centsFromEuro(2500), centsFromEuro(1500), centsFromEuro(1500), centsFromEuro(1500)] })
      expect((await answers())['vorauszahlungen-betrag']).toBe(700000)
    })

    it('ignores a stale amount behind No for both the hint and the next complete notice', async () => {
      interview.seed(USER, YEAR, { 'vorauszahlungen-gate': 'Nein', 'vorauszahlungen-betrag': '500' })
      await notices.save({ userId: USER, taxYear: YEAR, ...NOTICE })
      expect(await service.read(USER, YEAR)).not.toHaveProperty('paidInInterviewEur')
      await expect(service.save(USER, YEAR, NOTICE, centsFromEuro(500))).rejects.toMatchObject({ code: 'PREPAYMENT_PAID_CHANGED' })
      const rate = centsFromEuro(300)
      const state = await service.save(USER, YEAR, { noticeDate: null, amountsEur: [rate, rate, rate, rate] })
      expect(state).not.toHaveProperty('paidInInterviewEur')
      expect(await answers()).toEqual({ 'vorauszahlungen-gate': 'Ja', 'vorauszahlungen-betrag': 120000 })
    })

    it('keeps a sum the user typed that is not the notice’s', async () => {
      interview.seed(USER, YEAR, { 'vorauszahlungen-gate': 'Ja' })
      await interview.write({ userId: USER, taxYear: YEAR, questionId: 'vorauszahlungen-betrag', value: centsFromEuro(9100), openItems: 0 })
      await service.save(USER, YEAR, NOTICE)
      expect((await answers())['vorauszahlungen-betrag']).toBe(910000)
    })

    it('leaves the question alone while a date of the notice has no amount', async () => {
      await service.save(USER, YEAR, { noticeDate: null, amountsEur: [centsFromEuro(2500), null, null, null] })
      expect(interview.writes).toEqual([])
    })
  })
})
