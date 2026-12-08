// Fast, no-DB tier (ADR-0004): the six analyses of a Bescheid year (ADR-0126) over gathered years.
import { buildYearHistory, incomeTax, splittingTariff, type AssessmentPositionValues, type CoupleComparison, type CrossBorderGroup, type YearHistoryInput } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import type { ActiveTimeRepository } from '../src/active-time/active-time.repository.js'
import type { TaxEstimateService } from '../src/tax-estimate/tax-estimate.service.js'
import { EXTRA_GROSS_EUR, yearAnalyses, type DeclaredExtras } from '../src/year-history/trends/year-analysis-trends.js'
import { YearHistoryTrendsService } from '../src/year-history/year-history-trends.service.js'
import type { GatheredYear, YearKind } from '../src/year-history/year-history.service.js'
import { FakeOwlEffectRepository } from './fakes/fake-owl-effect.repository.js'

const USER = 'user-analysis'
const NO_DATA = { consumerPriceIndex: null, workExpenseAverages: null }

const wage = (gross: number, socialSecurity: number) => ({ gross, wageTax: 0, solidaritaetszuschlag: 0, churchTax: 0, socialSecurity, source: 'lohnsteuerbescheinigung' as const, exchangeRate: null })

/** A Bescheid whose tariff tax on 50,000 € is the assessed tax. */
const ASSESSED = (y: number, taxOffset = 0): AssessmentPositionValues => ({ zuVersteuerndesEinkommen: 50_000, festgesetzteSteuer: Math.round(splittingTariff(50_000, 0, y)) + taxOffset, werbungskostenA: 2_000, werbungskostenB: 800, vorsorgeaufwand: 6_000 })

function year(y: number, opts: { filingType?: 'einzel' | 'zusammen'; assessment?: AssessmentPositionValues | null; kind?: YearKind; twoSingle?: boolean; wages?: { A: ReturnType<typeof wage>; B: ReturnType<typeof wage> } } = {}): GatheredYear {
  const filingType = opts.filingType ?? 'zusammen'
  const assessment = opts.assessment === undefined ? ASSESSED(y) : opts.assessment
  const filings = opts.twoSingle
    ? (['A', 'B'] as const).map((person) => ({ person, estimate: null, assessment, declaredRefund: null, estimateAtSubmission: null }))
    : [{ person: null, estimate: null, assessment, declaredRefund: null, estimateAtSubmission: null }]
  const input: YearHistoryInput = {
    year: y,
    filingType,
    eckjahr: false,
    people: { A: { wage: opts.wages?.A ?? wage(60_000, 12_000), declaredWorkExpenses: null }, B: { wage: opts.wages?.B ?? wage(20_000, 4_000), declaredWorkExpenses: null } },
    filings,
    missing: [],
  }
  return {
    year: y,
    status: null,
    kind: opts.kind ?? 'bescheid',
    hasData: true,
    filedElsewhere: null,
    answers: {},
    persons: { A: { dataUserId: USER, lstb: null, ch: null }, B: { dataUserId: 'partner', lstb: null, ch: null } },
    input,
    filings: input.filings.map((facts) => ({ person: facts.person, assessment: null, version: null, facts })),
    declaration: { year: y, source: 'answers', positions: {} },
  }
}

const couple = (y: number, jointSaving: number): CoupleComparison => ({ year: y, status: 'gerechnet', filedAs: 'zusammen', approximate: true, singleTax: 0, jointTax: 0, jointSaving, jointSavingRange: null, statement: null as never })

function analyse(years: GatheredYear[], extra: { couples?: CoupleComparison[]; crossBorder?: CrossBorderGroup | null; minutes?: Map<number, number>; declared?: Map<number, DeclaredExtras> } = {}) {
  return yearAnalyses({
    years,
    entries: buildYearHistory(years.map((g) => g.input)),
    couples: extra.couples ?? [],
    crossBorder: extra.crossBorder ?? null,
    activeMinutes: extra.minutes ?? new Map(),
    declared: extra.declared ?? new Map(),
  })
}

describe('only Bescheid years have analyses (ADR-0126 §7)', () => {
  it('leaves out a year without the Bescheid’s values', () => {
    expect(analyse([year(2024), year(2025, { assessment: null, kind: 'offen' })]).map((a) => a.year)).toEqual([2024])
  })
})

describe('1.000 € mehr brutto', () => {
  it('takes the joint tariff at the Bescheid’s zvE and each person’s own contribution rate', () => {
    const [a] = analyse([year(2024)])
    const tax = Math.round(splittingTariff(50_000 + EXTRA_GROSS_EUR, 0, 2024) - splittingTariff(50_000, 0, 2024))
    expect(a!.extraThousand).toEqual([
      { person: 'A', result: expect.objectContaining({ incomeTaxEur: tax, socialEur: 200, netEur: EXTRA_GROSS_EUR - tax - 200 }) },
      { person: 'B', result: expect.objectContaining({ incomeTaxEur: tax, socialEur: 200 }) },
    ])
  })

  it('uses the average rate and says so for a year without ceilings on record', () => {
    expect(analyse([year(2024)])[0]!.extraThousand.map((e) => e.result.socialBasis)).toEqual(['durchschnitt', 'durchschnitt'])
  })

  it('charges a German wage above the pension ceiling nothing, and only RV and AV between the ceilings', () => {
    const [a] = analyse([year(2025, { wages: { A: wage(120_000, 16_000), B: wage(80_000, 14_000) } })])
    expect(a!.extraThousand.map((e) => [e.person, e.result.socialEur, e.result.socialBasis])).toEqual([
      ['A', 0, 'grenzen'],
      ['B', 106, 'grenzen'],
    ])
  })

  it('charges a Swiss wage over the ALV’s highest insured wage its own rate without the ALV', () => {
    const swiss = { year: 2025, person: 'A' as const, rate: 1.05, period: '2025-12', grossChf: 200_000, grossEur: 210_000, rateChangePercent: null, withholdingTaxChf: 0, creditedEur: 0, creditCapped: false }
    const [a] = analyse([year(2025, { wages: { A: wage(210_000, 25_200), B: wage(20_000, 4_000) } })], { crossBorder: { years: [swiss], swissShare: [] } })
    // 12 % on average, less the ALV's 1.1 % of 148,200 CHF spread over 200,000 CHF.
    expect(a!.extraThousand[0]!.result).toMatchObject({ socialEur: Math.round(1000 * (0.12 - (0.011 * 148_200) / 200_000)), socialBasis: 'grenzen' })
  })

  it('takes the basic tariff for each person of two single returns', () => {
    const [a] = analyse([year(2024, { filingType: 'einzel', twoSingle: true })])
    const tax = Math.round(incomeTax(50_000 + EXTRA_GROSS_EUR, 2024) - incomeTax(50_000, 2024))
    expect(a!.extraThousand.map((e) => [e.person, e.result.incomeTaxEur])).toEqual([
      ['A', tax],
      ['B', tax],
    ])
  })
})

describe('Was die Steuer gesenkt hat', () => {
  it('ends at the assessed tax and starts at it plus every step', () => {
    const [a] = analyse([year(2024)], { couples: [couple(2024, 1_500)] })
    const w = a!.waterfall!
    expect(w.assessedTaxEur).toBe(Math.round(splittingTariff(50_000, 0, 2024)))
    expect(w.withoutReductionsEur - w.assessedTaxEur).toBe(w.steps.reduce((s, x) => s + x.amountEur, 0))
    expect(w.steps.map((s) => s.key)).toEqual(['pauschbetrag', 'werbungskosten', 'vorsorge', 'splitting'])
    expect(w.steps.find((s) => s.key === 'splitting')).toEqual({ key: 'splitting', amountEur: 1_500, source: 'bescheid' })
  })

  it('takes the Kinderfreibetrag and a missing § 35a from today’s declaration, marked as declared', () => {
    const declared = new Map([[2024, { provisionEur: null, specialExpensesEur: null, extraordinaryEur: null, childAllowance: { allowanceEur: 9_600, childBenefitEur: 500 }, householdReductionEur: 300 }]])
    // The assessed tax carries the Kindergeld added back and § 35a taken off.
    const [a] = analyse([year(2024, { assessment: ASSESSED(2024, 500 - 300) })], { declared })
    const steps = a!.waterfall!.steps
    expect(steps.find((s) => s.key === 'kinderfreibetrag')?.source).toBe('erklaerung')
    expect(steps.find((s) => s.key === 'steuerermaessigung')).toEqual({ key: 'steuerermaessigung', amountEur: 300, source: 'erklaerung' })
  })

  it('has no waterfall for two single returns, and says why', () => {
    expect(analyse([year(2024, { filingType: 'einzel', twoSingle: true })])[0]).toMatchObject({ waterfall: null, waterfallMissing: 'zweiErklaerungen', perHour: null })
    expect(analyse([year(2024)])[0]!.waterfallMissing).toBeNull()
  })

  it('has no waterfall when the tariff does not give the assessed tax (Progressionsvorbehalt, capital income)', () => {
    expect(analyse([year(2024, { assessment: ASSESSED(2024, 900) })])[0]).toMatchObject({ waterfall: null, waterfallMissing: 'tarifWeichtAb', perHour: null })
  })

  it('has no waterfall for a Bescheid without taxable income and tax', () => {
    expect(analyse([year(2024, { assessment: { werbungskostenA: 2_000 } })])[0]).toMatchObject({ waterfall: null, waterfallMissing: 'ohneWerte' })
  })

  it('keeps the other Sonderausgaben apart from the Vorsorge: only they count as entered', () => {
    const [a] = analyse([year(2024, { assessment: { ...ASSESSED(2024), sonderausgaben: 1_200 } })])
    const w = a!.waterfall!
    expect(w.steps.map((s) => s.key)).toEqual(['pauschbetrag', 'werbungskosten', 'vorsorge', 'sonderausgaben'])
    const entered = w.steps.filter((s) => s.key === 'werbungskosten' || s.key === 'sonderausgaben').reduce((sum, s) => sum + s.amountEur, 0)
    expect(w.enteredSavingEur).toBe(entered)
  })
})

describe('Ersparnis pro Stunde', () => {
  it('divides the entered saving by the measured hours', () => {
    const [a] = analyse([year(2024)], { minutes: new Map([[2024, 120]]) })
    expect(a!.perHour).toEqual({ activeMinutes: 120, savingEur: a!.waterfall!.enteredSavingEur, perHourEur: Math.round(a!.waterfall!.enteredSavingEur / 2) })
  })

  it('has no figure for a year without measured time', () => {
    expect(analyse([year(2024)])[0]!.perHour?.perHourEur).toBeNull()
  })
})

describe('Wechselkurs', () => {
  const row = (y: number, rate: number) => ({ year: y, person: 'A' as const, rate, period: `${y}-12`, grossChf: 70_000, grossEur: Math.round(70_000 * rate), rateChangePercent: null, withholdingTaxChf: 3_150, creditedEur: 0, creditCapped: false })
  it('compares the year’s rate with the year before’s for the person', () => {
    const crossBorder: CrossBorderGroup = { years: [row(2023, 1.0), row(2024, 1.05)], swissShare: [] }
    const [a] = analyse([year(2024)], { crossBorder })
    const effect = a!.exchangeRate[0]!
    expect(effect).toMatchObject({ person: 'A', rate: 1.05, previousRate: 1.0, result: { grossEur: 3_500, socialEur: 700 } })
    expect(effect.result.netEur).toBe(3_500 - 700 - effect.result.taxEur)
  })

  it('has none without the year before', () => {
    expect(analyse([year(2024)], { crossBorder: { years: [row(2024, 1.05)], swissShare: [] } })[0]!.exchangeRate).toEqual([])
  })
})

describe('the trends service', () => {
  it('reads the active minutes and today’s declaration of a Bescheid year', async () => {
    const activeTime = { listForUser: async () => [{ year: 2024, minutes: 60 }] } as unknown as ActiveTimeRepository
    const estimates = {
      getState: async () => ({ kind: 'spanne', provision: { from: 0, to: 0 }, specialExpenses: 0, breakdown: { childAllowance: { allowanceEur: 9_600, childBenefitEur: 500, used: true }, extraordinaryBurdenEur: 0, householdReductionEur: 0 } }),
    } as unknown as TaxEstimateService
    const years = [year(2024, { assessment: ASSESSED(2024, 500) })]
    const trends = await new YearHistoryTrendsService(new FakeOwlEffectRepository(), NO_DATA, activeTime, estimates).build(USER, { years, entries: buildYearHistory(years.map((g) => g.input)), couples: [] })
    expect(trends.analysis[0]!.perHour?.activeMinutes).toBe(60)
    expect(trends.analysis[0]!.waterfall!.steps.some((s) => s.key === 'kinderfreibetrag')).toBe(true)
  })

  it('has analyses without the two sources, from the Bescheid alone', async () => {
    const years = [year(2024)]
    const trends = await new YearHistoryTrendsService(new FakeOwlEffectRepository(), NO_DATA).build(USER, { years, entries: buildYearHistory(years.map((g) => g.input)), couples: [] })
    expect(trends.analysis[0]!.perHour?.activeMinutes).toBe(0)
  })
})
