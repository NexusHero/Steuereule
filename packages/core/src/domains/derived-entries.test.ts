import { describe, expect, it } from 'vitest'
import { capitalWithholdingSuggestion } from './capital-withholding'
import { annualStatutoryPension } from './pension'
import { riesterIncomeFromWage } from './riester-income'
import { incomeTaxRefundOfAssessment } from './assessment'

describe('capitalWithholdingSuggestion', () => {
  const base = { year: 2025, incomeEur: 1500, withheldTaxEur: 125, membership: { kind: 'none' } as const, churchRate: null, jointAssessment: false }

  it('takes 5,5 % of the Kapitalertragsteuer as Soli, rounded half up (§ 4 SolZG)', () => {
    expect(capitalWithholdingSuggestion(base).solidaritySurchargeEur).toBe(7) // 6,875
    expect(capitalWithholdingSuggestion({ ...base, withheldTaxEur: 100 }).solidaritySurchargeEur).toBe(6) // 5,50
  })

  it('church tax is the church rate of the Kapitalertragsteuer, 0 without a church, open while the rate is', () => {
    const member = { kind: 'member', church: 'EV' } as const
    expect(capitalWithholdingSuggestion({ ...base, membership: member, churchRate: { from: 0.09, to: 0.09 } }).churchTaxEur).toBe(11) // 11,25
    expect(capitalWithholdingSuggestion({ ...base, membership: member, churchRate: { from: 0.08, to: 0.08 } }).churchTaxEur).toBe(10)
    expect(capitalWithholdingSuggestion({ ...base, membership: member, churchRate: { from: 0.08, to: 0.09 } }).churchTaxEur).toBeNull()
    expect(capitalWithholdingSuggestion({ ...base, membership: { kind: 'unknown' } }).churchTaxEur).toBeNull()
    expect(capitalWithholdingSuggestion(base).churchTaxEur).toBe(0)
  })

  it('needs both a member and a fixed rate: an open membership or a missing rate stays open', () => {
    const fixed = { from: 0.09, to: 0.09 }
    expect(capitalWithholdingSuggestion({ ...base, membership: { kind: 'unknown' }, churchRate: fixed }).churchTaxEur).toBeNull()
    expect(capitalWithholdingSuggestion({ ...base, membership: { kind: 'member', church: 'RK' }, churchRate: null }).churchTaxEur).toBeNull()
  })

  it('nothing follows without the Kapitalertragsteuer', () => {
    const none = capitalWithholdingSuggestion({ ...base, withheldTaxEur: null })
    expect(none.solidaritySurchargeEur).toBeNull()
    expect(none.churchTaxEur).toBeNull()
  })

  it('the Sparer-Pauschbetrag covers income up to 1.000 €, a couple’s up to 2.000 € (§ 20 Abs. 9 EStG)', () => {
    expect(capitalWithholdingSuggestion({ ...base, incomeEur: 1000 }).allowanceCoversIncome).toBe(true)
    expect(capitalWithholdingSuggestion({ ...base, incomeEur: 1001 }).allowanceCoversIncome).toBe(false)
    expect(capitalWithholdingSuggestion({ ...base, incomeEur: 1800, jointAssessment: true })).toMatchObject({ allowanceEur: 2000, allowanceCoversIncome: true })
    expect(capitalWithholdingSuggestion({ ...base, incomeEur: 0 }).allowanceCoversIncome).toBe(false)
    expect(capitalWithholdingSuggestion({ ...base, incomeEur: null }).allowanceCoversIncome).toBe(false)
  })
})

describe('annualStatutoryPension', () => {
  it('counts January to June at last year’s Rentenwert, July to December at this year’s (§ 68 SGB VI)', () => {
    // 2026: 40,79 € → 42,52 €. 1.000 € in December were 959,31 € before July.
    expect(annualStatutoryPension({ year: 2026, kind: 'GesetzlicheRente', decemberMonthlyEur: 1000, firstMonth: 1 })).toBe(11756) // 6 × 959,31 + 6 × 1.000
  })

  it('counts only the months paid when the pension began during the year', () => {
    expect(annualStatutoryPension({ year: 2025, kind: 'GesetzlicheRente', decemberMonthlyEur: 1500, firstMonth: 9 })).toBe(6000)
    // 39,32 € → 40,79 €: 1.500 € in December were 1.445,94 € in May and June.
    expect(annualStatutoryPension({ year: 2025, kind: 'WitwenWaisenrente', decemberMonthlyEur: 1500, firstMonth: 5 })).toBe(11892) // 2 × 1.445,94 + 6 × 1.500
  })

  it('offers nothing for a pension that does not follow the Rentenwert, or a year without both values', () => {
    expect(annualStatutoryPension({ year: 2026, kind: 'Betriebsrente', decemberMonthlyEur: 1000, firstMonth: 1 })).toBeNull()
    expect(annualStatutoryPension({ year: 2027, kind: 'GesetzlicheRente', decemberMonthlyEur: 1000, firstMonth: 1 })).toBeNull()
    expect(annualStatutoryPension({ year: 2023, kind: 'GesetzlicheRente', decemberMonthlyEur: 1000, firstMonth: 1 })).toBeNull()
    expect(annualStatutoryPension({ year: 2026, kind: 'GesetzlicheRente', decemberMonthlyEur: 0, firstMonth: 1 })).toBeNull()
    expect(annualStatutoryPension({ year: 2026, kind: 'GesetzlicheRente', decemberMonthlyEur: 1000, firstMonth: 13 })).toBeNull()
    expect(annualStatutoryPension({ year: 2026, kind: 'GesetzlicheRente', decemberMonthlyEur: 1000, firstMonth: 0 })).toBeNull()
    expect(annualStatutoryPension({ year: 2026, kind: 'GesetzlicheRente', decemberMonthlyEur: 1000, firstMonth: 9.5 })).toBeNull()
  })

  it('counts a pension begun in December as that one payment', () => {
    expect(annualStatutoryPension({ year: 2026, kind: 'GesetzlicheRente', decemberMonthlyEur: 1000, firstMonth: 12 })).toBe(1000)
  })
})

describe('riesterIncomeFromWage', () => {
  it('takes the wage, capped at the pension Beitragsbemessungsgrenze of that year (§ 157 SGB VI)', () => {
    expect(riesterIncomeFromWage(2025, 48000)).toEqual({ amountEur: 48000, capped: false })
    expect(riesterIncomeFromWage(2025, 120000)).toEqual({ amountEur: 96600, capped: true })
    expect(riesterIncomeFromWage(2025, 96600)).toEqual({ amountEur: 96600, capped: false })
  })

  it('leaves the wage as it is where the app holds no limit for the year, and offers nothing for no wage', () => {
    expect(riesterIncomeFromWage(2024, 120000)).toEqual({ amountEur: 120000, capped: false })
    expect(riesterIncomeFromWage(2025, 0)).toBeNull()
  })
})

describe('incomeTaxRefundOfAssessment', () => {
  it('is the credited taxes less the assessed income tax; negative is an Abschlusszahlung (§ 36 Abs. 4 EStG)', () => {
    expect(incomeTaxRefundOfAssessment(9200, 8400)).toBe(800)
    expect(incomeTaxRefundOfAssessment(8000, 8400)).toBe(-400)
    expect(incomeTaxRefundOfAssessment(null, 8400)).toBeNull()
    expect(incomeTaxRefundOfAssessment(9200, null)).toBeNull()
  })
})
