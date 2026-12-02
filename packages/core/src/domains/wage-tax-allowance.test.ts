import { describe, expect, it } from 'vitest'
import {
  mandatoryFilingWageThreshold,
  wageTaxAllowance,
  wageTaxAllowanceEffect,
  type WageTaxAllowanceInput,
} from './wage-tax-allowance'

// § 39a EStG (Lohnsteuer-Ermäßigungsverfahren), checked against the current text on
// gesetze-im-internet.de on 2026-12-02. Arbeitnehmer-Pauschbetrag 1.230 € (§ 9a Satz 1 Nr. 1 Buchst. a),
// Sonderausgaben-Pauschbetrag 36 € (§ 39a Abs. 1 Satz 1 Nr. 2, § 10c Satz 1).

const base: WageTaxAllowanceInput = {
  year: 2026,
  persons: [{ workExpensesEur: 0 }],
  specialExpensesEur: 0,
  extraordinaryBurdens: null,
  rentalObjects: [],
  householdServicesReductionEur: 0,
  childrenWithoutChildBenefit: 0,
  applicationDate: '2026-01-15',
  wageEur: 45000,
  basis: 'vorjahr',
}

function allowance(input: Partial<WageTaxAllowanceInput>) {
  const result = wageTaxAllowance({ ...base, ...input })
  if (result.kind !== 'allowance') throw new Error(`expected an allowance, got ${result.kind}`)
  return result
}

describe('wageTaxAllowance — Antragsgrenze (§ 39a Abs. 2 Satz 4 EStG)', () => {
  it('offers nothing when the Werbungskosten exceed the Pauschbetrag by exactly 600 € — „nicht übersteigen“', () => {
    const result = wageTaxAllowance({ ...base, persons: [{ workExpensesEur: 1830 }] })
    expect(result).toEqual({ kind: 'not-admissible', testedEur: 600, limitEur: 600, basis: 'vorjahr' })
  })

  it('offers the Freibetrag one euro above the limit, with the Werbungskosten only above the Pauschbetrag', () => {
    const result = allowance({ persons: [{ workExpensesEur: 1831 }] })
    expect(result.applicationLimit).toEqual({ testedEur: 601, limitEur: 600, met: true })
    expect(result.parts.workExpensesEur).toBe(601)
    expect(result.annualEur).toBe(601)
  })

  it('Werbungskosten just over the Pauschbetrag are not enough on their own', () => {
    const result = wageTaxAllowance({ ...base, persons: [{ workExpensesEur: 1300 }] })
    expect(result.kind).toBe('not-admissible')
  })

  it('counts Sonderausgaben and agB in full for the limit, but grants them only above 36 € and the zumutbare Belastung', () => {
    // WK 70 € over the Pauschbetrag + 300 € Spenden + 250 € Krankheitskosten = 620 € > 600 €.
    const result = allowance({
      persons: [{ workExpensesEur: 1300 }],
      specialExpensesEur: 300,
      extraordinaryBurdens: { expensesEur: 250, gdeEur: 40000, childrenBracket: '0' },
    })
    expect(result.applicationLimit).toEqual({ testedEur: 620, limitEur: 600, met: true })
    expect(result.parts.workExpensesEur).toBe(70)
    expect(result.parts.specialExpensesEur).toBe(264)
    // § 33 Abs. 3: the zumutbare Belastung of 40.000 € GdE single without children is far above 250 €.
    expect(result.parts.extraordinaryBurdensEur).toBe(0)
    expect(result.annualEur).toBe(334)
  })

  it('a married couple shares one limit; each spouse counts Werbungskosten only above the own Pauschbetrag (Abs. 3 Satz 2)', () => {
    // A: 300 € over, B: 200 € under the Pauschbetrag → 300 € + 0 € — B's gap does not cut A's excess.
    const below = wageTaxAllowance({ ...base, persons: [{ workExpensesEur: 1530 }, { workExpensesEur: 1030 }] })
    expect(below.kind).toBe('not-admissible')
    const result = allowance({ persons: [{ workExpensesEur: 1530 }, { workExpensesEur: 1030 }], specialExpensesEur: 301 })
    expect(result.applicationLimit.testedEur).toBe(601)
    // Sonderausgaben of spouses above the doubled 36 € (Abs. 3 Satz 1): 301 − 72 = 229.
    expect(result.parts.specialExpensesEur).toBe(229)
  })
})

describe('wageTaxAllowance — Nr. 4 to 6 have no Antragsgrenze', () => {
  it('grants the Behinderten-Pauschbetrag alone, below the 600 €, and leaves Nr. 1 to 3 out', () => {
    const result = allowance({ persons: [{ workExpensesEur: 1500, disabilityDegree: 50 }] })
    expect(result.applicationLimit.met).toBe(false)
    expect(result.parts).toEqual({
      workExpensesEur: 0,
      specialExpensesEur: 0,
      extraordinaryBurdensEur: 0,
      disabilityEur: 1140,
      negativeIncomeEur: 0,
      childrenEur: 0,
    })
    expect(result.annualEur).toBe(1140)
  })

  it('takes the 7.400 € for hilflos/blind instead of the amount by degree, and adds the Hinterbliebenen-Pauschbetrag', () => {
    const result = allowance({ persons: [{ workExpensesEur: 0, disabilityDegree: 100, helpless: true, survivorsBenefits: true }] })
    expect(result.parts.disabilityEur).toBe(7770)
  })

  it('a degree between two steps takes the lower step, below 20 nothing (§ 33b Abs. 3 Satz 2 „mindestens“)', () => {
    expect(allowance({ persons: [{ workExpensesEur: 0, disabilityDegree: 45 }] }).parts.disabilityEur).toBe(860)
    expect(wageTaxAllowance({ ...base, persons: [{ workExpensesEur: 0, disabilityDegree: 10 }] }).kind).toBe('not-admissible')
  })

  it('counts a rental loss (Nr. 5 Buchst. b) only from the year after Anschaffung or Fertigstellung (§ 37 Abs. 3 Satz 8)', () => {
    const counted = allowance({ rentalObjects: [{ resultEur: -4000, acquiredOrCompletedYear: 2025 }] })
    expect(counted.parts.negativeIncomeEur).toBe(4000)
    const sameYear = wageTaxAllowance({ ...base, rentalObjects: [{ resultEur: -4000, acquiredOrCompletedYear: 2026 }] })
    expect(sameYear.kind).toBe('not-admissible')
    // § 37 Abs. 3 Satz 10: not with a Sonderabschreibung under § 7b.
    const special = allowance({ rentalObjects: [{ resultEur: -4000, acquiredOrCompletedYear: 2026, specialDepreciation7b: true }] })
    expect(special.parts.negativeIncomeEur).toBe(4000)
  })

  it('nets the rental objects: a surplus of one reduces the loss of another; a surplus overall gives nothing', () => {
    expect(allowance({ rentalObjects: [{ resultEur: -4000, acquiredOrCompletedYear: 2020 }, { resultEur: 1500, acquiredOrCompletedYear: 2019 }] }).parts.negativeIncomeEur).toBe(2500)
    expect(wageTaxAllowance({ ...base, rentalObjects: [{ resultEur: 2000, acquiredOrCompletedYear: 2019 }] }).kind).toBe('not-admissible')
  })

  it('counts the § 35a Steuerermäßigung four times (Nr. 5 Buchst. c)', () => {
    expect(allowance({ householdServicesReductionEur: 240 }).parts.negativeIncomeEur).toBe(960)
  })

  it('grants the Freibeträge of § 32 Abs. 6 for a child without Kindergeld: half for one parent, in full for spouses (Nr. 6)', () => {
    // 2026: 6.828 € Kinderfreibetrag + 2.928 € BEA for both parents.
    expect(allowance({ childrenWithoutChildBenefit: 1 }).parts.childrenEur).toBe(4878)
    expect(allowance({ persons: [{ workExpensesEur: 0 }, { workExpensesEur: 0 }], childrenWithoutChildBenefit: 1 }).parts.childrenEur).toBe(9756)
  })
})

describe('wageTaxAllowance — months, spouses, validity', () => {
  it('spreads the Freibetrag over the months after the application; a January application counts from January (Abs. 2 Satz 6, 7)', () => {
    const january = allowance({ persons: [{ workExpensesEur: 8000 }] })
    expect(january.annualEur).toBe(6770)
    expect(january.firstMonth).toBe(1)
    expect(january.months).toBe(12)
    expect(january.perPerson).toEqual([{ annualEur: 6770, monthlyEur: 564.17 }])

    const march = allowance({ persons: [{ workExpensesEur: 8000 }], applicationDate: '2026-03-10' })
    expect(march.firstMonth).toBe(4)
    expect(march.months).toBe(9)
    expect(march.perPerson[0]?.monthlyEur).toBe(752.22)
  })

  it('an application from 1 November of the year before counts from January', () => {
    expect(allowance({ persons: [{ workExpensesEur: 8000 }], applicationDate: '2025-11-01' }).firstMonth).toBe(1)
  })

  it('is closed before 1 November of the year before and after 30 November (Abs. 2 Satz 2, 3)', () => {
    expect(wageTaxAllowance({ ...base, persons: [{ workExpensesEur: 8000 }], applicationDate: '2026-12-01' })).toEqual({
      kind: 'window-closed',
      window: { from: '2025-11-01', to: '2026-11-30' },
      basis: 'vorjahr',
    })
    expect(wageTaxAllowance({ ...base, persons: [{ workExpensesEur: 8000 }], applicationDate: '2025-10-31' }).kind).toBe('window-closed')
    expect(allowance({ persons: [{ workExpensesEur: 8000 }], applicationDate: '2026-11-30' }).firstMonth).toBe(12)
  })

  it('gives spouses their own Werbungskosten and halves the rest (Abs. 3 Satz 3)', () => {
    const result = allowance({ persons: [{ workExpensesEur: 3230 }, { workExpensesEur: 1230, disabilityDegree: 50 }], specialExpensesEur: 472 })
    // A: 2.000 € WK; joint part: 400 € Sonderausgaben + 1.140 € Pauschbetrag = 1.540 € → 770 € each.
    expect(result.perPerson.map((p) => p.annualEur)).toEqual([2770, 770])
    expect(result.annualEur).toBe(3540)
  })

  it('holds two calendar years, the Behinderten-Pauschbetrag aside (Abs. 1 Satz 3)', () => {
    const result = allowance({ persons: [{ workExpensesEur: 8000 }] })
    expect(result.validThroughYear).toBe(2027)
  })

  it('carries the basis it was computed from (ADR-0032)', () => {
    expect(allowance({ persons: [{ workExpensesEur: 8000 }], basis: 'angabe' }).basis).toBe('angabe')
  })
})

describe('wageTaxAllowance — filing obligation (§ 46 Abs. 2 Nr. 4 EStG)', () => {
  it('the threshold is Grundfreibetrag + Arbeitnehmer-Pauschbetrag + Sonderausgaben-Pauschbetrag; doubled parts for spouses', () => {
    expect(mandatoryFilingWageThreshold(2026, 'single')).toBe(12348 + 1230 + 36)
    expect(mandatoryFilingWageThreshold(2026, 'joint')).toBe(2 * 12348 + 1230 + 72)
  })

  it('makes the return mandatory with a Freibetrag for Werbungskosten and a wage above the threshold', () => {
    expect(allowance({ persons: [{ workExpensesEur: 8000 }] }).mandatoryFiling).toBe('ja')
  })

  it('not with a wage at the threshold or below', () => {
    expect(allowance({ persons: [{ workExpensesEur: 8000 }], wageEur: 13614 }).mandatoryFiling).toBe('nein')
    expect(allowance({ persons: [{ workExpensesEur: 8000 }], wageEur: 13615 }).mandatoryFiling).toBe('ja')
  })

  it('not for a Freibetrag only for the Behinderten-Pauschbetrag (Nr. 4 is not in § 46 Abs. 2 Nr. 4)', () => {
    expect(allowance({ persons: [{ workExpensesEur: 0, disabilityDegree: 50 }] }).mandatoryFiling).toBe('nein')
  })

  it('is unclear without a wage', () => {
    expect(allowance({ persons: [{ workExpensesEur: 8000 }], wageEur: null }).mandatoryFiling).toBe('unklar')
  })
})

describe('wageTaxAllowanceEffect — the annual tariff divided by the months, as a range', () => {
  it('spans the saving over the taxable-income range of the basis, never a midpoint', () => {
    const effect = wageTaxAllowanceEffect({ year: 2026, allowanceEur: 6770, months: 12, taxableIncome: { from: 38000, to: 42000 }, filing: 'single', churchTaxRates: [0] })
    expect(effect.annual.from).toBeLessThan(effect.annual.to)
    expect(effect.monthly.from).toBeCloseTo(effect.annual.from / 12, 2)
    expect(effect.monthly.to).toBeCloseTo(effect.annual.to / 12, 2)
  })

  it('equals the tariff difference at a single point', () => {
    const effect = wageTaxAllowanceEffect({ year: 2026, allowanceEur: 1000, months: 10, taxableIncome: { from: 40000, to: 40000 }, filing: 'single', churchTaxRates: [0] })
    expect(effect.annual.from).toBe(effect.annual.to)
    expect(effect.annual.from).toBeGreaterThan(280)
    expect(effect.annual.from).toBeLessThan(330)
    expect(effect.monthly.from).toBeCloseTo(effect.annual.from / 10, 2)
  })

  it('includes church tax when the rate is given, and is zero without taxable income left', () => {
    const plain = wageTaxAllowanceEffect({ year: 2026, allowanceEur: 2000, months: 12, taxableIncome: { from: 60000, to: 60000 }, filing: 'single', churchTaxRates: [0] })
    const church = wageTaxAllowanceEffect({ year: 2026, allowanceEur: 2000, months: 12, taxableIncome: { from: 60000, to: 60000 }, filing: 'single', churchTaxRates: [0.09] })
    expect(church.annual.from).toBeGreaterThan(plain.annual.from)
    const unknown = wageTaxAllowanceEffect({ year: 2026, allowanceEur: 2000, months: 12, taxableIncome: { from: 60000, to: 60000 }, filing: 'single', churchTaxRates: [0, 0.09] })
    expect(unknown.annual).toEqual({ from: plain.annual.from, to: church.annual.from })
    const none = wageTaxAllowanceEffect({ year: 2026, allowanceEur: 2000, months: 12, taxableIncome: { from: 5000, to: 9000 }, filing: 'single', churchTaxRates: [0] })
    expect(none.annual).toEqual({ from: 0, to: 0 })
  })
})
