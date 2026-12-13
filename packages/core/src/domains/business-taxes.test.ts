import { describe, expect, it } from 'vitest'
import { checkSmallBusiness, estimateTradeTax, smallBusinessCutoff } from './business-taxes'
import { minimumMultiplierPercent, tradeTaxReturn } from './business/trade-tax'

describe('small business rule (§ 19 UStG)', () => {
  it('uses 25.000 € and 100.000 € from 2025, 22.000 € and 50.000 € before', () => {
    expect(checkSmallBusiness({ year: 2025, priorYearTurnoverEur: 24_000, currentYearTurnoverEur: 60_000 })).toEqual({ eligible: true, priorYearLimitEur: 25_000, currentYearLimitEur: 100_000, crossed: null })
    expect(checkSmallBusiness({ year: 2024, priorYearTurnoverEur: 24_000, currentYearTurnoverEur: 30_000 })).toMatchObject({ eligible: false, crossed: 'prior_year' })
    expect(checkSmallBusiness({ year: 2026, priorYearTurnoverEur: 10_000, currentYearTurnoverEur: 100_001 })).toMatchObject({ eligible: false, crossed: 'current_year' })
  })

  it('annualises a part-year year before until 2024, not from 2025 (§ 19 Abs. 3 Satz 3 a. F., verified)', () => {
    // Started 1.7.: 12.000 € in six months are 24.000 € a year, above 22.000 €.
    expect(checkSmallBusiness({ year: 2024, priorYearTurnoverEur: 12_000, currentYearTurnoverEur: 10_000, priorYearMonthsActive: 6 })).toMatchObject({ eligible: false, crossed: 'prior_year' })
    expect(checkSmallBusiness({ year: 2025, priorYearTurnoverEur: 15_000, currentYearTurnoverEur: 10_000, priorYearMonthsActive: 6 })).toMatchObject({ eligible: true })
  })

  it('in the founding year from 2025 holds the running year to 25.000 €, with nothing to annualise (§ 19 Abs. 2 UStG)', () => {
    expect(checkSmallBusiness({ year: 2025, priorYearTurnoverEur: 0, currentYearTurnoverEur: 25_000, founding: { monthsActive: 3 } })).toEqual({ eligible: true, priorYearLimitEur: 25_000, currentYearLimitEur: 25_000, crossed: null })
    expect(checkSmallBusiness({ year: 2026, priorYearTurnoverEur: 0, currentYearTurnoverEur: 25_001, founding: { monthsActive: 12 } })).toMatchObject({ eligible: false, crossed: 'current_year' })
  })

  it('in the founding year until 2024 annualises the expected turnover and holds it to 22.000 € (Abschn. 19.1 Abs. 4 UStAE)', () => {
    // 6.000 € in three months are 24.000 € a year: above 22.000 €.
    expect(checkSmallBusiness({ year: 2024, priorYearTurnoverEur: 0, currentYearTurnoverEur: 6_000, founding: { monthsActive: 3 } })).toEqual({ eligible: false, priorYearLimitEur: 22_000, currentYearLimitEur: 22_000, crossed: 'current_year' })
    expect(checkSmallBusiness({ year: 2023, priorYearTurnoverEur: 0, currentYearTurnoverEur: 5_000, founding: { monthsActive: 3 } })).toMatchObject({ eligible: true })
  })
})

describe('trade tax overview (GewStG, § 35 EStG)', () => {
  it('rounds, takes the allowance off, and credits 4,0 × the base amount', () => {
    // 80.050 € → 80.000 € − 24.500 € = 55.500 € × 3,5 % = 1.942 € base amount; × 400 % = 7.768 €.
    expect(estimateTradeTax({ profitEur: 80_050, multiplierPercent: 400, personalCompany: true, year: 2025 })).toEqual({ tradeIncomeEur: 80_000, baseAmountEur: 1_942, tradeTaxEur: 7_768, maximumCreditEur: 7_768, incomeTaxCreditEur: null, netBurdenEur: null })
    // At 490 % the credit stays at 4,0 × 1.942 € = 7.768 € of 9.515,80 € (Messbetrag × Hebesatz to the cent, § 16 Abs. 1
    // GewStG, as tradeTaxReturn computes it; the overview used to drop the 0,80 €).
    expect(estimateTradeTax({ profitEur: 80_050, multiplierPercent: 490, attributableIncomeTaxEur: 8000, personalCompany: true, year: 2025 })).toMatchObject({ tradeTaxEur: 9_515.8, incomeTaxCreditEur: 7_768, netBurdenEur: 1_747.8 })
  })

  it('is the Gewerbesteuer of the return, rounded to full 100 € in exact cents (§ 11 Abs. 1 Satz 3 GewStG)', () => {
    // 223,01 € − 123,01 € Kürzungen = 100 € → 3,5 % = 3,50 € → 3 € (R 14.1 Satz 3 GewStR) × 400 % = 12 €. As euro floats
    // the difference was 99,99999999999999 € and the overview found no Gewerbeertrag at all.
    expect(estimateTradeTax({ profitEur: 223.01, deductionsEur: 123.01, multiplierPercent: 400, personalCompany: false, year: 2025 })).toEqual({ tradeIncomeEur: 100, baseAmountEur: 3, tradeTaxEur: 12, maximumCreditEur: 0, incomeTaxCreditEur: 0, netBurdenEur: 12 })
    const input = { profitEur: 61_234.56, additionsEur: 3_210.3, deductionsEur: 840.86, multiplierPercent: 435, year: 2025 }
    const full = tradeTaxReturn({ year: 2025, profitEur: input.profitEur, otherAdditionsEur: input.additionsEur, otherDeductionsEur: input.deductionsEur, multiplierPercent: 435 })
    expect(estimateTradeTax({ ...input, personalCompany: true })).toMatchObject({ tradeIncomeEur: full.roundedTradeIncomeEur, baseAmountEur: full.baseAmountEur, tradeTaxEur: full.tradeTaxEur })
  })

  it('owes nothing under the allowance and gives a corporation neither allowance nor credit', () => {
    expect(estimateTradeTax({ profitEur: 24_000, multiplierPercent: 400, personalCompany: true, year: 2025 }).tradeTaxEur).toBe(0)
    expect(estimateTradeTax({ profitEur: 24_000, multiplierPercent: 400, personalCompany: false, year: 2025 })).toMatchObject({ baseAmountEur: 840, tradeTaxEur: 3_360, incomeTaxCreditEur: 0 })
    expect(() => estimateTradeTax({ profitEur: 1, multiplierPercent: 150, personalCompany: true, year: 2025 })).toThrow(RangeError)
  })
})

describe('the cut in the year the Kleinunternehmer limit is passed (§ 19 Abs. 1 Satz 1 UStG from 2025, statute read)', () => {
  const supplies = [
    { date: '2025-03-01', netEur: 60_000 },
    { date: '2025-09-15', netEur: 30_000 },
    { date: '2025-11-02', netEur: 20_000 },
    { date: '2025-12-01', netEur: 5_000 },
  ]

  it('taxes the supply that passes 100.000 € and all after it; the ones before stay tax-free', () => {
    expect(smallBusinessCutoff({ year: 2025, founding: false, supplies })).toBe('2025-11-02')
    expect(smallBusinessCutoff({ year: 2025, founding: true, supplies })).toBe('2025-03-01')
    expect(smallBusinessCutoff({ year: 2025, founding: false, supplies: supplies.slice(0, 2) })).toBeNull()
  })

  it('makes no cut up to 2024, where the limit was a forecast', () => {
    expect(smallBusinessCutoff({ year: 2024, founding: false, supplies })).toBeNull()
  })
})

describe('the minimum Hebesatz (§ 16 Abs. 4 Satz 2, § 36 Abs. 5b GewStG, statute read)', () => {
  it('is 200 % up to 2026 and 280 % from 2027', () => {
    expect(minimumMultiplierPercent(2026)).toBe(200)
    expect(minimumMultiplierPercent(2027)).toBe(280)
    expect(() => estimateTradeTax({ profitEur: 50_000, multiplierPercent: 250, personalCompany: true, year: 2027 })).toThrow(RangeError)
    expect(estimateTradeTax({ profitEur: 50_000, multiplierPercent: 250, personalCompany: true, year: 2026 }).baseAmountEur).toBeGreaterThan(0)
  })
})
