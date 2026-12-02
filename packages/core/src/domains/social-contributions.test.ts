import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AVERAGE_HEALTH_ADDITIONAL_RATE, CONTRIBUTION_PARAMETERS, TRANSITION_ZONE_UPPER_LIMIT } from '../math/tax-parameters'
import { employeeContributions } from './social-contributions'

/** A value the BMF pseudocode sets in MPARA, e.g. `BBGKVPV = BigDecimal.valueOf(69750)`. */
function papParameter(year: number, name: string): number[] {
  const xml = readFileSync(new URL(`../../../tarif/src/__fixtures__/bmf-pap-xml/Lohnsteuer${year}.xml`, import.meta.url), 'utf8')
  const method = xml.slice(xml.indexOf('<METHOD name="MPARA">'), xml.indexOf('</METHOD>', xml.indexOf('<METHOD name="MPARA">')))
  return [...method.matchAll(new RegExp(`\\b${name}\\s*=\\s*(?:BigDecimal\\.valueOf|new BigDecimal)\\s*\\(\\s*([\\d.]+)\\s*\\)`, 'g'))].map((m) => Number(m[1]))
}

describe('contribution parameters — agree with the BMF Programmablaufplan of the year', () => {
  for (const year of [2025, 2026] as const) {
    const p = CONTRIBUTION_PARAMETERS[year]
    it(`${year}: ceilings, pension share and care shares equal MPARA`, () => {
      // 2025 names the pension ceiling BBGRV, 2026 BBGRVALV.
      expect([...papParameter(year, 'BBGRV'), ...papParameter(year, 'BBGRVALV')]).toEqual([p.pensionCeiling])
      expect(papParameter(year, 'BBGKVPV')).toEqual([p.healthCeiling])
      expect(papParameter(year, 'RVSATZAN')).toEqual([p.pensionRate / 2])
      // PVSATZAN: Saxony first, then the rest of the country.
      expect(papParameter(year, 'PVSATZAN')).toEqual([p.careEmployeeRateSaxony, p.careEmployeeRate])
    })
  }

  it('2026: the unemployment share equals AVSATZAN (the 2025 PAP has no separate rate)', () => {
    expect(papParameter(2026, 'AVSATZAN')).toEqual([CONTRIBUTION_PARAMETERS[2026].unemploymentRate / 2])
  })

  it('the average additional health contribution: 2,5 % (2025) and 2,9 % (2026), § 242a SGB V', () => {
    expect(AVERAGE_HEALTH_ADDITIONAL_RATE).toEqual({ 2025: 2.5, 2026: 2.9 })
  })
})

describe('employeeContributions', () => {
  it('5.000 € in 2026, 2,9 % additional: each share worked out by hand', () => {
    // RV 5.000 × 9,3 % = 465,00; AV 5.000 × 1,3 % = 65,00; KV 5.000 × (14,6 + 2,9) % / 2 = 437,50; PV 5.000 × 1,8 % = 90,00.
    expect(employeeContributions({ year: 2026, monthlyGross: 5000, healthAdditionalRate: 2.9 })).toEqual({
      pension: 465,
      unemployment: 65,
      health: 437.5,
      care: 90,
      total: 1057.5,
    })
  })

  it('above the ceilings only the ceiling counts', () => {
    // KV/PV ceiling 69.750 / 12 = 5.812,50 €; RV/AV ceiling 101.400 / 12 = 8.450 €.
    const r = employeeContributions({ year: 2026, monthlyGross: 20_000, healthAdditionalRate: 2.9 })!
    expect(r.pension).toBe(785.85) // 8.450 × 9,3 %
    expect(r.unemployment).toBe(109.85) // 8.450 × 1,3 %
    expect(r.health).toBe(508.59) // 5.812,50 × 8,75 % = 508,59375
    expect(r.care).toBe(104.63) // 5.812,50 × 1,8 % = 104,625
  })

  it('care: childless surcharge, Saxony and the child discount', () => {
    const care = (c: Parameters<typeof employeeContributions>[0]['care']) => employeeContributions({ year: 2026, monthlyGross: 4000, healthAdditionalRate: 2.9, ...(c ? { care: c } : {}) })!.care
    expect(care({ childlessSurcharge: true })).toBe(96) // 4.000 × 2,4 %
    expect(care({ saxony: true })).toBe(92) // 4.000 × 2,3 %
    expect(care({ childDiscounts: 2 })).toBe(52) // 4.000 × 1,3 %
  })

  it('no figure in the Übergangsbereich, where § 20 Abs. 2a SGB IV applies', () => {
    expect(employeeContributions({ year: 2026, monthlyGross: TRANSITION_ZONE_UPPER_LIMIT, healthAdditionalRate: 2.9 })).toBeNull()
    expect(employeeContributions({ year: 2026, monthlyGross: 2000.01, healthAdditionalRate: 2.9 })).not.toBeNull()
  })

  it('guards', () => {
    expect(() => employeeContributions({ year: 2024 as 2026, monthlyGross: 3000, healthAdditionalRate: 2.9 })).toThrow(RangeError)
    expect(() => employeeContributions({ year: 2026, monthlyGross: -1, healthAdditionalRate: 2.9 })).toThrow(RangeError)
    expect(() => employeeContributions({ year: 2026, monthlyGross: 3000, healthAdditionalRate: -1 })).toThrow(RangeError)
  })
})
