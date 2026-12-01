import { isValidDate } from '../common/master-data'
import { isSupportedIncomeTaxYear, type IncomeTaxYear } from '../math/tarif'
import { getTaxYearParameters, CHILD_BENEFIT_FALLBACK_STEPS, valueForYear } from '../math/tax-parameters'

export const CHILD_RELATIONSHIPS = ['1', '2', '3'] as const
export type ChildRelationship = (typeof CHILD_RELATIONSHIPS)[number]
export const OTHER_CHILD_RELATIONSHIPS = ['1', '2'] as const
export const OTHER_PARENT_STATUSES = ['Inland', 'Ausland', 'Verstorben', 'Unbekannt'] as const
export type OtherParentStatus = (typeof OTHER_PARENT_STATUSES)[number]

export interface ChildData {
  readonly id: string
  readonly firstName: string
  readonly lastName: string
  readonly birthDate: string
  readonly taxId: string | null
  readonly childBenefit: number | null
  readonly swissFamilyAllowanceEur?: number | null
}

/** @pure-helper — validates a date input: a real calendar date not after the tax year. */
export function isValidChildBirthDate(date: string, taxYear: number): boolean {
  if (!isValidDate(date)) return false
  const year = Number(date.split('-')[0])
  return !Number.isNaN(year) && year <= taxYear
}

/**
 * § 32 Abs. 6 Satz 1 and 2 EStG: Kinderfreibetrag plus Freibetrag für Betreuungs-, Erziehungs- oder
 * Ausbildungsbedarf (BEA) of both parents together for one child and a full year, for a year of the tax parameters. A
 * year outside them has no figure here (the caller narrows with `isSupportedIncomeTaxYear` and shows the
 * year as open): until 2026-12-01 a fallback gave the 2023 amount for every year before 2022.
 */
export function childTaxAllowance(year: IncomeTaxYear): number {
  return getTaxYearParameters(year).children.childAllowanceTotalEur
}

/** Kindergeld per child and month in the year (§ 66 Abs. 1 EStG). */
export function monthlyChildBenefitClaim(year: number): number {
  if (isSupportedIncomeTaxYear(year)) {
    return getTaxYearParameters(year).children.monthlyBenefitEur
  }
  return valueForYear(CHILD_BENEFIT_FALLBACK_STEPS, year)
}

/** Months of the year with a claim: from the month of birth on (§ 66 Abs. 2 EStG; the Freibeträge likewise per month, § 32 Abs. 6 Satz 5 EStG). */
export function claimMonths(birthDate: string, year: number): number {
  const [birthYear, month] = birthDate.split('-').map(Number)
  if (birthYear! < year) return 12
  if (birthYear! > year) return 0
  return 13 - month!
}

/**
 * The Kindergeld that the Günstigerprüfung sets against the Kinderfreibetrag (§ 31 Satz 4 EStG):
 * the claim for the months of the year, not what was paid out. A Swiss Kinderzulage counts as
 * Kindergeld (§ 65 EStG) and the German Differenzkindergeld tops it up, so together they are this
 * same claim; where the foreign benefit is higher, the offset still stops at the German amount
 * (§ 31 Satz 6 EStG). The estimate adds exactly this (`monthlyChildBenefitClaim × claimMonths`).
 */
export function childBenefitForComparison(birthDate: string, year: number): number {
  return monthlyChildBenefitClaim(year) * claimMonths(birthDate, year)
}

export interface DifferentialChildBenefitResult {
  readonly statutoryClaim: number
  readonly swissAllowanceEur: number
  readonly differentialChildBenefit: number
  readonly totalClaim: number
}

/** Differenzkindergeld beside a Swiss Kinderzulage: the German claim (§ 66 EStG) less the foreign benefit (§ 65 Abs. 1 Satz 1 Nr. 2 EStG, with the priority rules of Art. 68 VO (EG) Nr. 883/2004 that the FZA applies to Switzerland), never below 0. */
export function calculateDifferentialChildBenefit(
  birthDate: string,
  taxYear: number,
  swissAllowanceEur: number,
): DifferentialChildBenefitResult {
  if (!Number.isFinite(swissAllowanceEur) || swissAllowanceEur < 0) {
    throw new RangeError('swissAllowanceEur must be a non-negative finite number')
  }
  const months = claimMonths(birthDate, taxYear)
  const statutoryClaim = monthlyChildBenefitClaim(taxYear) * months
  const differentialChildBenefit = Math.max(0, statutoryClaim - swissAllowanceEur)
  const totalClaim = Math.max(statutoryClaim, swissAllowanceEur)
  return {
    statutoryClaim,
    swissAllowanceEur,
    differentialChildBenefit,
    totalClaim,
  }
}

export interface ChildrenStatus {
  readonly count: number
  readonly childBenefitSum: number
  /** The allowances of § 32 Abs. 6 EStG for the months of the year; null for a year outside the tax parameters. */
  readonly totalAllowance: number | null
  readonly swissFamilyAllowanceSum: number
  readonly differentialChildBenefitSum: number
}

/** Sums of the children of a year: Kindergeld claim (§ 66 EStG), Swiss allowance and Differenzkindergeld, and the Freibeträge by months (§ 32 Abs. 6 Satz 1, 2 and 5 EStG). */
export function calculateChildrenStatus(children: readonly ChildData[], year: number): ChildrenStatus {
  let childBenefitSum = 0
  let allowanceSum = 0
  const perChildAllowance = isSupportedIncomeTaxYear(year) ? childTaxAllowance(year) : null
  let swissFamilyAllowanceSum = 0
  let differentialChildBenefitSum = 0

  for (const k of children) {
    const { birthDate, childBenefit: benefit, swissFamilyAllowanceEur: swissAllowance } = k
    const months = claimMonths(birthDate, year)
    const statutory = monthlyChildBenefitClaim(year) * months

    if (swissAllowance != null && Number.isFinite(swissAllowance) && swissAllowance > 0) {
      const diff = Math.max(0, statutory - swissAllowance)
      const total = Math.max(statutory, swissAllowance)
      swissFamilyAllowanceSum += swissAllowance
      differentialChildBenefitSum += diff
      childBenefitSum += benefit ?? total
    } else {
      childBenefitSum += benefit ?? statutory
    }

    if (perChildAllowance !== null) allowanceSum += Math.round((perChildAllowance * months) / 12)
  }

  return {
    count: children.length,
    childBenefitSum,
    totalAllowance: perChildAllowance === null && children.length > 0 ? null : allowanceSum,
    swissFamilyAllowanceSum,
    differentialChildBenefitSum,
  }
}
