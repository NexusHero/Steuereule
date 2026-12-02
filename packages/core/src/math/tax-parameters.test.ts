import { describe, expect, it } from 'vitest'
import {
  appliesFrom,
  CASH_ACCOUNTING_LIMIT_STEPS,
  getTaxYearParameters,
  isVatAnnualReturnYear,
  LOSS_CARRY_FORWARD_RATE_STEPS,
  MINIJOB_LIMIT_STEPS,
  PENSION_TAXABLE_SHARE_STEPS,
  RETAINED_PROFIT_RATE_STEPS,
  RULE_CHANGE_YEARS,
  valueForYear,
  VAT_PERIOD_LIMIT_STEPS,
} from './tax-parameters'

describe('TaxYearParameters (Temporal Parameter Registry)', () => {
  it('provides the official § 32a EStG Grundfreibetrag per supported year', () => {
    expect(getTaxYearParameters(2022).basicAllowance).toBe(10347)
    expect(getTaxYearParameters(2023).basicAllowance).toBe(10908)
    expect(getTaxYearParameters(2024).basicAllowance).toBe(11784)
    expect(getTaxYearParameters(2025).basicAllowance).toBe(12096)
    expect(getTaxYearParameters(2026).basicAllowance).toBe(12348)
  })

  it('provides statutory lump sums (Pauschbeträge)', () => {
    // 2022: Arbeitnehmer-Pauschbetrag 1.200 €, Sparer-Pauschbetrag 801 / 1.602 €
    const p2022 = getTaxYearParameters(2022)
    expect(p2022.lumpSums.employee).toBe(1200)
    expect(p2022.lumpSums.saverSingle).toBe(801)
    expect(p2022.lumpSums.saverJoint).toBe(1602)
    expect(p2022.homeOffice).toEqual({ dailyRateEur: 5, maxDays: 120, maxAnnualEur: 600 })

    for (const year of [2023, 2024, 2025, 2026] as const) {
      const p = getTaxYearParameters(year)
      // § 9a Satz 1 Nr. 1 Buchst. a EStG: Arbeitnehmer-Pauschbetrag
      expect(p.lumpSums.employee).toBe(1230)
      // § 10c EStG: Sonderausgaben-Pauschbetrag
      expect(p.lumpSums.specialExpensesSingle).toBe(36)
      expect(p.lumpSums.specialExpensesJoint).toBe(72)
      // § 20 Abs. 9 EStG: Sparer-Pauschbetrag
      expect(p.lumpSums.saverSingle).toBe(1000)
      expect(p.lumpSums.saverJoint).toBe(2000)
      // § 10 Abs. 4 EStG: Höchstbetrag sonstige Vorsorgeaufwendungen
      expect(p.maxOtherProvisionEur).toBe(2800)
    }
  })

  it('provides statutory commute distance rates and home office allowances', () => {
    const p2024 = getTaxYearParameters(2024)
    expect(p2024.commute).toEqual({ firstKmThreshold: 20, rateFirstEur: 0.3, rateAdditionalEur: 0.38, maxWithoutCarEur: 4500 })
    expect(p2024.homeOffice).toEqual({ dailyRateEur: 6, maxDays: 210, maxAnnualEur: 1260 })

    const p2025 = getTaxYearParameters(2025)
    expect(p2025.commute).toEqual({ firstKmThreshold: 20, rateFirstEur: 0.3, rateAdditionalEur: 0.38, maxWithoutCarEur: 4500 })

    const p2026 = getTaxYearParameters(2026)
    expect(p2026.commute).toEqual({ firstKmThreshold: 0, rateFirstEur: 0.38, rateAdditionalEur: 0.38, maxWithoutCarEur: 4500 })
  })

  it('provides statutory AO filing deadlines, capital tax and provision parameters', () => {
    const p2022 = getTaxYearParameters(2022)
    expect(p2022.deadlines.standardFilingDeadline).toBe('2023-10-02')
    expect(p2022.deadlines.voluntaryFilingDeadline).toBe('2026-12-31')

    const p2023 = getTaxYearParameters(2023)
    expect(p2023.deadlines.standardFilingDeadline).toBe('2024-09-02')
    expect(p2023.deadlines.voluntaryFilingDeadline).toBe('2027-12-31')

    const p2024 = getTaxYearParameters(2024)
    expect(p2024.deadlines.standardFilingDeadline).toBe('2025-07-31')
    // 31.12.2028 is a Sunday, 01.01.2029 a holiday → 02.01.2029 (§ 108 Abs. 3 AO, BFH VI R 14/15; #450 Teil 6).
    expect(p2024.deadlines.voluntaryFilingDeadline).toBe('2029-01-02')
    expect(p2024.deadlines.warningThresholdDays).toBe(60)
    expect(p2024.deadlines.lateFilingMinEur).toBe(25)
    expect(p2024.deadlines.lateFilingPercentPerMonth).toBe(0.25)
    expect(p2024.capital.flatRateTaxRate).toBe(0.25)
    expect(p2024.capital.churchTaxReductionShare).toBe(0.25)
    expect(p2024.provision.sickPayReductionRate).toBe(0.04)

    const p2025 = getTaxYearParameters(2025)
    expect(p2025.deadlines.standardFilingDeadline).toBe('2026-07-31')
    expect(p2025.deadlines.voluntaryFilingDeadline).toBe('2029-12-31')

    const p2026 = getTaxYearParameters(2026)
    // 31.07.2027 is a Saturday → Monday 02.08.2027 (§ 108 Abs. 3 AO; #450 Teil 6).
    expect(p2026.deadlines.standardFilingDeadline).toBe('2027-08-02')
    expect(p2026.deadlines.voluntaryFilingDeadline).toBe('2030-12-31')
  })

  it('provides year-specific Kindergeld and Freibeträge', () => {
    // 2022: 219 € / Monat
    const p2022 = getTaxYearParameters(2022)
    expect(p2022.children.monthlyBenefitEur).toBe(219)
    expect(p2022.children.annualBenefitEur).toBe(219 * 12)
    expect(p2022.children.childAllowanceTotalEur).toBe(5620 + 2928)
    expect(p2022.children.singleParentReliefEur).toBe(4008)

    // 2023: 250 € / Monat
    const p2023 = getTaxYearParameters(2023)
    expect(p2023.children.monthlyBenefitEur).toBe(250)
    expect(p2023.children.annualBenefitEur).toBe(3000)
    expect(p2023.children.childAllowanceTotalEur).toBe(6024 + 2928)
    expect(p2023.children.singleParentReliefEur).toBe(4260)

    // 2024: 250 € / Monat (3.000 € / Jahr)
    const p2024 = getTaxYearParameters(2024)
    expect(p2024.children.monthlyBenefitEur).toBe(250)
    expect(p2024.children.annualBenefitEur).toBe(3000)
    expect(p2024.children.singleParentReliefEur).toBe(4260)

    // 2025: 255 € / Monat (3.060 € / Jahr)
    const p2025 = getTaxYearParameters(2025)
    expect(p2025.children.monthlyBenefitEur).toBe(255)
    expect(p2025.children.annualBenefitEur).toBe(3060)
    expect(p2025.children.childAllowanceTotalEur).toBe(6672 + 2928)

    // 2026: 259 € / Monat
    const p2026 = getTaxYearParameters(2026)
    expect(p2026.children.monthlyBenefitEur).toBe(259)
    expect(p2026.children.annualBenefitEur).toBe(259 * 12)
    expect(p2026.children.childAllowanceTotalEur).toBe(6828 + 2928)
  })

  it('throws RangeError for unsupported tax years', () => {
    expect(() => getTaxYearParameters(2019)).toThrow(/Unsupported tax year/)
    expect(() => getTaxYearParameters(2030)).toThrow(/Unsupported tax year/)
  })

  // § 10 Abs. 3 Satz 1 EStG: the Höchstbeitrag zur knappschaftlichen Rentenversicherung, rounded up to a whole
  // euro: the Beitragssatz of 24,7 % (§ 158 SGB VI with the Beitragssatzverordnung, unchanged 2022–2026) on the
  // Beitragsbemessungsgrenze of the knappschaftliche Rentenversicherung (West) of the year, from the
  // Sozialversicherungs-Rechengrößenverordnung of that year. The limits stand here as literals.
  it.each([
    // 103.800 € × 24,7 % = 25.638,60 € → 25.639 €
    { year: 2022, contributionCeilingEur: 103_800, expected: 25_639 },
    // 107.400 € × 24,7 % = 26.527,80 € → 26.528 €
    { year: 2023, contributionCeilingEur: 107_400, expected: 26_528 },
    // 111.600 € × 24,7 % = 27.565,20 € → 27.566 €
    { year: 2024, contributionCeilingEur: 111_600, expected: 27_566 },
    // 118.800 € × 24,7 % = 29.343,60 € → 29.344 € (one limit for West and East from 2025)
    { year: 2025, contributionCeilingEur: 118_800, expected: 29_344 },
    // 124.800 € × 24,7 % = 30.825,60 € → 30.826 €
    { year: 2026, contributionCeilingEur: 124_800, expected: 30_826 },
  ])('caps the pension provision of $year at $expected € (§ 10 Abs. 3 Satz 1 EStG)', ({ year, contributionCeilingEur, expected }) => {
    // The literal follows from the limit: 24,7 % in whole numbers, rounded up to the euro.
    expect(Math.ceil((contributionCeilingEur * 247) / 1000)).toBe(expected)
    expect(getTaxYearParameters(year).provision.maxPensionProvisionEur).toBe(expected)
  })
})

describe('rules that change with the year', () => {
  const steps = [
    { from: Number.NEGATIVE_INFINITY, value: 'old' },
    { from: 2024, value: 'new' },
    { from: 2028, value: 'later' },
  ] as const

  it('valueForYear takes the step whose range covers the year, the first one before every change', () => {
    expect(valueForYear(steps, 1990)).toBe('old')
    expect(valueForYear(steps, 2023)).toBe('old')
    expect(valueForYear(steps, 2024)).toBe('new')
    expect(valueForYear(steps, 2027)).toBe('new')
    expect(valueForYear(steps, 2028)).toBe('later')
  })

  it('appliesFrom is true from the named year on', () => {
    const year = RULE_CHANGE_YEARS.smallBusinessReform
    expect(appliesFrom('smallBusinessReform', year - 1)).toBe(false)
    expect(appliesFrom('smallBusinessReform', year)).toBe(true)
  })

  it('the Minijob limit rises in October 2022, keyed by year and month', () => {
    expect(valueForYear(MINIJOB_LIMIT_STEPS, 2022 + 8 / 12)).toBe(450)
    expect(valueForYear(MINIJOB_LIMIT_STEPS, 2022 + 9 / 12)).toBe(520)
  })

  it('the Besteuerungsanteil is 50 % up to a pension start in 2005 and has no value after 2058', () => {
    expect(valueForYear(PENSION_TAXABLE_SHARE_STEPS, 2005)).toBe(50)
    expect(valueForYear(PENSION_TAXABLE_SHARE_STEPS, 2006)).toBe(52)
    expect(valueForYear(PENSION_TAXABLE_SHARE_STEPS, 2058)).toBe(100)
    expect(valueForYear(PENSION_TAXABLE_SHARE_STEPS, 2059)).toBeNull()
  })
})

// The step tables whose consumers' tests do not pin both sides of every change year with the exact figure.
// (Pinned at their consumer: Kinderbetreuungskosten in childcare.test.ts, § 23 in private-sales.test.ts, the AfA
// rate in rental.test.ts, the gift limit in profit.test.ts, the Verlustrücktrag in losses.test.ts, the
// Mindesthebesatz in business-taxes.test.ts.)
describe('step tables: the value just before and from each change year', () => {
  // § 18 Abs. 2 Satz 2 and Abs. 2a Satz 1 UStG: monthly above 7.500 € of prior-year tax, 9.000 € from 2025 (Viertes
  // Bürokratieentlastungsgesetz); § 18 Abs. 2 Satz 3 UStG: freed up to 1.000 €, 2.000 € from 2025 (Wachstumschancengesetz).
  it.each([
    { year: 2024, monthlyAboveEur: 7_500, exemptUpToEur: 1_000 },
    { year: 2025, monthlyAboveEur: 9_000, exemptUpToEur: 2_000 },
  ])('VAT_PERIOD_LIMIT_STEPS in $year: monthly above $monthlyAboveEur €, exempt up to $exemptUpToEur €', ({ year, monthlyAboveEur, exemptUpToEur }) => {
    expect(valueForYear(VAT_PERIOD_LIMIT_STEPS, year)).toEqual({ monthlyAboveEur, exemptUpToEur })
  })

  // § 20 Satz 1 Nr. 1 UStG: Gesamtumsatz of the year before of not more than 600.000 €; 800.000 € from 2024
  // (Wachstumschancengesetz of 27.03.2024).
  it.each([
    { year: 2023, limitEur: 600_000 },
    { year: 2024, limitEur: 800_000 },
  ])('CASH_ACCOUNTING_LIMIT_STEPS in $year: $limitEur €', ({ year, limitEur }) => {
    expect(valueForYear(CASH_ACCOUNTING_LIMIT_STEPS, year)).toBe(limitEur)
  })

  // § 10d Abs. 2 Satz 1 EStG: 60 % of the Gesamtbetrag der Einkünfte above the Sockelbetrag; 70 % in the
  // Veranlagungszeiträume 2024 to 2027 (Wachstumschancengesetz; § 52 Abs. 18b Satz 3 EStG), 60 % again from 2028.
  it.each([
    { year: 2023, rate: 0.6 },
    { year: 2024, rate: 0.7 },
    { year: 2027, rate: 0.7 },
    { year: 2028, rate: 0.6 },
  ])('LOSS_CARRY_FORWARD_RATE_STEPS in $year: $rate', ({ year, rate }) => {
    expect(valueForYear(LOSS_CARRY_FORWARD_RATE_STEPS, year)).toBe(rate)
  })

  // § 34a Abs. 1 Satz 1 EStG: 28,25 % up to 2027; 27 % for 2028 and 2029, 26 % for 2030 and 2031, 25 % from 2032
  // (Gesetz für ein steuerliches Investitionssofortprogramm of 14.07.2025).
  it.each([
    { year: 2027, rate: 0.2825 },
    { year: 2028, rate: 0.27 },
    { year: 2029, rate: 0.27 },
    { year: 2030, rate: 0.26 },
    { year: 2031, rate: 0.26 },
    { year: 2032, rate: 0.25 },
  ])('RETAINED_PROFIT_RATE_STEPS in $year: $rate', ({ year, rate }) => {
    expect(valueForYear(RETAINED_PROFIT_RATE_STEPS, year)).toBe(rate)
  })

  // No statutory figure: the years the app's Umsatzsteuer-Jahreserklärung covers (the income-tax years 2022–2026).
  it.each([
    { year: 2021, covered: false },
    { year: 2022, covered: true },
    { year: 2026, covered: true },
    { year: 2027, covered: false },
  ])('isVatAnnualReturnYear($year) is $covered', ({ year, covered }) => {
    expect(isVatAnnualReturnYear(year)).toBe(covered)
  })
})
