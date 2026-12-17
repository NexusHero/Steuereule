import { describe, expect, it } from 'vitest'
import { cashAccountingAllowed, gasSupplyRate, restaurantFoodRate, vatAnnualReturn } from './vat-annual'

describe('VAT rates per year (§ 12, § 28 UStG)', () => {
  it('taxes restaurant food at 7 % until 2023 and from 2026, at 19 % in 2024 and 2025', () => {
    expect(restaurantFoodRate('2022-06-01')).toBe('reduced')
    expect(restaurantFoodRate('2023-12-31')).toBe('reduced')
    expect(restaurantFoodRate('2024-01-01')).toBe('standard')
    expect(restaurantFoodRate('2025-12-31')).toBe('standard')
    expect(restaurantFoodRate('2026-01-01')).toBe('reduced')
  })

  it('taxes gas at 7 % from October 2022 to March 2024', () => {
    expect(gasSupplyRate('2022-09-30')).toBe('standard')
    expect(gasSupplyRate('2022-10-01')).toBe('reduced')
    expect(gasSupplyRate('2024-04-01')).toBe('standard')
  })

  it('allows Istversteuerung up to 600.000 € before 2024, 800.000 € from 2024, always for a freelancer', () => {
    expect(cashAccountingAllowed(2023, 700_000, false)).toBe(false)
    expect(cashAccountingAllowed(2024, 700_000, false)).toBe(true)
    // Nr. 2: freed from keeping books under § 148 AO, whatever the turnover (statute read).
    expect(cashAccountingAllowed(2025, 2_000_000, false, true)).toBe(true)
    expect(cashAccountingAllowed(2025, 2_000_000, true)).toBe(true)
  })
})

describe('annual VAT return (§ 18 Abs. 3 UStG)', () => {
  it('nets output tax, § 13b tax and input tax against the prepayments', () => {
    // 80.000 € × 19 % = 15.200 €; 5.000 € × 7 % = 350 €; § 13b: 2.000 € × 19 % = 380 € owed and deducted.
    // Input tax 3.100 € + 380 € = 3.480 €. Year: 15.200 + 350 + 380 − 3.480 = 12.450 €; prepaid 12.000 € → 450 € due.
    const result = vatAnnualReturn({
      year: 2024,
      method: 'soll',
      regime: 'regel',
      taxableNetEur: { standard: 80_000, reduced: 5_000 },
      reverseChargeNetEur: { standard: 2_000 },
      inputVatEur: 3_100,
      prepaymentsEur: 12_000,
    })
    expect(result).toEqual({
      outputVat: { standard: 15_200, reduced: 350, zero: 0 },
      reverseChargeVatEur: 380,
      inputVatDeductibleEur: 3_480,
      inputVatCorrectionEur: 0,
      vatOfYearEur: 12_450,
      prepaymentsEur: 12_000,
      balanceEur: 450,
    })
  })

  it('takes the § 15a correction of the year into the VAT, for a Kleinunternehmer too', () => {
    const base = { year: 2025, method: 'ist', taxableNetEur: { standard: 10_000 }, inputVatEur: 500, prepaymentsEur: 0 } as const
    expect(vatAnnualReturn({ ...base, regime: 'regel', inputVatCorrectionEur: -570 }).vatOfYearEur).toBe(1_970)
    // A Kleinunternehmer who now uses the asset for taxed turnover gets input VAT back (§ 15a, a change of the share).
    expect(vatAnnualReturn({ ...base, regime: 'klein', inputVatCorrectionEur: 300 }).vatOfYearEur).toBe(-300)
  })

  it('drops fractional bases per rate, including credit notes, and keeps invoice VAT to the cent', () => {
    const result = vatAnnualReturn({
      year: 2025, method: 'ist', regime: 'regel', taxableNetEur: { standard: 9532.24, reduced: -100.99 },
      reverseChargeNetEur: { standard: 777.77 }, inputVatEur: 1.23, prepaymentsEur: 0.01,
    })
    expect(result).toMatchObject({
      outputVat: { standard: 1811.08, reduced: -7 }, reverseChargeVatEur: 147.63,
      inputVatDeductibleEur: 148.86, balanceEur: 1802.84,
    })
  })

  it('gives a refund when the prepayments were higher', () => {
    const result = vatAnnualReturn({ year: 2022, method: 'ist', regime: 'regel', taxableNetEur: { standard: 10_000.5 }, inputVatEur: 500, prepaymentsEur: 2_000 })
    // USt 2 E takes the net base of 10,000 whole euros. Invoice VAT and advances keep their cents.
    expect(result.balanceEur).toBe(-600)
  })

  it('lets a Kleinunternehmer owe only the § 13b tax, without deduction', () => {
    const result = vatAnnualReturn({ year: 2025, method: 'ist', regime: 'klein', taxableNetEur: { standard: 20_000 }, reverseChargeNetEur: { standard: 1_000 }, inputVatEur: 400, prepaymentsEur: 0 })
    expect(result).toMatchObject({ outputVat: { standard: 0, reduced: 0, zero: 0 }, reverseChargeVatEur: 190, inputVatDeductibleEur: 0, balanceEur: 190 })
  })
})
