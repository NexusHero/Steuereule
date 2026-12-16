import { centsFromEuro } from '@steuereule/core'
// #650 — the Freibetrag of § 39a EStG suggested from the year before, against fakes (no HTTP, no DB).
// Contract: under the Antragsgrenze the app offers no application; whoever has a Freibetrag is obliged to
// file, and the app says it (§ 46 Abs. 2 Nr. 4 EStG).
import { beforeEach, describe, expect, it } from 'vitest'
import { WageTaxAllowanceService, type PriorYearFigures } from '../src/wage-tax-allowance/wage-tax-allowance.service.js'
import { FakeWageTaxAllowanceRepository } from './fakes/fake-wage-tax-allowance.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'

const USER = 'user-a'

/** The 2025 estimate of a commuter: 8.000 € Werbungskosten, 45.000 € wage, no Sonderausgaben beyond the 36 €. */
function commuter(workExpensesEur = 8000, overrides: Partial<Extract<PriorYearFigures, { kind: 'spanne' }>> = {}): PriorYearFigures {
  return {
    kind: 'spanne',
    taxableIncome: { from: centsFromEuro(30000), to: centsFromEuro(31000) },
    specialExpenses: centsFromEuro(36),
    churchTax: { kind: 'none' },
    breakdown: {
      persons: [{ workExpensesEur: centsFromEuro(workExpensesEur), grossWageEur: centsFromEuro(45000) }],
      totalIncomeEur: centsFromEuro(45000 - workExpensesEur),
      householdReductionEur: centsFromEuro(0),
    },
    ...overrides,
  }
}

describe('WageTaxAllowanceService', () => {
  let repository: FakeWageTaxAllowanceRepository
  let interview: FakeInterviewAnswerRepository
  let figures: Map<number, PriorYearFigures>
  let today: string

  const service = () =>
    new WageTaxAllowanceService(
      { getState: async (_userId: string, year: number) => figures.get(year) ?? { kind: 'offen' as const, missing: ['lstb'] } },
      taxCaseReaderOver({ interview } as never),
      repository,
      () => today,
    )

  beforeEach(() => {
    repository = new FakeWageTaxAllowanceRepository()
    interview = new FakeInterviewAnswerRepository()
    figures = new Map()
    today = '2026-03-10'
  })

  it('suggests the Freibetrag from the year before, from the month after the application, with the duty to file', async () => {
    figures.set(2025, commuter())
    const dto = await service().get(USER, 2026)
    expect(dto).toMatchObject({
      state: 'vorschlag',
      taxYear: 2026,
      basisYear: 2025,
      basis: 'vorjahr',
      annualEur: 677000,
      firstMonth: 4,
      months: 9,
      validThroughYear: 2027,
      mandatoryFiling: 'ja',
      window: { from: '2025-11-01', to: '2026-11-30' },
      recorded: null,
    })
    expect(dto.monthly!.from).toBeGreaterThan(0)
    expect(dto.monthly!.from).toBeLessThanOrEqual(dto.monthly!.to)
    expect(dto.monthly!.to).toBe(Math.round(dto.annual!.to / 9))
  })

  it('offers no application under the Antragsgrenze (§ 39a Abs. 2 Satz 4 EStG)', async () => {
    figures.set(2025, commuter(1830))
    const dto = await service().get(USER, 2026)
    expect(dto).toMatchObject({ state: 'unter-grenze', testedEur: 60000, limitEur: 60000 })
    expect(dto.annualEur).toBeUndefined()
    await expect(service().record(USER, 2026)).rejects.toThrow()
  })

  it('counts the health costs of the year before towards the limit, as the law does', async () => {
    figures.set(2025, commuter(1530))
    interview.seed(USER, 2025, { 'gesundheit-gate': 'Ja', 'gesundheit-betrag': '400', 'gesundheit-erstattung': '0' })
    expect((await service().get(USER, 2026)).state).toBe('vorschlag')
  })

  it('says when the year before has no figures to build on — no estimate without a basis', async () => {
    expect(await service().get(USER, 2026)).toMatchObject({ state: 'keine-grundlage', basisYear: 2025 })
  })

  it('after 30 November turns to the next year, and says so when that year has no parameters yet', async () => {
    figures.set(2025, commuter())
    today = '2026-12-02'
    expect(await service().get(USER, 2026)).toMatchObject({ state: 'jahr-ohne-parameter', taxYear: 2027, window: { from: '2026-11-01', to: '2027-11-30' } })
  })

  it('in November of the year before, the application counts from January', async () => {
    figures.set(2025, commuter())
    today = '2025-11-20'
    expect(await service().get(USER, 2026)).toMatchObject({ state: 'vorschlag', firstMonth: 1, months: 12 })
  })

  it('before the window opens it says from when (1 November of the year before)', async () => {
    figures.set(2025, commuter())
    today = '2025-06-01'
    expect(await service().get(USER, 2026)).toMatchObject({ state: 'frist-noch-nicht', window: { from: '2025-11-01' } })
  })

  it('remembers an application and keeps the duty to file for both years, then reminds in the last one', async () => {
    figures.set(2025, commuter())
    const recorded = await service().record(USER, 2026)
    expect(recorded.recorded).toEqual({ taxYear: 2026, validThroughYear: 2027, mandatoryFiling: 'ja', appliedOn: '2026-03-10', expiresAfterThisYear: false })
    // The next year's cockpit still knows it, and that it ends with that year (§ 39a Abs. 1 Satz 3 EStG).
    today = '2027-02-01'
    figures.set(2026, commuter())
    expect((await service().get(USER, 2027)).recorded).toMatchObject({ taxYear: 2026, validThroughYear: 2027, expiresAfterThisYear: true })
    // Beyond its validity it is gone.
    expect((await service().get(USER, 2028)).recorded).toBeNull()
  })

  it('forgets an application the user takes back', async () => {
    figures.set(2025, commuter())
    await service().record(USER, 2026)
    expect((await service().remove(USER, 2026)).recorded).toBeNull()
  })

  it('gives spouses their own Werbungskosten and computes with the splitting tariff', async () => {
    figures.set(2025, commuter(8000, {
      jointAssessment: true,
      breakdown: {
        persons: [
          { workExpensesEur: centsFromEuro(8000), grossWageEur: centsFromEuro(45000) },
          { workExpensesEur: centsFromEuro(1230), grossWageEur: centsFromEuro(30000) },
        ],
        totalIncomeEur: centsFromEuro(65770),
        householdReductionEur: centsFromEuro(0),
      },
      specialExpenses: centsFromEuro(72),
    }))
    const dto = await service().get(USER, 2026)
    expect(dto.perPerson?.map((p) => p.annualEur)).toEqual([677000, 0])
    expect(dto.mandatoryFiling).toBe('ja')
  })

  it('takes a rental loss of the year before as a loss that counts in the new year (§ 37 Abs. 3 Satz 8 EStG)', async () => {
    figures.set(2025, commuter(1230, { breakdown: { persons: [{ workExpensesEur: centsFromEuro(1230), grossWageEur: centsFromEuro(45000) }], rentalSurplusEur: centsFromEuro(-3000), totalIncomeEur: centsFromEuro(40770), householdReductionEur: centsFromEuro(0) } }))
    expect(await service().get(USER, 2026)).toMatchObject({ state: 'vorschlag', annualEur: 300000, parts: { negativeIncomeEur: 300000 } })
  })
})
