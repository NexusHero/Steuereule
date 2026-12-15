import { asCents } from '../common/cents'
import { describe, expect, it } from 'vitest'
import { capitalWithholdingSuggestion } from './capital-withholding'
import { annualStatutoryPension } from './pension'
import { riesterIncomeFromCertificate } from './riester-income'

describe('capitalWithholdingSuggestion', () => {
  const base = { year: 2025, incomeCent: asCents(150000), withheldTaxCent: asCents(12500), membership: { kind: 'none' } as const, churchRate: null, jointAssessment: false }

  it('takes 5,5 % of the Kapitalertragsteuer as Soli, dropping sub-cent fractions (§ 4 SolZG)', () => {
    expect(capitalWithholdingSuggestion({ ...base, withheldTaxCent: asCents(30864) }).solidaritySurchargeCent).toBe(1697)
    expect(capitalWithholdingSuggestion(base).solidaritySurchargeCent).toBe(687) // 6,875
    expect(capitalWithholdingSuggestion({ ...base, withheldTaxCent: asCents(10000) }).solidaritySurchargeCent).toBe(550) // 5,50
  })

  it.each([[30864, 2777], [30863, 2777], [100010, 9000]])('drops sub-cent church tax for %s', (tax, expected) => {
    const fixed = { from: 0.09, to: 0.09 }
    expect(capitalWithholdingSuggestion({ ...base, withheldTaxCent: asCents(tax), membership: { kind: 'member', church: 'EV' }, churchRate: fixed }).churchTaxCent).toBe(expected)
  })

  it('church tax is the church rate of the Kapitalertragsteuer, 0 without a church, open while the rate is', () => {
    const member = { kind: 'member', church: 'EV' } as const
    expect(capitalWithholdingSuggestion({ ...base, membership: member, churchRate: { from: 0.09, to: 0.09 } }).churchTaxCent).toBe(1125) // 11,25
    expect(capitalWithholdingSuggestion({ ...base, membership: member, churchRate: { from: 0.08, to: 0.08 } }).churchTaxCent).toBe(1000)
    expect(capitalWithholdingSuggestion({ ...base, membership: member, churchRate: { from: 0.08, to: 0.09 } }).churchTaxCent).toBeNull()
    expect(capitalWithholdingSuggestion({ ...base, membership: { kind: 'unknown' } }).churchTaxCent).toBeNull()
    expect(capitalWithholdingSuggestion(base).churchTaxCent).toBe(0)
  })

  it('needs both a member and a fixed rate: an open membership or a missing rate stays open', () => {
    const fixed = { from: 0.09, to: 0.09 }
    expect(capitalWithholdingSuggestion({ ...base, membership: { kind: 'unknown' }, churchRate: fixed }).churchTaxCent).toBeNull()
    expect(capitalWithholdingSuggestion({ ...base, membership: { kind: 'member', church: 'RK' }, churchRate: null }).churchTaxCent).toBeNull()
  })

  it('nothing follows without the Kapitalertragsteuer', () => {
    const none = capitalWithholdingSuggestion({ ...base, withheldTaxCent: null })
    expect(none.solidaritySurchargeCent).toBeNull()
    expect(none.churchTaxCent).toBeNull()
  })

  it('the Sparer-Pauschbetrag covers income up to 1.000 €, a couple’s up to 2.000 € (§ 20 Abs. 9 EStG)', () => {
    expect(capitalWithholdingSuggestion({ ...base, incomeCent: asCents(100000) }).allowanceCoversIncome).toBe(true)
    expect(capitalWithholdingSuggestion({ ...base, incomeCent: asCents(100100) }).allowanceCoversIncome).toBe(false)
    expect(capitalWithholdingSuggestion({ ...base, incomeCent: asCents(180000), jointAssessment: true })).toMatchObject({ allowanceCent: 200000, allowanceCoversIncome: true })
    expect(capitalWithholdingSuggestion({ ...base, incomeCent: asCents(0) }).allowanceCoversIncome).toBe(false)
    expect(capitalWithholdingSuggestion({ ...base, incomeCent: null }).allowanceCoversIncome).toBe(false)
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
    expect(annualStatutoryPension({ year: 2025, kind: 'GesetzlicheRente', decemberMonthlyEur: 1500, firstMonth: 5 })).toBe(11892) // 2 × 1.445,94 + 6 × 1.500
  })

  it('offers nothing for a pension that does not follow the Rentenwert, or a year without both values', () => {
    expect(annualStatutoryPension({ year: 2026, kind: 'Betriebsrente', decemberMonthlyEur: 1000, firstMonth: 1 })).toBeNull()
    // A survivors' pension is set against the survivor's income anew each July (§ 97 SGB VI): December tells nothing.
    expect(annualStatutoryPension({ year: 2026, kind: 'WitwenWaisenrente', decemberMonthlyEur: 1000, firstMonth: 1 })).toBeNull()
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

describe('riesterIncomeFromCertificate', () => {
  const r = riesterIncomeFromCertificate

  it('works the income back from the employee’s pension contribution, 9,3 % of it (§ 168 SGB VI)', () => {
    expect(r(2025, { grossWageEur: 48000, pensionEmployeeEur: 4464 })).toEqual({ amountEur: 48000, capped: false })
    // 2.000 € of the 50.000 € went into a Direktversicherung free of contributions: 48.000 € bore them.
    expect(r(2025, { grossWageEur: 50000, pensionEmployeeEur: 4464 })).toEqual({ amountEur: 48000, capped: false })
    // Cents on the certificate: half a euro above the gross is still the gross.
    expect(r(2025, { grossWageEur: 50000, pensionEmployeeEur: 4650.05 })).toEqual({ amountEur: 50000, capped: false })
  })

  it('stops at the Beitragsbemessungsgrenze of that year (§ 159 SGB VI)', () => {
    expect(r(2025, { grossWageEur: 120000, pensionEmployeeEur: 8983.8 })).toEqual({ amountEur: 96600, capped: true })
    expect(r(2026, { grossWageEur: 120000, pensionEmployeeEur: 9430.2 })).toEqual({ amountEur: 101400, capped: true })
  })

  it('offers nothing up to the Übergangsbereich over the year, where the employee share is reduced (§ 20 Abs. 2 SGB IV)', () => {
    expect(r(2025, { grossWageEur: 24000, pensionEmployeeEur: 1800 })).toBeNull()
    expect(r(2025, { grossWageEur: 24001, pensionEmployeeEur: 2232.09 })).toEqual({ amountEur: 24001, capped: false })
  })

  it('offers nothing when the figures do not fit, the contribution is missing, or the year is not held', () => {
    expect(r(2025, { grossWageEur: 40000, pensionEmployeeEur: 4650 })).toBeNull()
    expect(r(2025, { grossWageEur: 48000, pensionEmployeeEur: 0 })).toBeNull()
    expect(r(2025, { grossWageEur: 48000, pensionEmployeeEur: Number.NaN })).toBeNull()
    expect(r(2025, { grossWageEur: 48000.5, pensionEmployeeEur: 4464 })).toBeNull()
    expect(r(2024, { grossWageEur: 48000, pensionEmployeeEur: 4464 })).toBeNull()
  })
})
