import { asCents, type Cents, centsFromEuro, euroFromCents, scaleCents, WHOLE_EURO } from '../common/cents'
import { isValidDate } from '../common/master-data'
import { isSupportedIncomeTaxYear, type IncomeTaxYear } from '../math/tarif'
import { CHILD_BENEFIT_2022, getTaxYearParameters, type UnsupportedTaxYear } from '../math/tax-parameters'

export const CHILD_RELATIONSHIPS = ['1', '2', '3'] as const
export type ChildRelationship = (typeof CHILD_RELATIONSHIPS)[number]
export const OTHER_CHILD_RELATIONSHIPS = ['1', '2'] as const
export const OTHER_PARENT_STATUSES = ['Inland', 'Ausland', 'Verstorben', 'Unbekannt'] as const
export type OtherParentStatus = (typeof OTHER_PARENT_STATUSES)[number]

export interface ChildData<T extends number = number> {
  readonly id: string
  readonly firstName: string
  readonly lastName: string
  readonly birthDate: string
  readonly taxId: string | null
  readonly childBenefit: T | null
  readonly swissFamilyAllowanceEur?: T | null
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

/**
 * Kindergeld per child and month in a year of the tax parameters (§ 66 Abs. 1 EStG). A year outside them has no
 * figure here (the caller narrows with `isSupportedIncomeTaxYear` and shows the year as open): until 2026-12-01 a
 * fallback gave 219 € for every year before 2022 and 250 € for every year after 2026.
 */
export function monthlyChildBenefitClaim(year: IncomeTaxYear): number {
  return getTaxYearParameters(year).children.monthlyBenefitEur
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
export function childBenefitForComparison(birthDate: string, year: IncomeTaxYear, rank = 1): number {
  const months = claimMonths(birthDate, year)
  const rates = CHILD_BENEFIT_2022
  if (year !== rates.year || months === 0) return monthlyChildBenefitClaim(year) * months
  const monthly = rank >= 4 ? rates.fourthOrLater : rank === 3 ? rates.third : monthlyChildBenefitClaim(year)
  return monthly * months + rates.bonus
}

export interface DifferentialChildBenefitResult<T extends number = number> {
  readonly statutoryClaim: T
  readonly swissAllowanceEur: T
  readonly differentialChildBenefit: T
  readonly totalClaim: T
}

/** Differenzkindergeld beside a Swiss Kinderzulage: the German claim (§ 66 EStG) less the foreign benefit (§ 65 Abs. 1 Satz 1 Nr. 2 EStG, with the priority rules of Art. 68 VO (EG) Nr. 883/2004 that the FZA applies to Switzerland), never below 0. A year outside the tax parameters has no figure (`unsupported-year`). */
export function differentialChildBenefitCents(birthDate: string, taxYear: number, swissAllowanceEur: Cents): DifferentialChildBenefitResult<Cents> | UnsupportedTaxYear {
  if (!Number.isFinite(swissAllowanceEur) || swissAllowanceEur < 0) {
    throw new RangeError('swissAllowanceEur must be a non-negative finite number')
  }
  if (!isSupportedIncomeTaxYear(taxYear)) return { kind: 'unsupported-year', year: taxYear }
  const months = claimMonths(birthDate, taxYear)
  const statutoryClaim = centsFromEuro(monthlyChildBenefitClaim(taxYear) * months)
  const differentialChildBenefit = asCents(Math.max(0, statutoryClaim - swissAllowanceEur))
  const totalClaim = asCents(Math.max(statutoryClaim, swissAllowanceEur))
  return {
    statutoryClaim,
    swissAllowanceEur,
    differentialChildBenefit,
    totalClaim,
  }
}

/** @pure-helper Existing major-unit display contract. */
export function calculateDifferentialChildBenefit(birthDate: string, taxYear: IncomeTaxYear, swissAllowanceEur: number): DifferentialChildBenefitResult
export function calculateDifferentialChildBenefit(birthDate: string, taxYear: number, swissAllowanceEur: number): DifferentialChildBenefitResult | UnsupportedTaxYear
export function calculateDifferentialChildBenefit(birthDate: string, taxYear: number, swissAllowanceEur: number): DifferentialChildBenefitResult | UnsupportedTaxYear {
  if (!Number.isFinite(swissAllowanceEur) || swissAllowanceEur < 0) throw new RangeError('swissAllowanceEur must be a non-negative finite number')
  const result = differentialChildBenefitCents(birthDate, taxYear, centsFromEuro(swissAllowanceEur))
  if ('kind' in result) return result
  return {
    statutoryClaim: euroFromCents(result.statutoryClaim), swissAllowanceEur,
    differentialChildBenefit: euroFromCents(result.differentialChildBenefit), totalClaim: euroFromCents(result.totalClaim),
  }
}

export interface ChildrenStatus<T extends number = number> {
  readonly count: number
  /** The Kindergeld claims (§ 66 EStG): entered, else the statutory claim; null when a child needs the statutory claim of a year outside the tax parameters. */
  readonly childBenefitSum: T | null
  /** The allowances of § 32 Abs. 6 EStG for the months of the year; null for a year outside the tax parameters. */
  readonly totalAllowance: T | null
  readonly swissFamilyAllowanceSum: T
  /** Differenzkindergeld beside Swiss allowances; null when a year outside the tax parameters leaves the German claim open. */
  readonly differentialChildBenefitSum: T | null
}

/** Sums of the children of a year: Kindergeld claim (§ 66 EStG), Swiss allowance and Differenzkindergeld, and the Freibeträge by months (§ 32 Abs. 6 Satz 1, 2 and 5 EStG). */
export function childrenStatusCents(children: readonly ChildData<Cents>[], year: number): ChildrenStatus<Cents> {
  let childBenefitSum: number | null = 0
  let allowanceSum = 0
  const supported = isSupportedIncomeTaxYear(year)
  const perChildAllowance = supported ? centsFromEuro(childTaxAllowance(year)) : null
  const monthlyBenefit = supported ? centsFromEuro(monthlyChildBenefitClaim(year)) : null
  let swissFamilyAllowanceSum = 0
  let differentialChildBenefitSum: number | null = 0
  const add = (sum: number | null, amount: number | null): number | null => (sum === null || amount === null ? null : sum + amount)

  for (const k of children) {
    const { birthDate, childBenefit: benefit, swissFamilyAllowanceEur: swissAllowance } = k
    const months = claimMonths(birthDate, year)
    const statutory = monthlyBenefit === null ? null : monthlyBenefit * months

    if (swissAllowance != null && Number.isFinite(swissAllowance) && swissAllowance > 0) {
      swissFamilyAllowanceSum += swissAllowance
      differentialChildBenefitSum = add(differentialChildBenefitSum, statutory === null ? null : Math.max(0, statutory - swissAllowance))
      childBenefitSum = add(childBenefitSum, benefit ?? (statutory === null ? null : Math.max(statutory, swissAllowance)))
    } else {
      childBenefitSum = add(childBenefitSum, benefit ?? statutory)
    }

    if (perChildAllowance !== null) allowanceSum += scaleCents(perChildAllowance, months, 12, WHOLE_EURO)
  }

  return {
    count: children.length,
    childBenefitSum: childBenefitSum === null ? null : asCents(childBenefitSum),
    totalAllowance: perChildAllowance === null && children.length > 0 ? null : asCents(allowanceSum),
    swissFamilyAllowanceSum: asCents(swissFamilyAllowanceSum),
    differentialChildBenefitSum: differentialChildBenefitSum === null ? null : asCents(differentialChildBenefitSum),
  }
}

/** @pure-helper The mobile form consumes the legacy representation. */
export function calculateChildrenStatus(children: readonly ChildData[], year: number): ChildrenStatus {
  const amount = (value: number | null | undefined) => value == null || !Number.isFinite(value) ? null : centsFromEuro(value)
  const result = childrenStatusCents(children.map(k => ({
    ...k, childBenefit: amount(k.childBenefit), swissFamilyAllowanceEur: amount(k.swissFamilyAllowanceEur),
  })), year)
  const major = (value: Cents | null) => value === null ? null : euroFromCents(value)
  return {
    count: result.count, childBenefitSum: major(result.childBenefitSum), totalAllowance: major(result.totalAllowance),
    swissFamilyAllowanceSum: euroFromCents(result.swissFamilyAllowanceSum),
    differentialChildBenefitSum: major(result.differentialChildBenefitSum),
  }
}
