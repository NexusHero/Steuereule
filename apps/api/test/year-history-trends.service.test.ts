import { centsFromEuro as eur } from '@steuereule/core'
import { asCents } from '@steuereule/core'
// Fast, no-DB tier (ADR-0004): the insights across the years (ADR-0120) over gathered years, from the core's
// own Verlauf. The reference tables are small fixtures, not Destatis' figures.
import { buildYearHistory, incomeTax, splittingTariff, type ConsumerPriceIndex, type GrossWageClassAverages, type YearHistoryInput } from '@steuereule/core'
import { getTaxYearParameters } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import type { HistoryReferenceData } from '../src/year-history/history-reference-data.js'
import { YearHistoryTrendsService } from '../src/year-history/trends/year-history-trends.service.js'
import type { GatheredYear, YearKind } from '../src/year-history/year-history.service.js'
import { FakeActiveTimeRepository } from './fakes/fake-active-time.repository.js'
import { FakeOwlEffectRepository } from './fakes/fake-owl-effect.repository.js'
import { NO_TAX_ESTIMATE } from './fakes/no-tax-estimate.js'

const USER = 'user-trends'
const cpi: ConsumerPriceIndex = { source: 'Fixture', dataYear: 2025, finalThroughYear: 2024, index: { 2023: 100, 2024: 104, 2025: 106 } }
const averages: GrossWageClassAverages = { source: 'Fixture 99999-01', dataYear: 2022, classes: [{ lowerBoundEur: 0, upperBoundEur: null, averageWorkExpensesEur: 1_800 }] }
const NO_DATA: HistoryReferenceData = { consumerPriceIndex: null, workExpenseAverages: null }

const wage = (gross: number) => ({ gross: eur(gross), wageTax: eur(0), solidaritaetszuschlag: eur(0), churchTax: eur(0), socialSecurity: eur(0), source: 'lohnsteuerbescheinigung' as const, exchangeRate: null })

function bescheidYear(year: number, gross: number, zvE: number, work: number, refund: number, assessmentDate: string): GatheredYear {
  const assessment = { werbungskostenA: eur(work), zuVersteuerndesEinkommen: eur(zvE), festgesetzteSteuer: eur(Math.round(splittingTariff(zvE, 0, year))), erstattung: eur(refund), sonderausgaben: eur(300) }
  const input: YearHistoryInput = {
    year,
    filingType: 'zusammen',
    eckjahr: false,
    people: { A: { wage: wage(gross), declaredWorkExpenses: null }, B: null },
    filings: [{ person: null, estimate: null, assessment, declaredRefund: null, estimateAtSubmission: null }],
    missing: [],
  }
  return gathered(input, 'bescheid', { assessmentDate })
}

function openYear(year: number, gross: number, parts: { fahrtweg: number; homeoffice: number; arbeitsmittel: number; sonstiges: number }): GatheredYear {
  const input: YearHistoryInput = {
    year,
    filingType: 'zusammen',
    eckjahr: false,
    people: { A: { wage: wage(gross), declaredWorkExpenses: { fahrtweg: eur(parts.fahrtweg), homeoffice: eur(parts.homeoffice), arbeitsmittel: eur(parts.arbeitsmittel), sonstiges: eur(parts.sonstiges) } }, B: null },
    filings: [{ person: null, estimate: { result: { from: eur(100), to: eur(400) }, incomeTax: { from: eur(9_000), to: eur(9_500) }, taxableIncome: { from: eur(50_000), to: eur(52_000) } }, assessment: null, declaredRefund: null, estimateAtSubmission: null }],
    missing: [],
  }
  return gathered(input, 'offen', {})
}

/** An LStB with every Vorsorge line the room under the cap needs: 6.000 € pension (own and employer), the rest of the lines. */
const KNOWN_LSTB = {
  userId: 'partner', taxYear: 2024, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null,
  rvArbeitnehmer: asCents(300000), rvArbeitgeber: asCents(300000), kvArbeitnehmer: asCents(200000),
  pvArbeitnehmer: asCents(50000), avArbeitnehmer: asCents(40000), zuschuesseKvPv: asCents(0),
}

/** `partner`: whether the partner's LStB is kept (a joint return needs it to know the contributions under the cap). */
function gathered(input: YearHistoryInput, kind: YearKind, extra: { assessmentDate?: string }, partner: 'known' | 'unknown' = 'known'): GatheredYear {
  return {
    year: input.year,
    status: null,
    kind,
    hasData: true,
    filedElsewhere: null,
    answers: {},
    persons: { A: { dataUserId: USER, lstb: null, ch: null }, B: partner === 'known' ? { dataUserId: 'partner', lstb: KNOWN_LSTB, ch: null } : null },
    input,
    filings: input.filings.map((facts) => ({ person: facts.person, assessment: extra.assessmentDate === undefined ? null : ({ assessmentDate: extra.assessmentDate } as never), version: null, facts })),
    declaration: { year: input.year, source: 'answers', positions: {} },
  }
}

const years = [bescheidYear(2023, 60_000, 50_000, 1_300, 800, '2024-09-14'), bescheidYear(2024, 63_000, 52_000, 1_400, 650, '2025-03-01'), openYear(2025, 64_000, { fahrtweg: 400, homeoffice: 400, arbeitsmittel: 3_500, sonstiges: 100 })]
const entries = buildYearHistory(years.map((g) => g.input))

async function build(reference: HistoryReferenceData, owl = new FakeOwlEffectRepository()) {
  return new YearHistoryTrendsService(owl, new FakeActiveTimeRepository(), NO_TAX_ESTIMATE, reference).build(USER, { years, entries, couples: [] })
}

describe('the § 39a hint of a joint return', () => {
  it('takes the excess over the lump sum of each person, not over the couple’s total', async () => {
    const joint = bescheidYear(2024, 90_000, 70_000, 3_800, 900, '2025-03-01')
    const input: YearHistoryInput = { ...joint.input, people: { A: { wage: wage(50_000), declaredWorkExpenses: null }, B: { wage: wage(40_000), declaredWorkExpenses: null } } }
    // A 3.000 and B 800 (positions of the Bescheid), 1.230 € lump sum each: only A is above it, by 1.770 €.
    const assessment = { ...input.filings[0]!.assessment!, werbungskostenA: eur(3_000), bruttoarbeitslohnA: eur(50_000), werbungskostenB: eur(800), bruttoarbeitslohnB: eur(40_000) }
    const year = gathered({ ...input, filings: [{ ...input.filings[0]!, assessment }] }, 'bescheid', { assessmentDate: '2025-03-01' })
    const trends = await new YearHistoryTrendsService(new FakeOwlEffectRepository(), new FakeActiveTimeRepository(), NO_TAX_ESTIMATE, NO_DATA).build(USER, { years: [year], entries: buildYearHistory([year.input]), couples: [] })
    expect(trends.refundWaits[0]!.allowanceHint?.excess).toBe(eur(1_770))
  })
})

describe('the room under the cap', () => {
  const trendsOf = (year: GatheredYear) => new YearHistoryTrendsService(new FakeOwlEffectRepository(), new FakeActiveTimeRepository(), NO_TAX_ESTIMATE, NO_DATA).build(USER, { years: [year], entries: buildYearHistory([year.input]), couples: [] })
  const cap = eur(getTaxYearParameters(2024).provision.maxPensionProvisionEur)

  it('is doubled for every joint return, also where the partner’s figures are not kept', async () => {
    const { pensionRoom } = await trendsOf(bescheidYear(2024, 63_000, 52_000, 1_400, 650, '2025-03-01'))
    expect(pensionRoom).toMatchObject([{ person: null, cap: 2 * cap, entered: eur(6_000), room: 2 * cap - eur(6_000) }])
  })

  it('has no room where the partner’s contributions are not known, instead of counting them as 0', async () => {
    const base = bescheidYear(2024, 63_000, 52_000, 1_400, 650, '2025-03-01')
    const { pensionRoom, pensionRoomUnavailable } = await trendsOf(gathered(base.input, 'bescheid', { assessmentDate: '2025-03-01' }, 'unknown'))
    expect(pensionRoom).toEqual([])
    expect(pensionRoomUnavailable).toEqual([{ year: 2024, person: null, reason: 'partner-unbekannt' }])
  })

  it('has no room either where the partner’s certificate lacks the lines of the contributions', async () => {
    const base = bescheidYear(2024, 63_000, 52_000, 1_400, 650, '2025-03-01')
    const year = { ...base, persons: { A: base.persons.A, B: { dataUserId: 'partner', lstb: { ...KNOWN_LSTB, kvArbeitnehmer: null }, ch: null } } }
    expect((await trendsOf(year)).pensionRoomUnavailable).toEqual([{ year: 2024, person: null, reason: 'partner-unbekannt' }])
  })

  it('is one per filing, each with its own cap, for two single returns', async () => {
    const base = bescheidYear(2024, 63_000, 52_000, 1_400, 650, '2025-03-01')
    const input: YearHistoryInput = { ...base.input, filingType: 'einzel', people: { A: base.input.people.A, B: { wage: wage(40_000), declaredWorkExpenses: null } }, filings: [{ ...base.input.filings[0]!, person: 'A' }, { ...base.input.filings[0]!, person: 'B' }] }
    const year = { ...gathered(input, 'bescheid', { assessmentDate: '2025-03-01' }), persons: { A: { dataUserId: USER, lstb: null, ch: null }, B: { dataUserId: 'b', lstb: KNOWN_LSTB, ch: null } } }
    const { pensionRoom } = await trendsOf(year)
    expect(pensionRoom).toMatchObject([{ person: 'A', cap }, { person: 'B', cap }])
  })
})

describe('the statistics before filing', () => {
  it('compares an open year without an estimate: the gross is a fact of the LStB, the work expenses are as declared', async () => {
    const base = openYear(2025, 40_000, { fahrtweg: 300, homeoffice: 200, arbeitsmittel: 100, sonstiges: 0 })
    const input: YearHistoryInput = { ...base.input, filings: [{ ...base.input.filings[0]!, estimate: null }] }
    const year = gathered(input, 'offen', {})
    const { statistics } = await new YearHistoryTrendsService(new FakeOwlEffectRepository(), new FakeActiveTimeRepository(), NO_TAX_ESTIMATE, { consumerPriceIndex: null, workExpenseAverages: averages }).build(USER, { years: [year], entries: buildYearHistory([input]), couples: [] })
    expect(statistics).toMatchObject([{ year: 2025, hints: [{ person: 'A', grossWage: eur(40_000), workExpenses: eur(600), average: eur(1_800) }] }])
  })
})

describe('special expenses and extraordinary burdens of an open year', () => {
  it('are compared with the own earlier years, from the amounts the estimate itself counts', async () => {
    const open = openYear(2025, 64_000, { fahrtweg: 400, homeoffice: 400, arbeitsmittel: 0, sonstiges: 0 })
    const input: YearHistoryInput = { ...open.input, filings: [{ ...open.input.filings[0]!, estimate: { ...open.input.filings[0]!.estimate!, specialExpensesEur: eur(4_000), extraordinaryBurdensEur: eur(2_500) } }] }
    const year = gathered(input, 'offen', {})
    const gatheredYears = [...[2023, 2024].map((y) => bescheidYear(y, 60_000, 50_000, 1_300, 800, `${y + 1}-05-01`)), year]
    const trends = await new YearHistoryTrendsService(new FakeOwlEffectRepository(), new FakeActiveTimeRepository(), NO_TAX_ESTIMATE, NO_DATA).build(USER, { years: gatheredYears, entries: buildYearHistory(gatheredYears.map((g) => g.input)), couples: [] })
    const found = trends.unusualPositions.find((y) => y.year === 2025)?.positions ?? []
    // Earlier Bescheide state 300 € Sonderausgaben and no extraordinary burdens: 4.000 is far above, 2.500 has nothing to compare with.
    expect(found.map((p) => [p.position, p.value, p.median])).toEqual([['sonderausgaben', eur(4_000), eur(300)]])
  })
})

describe('YearHistoryTrendsService', () => {
  it('splits the change of the tax rate between two Bescheid years so that the parts add up to it', async () => {
    const trends = await build(NO_DATA)
    expect(trends.taxRate.map((t) => [t.year, t.split.kind])).toEqual([
      [2023, 'none'],
      [2024, 'split'],
    ])
    const split = trends.taxRate[1]!.split
    if (split.kind !== 'split') throw new Error('expected a split')
    expect(Math.round((split.parts.tariff + split.parts.income + split.parts.deductions + split.parts.other) * 100) / 100).toBe(split.change)
    expect(split.rateFrom).toBe(Math.round((splittingTariff(50_000, 0, 2023) / 60_000) * 10_000) / 100)
  })

  it('shows no real figures and no cold progression without a price index, and never an invented one', async () => {
    const trends = await build(NO_DATA)
    expect(trends.real).toBeNull()
    expect(trends.coldProgression).toEqual([])
    expect(trends.statistics).toEqual([])
  })

  it('shows real figures in the prices of the newest final year and the cold progression with a price index', async () => {
    const trends = await build({ consumerPriceIndex: cpi, workExpenseAverages: null })
    expect(trends.real?.referenceYear).toBe(2024)
    expect(trends.real?.years.find((y) => y.year === 2023)?.brutto).toEqual({ tier: 'bescheid', value: eur(62_400), referenceYear: 2024 })
    expect(trends.real?.years.find((y) => y.year === 2025)?.brutto).toBeNull()
    expect(trends.coldProgression).toHaveLength(1)
    expect(trends.coldProgression[0]!.result.kind).toBe('computed')
  })

  it('counts the months a refund waited and has no hint when the work expenses were not most of it', async () => {
    const trends = await build(NO_DATA)
    expect(trends.refundWaits.map((w) => [w.year, w.wait.months])).toEqual([
      [2023, 14],
      [2024, 8],
    ])
    expect(trends.refundWaits.every((w) => !w.allowanceHint?.suggestAllowance)).toBe(true)
  })

  it('marks a position of the open year that is unusual against the own earlier years, and no other', async () => {
    const trends = await build(NO_DATA)
    // The earlier Bescheide state only the sum, so the sum is compared: 4.400 against the median 1.350 of 1.300 and 1.400.
    expect(trends.unusualPositions).toEqual([{ year: 2025, positions: [{ position: 'werbungskosten', value: eur(4_400), median: eur(1_350), basedOnYears: [2024, 2023] }] }])
  })

  it('reports work expenses below the class average of the gross wage, with the table and its year', async () => {
    const trends = await build({ consumerPriceIndex: null, workExpenseAverages: averages })
    expect(trends.statistics.map((s) => s.year)).toEqual([2023, 2024])
    expect(trends.statistics[0]).toMatchObject({ source: 'Fixture 99999-01', dataYear: 2022, hints: [{ person: 'A', workExpenses: eur(1_300), average: eur(1_800) }] })
  })

  it('adds the owl’s recorded effect to the balance since the first day, and the Bescheide exactly', async () => {
    const owl = new FakeOwlEffectRepository()
    await owl.append([
      { userId: USER, taxYear: 2025, actionId: 'x1', fieldKey: 'a.b', effectFromCent: asCents(10000), effectToCent: asCents(14000), confirmedOn: '2026-12-05' },
      { userId: USER, taxYear: 2025, actionId: 'x2', fieldKey: 'a.c', effectFromCent: asCents(3000), effectToCent: asCents(3000), confirmedOn: '2026-12-03' },
      { userId: 'someone-else', taxYear: 2025, actionId: 'x3', fieldKey: 'a.d', effectFromCent: asCents(99900), effectToCent: asCents(99900), confirmedOn: '2026-01-01' },
    ])
    const { balance } = await build(NO_DATA, owl)
    expect(balance.owl).toEqual({ since: '2026-12-03', sum: { from: eur(130), to: eur(170) }, count: 2 })
    expect(balance.incomeTaxAssessed).toEqual({ sum: eur(Math.round(splittingTariff(50_000, 0, 2023)) + Math.round(splittingTariff(52_000, 0, 2024))), years: [2023, 2024] })
    expect(balance.incomeTaxEstimated).toEqual({ range: { from: eur(9_000), to: eur(9_500) }, years: [2025] })
    expect(balance.refundsReceived).toEqual({ sum: eur(1_450), years: [2023, 2024] })
    expect(incomeTax(1, 2024)).toBeGreaterThanOrEqual(0)
  })

  it('shows the owl no value before the first confirmed draft', async () => {
    expect((await build(NO_DATA)).balance.owl).toBeNull()
  })

  it('shows the room under the cap per year and what 1.000 € more would bring for the open year', async () => {
    const { pensionRoom } = await build(NO_DATA)
    expect(pensionRoom.map((p) => [p.year, p.open])).toEqual([[2023, false], [2024, false], [2025, true]])
    const open = pensionRoom.find((p) => p.year === 2025)!
    expect(open.whatIf?.extraEur).toBe(eur(1_000))
    expect(open.whatIf!.saving.from).toBeLessThanOrEqual(open.whatIf!.saving.to)
    expect(pensionRoom.find((p) => p.year === 2024)?.whatIf).toBeNull()
  })
})
