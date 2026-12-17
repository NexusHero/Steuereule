import { centsFromEuro } from '@steuereule/core'
// ADR-0101 — profile paths that business.service.test.ts leaves out, against in-memory repositories: the view of
// an untouched business, every field cleared again with null, the book frame fixed once something is booked, a
// further business kept while it has assets or payroll runs, and person-wide facts saved from a further business
// landing on the first. All data is synthetic.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { composeBusinessService } from '../src/business/business.composition.js'
import { HebesatzDirectory } from '../src/business/hebesatz.js'
import type { UnlockService } from '../src/unlock/unlock.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeBusinessRepository } from './fakes/fake-business.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'

const A1 = { person: 'A', business: 1 } as const
const YEAR = 2025

function setup() {
  const repository = new FakeBusinessRepository()
  const interview = new FakeInterviewAnswerRepository()
  interview.seed('u', YEAR, { job: 'Selbstständig' })
  const unlock = { status: async () => 'freigeschaltet' } as unknown as UnlockService
  let tick = 0
  const clock = () => `2026-11-19T10:00:${String(tick++ % 60).padStart(2, '0')}.000Z`
  const service = composeBusinessService(repository, interview, new AuditService(new FakeAuditRepository()), new HebesatzDirectory(), unlock, clock)
  return { repository, service }
}

const sale = {
  date: '2025-03-01',
  documentNumber: 'RE-1',
  text: 'Honorar',
  lines: [
    { account: '1200', side: 'debit', amount: 119_000 },
    { account: '8400', side: 'credit', amount: 119_000, taxKey: 'ust19' },
  ],
} as const

describe('BusinessProfileService (ADR-0101 §3)', () => {
  const previous = process.env.SELBSTSTAENDIGE_ENABLED
  beforeEach(() => {
    process.env.SELBSTSTAENDIGE_ENABLED = 'true'
  })
  afterEach(() => {
    if (previous === undefined) delete process.env.SELBSTSTAENDIGE_ENABLED
    else process.env.SELBSTSTAENDIGE_ENABLED = previous
  })

  it('shows an untouched business with the defaults: EÜR, SKR03, Ist-Versteuerung, no book', async () => {
    expect(await setup().service.getProfile('u', YEAR, A1)).toEqual({
      person: 'A',
      business: 1,
      confirmedKind: null,
      professionAnswers: null,
      suggestion: null,
      name: null,
      mode: 'euer',
      chart: 'SKR03',
      smallBusiness: false,
      vatMethod: 'ist',
      municipalityAgs: null,
      multiplierOverride: null,
      startDate: null,
      vatPrepaymentsCents: null,
      vatPeriodFacts: {},
      disposalFacts: null,
      retainedFacts: null,
      tradeTaxInputs: {},
      lossFacts: {},
      partnershipShares: [],
      bookExists: false,
    })
  })

  it('stores every field and clears each one again with null', async () => {
    const { service } = setup()
    const filled = await service.saveProfile('u', YEAR, A1, {
      confirmedKind: 'gewerbe',
      professionAnswers: { catalogProfession: null, ownExpertWork: false, employsQualifiedStaff: false, leadsPersonally: true, tradesGoods: true } as never,
      municipalityAgs: '09162000',
      multiplierOverride: 490,
      vatPrepaymentsCents: 120_000,
      vatPeriodFacts: { period: 'quartal' },
      disposalFacts: { kind: 'gesamt' } as never,
      retainedFacts: { favouredEur: 1_000 } as never,
      partnershipShares: [{ kind: 'gewerbe', profitEur: 2_000 }] as never,
    })
    expect(filled).toMatchObject({ confirmedKind: 'gewerbe', municipalityAgs: '09162000', multiplierOverride: 490, vatPrepaymentsCents: 120_000, vatPeriodFacts: { period: 'quartal' } })
    expect(filled.suggestion).not.toBeNull()
    const cleared = await service.saveProfile('u', YEAR, A1, {
      confirmedKind: null,
      professionAnswers: null,
      municipalityAgs: null,
      multiplierOverride: null,
      vatPrepaymentsCents: null,
      vatPeriodFacts: null,
      disposalFacts: null,
      retainedFacts: null,
      partnershipShares: null,
    })
    expect(cleared).toMatchObject({
      confirmedKind: null,
      professionAnswers: null,
      suggestion: null,
      municipalityAgs: null,
      multiplierOverride: null,
      vatPrepaymentsCents: null,
      vatPeriodFacts: {},
      disposalFacts: null,
      retainedFacts: null,
      partnershipShares: [],
    })
  })

  it('fixes chart and mode once the year has an entry; repeating the same values is fine', async () => {
    const { service } = setup()
    await service.saveProfile('u', YEAR, A1, { chart: 'SKR04', mode: 'bilanz' })
    await service.saveProfile('u', YEAR, A1, { chart: 'SKR03', mode: 'euer' })
    await service.post('u', YEAR, A1, sale)
    await expect(service.saveProfile('u', YEAR, A1, { chart: 'SKR04' })).rejects.toMatchObject({ code: 'BOOK_FRAME_FIXED' })
    await expect(service.saveProfile('u', YEAR, A1, { mode: 'bilanz' })).rejects.toMatchObject({ code: 'BOOK_FRAME_FIXED' })
    expect(await service.saveProfile('u', YEAR, A1, { chart: 'SKR03', mode: 'euer', name: 'Studio' })).toMatchObject({ chart: 'SKR03', mode: 'euer', name: 'Studio', bookExists: true })
  })

  it('keeps a further business that has an asset or a payroll run, removes one that has neither', async () => {
    const { service } = setup()
    const second = await service.addBusiness('u', YEAR, 'A', 'Zweitbetrieb')
    const third = await service.addBusiness('u', YEAR, 'A', 'Drittbetrieb')
    const fourth = await service.addBusiness('u', YEAR, 'A', 'Viertbetrieb')
    expect([second.business, third.business, fourth.business]).toEqual([2, 3, 4])
    const A2 = { person: 'A', business: 2 } as const
    const A3 = { person: 'A', business: 3 } as const
    await service.createAsset('u', YEAR, A2, { label: 'Werkbank', account: '0440', acquisitionDate: '2025-02-01', acquisitionCostCents: 300_000, method: 'linear', usefulLifeYears: 10 })
    await service.addPayrollRun('u', YEAR, A3, { month: 1, kind: 'regulaer', employee: 'Mitarbeiter Q', grossEur: centsFromEuro(2_000), wageTaxEur: centsFromEuro(100), employeeSocialEur: centsFromEuro(400), employerSocialEur: centsFromEuro(420) })
    await expect(service.removeBusiness('u', YEAR, A2)).rejects.toMatchObject({ code: 'BUSINESS_HAS_RECORDS' })
    // The payroll run posted an entry, so business 3 has a book: that reason comes first.
    await expect(service.removeBusiness('u', YEAR, A3)).rejects.toMatchObject({ code: 'BUSINESS_HAS_BOOK' })
    await service.removeBusiness('u', YEAR, { person: 'A', business: 4 })
    expect((await service.listBusinesses('u', YEAR, 'A')).map((b) => b.business)).toEqual([1, 2, 3])
  })

  it('lists the first business even before anything was stored', async () => {
    expect(await setup().service.listBusinesses('u', YEAR, 'A')).toEqual([{ business: 1, name: null, kind: null, mode: 'euer' }])
  })

  it('saves person-wide facts from a further business on the first one', async () => {
    const { service } = setup()
    await service.addBusiness('u', YEAR, 'A', 'Zweitbetrieb')
    const A2 = { person: 'A', business: 2 } as const
    await service.saveProfile('u', YEAR, A2, { lossFacts: { carriedForwardEur: centsFromEuro(4_000) }, name: 'Laden' })
    expect((await service.getProfile('u', YEAR, A1)).lossFacts).toEqual({ carriedForwardEur: centsFromEuro(4_000) })
    expect((await service.getProfile('u', YEAR, A2)).name).toBe('Laden')
    expect((await service.getProfile('u', YEAR, A1)).name).toBeNull()
  })
})
