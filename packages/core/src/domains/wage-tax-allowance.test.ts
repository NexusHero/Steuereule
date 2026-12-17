import { asCents } from '../common/cents'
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
  persons: [{ workExpensesCent: asCents(0) }],
  specialExpensesCent: asCents(0),
  extraordinaryBurdens: null,
  rentalObjects: [],
  householdServicesReductionCent: asCents(0),
  childrenWithoutChildBenefit: 0,
  applicationDate: '2026-01-15',
  wageCent: asCents(4500000),
  basis: 'vorjahr',
}

function allowance(input: Partial<WageTaxAllowanceInput>) {
  const result = wageTaxAllowance({ ...base, ...input })
  if (result.kind !== 'allowance') throw new Error(`expected an allowance, got ${result.kind}`)
  return result
}

describe('wageTaxAllowance — Antragsgrenze (§ 39a Abs. 2 Satz 4 EStG)', () => {
  it('offers nothing when the Werbungskosten exceed the Pauschbetrag by exactly 600 € — „nicht übersteigen“', () => {
    const result = wageTaxAllowance({ ...base, persons: [{ workExpensesCent: asCents(183000) }] })
    expect(result).toEqual({ kind: 'not-admissible', testedCent: asCents(60000), limitCent: asCents(60000), basis: 'vorjahr' })
  })

  it('offers the Freibetrag one euro above the limit, with the Werbungskosten only above the Pauschbetrag', () => {
    const result = allowance({ persons: [{ workExpensesCent: asCents(183100) }] })
    expect(result.applicationLimit).toEqual({ testedCent: asCents(60100), limitCent: asCents(60000), met: true })
    expect(result.parts.workExpensesCent).toBe(60100)
    expect(result.annualCent).toBe(60100)
  })

  it('Werbungskosten just over the Pauschbetrag are not enough on their own', () => {
    const result = wageTaxAllowance({ ...base, persons: [{ workExpensesCent: asCents(130000) }] })
    expect(result.kind).toBe('not-admissible')
  })

  it('counts Sonderausgaben and agB in full for the limit, but grants them only above 36 € and the zumutbare Belastung', () => {
    // WK 70 € over the Pauschbetrag + 300 € Spenden + 250 € Krankheitskosten = 620 € > 600 €.
    const result = allowance({
      persons: [{ workExpensesCent: asCents(130000) }],
      specialExpensesCent: asCents(30000),
      extraordinaryBurdens: { expensesCent: asCents(25000), gdeCent: asCents(4000000), childrenBracket: '0' },
    })
    expect(result.applicationLimit).toEqual({ testedCent: asCents(62000), limitCent: asCents(60000), met: true })
    expect(result.parts.workExpensesCent).toBe(7000)
    expect(result.parts.specialExpensesCent).toBe(26400)
    // § 33 Abs. 3: the zumutbare Belastung of 40.000 € GdE single without children is far above 250 €.
    expect(result.parts.extraordinaryBurdensCent).toBe(0)
    expect(result.annualCent).toBe(33400)
  })

  it('a married couple shares one limit; each spouse counts Werbungskosten only above the own Pauschbetrag (Abs. 3 Satz 2)', () => {
    // A: 300 € over, B: 200 € under the Pauschbetrag → 300 € + 0 € — B's gap does not cut A's excess.
    const below = wageTaxAllowance({ ...base, persons: [{ workExpensesCent: asCents(153000) }, { workExpensesCent: asCents(103000) }] })
    expect(below.kind).toBe('not-admissible')
    const result = allowance({ persons: [{ workExpensesCent: asCents(153000) }, { workExpensesCent: asCents(103000) }], specialExpensesCent: asCents(30100) })
    expect(result.applicationLimit.testedCent).toBe(60100)
    // Sonderausgaben of spouses above the doubled 36 € (Abs. 3 Satz 1): 301 − 72 = 229.
    expect(result.parts.specialExpensesCent).toBe(22900)
  })
})

describe('wageTaxAllowance — Nr. 4 to 6 have no Antragsgrenze', () => {
  it('grants the Behinderten-Pauschbetrag alone, below the 600 €, and leaves Nr. 1 to 3 out', () => {
    const result = allowance({ persons: [{ workExpensesCent: asCents(150000), disabilityDegree: 50 }] })
    expect(result.applicationLimit.met).toBe(false)
    expect(result.parts).toEqual({
      workExpensesCent: asCents(0),
      specialExpensesCent: asCents(0),
      extraordinaryBurdensCent: asCents(0),
      disabilityCent: asCents(114000),
      negativeIncomeCent: asCents(0),
      childrenCent: asCents(0),
    })
    expect(result.annualCent).toBe(114000)
  })

  it('takes the 7.400 € for hilflos/blind instead of the amount by degree, and adds the Hinterbliebenen-Pauschbetrag', () => {
    const result = allowance({ persons: [{ workExpensesCent: asCents(0), disabilityDegree: 100, helpless: true, survivorsBenefits: true }] })
    expect(result.parts.disabilityCent).toBe(777000)
  })

  it('a degree between two steps takes the lower step, below 20 nothing (§ 33b Abs. 3 Satz 2 „mindestens“)', () => {
    expect(allowance({ persons: [{ workExpensesCent: asCents(0), disabilityDegree: 45 }] }).parts.disabilityCent).toBe(86000)
    expect(wageTaxAllowance({ ...base, persons: [{ workExpensesCent: asCents(0), disabilityDegree: 10 }] }).kind).toBe('not-admissible')
  })

  it('counts a rental loss (Nr. 5 Buchst. b) only from the year after Anschaffung or Fertigstellung (§ 37 Abs. 3 Satz 8)', () => {
    const counted = allowance({ rentalObjects: [{ resultCent: asCents(-400000), acquiredOrCompletedYear: 2025 }] })
    expect(counted.parts.negativeIncomeCent).toBe(400000)
    const sameYear = wageTaxAllowance({ ...base, rentalObjects: [{ resultCent: asCents(-400000), acquiredOrCompletedYear: 2026 }] })
    expect(sameYear.kind).toBe('not-admissible')
    // § 37 Abs. 3 Satz 10: not with a Sonderabschreibung under § 7b.
    const special = allowance({ rentalObjects: [{ resultCent: asCents(-400000), acquiredOrCompletedYear: 2026, specialDepreciation7b: true }] })
    expect(special.parts.negativeIncomeCent).toBe(400000)
  })

  it('nets the rental objects: a surplus of one reduces the loss of another; a surplus overall gives nothing', () => {
    expect(allowance({ rentalObjects: [{ resultCent: asCents(-400000), acquiredOrCompletedYear: 2020 }, { resultCent: asCents(150000), acquiredOrCompletedYear: 2019 }] }).parts.negativeIncomeCent).toBe(250000)
    expect(wageTaxAllowance({ ...base, rentalObjects: [{ resultCent: asCents(200000), acquiredOrCompletedYear: 2019 }] }).kind).toBe('not-admissible')
  })

  it('counts the § 35a Steuerermäßigung four times (Nr. 5 Buchst. c)', () => {
    expect(allowance({ householdServicesReductionCent: asCents(24000) }).parts.negativeIncomeCent).toBe(96000)
  })

  it('grants the Freibeträge of § 32 Abs. 6 for a child without Kindergeld: half for one parent, in full for spouses (Nr. 6)', () => {
    // 2026: 6.828 € Kinderfreibetrag + 2.928 € BEA for both parents.
    expect(allowance({ childrenWithoutChildBenefit: 1 }).parts.childrenCent).toBe(487800)
    expect(allowance({ persons: [{ workExpensesCent: asCents(0) }, { workExpensesCent: asCents(0) }], childrenWithoutChildBenefit: 1 }).parts.childrenCent).toBe(975600)
  })
})

describe('wageTaxAllowance — months, spouses, validity', () => {
  it('uses the exact cent above the threshold and does not lose it in the monthly split', () => {
    const result = allowance({ persons: [{ workExpensesCent: asCents(183001) }] })
    expect(result.applicationLimit).toEqual({ testedCent: 60001, limitCent: 60000, met: true })
    expect(result.perPerson).toEqual([{ annualCent: 60001, monthlyCent: 5000 }])
  })

  it('allocates a shared odd cent once across both spouses', () => {
    const result = allowance({ persons: [{ workExpensesCent: asCents(123000) }, { workExpensesCent: asCents(123000) }],
      rentalObjects: [{ resultCent: asCents(-400001), acquiredOrCompletedYear: 2025 }] })
    expect(result.perPerson.map(p => p.annualCent)).toEqual([200001, 200000])
  })

  it('spreads the Freibetrag over the months after the application; a January application counts from January (Abs. 2 Satz 6, 7)', () => {
    const january = allowance({ persons: [{ workExpensesCent: asCents(800000) }] })
    expect(january.annualCent).toBe(677000)
    expect(january.firstMonth).toBe(1)
    expect(january.months).toBe(12)
    expect(january.perPerson).toEqual([{ annualCent: asCents(677000), monthlyCent: asCents(56417) }])

    const march = allowance({ persons: [{ workExpensesCent: asCents(800000) }], applicationDate: '2026-03-10' })
    expect(march.firstMonth).toBe(4)
    expect(march.months).toBe(9)
    expect(march.perPerson[0]?.monthlyCent).toBe(75222)
  })

  it('an application from 1 November of the year before counts from January', () => {
    expect(allowance({ persons: [{ workExpensesCent: asCents(800000) }], applicationDate: '2025-11-01' }).firstMonth).toBe(1)
  })

  it('is closed before 1 November of the year before and after 30 November (Abs. 2 Satz 2, 3)', () => {
    expect(wageTaxAllowance({ ...base, persons: [{ workExpensesCent: asCents(800000) }], applicationDate: '2026-12-01' })).toEqual({
      kind: 'window-closed',
      window: { from: '2025-11-01', to: '2026-11-30' },
      basis: 'vorjahr',
    })
    expect(wageTaxAllowance({ ...base, persons: [{ workExpensesCent: asCents(800000) }], applicationDate: '2025-10-31' }).kind).toBe('window-closed')
    expect(allowance({ persons: [{ workExpensesCent: asCents(800000) }], applicationDate: '2026-11-30' }).firstMonth).toBe(12)
  })

  it('gives spouses their own Werbungskosten and halves the rest (Abs. 3 Satz 3)', () => {
    const result = allowance({ persons: [{ workExpensesCent: asCents(323000) }, { workExpensesCent: asCents(123000), disabilityDegree: 50 }], specialExpensesCent: asCents(47200) })
    // A: 2.000 € WK; joint part: 400 € Sonderausgaben + 1.140 € Pauschbetrag = 1.540 € → 770 € each.
    expect(result.perPerson.map((p) => p.annualCent)).toEqual([277000, 77000])
    expect(result.annualCent).toBe(354000)
  })

  it('holds two calendar years, the Behinderten-Pauschbetrag aside (Abs. 1 Satz 3)', () => {
    const result = allowance({ persons: [{ workExpensesCent: asCents(800000) }] })
    expect(result.validThroughYear).toBe(2027)
  })

  it('carries the basis it was computed from (ADR-0032)', () => {
    expect(allowance({ persons: [{ workExpensesCent: asCents(800000) }], basis: 'angabe' }).basis).toBe('angabe')
  })
})

describe('wageTaxAllowance — filing obligation (§ 46 Abs. 2 Nr. 4 EStG)', () => {
  it('the threshold is Grundfreibetrag + Arbeitnehmer-Pauschbetrag + Sonderausgaben-Pauschbetrag; doubled parts for spouses', () => {
    expect(mandatoryFilingWageThreshold(2026, 'single')).toBe((12348 + 1230 + 36) * 100)
    expect(mandatoryFilingWageThreshold(2026, 'joint')).toBe((2 * 12348 + 1230 + 72) * 100)
  })

  it('makes the return mandatory with a Freibetrag for Werbungskosten and a wage above the threshold', () => {
    expect(allowance({ persons: [{ workExpensesCent: asCents(800000) }] }).mandatoryFiling).toBe('ja')
  })

  it('not with a wage at the threshold or below', () => {
    expect(allowance({ persons: [{ workExpensesCent: asCents(800000) }], wageCent: asCents(1361400) }).mandatoryFiling).toBe('nein')
    expect(allowance({ persons: [{ workExpensesCent: asCents(800000) }], wageCent: asCents(1361500) }).mandatoryFiling).toBe('ja')
  })

  it('not for a Freibetrag only for the Behinderten-Pauschbetrag (Nr. 4 is not in § 46 Abs. 2 Nr. 4)', () => {
    expect(allowance({ persons: [{ workExpensesCent: asCents(0), disabilityDegree: 50 }] }).mandatoryFiling).toBe('nein')
  })

  it('is unclear without a wage', () => {
    expect(allowance({ persons: [{ workExpensesCent: asCents(800000) }], wageCent: null }).mandatoryFiling).toBe('unklar')
  })
})

describe('wageTaxAllowanceEffect — the annual tariff divided by the months, as a range', () => {
  it('spans the saving over the taxable-income range of the basis, never a midpoint', () => {
    const effect = wageTaxAllowanceEffect({ year: 2026, allowanceCent: asCents(677000), months: 12, taxableIncome: { from: asCents(3800000), to: asCents(4200000) }, filing: 'single', churchTaxRates: [0] })
    expect(effect.annual.from).toBeLessThan(effect.annual.to)
    expect(effect.monthly.from).toBe(Math.round(effect.annual.from / 12))
    expect(effect.monthly.to).toBe(Math.round(effect.annual.to / 12))
  })

  it('equals the tariff difference at a single point', () => {
    const effect = wageTaxAllowanceEffect({ year: 2026, allowanceCent: asCents(100000), months: 10, taxableIncome: { from: asCents(4000000), to: asCents(4000000) }, filing: 'single', churchTaxRates: [0] })
    expect(effect.annual.from).toBe(effect.annual.to)
    expect(effect.annual.from).toBeGreaterThan(28000)
    expect(effect.annual.from).toBeLessThan(33000)
    expect(effect.monthly.from).toBe(Math.round(effect.annual.from / 10))
  })

  it('includes church tax when the rate is given, and is zero without taxable income left', () => {
    const plain = wageTaxAllowanceEffect({ year: 2026, allowanceCent: asCents(200000), months: 12, taxableIncome: { from: asCents(6000000), to: asCents(6000000) }, filing: 'single', churchTaxRates: [0] })
    const church = wageTaxAllowanceEffect({ year: 2026, allowanceCent: asCents(200000), months: 12, taxableIncome: { from: asCents(6000000), to: asCents(6000000) }, filing: 'single', churchTaxRates: [0.09] })
    expect(church.annual.from).toBeGreaterThan(plain.annual.from)
    const unknown = wageTaxAllowanceEffect({ year: 2026, allowanceCent: asCents(200000), months: 12, taxableIncome: { from: asCents(6000000), to: asCents(6000000) }, filing: 'single', churchTaxRates: [0, 0.09] })
    expect(unknown.annual).toEqual({ from: plain.annual.from, to: church.annual.from })
    const none = wageTaxAllowanceEffect({ year: 2026, allowanceCent: asCents(200000), months: 12, taxableIncome: { from: asCents(500000), to: asCents(900000) }, filing: 'single', churchTaxRates: [0] })
    expect(none.annual).toEqual({ from: asCents(0), to: asCents(0) })
  })
})
