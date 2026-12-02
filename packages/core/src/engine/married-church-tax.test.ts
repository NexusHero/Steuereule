// The church tax of a couple in the joint assessment, by who is a member.
//
// - both members: the church tax is measured on the joint income tax (9 % in Nordrhein-Westfalen, 8 % in Bayern);
// - one member (glaubensverschiedene Ehe): on the member's share of the joint tax, the share being the tax each
//   would owe alone under the Grundtarif; when that is less than the besonderes Kirchgeld, the Kirchgeld is due
//   (table of the churches' tax orders: 156 € for a joint taxable income from 57.500 €, 1.200 € from 150.000 €);
// - a membership nobody has stated: no amount, the estimate says what is missing.
//
// The mutation report of 2026-12-02 showed that swapping the spouses or dropping one of these cases went unnoticed.
import { describe, expect, it } from 'vitest'
import type { ChurchMembership } from '../domains/church-tax'
import type { PersonProvision } from '../domains/provision'
import { incomeTax } from '../math/tarif'
import { estimateMarriedCouple, type MarriedEstimateInput } from './married-estimate'

const noProvision: PersonProvision = { pensionOwnEur: 0, pensionEmployerEur: 0, healthBasicEur: 0, healthWithSickPayEur: 0, careEur: 0, employerSubsidyEur: 0, otherEur: 0, reducedOtherCap: false }
const MEMBER: ChurchMembership = { kind: 'member', church: 'EV' }
const CATHOLIC: ChurchMembership = { kind: 'member', church: 'RK' }
const NONE: ChurchMembership = { kind: 'none' }
const UNKNOWN: ChurchMembership = { kind: 'unknown' }

/** The joint taxable income is the profits less the Sonderausgaben-Pauschbetrag of 72 €; 2025, no children. */
const ONLY_A = { a: { selfEmployedEur: 60_072 } }
const ONLY_B = { b: { selfEmployedEur: 60_072 } }
/** § 32a Abs. 5 EStG 2025 on 60.000 €: twice the tax on 30.000 €. */
const JOINT_TAX = 2 * incomeTax(30_000, 2025)

function couple(a: ChurchMembership, b: ChurchMembership, extra: Partial<MarriedEstimateInput> = {}, state: 'NW' | 'BY' = 'NW') {
  const estimate = estimateMarriedCouple({
    year: 2025,
    a: { kind: 'selfEmployed', provision: noProvision },
    b: { kind: 'selfEmployed', provision: noProvision },
    children: 0,
    childBenefit: 0,
    rentalSurplus: 0,
    donations: 0,
    business: ONLY_A,
    churchTax: { state, postalCode: null, a: { membership: a, withheld: null }, b: { membership: b, withheld: null } },
    ...extra,
  })
  if (estimate.kind !== 'spanne') throw new Error(`expected a range, got ${estimate.kind}`)
  return estimate
}

function due(estimate: ReturnType<typeof couple>) {
  if (estimate.churchTax.kind !== 'spanne') throw new Error(`expected a church tax amount, got ${estimate.churchTax.kind}`)
  return estimate.churchTax.due
}

describe('church tax of a couple', () => {
  it('the joint tax of the test couple is the splitting tariff on 60.000 €', () => {
    expect(JOINT_TAX).toBe(8_606)
    expect(couple(NONE, NONE).incomeTax).toEqual({ from: JOINT_TAX, to: JOINT_TAX })
  })

  it('both members: 9 % of the joint tax in Nordrhein-Westfalen, 8 % in Bayern, whatever the two churches', () => {
    expect(due(couple(MEMBER, CATHOLIC))).toEqual({ from: 774, to: 774 }) // 8.606 · 9 % = 774,54
    expect(due(couple(MEMBER, MEMBER))).toEqual({ from: 774, to: 774 })
    expect(due(couple(MEMBER, CATHOLIC, {}, 'BY'))).toEqual({ from: 688, to: 688 }) // 8.606 · 8 % = 688,48
  })

  it('nobody a member, or no church facts at all: no church tax', () => {
    expect(couple(NONE, NONE).churchTax).toEqual({ kind: 'none' })
    expect(couple(NONE, NONE, { churchTax: undefined }).churchTax).toEqual({ kind: 'none' })
  })

  it.each([
    ['the first spouse', UNKNOWN, MEMBER],
    ['the second spouse', MEMBER, UNKNOWN],
    ['the second spouse beside a non-member', NONE, UNKNOWN],
    ['both', UNKNOWN, UNKNOWN],
  ] as const)('a membership not stated by %s leaves the church tax open', (_who, a, b) => {
    expect(couple(a, b).churchTax).toEqual({ kind: 'offen', reason: 'konfession-fehlt' })
  })

  describe('one member (glaubensverschiedene Ehe)', () => {
    it('the member earns everything: church tax on the whole joint tax', () => {
      expect(due(couple(MEMBER, NONE, { business: ONLY_A }))).toEqual({ from: 774, to: 774 })
      expect(due(couple(NONE, MEMBER, { business: ONLY_B }))).toEqual({ from: 774, to: 774 })
    })

    it('the member earns nothing: the besonderes Kirchgeld of the joint taxable income', () => {
      expect(due(couple(NONE, MEMBER, { business: ONLY_A }))).toEqual({ from: 156, to: 156 })
      expect(due(couple(MEMBER, NONE, { business: ONLY_B }))).toEqual({ from: 156, to: 156 })
      expect(due(couple(NONE, MEMBER, { business: { a: { selfEmployedEur: 150_072 } } }))).toEqual({ from: 1_200, to: 1_200 })
    })

    it('both earn: the member bears the share their own Grundtarif tax has in the sum of both', () => {
      const business = { a: { selfEmployedEur: 40_072 }, b: { selfEmployedEur: 20_000 } }
      const ownA = incomeTax(40_072, 2025)
      const ownB = incomeTax(20_000, 2025)
      const memberIsA = due(couple(MEMBER, NONE, { business })).to
      const memberIsB = due(couple(NONE, MEMBER, { business })).to

      expect(memberIsA).toBe(Math.floor(JOINT_TAX * (ownA / (ownA + ownB)) * 0.09))
      expect(memberIsA).toBe(633)
      // The smaller earner's share is below the Kirchgeld of 156 €, so the Kirchgeld is due.
      expect(Math.floor(JOINT_TAX * (ownB / (ownA + ownB)) * 0.09)).toBeLessThan(156)
      expect(memberIsB).toBe(156)
    })

    it('swapping the spouses with their incomes changes nothing', () => {
      const one = couple(MEMBER, NONE, { business: { a: { selfEmployedEur: 45_072 }, b: { selfEmployedEur: 15_000 } } })
      const swapped = couple(NONE, MEMBER, { business: { a: { selfEmployedEur: 15_000 }, b: { selfEmployedEur: 45_072 } } })
      expect(swapped.churchTax).toEqual(one.churchTax)
      expect(swapped.incomeTax).toEqual(one.incomeTax)
    })

    it('the rental surplus counts as the first spouse\'s income in the shares (it is not recorded per owner)', () => {
      // A limit of the model, pinned as it is: a surplus that is the second spouse's would shift the share the
      // other way. Both couples have the same joint income of 90.000 €; only who is the member differs.
      const business = { a: { selfEmployedEur: 30_072 } }
      const memberHasTheRent = couple(MEMBER, NONE, { business, rentalSurplus: 60_000 })
      const otherHasTheRent = couple(NONE, MEMBER, { business, rentalSurplus: 60_000 })
      expect(memberHasTheRent.incomeTax).toEqual(otherHasTheRent.incomeTax)
      // The member with all the income pays 9 % of the joint tax, the member without any the Kirchgeld (396 € from 87.500 €).
      expect(due(memberHasTheRent).to).toBe(Math.floor(memberHasTheRent.incomeTax.to * 0.09))
      expect(due(otherHasTheRent).to).toBe(396)
    })
  })

  describe('church tax withheld from the wages', () => {
    const employee = { kind: 'employee', grossWage: 70_000, wageTax: 9_000, socialSecurity: 14_000, commuteAllowance: 0, selfPaidHealthCare: 0, soliWithheldEur: 0 } as const
    const wages = { a: employee, b: { ...employee, grossWage: 30_000, wageTax: 2_000, socialSecurity: 6_000 }, business: undefined }
    const church = (a: ChurchMembership, withheldA: number | null, b: ChurchMembership, withheldB: number | null) => ({
      churchTax: { state: 'NW' as const, postalCode: null, a: { membership: a, withheld: withheldA }, b: { membership: b, withheld: withheldB } },
    })

    it('adds what both employers withheld', () => {
      const estimate = couple(MEMBER, MEMBER, { ...wages, ...church(MEMBER, 600, MEMBER, 150) })
      expect(estimate.churchTax).toMatchObject({ kind: 'spanne', withheld: 750 })
    })

    it('is open while a member has not entered the amount of their certificate', () => {
      expect(couple(MEMBER, MEMBER, { ...wages, ...church(MEMBER, 600, MEMBER, null) }).churchTax).toEqual({ kind: 'offen', reason: 'einbehalt-fehlt' })
      expect(couple(MEMBER, MEMBER, { ...wages, ...church(MEMBER, null, MEMBER, 150) }).churchTax).toEqual({ kind: 'offen', reason: 'einbehalt-fehlt' })
    })

    it('does not wait for an amount from a spouse who is no member', () => {
      expect(couple(MEMBER, NONE, { ...wages, ...church(MEMBER, 600, NONE, null) }).churchTax).toMatchObject({ kind: 'spanne', withheld: 600 })
    })

    it('counts nothing as withheld for a spouse without a wage', () => {
      const estimate = couple(MEMBER, MEMBER, { a: employee, business: ONLY_B, ...church(MEMBER, 600, MEMBER, 999) })
      expect(estimate.churchTax).toMatchObject({ kind: 'spanne', withheld: 600 })
    })
  })
})
