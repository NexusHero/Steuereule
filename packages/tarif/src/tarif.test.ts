// Ticket 10.2 (M1) — tests for the §32a/Soli/KiSt tariff module. Every exact literal below is
// derived from the published coefficients (cited in tarif.ts's header), not re-derived from the
// implementation — the test is the independent check, not a tautology. Continuity assertions brace
// the zone boundaries against each other (the same real evidence kaan/321's tarif.test.ts relied on).
import { describe, expect, it } from 'vitest'
import { incomeTax, isSupportedIncomeTaxYear, SOLI_RATE, soliOnFlatTax, churchTaxAmount, progressionClauseTax, solidaritySurcharge, splittingTariff, zoneBoundaries } from './tarif'
import type { IncomeTaxYear } from './tax-years'

describe('incomeTax — §32a EStG Grundtarif', () => {
  it('is zero at and below the Grundfreibetrag for every supported year', () => {
    expect(incomeTax(0, 2022)).toBe(0)
    expect(incomeTax(10347, 2022)).toBe(0)
    expect(incomeTax(10908, 2023)).toBe(0)
    expect(incomeTax(0, 2024)).toBe(0)
    expect(incomeTax(11784, 2024)).toBe(0)
    expect(incomeTax(12096, 2025)).toBe(0)
    expect(incomeTax(12348, 2026)).toBe(0)
  })

  it('computes the exact 42 % zone (linear) for clean inputs', () => {
    // 0.42 × 100000 − sub, floored — sub per year (2022: 9336.45, 2023: 9972.98, 2024: 10636.31, 2025: 10911.92, 2026: 11135.63).
    expect(incomeTax(100000, 2022)).toBe(32663)
    expect(incomeTax(100000, 2023)).toBe(32027)
    expect(incomeTax(100000, 2024)).toBe(31363)
    expect(incomeTax(100000, 2025)).toBe(31088)
    expect(incomeTax(100000, 2026)).toBe(30864)
  })

  it('computes the exact 45 % zone ("Reichensteuer") for clean inputs', () => {
    // 0.45 × 300000 − sub (2026: 19470.38).
    expect(incomeTax(300000, 2026)).toBe(115529)
  })

  it('is monotonically non-decreasing across the whole curve', () => {
    let prev = incomeTax(0, 2026)
    for (let zvE = 1; zvE <= 280000; zvE += 5000) {
      const now = incomeTax(zvE, 2026)
      expect(now).toBeGreaterThanOrEqual(prev)
      prev = now
    }
  })

  it('rounds the zvE DOWN to the full euro before the formula (§32a Abs. 1 Satz 1)', () => {
    expect(incomeTax(100000.9, 2026)).toBe(incomeTax(100000, 2026))
    expect(incomeTax(99999.5, 2025)).toBe(incomeTax(99999, 2025))
  })

  it('is continuous at the zone boundaries (zone 2 → zone 3 → zone 4)', () => {
    for (const year of [2024, 2025, 2026] as const) {
      const [z2, z3, z4] = zoneBoundaries(year)
      // The published zone-3 formula at z2 equals the zone-2 formula at z2 (continuity); the
      // floor may differ by at most 1 euro across the boundary — never a jump.
      expect(Math.abs(incomeTax(z2 + 1, year) - incomeTax(z2, year))).toBeLessThanOrEqual(1)
      expect(Math.abs(incomeTax(z3 + 1, year) - incomeTax(z3, year))).toBeLessThanOrEqual(1)
      expect(Math.abs(incomeTax(z4 + 1, year) - incomeTax(z4, year))).toBeLessThanOrEqual(2)
    }
  })

  it('throws for a negative or non-finite zvE', () => {
    expect(() => incomeTax(-1, 2026)).toThrow(RangeError)
    expect(() => incomeTax(Number.NaN, 2026)).toThrow(RangeError)
    expect(() => incomeTax(Number.POSITIVE_INFINITY, 2026)).toThrow(RangeError)
  })

  it('throws for an unsupported year rather than approximating', () => {
    expect(() => incomeTax(50000, 2021)).toThrow(RangeError)
    expect(() => incomeTax(50000, 2027)).toThrow(RangeError)
  })
})

describe('isSupportedIncomeTaxYear / zoneBoundaries', () => {
  it('accepts only integer years this module holds coefficients for', () => {
    expect(isSupportedIncomeTaxYear(2022)).toBe(true)
    expect(isSupportedIncomeTaxYear(2023)).toBe(true)
    expect(isSupportedIncomeTaxYear(2024)).toBe(true)
    expect(isSupportedIncomeTaxYear(2025)).toBe(true)
    expect(isSupportedIncomeTaxYear(2026)).toBe(true)
    expect(isSupportedIncomeTaxYear(2021)).toBe(false)
    expect(isSupportedIncomeTaxYear(2024.5)).toBe(false)
  })

  it('returns the ascending zone boundaries', () => {
    expect(zoneBoundaries(2026)).toEqual([17799, 69878, 277825])
  })
})

describe('splittingTarif — §32a Abs. 5 Splitting-Verfahren', () => {
  it('is twice the Grundtarif on the floored half of the combined zvE', () => {
    expect(splittingTariff(100000, 0, 2026)).toBe(2 * incomeTax(50000, 2026))
    expect(splittingTariff(60000, 20000, 2026)).toBe(2 * incomeTax(40000, 2026))
    expect(splittingTariff(99999.5, 0, 2026)).toBe(2 * incomeTax(49999, 2026))
  })

  it('throws for negative inputs', () => {
    expect(() => splittingTariff(-1, 0, 2026)).toThrow(RangeError)
  })
})

describe('solidaritySurcharge — §4 SolZG, in euros with the cents of the notice', () => {
  // 2025 Einzel-Freigrenze 19.950 € (§3 Abs. 3 SolZG).
  it('is zero at and below the Freigrenze', () => {
    expect(solidaritySurcharge(0, 19950)).toBe(0)
    expect(solidaritySurcharge(19950, 19950)).toBe(0)
  })

  it('applies the Milderungszone cap (11.9 % of ESt − Freigrenze)', () => {
    // min(5.5 % × 30000, 11.9 % × (30000 − 19950)) = min(1650, 1195.95) → 1.195,95 €: fractions of a cent are dropped,
    // the cents stay (§ 4 Satz 3 SolZG). The euro variant used to drop them as well and gave 1.195 €.
    expect(solidaritySurcharge(30000, 19950)).toBe(1195.95)
  })

  it('applies the full 5.5 % above the Milderungszone', () => {
    // Milderungszone ends at 1.859375 × Freigrenze ≈ 37094; 40000 is above it → 5.5 %.
    expect(solidaritySurcharge(40000, 19950)).toBe(2200)
  })

  it('scales the Freigrenze for joint filing (Zusammenveranlagung = 2 ×)', () => {
    // Joint 2025 Freigrenze 39.900 €.
    expect(solidaritySurcharge(39900, 39900)).toBe(0)
    // min(5.5 % × 60000, 11.9 % × (60000 − 39900)) = min(3300, 2391.9) → 2.391,90 €.
    expect(solidaritySurcharge(60000, 39900)).toBe(2391.9)
  })
})

describe('churchTaxAmount — §51a EStG', () => {
  it('is zero for faktor 0', () => {
    expect(churchTaxAmount(10000, 0)).toBe(0)
  })

  it('applies the 8 % and 9 % factors', () => {
    expect(churchTaxAmount(10000, 0.08)).toBe(800)
    expect(churchTaxAmount(10000, 0.09)).toBe(900)
  })

  it('rejects any factor outside the closed set {0, 0.08, 0.09}', () => {
    expect(() => churchTaxAmount(10000, 0.07 as never)).toThrow(RangeError)
    expect(() => churchTaxAmount(10000, -1 as never)).toThrow(RangeError)
  })
})

// Compile-time guard: the year union stays exactly {2022, 2023, 2024, 2025, 2026}.
const _allYears: readonly IncomeTaxYear[] = [2022, 2023, 2024, 2025, 2026]
void _allYears

describe('progression clause (§ 32b EStG)', () => {
  it('taxes the income at the average rate it would bear together with the benefits', () => {
    // 40.000 € zvE and 10.000 € Elterngeld in 2025: the rate of 50.000 € applies to the 40.000 €.
    const expected = Math.floor((40_000 * incomeTax(50_000, 2025)) / 50_000)
    expect(progressionClauseTax(40_000, 10_000, 2025)).toBe(expected)
    // Independent: the skill's own calculator (checked against the BMF calculator) gives 10.691 € on
    // 50.000 € in 2025, so 21,382 % on 40.000 € is 8.552 €, against 7.320 € without the benefits.
    expect(progressionClauseTax(40_000, 10_000, 2025)).toBe(8_552)
    expect(expected).toBeGreaterThan(incomeTax(40_000, 2025))
    expect(expected).toBeLessThan(incomeTax(50_000, 2025))
  })

  it('is the plain tariff without benefits, single and joint', () => {
    expect(progressionClauseTax(40_000, 0, 2025)).toBe(incomeTax(40_000, 2025))
    expect(progressionClauseTax(80_000, 0, 2025, true)).toBe(splittingTariff(80_000, 0, 2025))
  })

  it('makes income below the basic allowance taxable once the benefits lift the rate', () => {
    expect(incomeTax(11_000, 2025)).toBe(0)
    expect(progressionClauseTax(11_000, 20_000, 2025)).toBeGreaterThan(0)
    expect(progressionClauseTax(0, 20_000, 2025)).toBe(0)
  })

  it('uses the splitting rate for a couple', () => {
    expect(progressionClauseTax(60_000, 12_000, 2025, true)).toBe(Math.floor((60_000 * splittingTariff(72_000, 0, 2025)) / 72_000))
  })

  // Until 2026-12-01 this test pinned a RangeError for a negative amount; a negative amount is a repayment and lowers
  // the rate (§ 32b Abs. 2 Satz 1 EStG „vermindert“, R 32b Abs. 3 Satz 2 EStR; H 32b Fall B in reference.test.ts).
  it('refuses an amount that is not finite', () => {
    expect(() => progressionClauseTax(40_000, Number.NEGATIVE_INFINITY, 2025)).toThrow(RangeError)
  })
})

describe('splitting tariff 2025 against the BMF calculator (escalation case, checked 14.11.2026)', () => {
  // bmf-steuerrechner.de, „Berechnung der Einkommensteuer“, 2025, verheiratet/verpartnert.
  it.each([
    [114_536, 26_724],
    [115_955, 27_266],
    [85_736, 16_502],
    [87_155, 16_970],
  ])('zvE %i € → %i € ESt', (zve, est) => {
    expect(splittingTariff(zve, 0, 2025)).toBe(est)
  })
})

describe('soliOnFlatTax — § 3 Abs. 3 SolZG', () => {
  it('is 5,5 % of the flat tax in cents, from the first euro, rounded down', () => {
    expect(soliOnFlatTax(0)).toBe(0)
    expect(soliOnFlatTax(1)).toBe(5)
    expect(soliOnFlatTax(1000)).toBe(5500)
    expect(soliOnFlatTax(1234.99)).toBe(6787)
  })

  it('treats a negative flat tax as none', () => {
    expect(soliOnFlatTax(-500)).toBe(0)
  })
})

describe('SOLI_RATE', () => {
  it('is 5,5 %', () => {
    expect(SOLI_RATE).toBe(0.055)
  })
})
