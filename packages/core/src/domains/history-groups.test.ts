import { centsFromEuro as eur, rappenFromChf as chf, type Rappen } from '../common/cents'
import { describe, expect, it } from 'vitest'
import { capitalGroup, crossBorderGroup, pensionGroup, rentalGroup, type RentalPropertyYearFacts } from './history-groups'
import type { NGreInput } from './n-gre'

// ADR-0099 §7 — the groups as tabs on „Entwicklung“, each only with data of the household.

const nGre = (grossWageChf: number, withholdingTaxChf: number, rate: number): NGreInput<Rappen> => ({
  grossWageChf: chf(grossWageChf),
  familienzulagenChf: chf(0),
  ahvContributionsChf: chf(0),
  withholdingTaxChf: chf(withholdingTaxChf),
  krankentaggeldChf: chf(0),
  pkArbeitnehmerChf: chf(0),
  pkArbeitgeberChf: chf(0),
  rate,
})

describe('crossBorderGroup', () => {
  it('gives the rate, the wage in euros, the credited Quellensteuer and the Swiss share per year', () => {
    const group = crossBorderGroup([
      { year: 2024, statements: [{ person: 'A', nGre: nGre(8_000, 400, 1.05), period: '2024' }], germanGross: eur(36_450) },
      { year: 2025, statements: [{ person: 'A', nGre: nGre(49_000, 2_500, 1.065), period: '2025' }], germanGross: eur(0) },
    ])
    expect(group!.years.map((y) => [y.year, y.rate, y.grossChf, y.grossEur, y.rateChangePercent])).toEqual([
      [2024, 1.05, chf(8_000), eur(8_400), null],
      [2025, 1.065, chf(49_000), eur(52_185), 1.4],
    ])
    // 4,5 % of the gross wage at most (DBA Art. 15a): 2.500 CHF are more than 2.205 CHF.
    // 2,205 × 1.065 = 2,348.325. The assessed credit rounds up (ADR-0094).
    expect(group!.years[1]).toMatchObject({ withholdingTaxChf: chf(2_500), creditedEur: eur(2_349), creditCapped: true })
    expect(group!.years[0]).toMatchObject({ creditedEur: eur(378), creditCapped: true })
    expect(group!.swissShare).toEqual([
      { year: 2024, percent: 18.7 },
      { year: 2025, percent: 100 },
    ])
  })

  it('uses the same line 23 gross as the mixed-wage card and its share', () => {
    const group = crossBorderGroup([{ year: 2025, statements: [{ person: 'A', nGre: nGre(65432.99, 0, 1.0421), period: '2025' }], germanGross: eur(12345.67) }])!
    expect(group.years[0]!.grossEur).toBe(eur(68188))
    expect(group.years[0]!.grossEur + eur(12345.67)).toBe(eur(80533.67))
    expect(group.swissShare[0]!.percent).toBe(84.7)
  })

  it('adds Swiss contributions in rappen before presenting the history', () => {
    const statement = { ...nGre(80000, 3000, 1.065), ahvContributionsChf: chf(4500.1), pkArbeitnehmerChf: chf(3500.1) }
    const group = crossBorderGroup([{ year: 2025, statements: [{ person: 'A', nGre: statement, period: '2025' }], germanGross: eur(0) }])
    expect(group?.years[0]?.socialChf).toBe(chf(8000.2))
  })

  it('is absent without a Lohnausweis', () => {
    expect(crossBorderGroup([{ year: 2024, statements: [], germanGross: eur(50_000) }])).toBeNull()
  })
})

const property = (year: number, extra: Partial<RentalPropertyYearFacts> = {}): RentalPropertyYearFacts => ({
  propertyKey: 'whg-1',
  year,
  label: 'Lindenweg 4',
  income: eur(9_600),
  umlagen: eur(1_800),
  werbungskosten: eur(2_400),
  schuldzinsen: eur(4_100),
  buildingCost: eur(210_000),
  baujahr: 1995,
  acquiredOn: '2023-04-01',
  repairs: [],
  ...extra,
})

describe('rentalGroup', () => {
  it('gives the result per object and year with the AfA pro rata in the year of purchase', () => {
    const group = rentalGroup([property(2023, { income: eur(7_200), umlagen: eur(1_350) }), property(2024), property(2025)], '2026-11-19')!
    const obj = group.properties[0]!
    expect(obj.depreciation).toEqual({ annual: eur(4_200), ratePercent: 2 })
    // April to December: 9 of 12 months.
    expect(obj.years.map((y) => [y.year, y.depreciation, y.result, y.bookValueEnd])).toEqual([
      [2023, eur(3_150), eur(7_200 + 1_350 - 2_400 - 4_100 - 3_150), eur(206_850)],
      [2024, eur(4_200), eur(9_600 + 1_800 - 2_400 - 4_100 - 4_200), eur(202_650)],
      [2025, eur(4_200), eur(700), eur(198_450)],
    ])
    expect(obj).toMatchObject({ bookValue: eur(198_450), yearsLeft: 48 })
  })

  it('checks the 15 % limit in the three years after the purchase with the stored repairs', () => {
    const group = rentalGroup(
      [
        property(2023, { repairs: [{ amount: eur(8_000), date: '2023-06-10' }] }),
        property(2024, { repairs: [{ amount: eur(4_300), date: null }] }),
      ],
      '2025-01-15',
    )!
    expect(group.properties[0]!.acquisitionRelated).toEqual({ windowEnd: '2026-04-01', limitEur: eur(31_500), withinWindowEur: eur(12_300), exceeds: false, roomLeftEur: eur(19_200), windowOpen: true, undatedCounted: 1 })
  })

  it('names what is missing instead of computing a result', () => {
    const group = rentalGroup([property(2024, { werbungskosten: null, baujahr: null, acquiredOn: null })], '2026-11-19')!
    expect(group.properties[0]!.years[0]).toMatchObject({ result: null, missing: ['werbungskosten', 'afa'] })
    expect(group.properties[0]!.acquisitionRelated).toBeNull()
  })

  it('is absent without an object', () => {
    expect(rentalGroup([], '2026-11-19')).toBeNull()
  })
})

describe('capitalGroup', () => {
  it('shows the Sparer-Pauschbetrag used against the limit and the Günstigerprüfung where the zvE is known', () => {
    const group = capitalGroup([
      { year: 2024, filingType: 'zusammen', income: eur(2_682), allowanceUsed: eur(2_000), zvE: eur(71_271) },
      { year: 2025, filingType: 'zusammen', income: eur(1_200), allowanceUsed: null, zvE: null },
    ])!
    expect(group.years.map((y) => [y.year, y.allowanceLimit, y.allowanceUsed, y.aboveAllowance, y.fullyUsed])).toEqual([
      [2024, eur(2_000), eur(2_000), eur(682), true],
      [2025, eur(2_000), eur(1_200), eur(0), false],
    ])
    expect(group.years[0]!.favourableCheck).toMatchObject({ statement: 'eindeutig', recommendation: 'abgeltung' })
    expect(group.years[1]!.favourableCheck).toBeNull()
  })

  it('is absent without capital income', () => {
    expect(capitalGroup([{ year: 2024, filingType: 'einzel', income: null, allowanceUsed: null, zvE: null }])).toBeNull()
  })
})

describe('pensionGroup', () => {
  it('gives the Besteuerungsanteil and the fixed Rentenfreibetrag from the first full year', () => {
    const group = pensionGroup([
      { year: 2023, kind: 'GesetzlicheRente', amount: eur(9_000), startYear: 2023 },
      { year: 2024, kind: 'GesetzlicheRente', amount: eur(18_000), startYear: 2023 },
      { year: 2025, kind: 'GesetzlicheRente', amount: eur(18_600), startYear: 2023 },
    ])!
    expect(group).toMatchObject({ startYear: 2023, sharePercent: 82.5, allowance: eur(3_150), allowanceYear: 2024 })
    expect(group.years.map((y) => [y.year, y.taxablePart])).toEqual([
      [2023, eur(7_425)],
      [2024, eur(14_850)],
      [2025, eur(15_450)],
    ])
  })

  it('leaves the allowance open while the first full year is not recorded', () => {
    const group = pensionGroup([{ year: 2025, kind: 'GesetzlicheRente', amount: eur(18_600), startYear: 2023 }])!
    expect(group).toMatchObject({ allowance: null, allowanceYear: 2024 })
    expect(group.years[0]!.taxablePart).toBeNull()
  })

  it('is absent without a pension', () => {
    expect(pensionGroup([])).toBeNull()
  })
})
